import type {
  CreateOptions,
  CreatedAccount,
  DomainInfo,
  MailDetail,
  MailSummary
} from '@shared/types'
import type { MailProvider } from './types'
import { ProviderError } from './types'
import { pJson } from './http'
import { stripHtml } from './sbmlai'

const BASE = 'https://api.internal.temp-mail.io/api/v3'
const ID = 'tempmailio'

interface TioDomain {
  name: string
  type: string
}

interface TioNewEmail {
  email: string
  token: string
}

interface TioMessage {
  id: string
  from: string
  to: string
  cc?: string
  subject: string
  body_text: string
  body_html: string
  created_at: string
  attachments?: Array<{ id: string; name: string; size: string }>
}

interface TioCredential {
  email: string
  token: string
}

/** 站点 API 不解码路径中的 %40：只编码 local part，保留原始 @ */
function emailPath(email: string): string {
  const [local, domain] = email.split('@')
  return `${encodeURIComponent(local)}@${encodeURIComponent(domain)}`
}

export class TempMailIoProvider implements MailProvider {
  meta = {
    id: 'tempmailio' as const,
    name: 'temp-mail.io',
    site: 'https://temp-mail.io',
    notes: [
      '7 个公共域名，支持邮件转发（付费功能）',
      '⚠️ 接口为逆向所得（实验性，无官方文档），站点改版可能失效',
      '读取邮件无需鉴权，地址本身即凭证（请勿用于重要场景）',
      '国际站点，国内访问可能不稳定（可配置代理）'
    ],
    needProxy: false,
    canSend: false,
    canDeleteMail: false,
    canDeleteAddress: false,
    experimental: true,
    supportsPrefix: true,
    supportsDomain: true,
    canAttach: false
  }

  async listDomains(): Promise<DomainInfo[]> {
    const r = await pJson<{ domains: TioDomain[] }>(ID, `${BASE}/domains`, 'GET')
    return ((r?.domains ?? []) as TioDomain[])
      .filter((d) => d.type === 'public')
      .map((d) => ({ domain: d.name, isVip: false, kind: 'domain' as const }))
  }

  async createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const domains = await this.listDomains()
    if (!domains.length) throw new ProviderError('无可用域名', ID)
    const domain = opts.domain || domains[0].domain
    const body: Record<string, unknown> = {
      min_name_length: 10,
      max_name_length: 10,
      domain
    }
    if (opts.prefix) body.name = opts.prefix
    const r = await pJson<TioNewEmail>(ID, `${BASE}/email/new`, 'POST', body)
    if (!r.email) throw new ProviderError('创建失败：未返回邮箱地址', ID)
    return { address: r.email, credential: { email: r.email, token: r.token ?? '' } }
  }

  async listMails(
    credential: Record<string, unknown>,
    limit: number,
    _offset: number
  ): Promise<MailSummary[]> {
    const email = (credential as unknown as TioCredential).email
    if (!email) throw new ProviderError('凭证缺少 email', ID)
    const fetchMessages = () =>
      pJson<TioMessage[]>(ID, `${BASE}/email/${emailPath(email)}/messages`, 'GET')
    let r: TioMessage[]
    try {
      r = await fetchMessages()
    } catch (e) {
      // 刚创建的地址立即查询可能遇到最终一致性 400，稍候重试一次
      if (e instanceof Error && /400|not found/i.test(e.message)) {
        await new Promise((res) => setTimeout(res, 1500))
        r = await fetchMessages()
      } else {
        throw e
      }
    }
    return (Array.isArray(r) ? r : []).slice(0, limit).map((m) => ({
      remoteId: String(m.id),
      from: m.from,
      subject: m.subject || '(无主题)',
      preview: stripHtml(m.body_text ?? '').slice(0, 200),
      fullText: stripHtml(m.body_text ?? ''),
      receivedAt: Date.parse(m.created_at) || Date.now(),
      raw: JSON.stringify(m)
    }))
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    const email = (credential as unknown as TioCredential).email
    const list = await pJson<TioMessage[]>(
      ID,
      `${BASE}/email/${emailPath(email)}/messages`,
      'GET'
    )
    const m = (list ?? []).find((x) => String(x.id) === remoteId)
    if (!m) throw new ProviderError('邮件不存在或已过期', ID)
    return {
      remoteId,
      subject: m.subject || '(无主题)',
      from: m.from,
      to: m.to,
      html: m.body_html || `<pre>${m.body_text ?? ''}</pre>`,
      text: m.body_text ?? '',
      receivedAt: Date.parse(m.created_at) || Date.now()
    }
  }
}
