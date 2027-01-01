import { getDb } from './index'
import type { Account, AppSettings, MailRow, UsernameSpec } from '@shared/types'

// ---------- accounts ----------

interface AccountRow {
  id: number
  provider: string
  address: string
  credential: string
  label: string
  created_at: number
  last_check_at: number
  last_error: string | null
  unread: number
  enabled: number
}

function rowToAccount(r: AccountRow): Account {
  return {
    id: r.id,
    provider: r.provider as Account['provider'],
    address: r.address,
    credential: JSON.parse(r.credential),
    label: r.label,
    createdAt: r.created_at,
    lastCheckAt: r.last_check_at,
    lastError: r.last_error,
    unread: r.unread,
    enabled: !!r.enabled
  }
}

export function listAccounts(): Account[] {
  return (getDb().prepare('SELECT * FROM accounts ORDER BY created_at DESC').all() as AccountRow[]).map(
    rowToAccount
  )
}

export function getAccount(id: number): Account | null {
  const r = getDb().prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined
  return r ? rowToAccount(r) : null
}

export function insertAccount(
  provider: string,
  address: string,
  credential: Record<string, unknown>,
  label: string
): Account {
  const info = getDb()
    .prepare(
      `INSERT INTO accounts (provider, address, credential, label, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(provider, address, JSON.stringify(credential), label, Date.now())
  return getAccount(Number(info.lastInsertRowid))!
}

export function updateAccount(
  id: number,
  patch: { label?: string; enabled?: boolean }
): Account | null {
  if (patch.label !== undefined) {
    getDb().prepare('UPDATE accounts SET label = ? WHERE id = ?').run(patch.label, id)
  }
  if (patch.enabled !== undefined) {
    getDb().prepare('UPDATE accounts SET enabled = ? WHERE id = ?').run(patch.enabled ? 1 : 0, id)
  }
  return getAccount(id)
}

export function deleteAccount(id: number): void {
  getDb().prepare('DELETE FROM mails WHERE account_id = ?').run(id)
  getDb().prepare('DELETE FROM accounts WHERE id = ?').run(id)
}

export function markAccountChecked(id: number, error: string | null): void {
  getDb()
    .prepare('UPDATE accounts SET last_check_at = ?, last_error = ? WHERE id = ?')
    .run(Date.now(), error, id)
}

export function enabledAccounts(): Account[] {
  return (
    getDb().prepare('SELECT * FROM accounts WHERE enabled = 1 ORDER BY last_check_at ASC').all() as AccountRow[]
  ).map(rowToAccount)
}

// ---------- mails ----------

interface MailRowDb {
  id: number
  account_id: number
  remote_id: string
  from_addr: string
  subject: string
  preview: string
  otp_code: string | null
  otp_link: string | null
  received_at: number
  read: number
}

function rowToMail(r: MailRowDb): MailRow {
  return {
    id: r.id,
    accountId: r.account_id,
    remoteId: r.remote_id,
    fromAddr: r.from_addr,
    subject: r.subject,
    preview: r.preview,
    otpCode: r.otp_code,
    otpLink: r.otp_link,
    receivedAt: r.received_at,
    read: !!r.read
  }
}

export interface NewMail {
  accountId: number
  remoteId: string
  fromAddr: string
  subject: string
  preview: string
  otpCode: string | null
  otpLink: string | null
  receivedAt: number
  raw: string
}

/** 插入新邮件，返回新行 id；remote_id 重复返回 null */
export function insertMailIfNew(m: NewMail): number | null {
  try {
    const info = getDb()
      .prepare(
        `INSERT INTO mails (account_id, remote_id, from_addr, subject, preview, otp_code, otp_link, received_at, read, raw)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(
        m.accountId,
        m.remoteId,
        m.fromAddr,
        m.subject,
        m.preview,
        m.otpCode,
        m.otpLink,
        m.receivedAt,
        m.raw
      )
    getDb()
      .prepare('UPDATE accounts SET unread = unread + 1 WHERE id = ?')
      .run(m.accountId)
    return Number(info.lastInsertRowid)
  } catch (e: unknown) {
    if (e instanceof Error && e.message.includes('UNIQUE')) return null
    throw e
  }
}

