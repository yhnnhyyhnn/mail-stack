import { ipcMain, shell, app } from 'electron'
import type {
  Account,
  AppSettings,
  BatchCreateItem,
  BatchCreateRequest,
  ProviderId,
  ProviderMeta,
  SendMailRequest
} from '@shared/types'
import { initDb } from './db'
import {
  deleteAccount,
  deleteMail,
  exportAccounts,
  getAccount,
  importAccounts,
  insertAccount,
  listAccounts,
  listMails,
  markAccountChecked,
  markAllRead,
  markMailRead,
  updateAccount,
  getMailRaw
} from './db/repo'
import { getProvider, listProviderMetas } from './providers/registry'
import {
  describeUsernameError,
  generateLocalPart,
  validateUsernameSpec
} from '@shared/username'
import { checkAccount, pollRound, triggerPollNow, startPoller, stopPoller } from './poller'
import { refreshBadge } from './notify'
import { testProviderProxy, updateSettings } from './proxy'
import { getSettings } from './db/repo'

export function registerIpc(): void {
  ipcMain.handle('providers:list', (): ProviderMeta[] => listProviderMetas())

  ipcMain.handle('providers:domains', async (_e, providerId: ProviderId) => {
    return getProvider(providerId).listDomains()
  })

  ipcMain.handle('accounts:list', (): Account[] => listAccounts())

  ipcMain.handle('accounts:createBatch', async (_e, req: BatchCreateRequest): Promise<BatchCreateItem[]> => {
    const provider = getProvider(req.provider)
    // 支持自定义前缀的站点才应用生成策略；其余站点由站点自己分配用户名
    const useSpec = provider.meta.supportsPrefix
    const spec = req.username
    if (useSpec) {
      // 先整体校验策略参数，参数非法直接失败（避免生成一半才报错）
      const specErr = validateUsernameSpec(spec, req.count)
      if (specErr) throw new Error(describeUsernameError(specErr))
    }
    const results: BatchCreateItem[] = []
    for (let i = 0; i < req.count; i++) {
      let prefix: string | undefined
      if (useSpec) {
        // null = 随机模式，交由站点自身随机规则生成
        prefix = generateLocalPart(spec, i + 1, req.count) ?? undefined
      }
      try {
        const created = await provider.createAddress({ domain: req.domain, prefix })
        insertAccount(req.provider, created.address, created.credential, req.label ?? '')
        results.push({ index: i + 1, ok: true, address: created.address })
      } catch (e) {
        results.push({
          index: i + 1,
          ok: false,
          error: e instanceof Error ? e.message : String(e)
        })
      }
      // 站点限流保护
      await new Promise((r) => setTimeout(r, 800))
    }
    return results
  })

  ipcMain.handle('accounts:update', (_e, id: number, patch: { label?: string; enabled?: boolean }) => {
    return updateAccount(id, patch)
  })

  ipcMain.handle('accounts:delete', async (_e, id: number, deleteRemote: boolean) => {
    const account = getAccount(id)
    if (!account) return
    if (deleteRemote) {
      const provider = getProvider(account.provider)
      try {
        await provider.deleteAddress?.(account.credential)
      } catch {
        /* 远端删除失败不阻塞本地删除 */
      }
    }
    deleteAccount(id)
    refreshBadge()
  })

  ipcMain.handle('accounts:check', async (_e, id: number) => {
    const account = getAccount(id)
    if (!account) throw new Error('账号不存在')
    try {
      const fresh = await checkAccount(account)
      refreshBadge()
      return fresh
    } catch (e) {
      // 手动检查失败同样记录到账号错误状态，UI 才能看到
      markAccountChecked(id, e instanceof Error ? e.message : String(e))
      throw e
    }
  })

  ipcMain.handle('accounts:checkAll', async () => {
    // 手动"全部刷新"绕过失败退避
    const r = await pollRound({ bypassBackoff: true })
    refreshBadge()
    return { newCount: r.newMails.length, errors: r.errors }
  })

  ipcMain.handle('accounts:export', () => JSON.stringify(exportAccounts(), null, 2))

  ipcMain.handle('accounts:import', (_e, json: string) => {
    const payload = JSON.parse(json)
    return importAccounts(payload)
  })

  ipcMain.handle(
    'mails:list',
    (_e, accountId: number, opts: { limit?: number; offset?: number; unreadOnly?: boolean; search?: string }) =>
      listMails(accountId, opts)
  )

  ipcMain.handle('mails:markRead', (_e, mailId: number) => {
    markMailRead(mailId)
    refreshBadge()
  })

  ipcMain.handle('mails:markAllRead', (_e, accountId: number) => {
    markAllRead(accountId)
    refreshBadge()
  })

  ipcMain.handle('mails:delete', async (_e, accountId: number, mailId: number, deleteRemote: boolean) => {
    const account = getAccount(accountId)
    const raw = getMailRaw(accountId, mailId)
    if (account && deleteRemote && raw) {
      const provider = getProvider(account.provider)
      await provider.deleteMail?.(account.credential, raw.remoteId)
    }
    deleteMail(mailId)
  })

  ipcMain.handle('mails:detail', async (_e, accountId: number, mailId: number) => {
    const account = getAccount(accountId)
    const raw = getMailRaw(accountId, mailId)
    if (!account || !raw) throw new Error('邮件不存在')
    const provider = getProvider(account.provider)
    try {
      return await provider.getMail(account.credential, raw.remoteId)
    } catch {
      // 远端获取失败时退回本地 raw 的粗略展示（时间也尽量还原真实接收时间）
      const parsed = JSON.parse(raw.raw) as Record<string, unknown>
      const body = String(parsed.content ?? parsed.body ?? parsed.text ?? parsed.message ?? parsed.intro ?? '')
      const tRaw = parsed.time ?? parsed.created_at ?? parsed.date ?? parsed.timestamp
      let receivedAt = Date.now()
      const t =
        typeof tRaw === 'number'
          ? tRaw > 1e12
            ? tRaw
            : tRaw * 1000
          : Date.parse(String(tRaw ?? ''))
      if (typeof t === 'number' && !Number.isNaN(t) && t > 0) receivedAt = t
      return {
        remoteId: raw.remoteId,
        subject: String(parsed.subject ?? parsed.title ?? '(无主题)'),
        from: String(parsed.from ?? parsed.sender ?? parsed.from_mail ?? parsed.source ?? ''),
        to: '',
        html: /<[^>]+>/.test(body) ? body : `<pre>${body}</pre>`,
        text: body,
        receivedAt
      }
    }
  })

  ipcMain.handle('send:mail', async (_e, req: SendMailRequest) => {
    const account = getAccount(req.accountId)
    if (!account) throw new Error('账号不存在')
    const provider = getProvider(account.provider)
    if (!provider.sendMail) throw new Error('该站点不支持发送邮件')
    await provider.sendMail(
      account.credential,
      req.to,
      req.subject,
      req.content,
      req.isHtml,
      req.attachments
    )
  })

  ipcMain.handle('settings:get', (): AppSettings => getSettings())
  ipcMain.handle('settings:set', async (_e, patch: Partial<AppSettings>) => {
    const old = getSettings()
    const next = await updateSettings(patch)
    if (patch.locale && patch.locale !== old.locale) {
      const { applyWindowLocale } = await import('./windowTitle')
      applyWindowLocale(next.locale)
      // 托盘菜单文案同步切换语言
      const { refreshTray } = await import('./tray')
      refreshTray()
    }
    return next
  })

  ipcMain.handle('poll:trigger', () => {
    triggerPollNow()
    return true
  })
  ipcMain.handle('poll:restart', () => {
    startPoller()
    return true
  })
  ipcMain.handle('poll:stop', () => {
    stopPoller()
    return true
  })

  ipcMain.handle('proxy:test', (_e, providerId: ProviderId) => testProviderProxy(providerId))

  ipcMain.handle('app:openUserData', () => {
    shell.openPath(app.getPath('userData'))
  })
}
