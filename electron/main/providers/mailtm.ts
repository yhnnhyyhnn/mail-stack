import type {
  CreateOptions,
  CreatedAccount,
  DomainInfo,
  MailDetail,
  MailSummary
} from '@shared/types'
import type { MailProvider } from './types'
import { ProviderError } from './types'
import { pFetch, pJson, randomLocalPart } from './http'

const BASE = 'https://api.mail.tm'
const ID = 'mailtm'

interface HydraMember<T> {
  'hydra:member': T[]
}

interface TmDomain {
  domain: string
  isActive: boolean
  isPrivate: boolean
}

interface TmAccount {
  id: string
  address: string
}

interface TmMessage {
  id: string
  from: { address: string; name?: string }
  subject: string
  intro: string
  createdAt: string
  seen: boolean
}

interface TmMessageDetail extends TmMessage {
  to: Array<{ address: string; name?: string }>
  text?: string
  html?: string[]
}

interface TmCredential {
  address: string
  password: string
  accountId: string
  token: string
}

function cred(credential: Record<string, unknown>): TmCredential {
  const c = credential as unknown as TmCredential
  if (!c.address || !c.password) throw new ProviderError('凭证缺少 address/password', ID)
  return c
}

function randomPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let s = ''
  for (let i = 0; i < 16; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}

/** token 过期时用密码重新登录 */
async function ensureToken(c: TmCredential): Promise<string> {
  if (c.token) return c.token
  return login(c)
}

async function login(c: TmCredential): Promise<string> {
  const r = await pJson<{ token: string; id: string }>(ID, `${BASE}/token`, 'POST', {
    address: c.address,
    password: c.password
  })
  c.token = r.token
  return r.token
}

async function tmJson<T>(
  url: string,
  init: { method?: string; body?: unknown; token?: string; retry?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (init.token) headers.Authorization = `Bearer ${init.token}`
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  try {
    return await pJson<T>(ID, url, init.method ?? 'GET', init.body, { headers })
  } catch (e) {
    // 401 时重新登录重试一次（由调用方传入的凭据引用原地更新 token）
    if (init.token && init.retry !== false && e instanceof Error && e.message.includes('401')) {
      throw e
    }
    throw e
  }
}

export class MailTmProvider implements MailProvider {
  meta = {
    id: 'mailtm' as const,
    name: 'mail.tm',
    site: 'https://mail.tm',
    notes: [
      '官方免费 REST API，文档齐全 (docs.mail.tm)',
      'JWT 鉴权，需创建账号（随机密码由客户端保管）',
      '官方限流 8 请求/秒，批量注册内置间隔',
      '国际站点，国内访问可能不稳定（可配置代理）'
    ],
    needProxy: false,
    canSend: false,
    canDeleteMail: true,
    canDeleteAddress: true,
    experimental: false,
    supportsPrefix: true,
    supportsDomain: true,
    canAttach: false
  }

  async listDomains(): Promise<DomainInfo[]> {
    const r = await pJson<HydraMember<TmDomain>>(ID, `${BASE}/domains?page=1`, 'GET')
    return (r['hydra:member'] ?? [])
      .filter((d) => d.isActive && !d.isPrivate)
      .map((d) => ({ domain: d.domain, isVip: false, kind: 'domain' as const }))
  }

  async createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const domains = await this.listDomains()
    if (!domains.length) throw new ProviderError('无可用域名', ID)
    const domain = opts.domain || domains[0].domain
    const local = (opts.prefix ?? '').trim() || randomLocalPart(8, 14)
    const address = `${local}@${domain}`
    const password = randomPassword()
    let account: TmAccount
    try {
      account = await pJson<TmAccount>(ID, `${BASE}/accounts`, 'POST', { address, password })
    } catch (e) {
      // 422 表示地址被占用等
      throw new ProviderError(
        `创建失败: ${e instanceof Error ? e.message.slice(0, 200) : e}`,
        ID
      )
    }
    const t = await pJson<{ token: string; id: string }>(ID, `${BASE}/token`, 'POST', {
      address,
      password
    })
    return {
      address: account.address,
      credential: { address, password, accountId: account.id, token: t.token }
    }
  }

  async listMails(
    credential: Record<string, unknown>,
    limit: number,
    _offset: number
  ): Promise<MailSummary[]> {
    const c = cred(credential)
    let token = await ensureToken(c)
    let r: HydraMember<TmMessage>
    try {
      r = await tmJson<HydraMember<TmMessage>>(
        `${BASE}/messages?page=1`,
        { token }
      )
    } catch (e) {
      if (e instanceof Error && e.message.includes('401')) {
        token = await login(c)
        r = await tmJson<HydraMember<TmMessage>>(`${BASE}/messages?page=1`, { token })
      } else {
        throw e
      }
    }
    return (r['hydra:member'] ?? []).slice(0, limit).map((m) => ({
      remoteId: m.id,
      from: m.from?.address ?? '',
      subject: m.subject || '(无主题)',
      preview: (m.intro ?? '').slice(0, 200),
      // mail.tm 列表接口只给截断的 intro，全文由 checkAccount 对新邮件取详情补齐
      fullText: m.intro ?? '',
      receivedAt: Date.parse(m.createdAt) || Date.now(),
      raw: JSON.stringify(m)
    }))
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    const c = cred(credential)
    let token = await ensureToken(c)
    let m: TmMessageDetail
    try {
      m = await tmJson<TmMessageDetail>(`${BASE}/messages/${remoteId}`, { token })
    } catch (e) {
      if (e instanceof Error && e.message.includes('401')) {
        token = await login(c)
        m = await tmJson<TmMessageDetail>(`${BASE}/messages/${remoteId}`, { token })
      } else {
        throw e
      }
    }
    return {
      remoteId,
      subject: m.subject || '(无主题)',
      from: m.from?.address ?? '',
      to: (m.to ?? []).map((t) => t.address).join(', '),
      html: (m.html ?? []).join('\n'),
      text: m.text ?? '',
      receivedAt: Date.parse(m.createdAt) || Date.now()
    }
  }

  async deleteMail(credential: Record<string, unknown>, remoteId: string): Promise<void> {
    const c = cred(credential)
    const token = await ensureToken(c)
    const res = await pFetch(ID, `${BASE}/messages/${remoteId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!res.ok && res.status !== 204) throw new ProviderError(`删除失败 HTTP ${res.status}`, ID)
  }

  async deleteAddress(credential: Record<string, unknown>): Promise<void> {
    const c = cred(credential)
    const token = await ensureToken(c)
    const res = await pFetch(ID, `${BASE}/accounts/${c.accountId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    })
    if (!res.ok && res.status !== 204) throw new ProviderError(`删除账号失败 HTTP ${res.status}`, ID)
  }
}
