import { Notification } from 'electron'
import type { Account, LocaleId, MailRow } from '@shared/types'
import { getSettings, totalUnread } from './db/repo'
import { broadcast } from './events'
import { refreshTray } from './tray'

/** 系统通知文案（跟随界面语言） */
const NOTIFY_TEXT: Record<LocaleId, { newMails: (n: number) => string; code: string }> = {
  'zh-CN': { newMails: (n) => `收到 ${n} 封新邮件`, code: '验证码' },
  'zh-TW': { newMails: (n) => `收到 ${n} 封新郵件`, code: '驗證碼' },
  'en-US': { newMails: (n) => `${n} new message${n > 1 ? 's' : ''} received`, code: 'Code' },
  'ja-JP': { newMails: (n) => `新しいメールが${n}通届きました`, code: '認証コード' }
}

/** 托盘提示与菜单跟随未读数 */
export function refreshBadge(): void {
  refreshTray()
}

export function notifyNewMails(items: Array<{ account: Account; mail: MailRow }>): void {
  refreshBadge()
  broadcast('unread:changed', { total: totalUnread() })
  const settings = getSettings()
  if (!settings.notify) return
  if (!Notification.isSupported()) return

  const lang = NOTIFY_TEXT[settings.locale] ?? NOTIFY_TEXT['zh-CN']

  // 每个账号合并为一条通知，最多 3 条
  const byAccount = new Map<number, { account: Account; mails: MailRow[] }>()
  for (const { account, mail } of items) {
    const e = byAccount.get(account.id) ?? { account, mails: [] }
    e.mails.push(mail)
    byAccount.set(account.id, e)
  }
  let shown = 0
  for (const { account, mails } of byAccount.values()) {
    if (shown >= 3) break
    const n = new Notification({
      title: `${account.address} ${lang.newMails(mails.length)}`,
      body: mails
        .slice(0, 3)
        .map((m) => `${m.subject}${m.otpCode ? ` 【${lang.code} ${m.otpCode}】` : ''}`)
        .join('\n'),
      icon: undefined,
      timeoutType: 'default'
    })
    n.on('click', () => {
      broadcast('notification:clicked', { accountId: account.id })
    })
    n.show()
    shown++
  }
}
