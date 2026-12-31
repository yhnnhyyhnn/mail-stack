import { extractOtp } from './otp'
import { stripHtml } from './providers/sbmlai'
import {
  enabledAccounts,
  insertMailIfNew,
  updateMailOtp,
  markAccountChecked
} from './db/repo'
import { getProvider } from './providers/registry'
import type { Account, MailRow } from '@shared/types'
import { notifyNewMails } from './notify'
import { broadcast } from './events'

/** 连续失败退避：失联账号按失败次数指数拉长重试间隔（上限 30 分钟），不再拖慢每一轮 */
const failInfo = new Map<number, { count: number; skipUntil: number }>()

/** 检查单个账号收件箱，返回新增邮件（已入库） */
export async function checkAccount(account: Account): Promise<MailRow[]> {
  const provider = getProvider(account.provider)
  const summaries = await provider.listMails(account.credential, 50, 0)
  const fresh: MailRow[] = []
  for (const s of summaries) {
    const bodyText = `${s.subject}\n${s.fullText || s.preview}`
    let { code, link } = extractOtp(bodyText)
    const mailId = insertMailIfNew({
      accountId: account.id,
      remoteId: s.remoteId,
      fromAddr: s.from,
      subject: s.subject,
      preview: s.preview,
      otpCode: code,
      otpLink: link,
      receivedAt: s.receivedAt,
      raw: s.raw
    })
    if (!mailId) continue
    const row: MailRow = {
      id: mailId,
      accountId: account.id,
      remoteId: s.remoteId,
      fromAddr: s.from,
      subject: s.subject,
      preview: s.preview,
      otpCode: code,
      otpLink: link,
      receivedAt: s.receivedAt,
      read: false
    }
    fresh.push(row)
    // 列表接口拿不到全文的站点（mail.tm/Guerrilla），对新邮件取一次详情做深度提取
    if (provider.getMail && (!code || !link)) {
      try {
        const d = await provider.getMail(account.credential, s.remoteId)
        const deep = extractOtp(`${d.subject}\n${d.text || stripHtml(d.html)}`)
        const nextCode = deep.code ?? code
        const nextLink = deep.link ?? link
        if (nextCode !== code || nextLink !== link) {
          updateMailOtp(mailId, nextCode, nextLink)
          row.otpCode = nextCode
          row.otpLink = nextLink
        }
      } catch {
        /* 详情获取失败不影响入库 */
      }
    }
  }
  markAccountChecked(account.id, null)
  return fresh
}

interface RoundResult {
  newMails: Array<{ account: Account; mail: MailRow }>
  errors: Array<{ accountId: number; address: string; error: string }>
  skipped: number
}

/**
 * 一轮完整轮询：按站点分组并行（组内串行以尊重单站限流），
 * 处于退避期的账号自动跳过；手动触发可 bypass 退避。
 */
export async function pollRound(opts: { bypassBackoff?: boolean } = {}): Promise<RoundResult> {
  const accounts = enabledAccounts()
  const result: RoundResult = { newMails: [], errors: [], skipped: 0 }
  const now = Date.now()

  const groups = new Map<string, Account[]>()
  for (const account of accounts) {
    const info = failInfo.get(account.id)
    if (!opts.bypassBackoff && info && info.skipUntil > now) {
      result.skipped++
      continue
    }
    const list = groups.get(account.provider) ?? []
    list.push(account)
    groups.set(account.provider, list)
  }

  await Promise.all(
    [...groups.values()].map((group) =>
      (async () => {
        for (const account of group) {
          try {
            const fresh = await checkAccount(account)
            failInfo.delete(account.id)
            for (const mail of fresh) {
              result.newMails.push({ account, mail })
            }
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            markAccountChecked(account.id, msg)
            const info = failInfo.get(account.id) ?? { count: 0, skipUntil: 0 }
            info.count += 1
            info.skipUntil = Date.now() + Math.min(info.count * 60_000, 30 * 60_000)
            failInfo.set(account.id, info)
            result.errors.push({ accountId: account.id, address: account.address, error: msg })
          }
          // 同站限流保护
          await sleep(300)
        }
      })()
    )
  )

  if (result.newMails.length) {
    notifyNewMails(result.newMails)
    broadcast('mail:new', {
      items: result.newMails.map(({ account, mail }) => ({
        accountId: account.id,
        provider: account.provider,
        address: account.address,
        mail
      }))
    })
  }
  broadcast('poll:done', {
    at: Date.now(),
    checked: accounts.length - result.skipped,
    skipped: result.skipped,
    newCount: result.newMails.length,
    errors: result.errors
  })
  return result
}

// ---------- 调度器 ----------

let timer: NodeJS.Timeout | null = null
let running = false
let nextRunAt = 0

export function startPoller(): void {
  stopPoller()
  scheduleNext(3000) // 启动后 3 秒先跑一轮
}

export function stopPoller(): void {
  if (timer) clearTimeout(timer)
  timer = null
  nextRunAt = 0
}

function scheduleNext(delayMs: number): void {
  if (timer) clearTimeout(timer)
  nextRunAt = Date.now() + delayMs
  timer = setTimeout(() => runRound(), delayMs)
}

async function runRound(bypassBackoff = false): Promise<void> {
  if (running) {
    scheduleNext(10000)
    return
  }
  running = true
  try {
    // 动态读取设置，支持运行时修改间隔
    const { getSettings } = await import('./db/repo')
    const settings = getSettings()
    await pollRound({ bypassBackoff })
    scheduleNext(Math.max(5, settings.pollIntervalSec) * 1000)
  } catch {
    scheduleNext(60000)
  } finally {
    running = false
  }
}

export function pollerStatus() {
  return { running, nextRunAt }
}

/** 手动触发：绕过退避立即执行 */
export function triggerPollNow(): void {
  if (!running) {
    if (timer) clearTimeout(timer)
    void runRound(true)
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
