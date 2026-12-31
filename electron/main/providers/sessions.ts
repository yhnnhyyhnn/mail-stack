import { session } from 'electron'
import type { ProviderId } from '@shared/types'
import { getSettings } from '../db/repo'

/**
 * 每个 provider 一个独立 partition session：
 * - 独立 Cookie 存储（linshiyouxiang 的会话记忆、Cloudflare cookie）
 * - 独立代理配置（persist: 前缀持久化）
 */

let lastApplied: Partial<Record<ProviderId, string>> = {}

export function providerSession(providerId: string): Electron.Session {
  return session.fromPartition(`persist:mailstack-${providerId}`)
}

/** 确保该站点的代理配置已应用到其 session；未配置代理时跟随系统 */
export async function ensureProxy(providerId: string): Promise<void> {
  const pid = providerId as ProviderId
  const settings = getSettings()
  const proxy = (settings.proxy?.[pid] ?? '').trim()
  if (lastApplied[pid] === proxy) return
  const ses = providerSession(providerId)
  if (proxy) {
    await ses.setProxy({ proxyRules: proxy })
  } else {
    await ses.setProxy({ mode: 'system' })
  }
  lastApplied[pid] = proxy
}

/** 设置更新后强制下轮重新应用全部站点代理 */
export function invalidateProxyCache(): void {
  lastApplied = {}
}
