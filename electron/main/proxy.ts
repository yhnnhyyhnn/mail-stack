import type { AppSettings, ProviderId } from '@shared/types'
import { getSettings, setSettings } from './db/repo'
import { invalidateProxyCache } from './providers/sessions'
import { pFetch } from './providers/http'

/** 设置更新后强制重新应用全部站点代理 */
export { invalidateProxyCache }

/** 测试某站点连通性（按其代理配置请求关键接口并计时） */
export async function testProviderProxy(providerId: ProviderId): Promise<{ ok: boolean; ms: number; error?: string }> {
  invalidateProxyCache()
  const t0 = Date.now()
  const site = PROVIDER_SITES[providerId]
  try {
    const res = await pFetch(providerId, site, { method: 'GET', timeoutMs: 15000 })
    const ok = res.status >= 200 && res.status < 500
    return { ok, ms: Date.now() - t0, error: ok ? undefined : `HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) }
  }
}

const PROVIDER_SITES: Record<ProviderId, string> = {
  sbmlai: 'https://sbmlai.de5.net/open_api/settings',
  linshiyouxiang: 'https://www.linshiyouxiang.net/get-domains',
  mailtm: 'https://api.mail.tm/domains',
  guerrilla: 'https://api.guerrillamail.com/ajax.php?f=get_email_address',
  tempmailplus: 'https://tempmail.plus/',
  tempmailio: 'https://api.internal.temp-mail.io/api/v3/domains'
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const next = await setSettings(patch)
  invalidateProxyCache()
  return next
}

export { getSettings }
