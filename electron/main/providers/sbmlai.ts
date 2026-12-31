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

const BASE = 'https://sbmlai.de5.net'
const ID = 'sbmlai'

interface SettingsResp {
  domains: string[]
  defaultDomains: string[]
  enableSendMail: boolean
  minAddressLen: number
  maxAddressLen: number
}

interface MailItem {
  id: number
  source: string
  subject: string
  message: string
  raw?: string
  created_at: number
}

let cachedSettings: SettingsResp | null = null

async function getSettings(): Promise<SettingsResp> {
  if (cachedSettings) return cachedSettings
  cachedSettings = await pJson<SettingsResp>(ID, `${BASE}/open_api/settings`, 'GET')
  return cachedSettings
}

function authHeaders(credential: Record<string, unknown>): Record<string, string> {
  const jwt = credential.jwt as string
  if (!jwt) throw new ProviderError('缺少 JWT 凭证', ID)
  return { Authorization: `Bearer ${jwt}` }
}

/** 从 MIME 原文中提取 text/html 部分（按 Content-Transfer-Encoding 正确解码） */
export function extractHtmlFromMime(raw: string): string {
  // 找到 text/html 部件：头 + 空行 + 正文，直到下一个边界
  const re =
    /Content-Type:\s*text\/html[^\r\n]*(?:\r?\n(?![\r\n])[^\r\n]*)*\r?\n\r?\n([\s\S]*?)(?=\r?\n--|\r?\n\.\r?\n|$)/gi
  let m: RegExpExecArray | null
  let last: RegExpExecArray | null = null
  while ((m = re.exec(raw)) !== null) last = m
  if (!last) return ''
  const headers = last[0]
  let body = last[1]
  const cte = /Content-Transfer-Encoding:\s*([\w-]+)/i.exec(headers)?.[1]?.toLowerCase()
  if (cte === 'base64') {
    body = Buffer.from(body.replace(/\s+/g, ''), 'base64').toString('latin1')
  } else if (cte === 'quoted-printable') {
    // 仅在确认为 QP 编码时解码，避免损坏含 =XX 的普通文本
    body = body
      .replace(/=\r?\n/g, '')
      .replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
  }
  const charset = /charset=["']?([\w-]+)/i.exec(headers)?.[1]
  if (charset && !/^utf-?8$/i.test(charset)) {
    try {
      body = new TextDecoder(charset).decode(Buffer.from(body, 'binary'))
    } catch {
      /* 保留原样 */
    }
  }
  return body
}

export class SbmlaiProvider implements MailProvider {
  meta = {
    id: 'sbmlai' as const,
    name: 'Cloudflare 临时邮件 (sbmlai.de5.net)',
    site: 'https://sbmlai.de5.net',
    notes: [
      '开源项目 cloudflare_temp_email 实例，标准 API',
      '国内可直连，无需代理',
      '无人机验证，支持自定义前缀',
      '支持删除邮件/邮箱；发送邮件需要站点发件余额（管理员控制，新地址可能无余额）',
        '不支持附件：站点未开启附件存储（S3）',
      '邮箱长期有效（除非主动删除）'
    ],
    needProxy: false,
    canSend: true,
    canDeleteMail: true,
    canDeleteAddress: true,
    experimental: false,
    supportsPrefix: true,
    supportsDomain: true,
    canAttach: false
  }

  async listDomains(): Promise<DomainInfo[]> {
    const s = await getSettings()
    return (s.domains ?? []).map((d) => ({ domain: d, isVip: false, kind: 'domain' as const }))
  }

  async createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const s = await getSettings()
    const name = (opts.prefix ?? '').trim() || randomLocalPart(6, 12)
    if (name.length < s.minAddressLen || name.length > s.maxAddressLen) {
      throw new ProviderError(
        `前缀长度需在 ${s.minAddressLen}-${s.maxAddressLen} 之间`,
        ID
      )
    }
    const res = await pJson<{ jwt: string; address: string; address_id: number }>(
      ID,
      `${BASE}/api/new_address`,
      'POST',
      { enablePrefix: false, name, domain: opts.domain }
    )
    if (!res.jwt || !res.address) throw new ProviderError('创建邮箱失败：响应缺少 jwt/address', ID)
    return { address: res.address, credential: { jwt: res.jwt, addressId: res.address_id } }
  }

  async listMails(
    credential: Record<string, unknown>,
    limit: number,
    offset: number
  ): Promise<MailSummary[]> {
    const res = await pJson<{ results: MailItem[]; count: number }>(
      ID,
      `${BASE}/api/mails?limit=${limit}&offset=${offset}`,
      'GET',
      undefined,
      { headers: authHeaders(credential) }
    )
    return (res.results ?? []).map((m) => ({
      remoteId: String(m.id),
      from: m.source ?? '',
      subject: m.subject ?? '(无主题)',
      preview: stripHtml(m.message ?? '').slice(0, 200),
      fullText: stripHtml(m.message ?? ''),
      receivedAt: (m.created_at ?? 0) * 1000,
      raw: JSON.stringify(m)
    }))
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    const m = await pJson<MailItem>(
      ID,
      `${BASE}/api/mail/${remoteId}`,
      'GET',
      undefined,
      { headers: authHeaders(credential) }
    )
    const html = extractHtmlFromMime(m.raw ?? '') || stripHtml(m.message ?? '')
    return {
      remoteId,
      subject: m.subject ?? '(无主题)',
      from: m.source ?? '',
      to: '',
      html,
      text: stripHtml(m.message ?? ''),
      receivedAt: (m.created_at ?? 0) * 1000
    }
  }

  async deleteMail(credential: Record<string, unknown>, remoteId: string): Promise<void> {
    const res = await pFetch(ID, `${BASE}/api/mails/${remoteId}`, {
      method: 'DELETE',
      headers: authHeaders(credential)
    })
    if (!res.ok) throw new ProviderError(`删除失败 HTTP ${res.status}`, ID)
  }

  async deleteAddress(credential: Record<string, unknown>): Promise<void> {
    const res = await pJson<unknown>(ID, `${BASE}/api/delete_address`, 'POST', {}, {
      headers: authHeaders(credential)
    })
    void res
  }

  async sendMail(
    credential: Record<string, unknown>,
    to: string,
    subject: string,
    content: string,
    isHtml: boolean,
    _attachments?: Array<{ name: string; type: string; dataBase64: string }>
  ): Promise<void> {
    const body = {
      from_name: '',
      to_name: '',
      to_mail: to,
      subject,
      is_html: isHtml,
      content
    }
    try {
      await pJson<unknown>(ID, `${BASE}/api/send_mail`, 'POST', body, {
        headers: authHeaders(credential)
      })
    } catch (e) {
      // 无发件权限时先申请再重试一次
      const msg = e instanceof Error ? e.message : ''
      if (/40[13]|permission|access|forbidden/i.test(msg)) {
        await pJson<unknown>(ID, `${BASE}/api/request_send_mail_access`, 'POST', {}, {
          headers: authHeaders(credential)
        })
        await pJson<unknown>(ID, `${BASE}/api/send_mail`, 'POST', body, {
          headers: authHeaders(credential)
        })
        return
      }
      throw e
    }
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}
