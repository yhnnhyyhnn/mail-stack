import { BrowserWindow } from 'electron'

/** 广播事件到渲染进程（独立模块，避免 poller↔notify 循环依赖） */
export function broadcast(channel: string, payload: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send(channel, payload)
  }
}