/** 详情页深度提取后回填验证码/链接 */
export function updateMailOtp(mailId: number, code: string | null, link: string | null): void {
  getDb().prepare('UPDATE mails SET otp_code = ?, otp_link = ? WHERE id = ?').run(code, link, mailId)
}

export function listMails(
  accountId: number,
  opts: { limit?: number; offset?: number; unreadOnly?: boolean; search?: string } = {}
): { rows: MailRow[]; total: number } {
  const { limit = 100, offset = 0, unreadOnly = false, search = '' } = opts
  const conds = ['account_id = ?']
  const params: unknown[] = [accountId]
  if (unreadOnly) {
    conds.push('read = 0')
  }
  if (search) {
    conds.push('(subject LIKE ? OR from_addr LIKE ? OR preview LIKE ?)')
    const like = `%${search}%`
    params.push(like, like, like)
  }
  const where = conds.join(' AND ')
  const total = (
    getDb().prepare(`SELECT COUNT(*) AS c FROM mails WHERE ${where}`).get(...params) as { c: number }
  ).c
  const rows = (
    getDb()
      .prepare(`SELECT * FROM mails WHERE ${where} ORDER BY received_at DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as MailRowDb[]
  ).map(rowToMail)
  return { rows, total }
}

export function getMailRaw(accountId: number, mailId: number): { raw: string; remoteId: string } | null {
  const r = getDb()
    .prepare('SELECT raw, remote_id FROM mails WHERE id = ? AND account_id = ?')
    .get(mailId, accountId) as { raw: string; remote_id: string } | undefined
  return r ? { raw: r.raw, remoteId: r.remote_id } : null
}

export function markMailRead(mailId: number): void {
  const r = getDb()
    .prepare('UPDATE mails SET read = 1 WHERE id = ? AND read = 0')
    .run(mailId)
  if (r.changes > 0) {
    getDb()
      .prepare('UPDATE accounts SET unread = MAX(unread - 1, 0) WHERE id = (SELECT account_id FROM mails WHERE id = ?)')
      .run(mailId)
  }
}

export function markAllRead(accountId: number): void {
  getDb().prepare('UPDATE mails SET read = 1 WHERE account_id = ?').run(accountId)
  getDb().prepare('UPDATE accounts SET unread = 0 WHERE id = ?').run(accountId)
}

export function deleteMail(mailId: number): void {
  const info = getDb()
    .prepare('SELECT account_id, read FROM mails WHERE id = ?')
    .get(mailId) as { account_id: number; read: number } | undefined
  if (!info) return
  getDb().prepare('DELETE FROM mails WHERE id = ?').run(mailId)
  // 删除未读邮件要同步扣减未读数，避免幽灵未读
  if (!info.read) {
    getDb()
      .prepare('UPDATE accounts SET unread = MAX(unread - 1, 0) WHERE id = ?')
      .run(info.account_id)
  }
}

export function totalUnread(): number {
  return (getDb().prepare('SELECT COALESCE(SUM(unread),0) AS c FROM accounts').get() as { c: number }).c
}

// ---------- settings ----------

const DEFAULT_SETTINGS: AppSettings = {
  pollIntervalSec: 20,
  notify: true,
  proxy: {},
  locale: 'zh-CN',
  theme: 'system',
  accent: 'blue',
  defaultUsername: { mode: 'random' }
}

const USERNAME_MODES = ['random', 'sequence', 'template'] as const

export function getSettings(): AppSettings {
  const rows = getDb().prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const s: AppSettings = { ...DEFAULT_SETTINGS, proxy: {}, defaultUsername: { mode: 'random' } }
  for (const { key, value } of rows) {
    if (key === 'defaultUsername') {
      // 容错解析：记录损坏或非法时退回默认随机策略
      try {
        const parsed = JSON.parse(value) as Partial<UsernameSpec>
        if (parsed && USERNAME_MODES.includes(parsed.mode as never)) {
          s.defaultUsername = {
            mode: parsed.mode as UsernameSpec['mode'],
            prefix: typeof parsed.prefix === 'string' ? parsed.prefix : undefined,
            template: typeof parsed.template === 'string' ? parsed.template : undefined
          }
        }
      } catch {
        /* 忽略损坏记录 */
      }
    } else if (key === 'proxy') {
      s.proxy = JSON.parse(value)
    } else if (key === 'pollIntervalSec') {
      s.pollIntervalSec = Number(value) || DEFAULT_SETTINGS.pollIntervalSec
    } else if (key === 'notify') {
      s.notify = value === 'true'
    } else if (key === 'locale') {
      s.locale = (['zh-CN', 'zh-TW', 'en-US', 'ja-JP'] as const).includes(value as never)
        ? (value as AppSettings['locale'])
        : DEFAULT_SETTINGS.locale
    } else if (key === 'theme') {
      s.theme = (['light', 'dark', 'system'] as const).includes(value as never)
        ? (value as AppSettings['theme'])
        : DEFAULT_SETTINGS.theme
    } else if (key === 'accent') {
      s.accent = (['blue', 'green', 'purple', 'orange', 'red'] as const).includes(value as never)
        ? (value as AppSettings['accent'])
        : DEFAULT_SETTINGS.accent
    }
  }
  return s
}

export async function setSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const db = getDb()
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  )
  if (patch.pollIntervalSec !== undefined) upsert.run('pollIntervalSec', String(patch.pollIntervalSec))
  if (patch.notify !== undefined) upsert.run('notify', patch.notify ? 'true' : 'false')
  if (patch.proxy !== undefined) upsert.run('proxy', JSON.stringify(patch.proxy))
  if (patch.locale !== undefined) upsert.run('locale', patch.locale)
  if (patch.theme !== undefined) upsert.run('theme', patch.theme)
  if (patch.accent !== undefined) upsert.run('accent', patch.accent)
  if (patch.defaultUsername !== undefined) {
    upsert.run('defaultUsername', JSON.stringify(patch.defaultUsername))
  }
  return getSettings()
}

// ---------- 导入导出 ----------

export interface ExportPayload {
  version: 1
  exportedAt: number
  accounts: Array<{
    provider: string
    address: string
    credential: Record<string, unknown>
    label: string
    createdAt: number
  }>
}

export function exportAccounts(): ExportPayload {
  return {
    version: 1,
    exportedAt: Date.now(),
    accounts: listAccounts().map((a) => ({
      provider: a.provider,
      address: a.address,
      credential: a.credential,
      label: a.label,
      createdAt: a.createdAt
    }))
  }
}

export function importAccounts(payload: ExportPayload): { imported: number; skipped: number } {
  const list = Array.isArray(payload?.accounts) ? payload.accounts : []
  const db = getDb()
  const exists = db.prepare('SELECT COUNT(*) AS c FROM accounts WHERE address = ?')
  const insert = db.prepare(
    `INSERT INTO accounts (provider, address, credential, label, created_at)
     VALUES (?, ?, ?, ?, ?)`
  )
  // 事务包裹：任何一条非法数据整批回滚，避免留下部分导入
  const run = db.transaction((items: typeof list) => {
    let imported = 0
    let skipped = 0
    items.forEach((a, idx) => {
      if (!a || typeof a.address !== 'string' || !a.address || typeof a.provider !== 'string') {
        throw new Error(`第 ${idx + 1} 条记录缺少 provider/address 字段`)
      }
      if ((exists.get(a.address) as { c: number }).c > 0) {
        skipped++
        return
      }
      insert.run(
        a.provider,
        a.address,
        JSON.stringify(a.credential ?? {}),
        a.label ?? '',
        a.createdAt ?? Date.now()
      )
      imported++
    })
    return { imported, skipped }
  })
  return run(list)
}
