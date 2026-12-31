import { BrowserWindow } from 'electron'

/** 窗口标题随界面语言变化 */
const TITLES: Record<string, string> = {
  'zh-CN': 'MailStack 临时邮箱客户端',
  'zh-TW': 'MailStack 臨時信箱用戶端',
  'en-US': 'MailStack — Disposable Email Client',
  'ja-JP': 'MailStack 使い捨てメールクライアント'
}

export function applyWindowLocale(locale: string): void {
  const title = TITLES[locale] ?? TITLES['zh-CN']
  for (const w of BrowserWindow.getAllWindows()) {
    w.setTitle(title)
  }
}
