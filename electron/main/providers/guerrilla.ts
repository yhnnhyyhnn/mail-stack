import type {
  CreateOptions,
  CreatedAccount,
  DomainInfo,
  MailDetail,
  MailSummary
} from '@shared/types'
import type { MailProvider } from './types'
import { ProviderError } from './types'
import { pJson, randomLocalPart } from './http'
import { stripHtml } from './sbmlai'

const BASE = 'https://api.guerrillamail.com/ajax.php'
const ID = 'guerrilla'

const DOMAINS = [
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.net',
  'guerrillamail.org',
  'pokemail.net',
  'spam4.me'
]

/** 这些域名互为别名，同一用户名共享同一收件箱，默认使用主域名 */
const DEFAULT_DOMAIN = 'guerrillamailblock.com'

interface GmBase {
  email_addr: string
  sid_token: string
}

interface GmListResp {
  list: Array<{
    mail_id: string
    mail_from: string
    mail_subject: string
    mail_excerpt: string
    mail_timestamp: string
    att?: string
  }>
  count: string
  ts: number
}

interface GmEmailResp {
  mail_id: string
  mail_from: string
  mail_subject: string
  mail_body: string
  mail_timestamp: string
}

interface GmCredential {
  emailUser: string
  domain: string
  sidToken: string
  email: string
}

function cred(credential: Record<string, unknown>): GmCredential {
  const c = credential as unknown as GmCredential
  if (!c.emailUser || !c.sidToken) throw new ProviderError('凭证缺少 emailUser/sidToken', ID)
  return c
}

async function gm<T>(params: Record<string, string>): Promise<T> {
  const qs = new URLSearchParams({ lang: 'en', ...params }).toString()
  return pJson<T>(ID, `${BASE}?${qs}`, 'GET', undefined, { timeoutMs: 25000 })
}

/** 会话过期时重建：新 sid_token + set_email_user 找回同一邮箱 */
async function ensureSession(c: GmCredential): Promise<GmCredential> {
  const base = await gm<GmBase>({ f: 'get_email_address', lang: 'en', sid_token: c.sidToken })
  // 验证会话邮箱是否还是目标邮箱
  if (base.email_addr?.toLowerCase() === c.email.toLowerCase() && base.sid_token) {
    c.sidToken = base.sid_token
    return c
  }
  return rebind(c)
}

async function rebind(c: GmCredential): Promise<GmCredential> {
  const fresh = await gm<GmBase>({ f: 'get_email_address' })
  const u = await gm<{ email_addr: string; sid_token: string }>({
    f: 'set_email_user',
    email_user: c.emailUser,
    lang: 'en',
    sid_token: fresh.sid_token
  })
  c.sidToken = u.sid_token ?? fresh.sid_token
  c.email = u.email_addr ?? c.email
  return c
}

export class GuerrillaProvider implements MailProvider {
  meta = {
    id: 'guerrilla' as const,
    name: 'Guerrilla Mail',
    site: 'https://www.guerrillamail.com',
    notes: [
      '老牌临时邮箱，官方 ajax API',
      'sid_token 会话式凭证，约 1 小时不活跃过期，客户端自动重建会话找回邮箱',
      '邮件保留约 1 小时，适合即时验证码场景',
      '国际站点，国内访问可能不稳定（可配置代理）',
      '不支持发送邮件'
    ],
    needProxy: false,
    canSend: false,
    canDeleteMail: true,
    canDeleteAddress: false,
    experimental: false,
    supportsPrefix: true,
    // 这些域名互为别名（同一收件箱），API 不支持切换，域名由站点固定
    supportsDomain: false,
    canAttach: false
  }

  async listDomains(): Promise<DomainInfo[]> {
    return DOMAINS.map((d) => ({ domain: d, isVip: false, kind: 'domain' as const }))
  }

  async createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const emailUser =
      (opts.prefix ?? '').trim().replace(/[^a-zA-Z0-9._-]/g, '') || randomLocalPart(8, 14)
    const fresh = await gm<GmBase>({ f: 'get_email_address' })
    const u = await gm<{ email_addr: string; sid_token: string }>({
      f: 'set_email_user',
      email_user: emailUser,
      lang: 'en',
      sid_token: fresh.sid_token
    })
    const address = u.email_addr
    if (!address) throw new ProviderError('创建失败：未返回邮箱地址', ID)
    return {
      address,
      credential: {
        emailUser,
        domain: address.split('@')[1] ?? DEFAULT_DOMAIN,
        sidToken: u.sid_token ?? fresh.sid_token,
        email: address
      }
    }
  }

  async listMails(
    credential: Record<string, unknown>,
    limit: number,
    _offset: number
  ): Promise<MailSummary[]> {
    const c = await ensureSession(cred(credential))
    const r = await gm<GmListResp>({ f: 'get_email_list', offset: '0', sid_token: c.sidToken })
    return (r.list ?? []).slice(0, limit).map((m) => ({
      remoteId: String(m.mail_id),
      from: m.mail_from,
      subject: m.mail_subject || '(无主题)',
      preview: stripHtml(m.mail_excerpt ?? '').slice(0, 200),
      // 列表只有摘要，全文由 checkAccount 对新邮件取详情补齐
      fullText: stripHtml(m.mail_excerpt ?? ''),
      receivedAt: Number(m.mail_timestamp) * 1000 || Date.now(),
      raw: JSON.stringify(m)
    }))
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    const c = await ensureSession(cred(credential))
    const m = await gm<GmEmailResp>({ f: 'fetch_email', email_id: remoteId, sid_token: c.sidToken })
    const html = m.mail_body ?? ''
    return {
      remoteId,
      subject: m.mail_subject || '(无主题)',
      from: m.mail_from,
      to: c.email,
      html: /<[^>]+>/.test(html) ? html : `<pre>${html}</pre>`,
      text: stripHtml(html),
      receivedAt: Number(m.mail_timestamp) * 1000 || Date.now()
    }
  }

  async deleteMail(credential: Record<string, unknown>, remoteId: string): Promise<void> {
    const c = await ensureSession(cred(credential))
    await gm<{ deleted_ids?: string[] }>({
      f: 'del_email',
      'email_ids[]': String(remoteId),
      sid_token: c.sidToken
    })
  }
}
