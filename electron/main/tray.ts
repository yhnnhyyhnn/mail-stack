import { app, BrowserWindow, Menu, Tray, nativeImage } from 'electron'
import { getSettings, totalUnread } from './db/repo'

let tray: Tray | null = null

const TRAY_TEXT: Record<
  string,
  { open: string; refresh: string; quit: string; unread: (n: number) => string }
> = {
  'zh-CN': { open: '显示主窗口', refresh: '立即刷新收件', quit: '退出', unread: (n) => `未读 ${n} 封` },
  'zh-TW': { open: '顯示主視窗', refresh: '立即收取郵件', quit: '結束', unread: (n) => `未讀 ${n} 封` },
  'en-US': { open: 'Show MailStack', refresh: 'Check now', quit: 'Quit', unread: (n) => `${n} unread` },
  'ja-JP': { open: 'メインウィンドウを表示', refresh: '今すぐチェック', quit: '終了', unread: (n) => `未読 ${n}件` }
}

function showMainWindow(): void {
  const [w] = BrowserWindow.getAllWindows()
  if (w) {
    w.show()
    w.focus()
  } else {
    app.emit('activate')
  }
}

/** 重建托盘提示与菜单：Windows 的 setTitle 是空操作，用 tooltip + 菜单行显示未读 */
export function refreshTray(): void {
  if (!tray) return
  const n = totalUnread()
  const lang = TRAY_TEXT[getSettings().locale] ?? TRAY_TEXT['zh-CN']
  tray.setToolTip(n > 0 ? `MailStack — ${lang.unread(n)}` : 'MailStack')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: lang.open, click: showMainWindow },
      {
        label: n > 0 ? `${lang.refresh} (${lang.unread(n)})` : lang.refresh,
        click: () => {
          void import('./poller').then((m) => m.triggerPollNow())
        }
      },
      { type: 'separator' },
      { label: lang.quit, click: () => app.quit() }
    ])
  )
}

export function createTray(): void {
  const img = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAmElEQVR4nKWTwQ3DIAxFn9k/pM5QhYJSEhTQhJw0QAtJ6ATpJlDHiRZ0kgZC9CZIUIDSJAXNjJBU+h4WjZde8o/eLtY4M3vv+QGCX4LrFYkuCzwt8iQiXhGJNXEKMHfBzEjMgriUeFXpVYVkCjxKl1waGLwEGDr8stKw9injNAzAkVVhEYC7zMBdVf8B2jVhH4pwSPa5SLBRYEVrOAeeW1N+gN+5YQMXySu+wAAAABJRU5ErkJggg=='
  )
  tray = new Tray(img)
  tray.on('click', showMainWindow)
  refreshTray()
}
