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
import { stripHtml } from './sbmlai'

const BASE = 'https://tempmail.plus'
const API = 'https://tempmail.plus/api'
const ID = 'tempmailplus'

const DOMAINS = [
  'mailto.plus',
  'fexpost.com',
  'fexbox.org',
  'mailbox.in.ua',
  'rover.info',
  'fextemp.com',
  'any.pink',
  'merepost.com'
]

interface TpMail {
  mail_id: string
  from_mail: string
  from_name?: string
  subject: string
  time?: string
  text?: string
}

interface TpMailDetail extends TpMail {
  html?: string
  to_mail?: string
  time?: string
  created?: string
}

interface TpCredential {
  email: string
}

/** /api/mails 返回包装对象 {mail_list: [...], ...} */
interface TpMailsResp {
  count: number
  first_id: number
  last_id: number
  more: boolean
  result: boolean
  mail_list: TpMail[]
}

async function tpMails(providerId: string, email: string): Promise<TpMail[]> {
  const r = await pJson<TpMailsResp>(
    providerId,
    `${API}/mails?email=${encodeURIComponent(email)}&first_id=0`,
    'GET'
  )
  if (!r || typeof r !== 'object' || !('mail_list' in r)) {
    throw new ProviderError('接口返回异常，站点可能已改版', providerId)
  }
  return r.mail_list ?? []
}

export class TempMailPlusProvider implements MailProvider {
  meta = {
    id: 'tempmailplus' as const,
    name: 'tempmail.plus',
    site: 'https://tempmail.plus',
    notes: [
      '8 个域名可选，邮箱按地址直接收取（无需注册请求）',
      '邮箱有效期 10 分钟 ~ 7 天（网页端可选），过期自动失效',
      '支持发送邮件（HTML 格式），支持附件（单次总量上限 50MB）',
      '⚠️ 发件/附件接口为逆向所得（实验性），站点改版可能失效',
      '国际站点，国内访问可能不稳定（可配置代理）'
    ],
    needProxy: false,
    canSend: true,
    canDeleteMail: true,
    canDeleteAddress: false,
    experimental: true,
    supportsPrefix: true,
    supportsDomain: true,
    canAttach: true
  }

  async listDomains(): Promise<DomainInfo[]> {
    return DOMAINS.map((d) => ({ domain: d, isVip: false, kind: 'domain' as const }))
  }

  /**
   * tempmail.plus 邮箱按地址字符串直接收信，无需服务端注册：
   * 客户端随机/自定义生成 local part 即完成"创建"。
   */
  async createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const domain = opts.domain || 'mailto.plus'
    const local =
      (opts.prefix ?? '').trim().replace(/[^a-zA-Z0-9._-]/g, '') || randomLocalPart(8, 14)
    const email = `${local}@${domain}`
    // 探测一次收件箱确认地址可用
    await tpMails(ID, email)
    return { address: email, credential: { email } }
  }

  async listMails(
    credential: Record<string, unknown>,
    limit: number,
    _offset: number
  ): Promise<MailSummary[]> {
    const email = (credential as unknown as TpCredential).email
    if (!email) throw new ProviderError('凭证缺少 email', ID)
    const list = await tpMails(ID, email)
    return list.slice(0, limit).map((m) => ({
      remoteId: String(m.mail_id),
      from: m.from_mail,
      subject: m.subject || '(无主题)',
      preview: stripHtml(m.text ?? '').slice(0, 200),
      fullText: stripHtml(m.text ?? ''),
      receivedAt: Date.parse(m.time ?? '') || Date.now(),
      raw: JSON.stringify(m)
    }))
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    const email = (credential as unknown as TpCredential).email
    const m = await pJson<TpMailDetail>(
      ID,
      `${API}/mails/${remoteId}?email=${encodeURIComponent(email)}`,
      'GET'
    )
    const html = m.html ?? ''
    return {
      remoteId,
      subject: m.subject || '(无主题)',
      from: `${m.from_name ?? ''} <${m.from_mail}>`,
      to: m.to_mail ?? email,
      html: /<[^>]+>/.test(html) ? html : `<pre>${html}</pre>`,
      text: stripHtml(m.text ?? html),
      receivedAt: Date.parse(m.time ?? '') || Date.now()
    }
  }

  async deleteMail(credential: Record<string, unknown>, remoteId: string): Promise<void> {
    const email = (credential as unknown as TpCredential).email
    const res = await pFetch(ID, `${API}/mails/`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, first_id: 0, mail_ids: [Number(remoteId)] })
    })
    if (!res.ok) throw new ProviderError(`删除失败 HTTP ${res.status}`, ID)
  }

  /**
   * 发送邮件（逆向自站点 compose.js）：
   * POST /api/mails/ multipart/form-data
   *   email / epin(可选) / to / subject / content_type=text/html / text / file(可多个)
   * 附件单次总量上限 50MB。
   */
  async sendMail(
    credential: Record<string, unknown>,
    to: string,
    subject: string,
    content: string,
    isHtml: boolean,
    attachments?: Array<{ name: string; type: string; dataBase64: string }>
  ): Promise<void> {
    const email = (credential as unknown as TpCredential).email
    if (!email) throw new ProviderError('凭证缺少 email', ID)
    const fd = new FormData()
    fd.append('email', email)
    fd.append('to', to)
    fd.append('subject', subject)
    fd.append('content_type', isHtml ? 'text/html' : 'text/plain')
    fd.append('text', content)
    if (attachments?.length) {
      let total = 0
      for (const a of attachments) {
        const bin = Buffer.from(a.dataBase64, 'base64')
        total += bin.length
        if (total > 50 * 1024 * 1024) {
          throw new ProviderError('附件总大小超过 50MB 限制', ID)
        }
        fd.append(
          'file',
          new Blob([bin], { type: a.type || 'application/octet-stream' }),
          a.name
        )
      }
    }
    const res = await pFetch(ID, `${API}/mails/`, {
      method: 'POST',
      body: fd,
      timeoutMs: 120000
    })
    const text = await res.text()
    if (!res.ok) throw new ProviderError(`发送失败 HTTP ${res.status}`, ID)
    let j: { result?: boolean; err?: { msg?: string } } | null = null
    try {
      j = JSON.parse(text)
    } catch {
      /* 非 JSON 响应按成功处理（站点正常时返回 JSON） */
    }
    if (j && j.result === false) {
      throw new ProviderError(`发送失败：${j.err?.msg ?? '未知错误'}`, ID)
    }
  }
}
