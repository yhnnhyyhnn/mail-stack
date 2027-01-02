import type {
  CreateOptions,
  CreatedAccount,
  DomainInfo,
  MailDetail,
  MailSummary
} from '@shared/types'
import type { MailProvider } from './types'
import { ProviderError } from './types'
import { pFetch, pJson, providerSession } from './http'
import { stripHtml } from './sbmlai'

const BASE = 'https://www.linshiyouxiang.net'
const ID = 'linshiyouxiang'

const PROXY_HINT = '（该站点在部分网络需代理：请开启代理软件或在设置中为该站点配置代理地址）'
const RATE_LIMIT_MSG = '站点限流（429）：请求过于频繁，请稍后再试（可稍后重试或切换代理节点）'

/** 站点限流（HTTP 429 / need_captcha）识别，并转为可读错误 */
function isRateLimited(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e)
  return /429|need_captcha|Too many requests/.test(msg)
}

/** 包装网络层错误，附代理提示 */
function withHint(e: unknown): ProviderError {
  if (isRateLimited(e)) return new ProviderError(RATE_LIMIT_MSG, ID)
  const msg = e instanceof Error ? e.message : String(e)
  if (/ERR_CONNECTION|ERR_TIMED_OUT|ERR_NAME|timed? ?out|ETIMEDOUT|ECONNREFUSED/i.test(msg)) {
    return new ProviderError(`${msg} ${PROXY_HINT}`, ID)
  }
  return new ProviderError(msg, ID)
}

interface DomainGroup {
  type: 'normal' | 'vip'
  items: Array<{ domain: string; type: string; is_vip: boolean }>
}

/** 页面注入格式: window.tempMailGlobal='a@b.com'; window.mailCodeGlobal='hex...'; */
const RE_TEMP_MAIL = /window\.tempMailGlobal\s*=\s*['"]([^'"]+)['"]/
const RE_MAIL_CODE = /window\.mailCodeGlobal\s*=\s*['"]([a-f0-9]{32,})['"]/

interface LinshiCredential {
  email: string
  mailCode: string
}

/** 站点按 cookie 会话分配邮箱：串行化创建，避免并发请求分到同一邮箱 */
let createChain: Promise<unknown> = Promise.resolve()

function cred(credential: Record<string, unknown>): LinshiCredential {
  const email = credential.email as string
  const mailCode = credential.mailCode as string
  if (!email || !mailCode) throw new ProviderError('凭证缺少 email/mailCode', ID)
  return { email, mailCode }
}

/** linshi 邮件字段命名不确定（逆向站点），做宽松映射 */
function mapMail(e: Record<string, unknown>): MailSummary {
  const from = (e.from ?? e.sender ?? e.from_addr ?? e.mail_from ?? '') as string
  const subject = ((e.subject ?? e.title ?? e.mail_subject ?? '') as string) || '(无主题)'
  const body = (e.content ?? e.body ?? e.text ?? e.message ?? e.html ?? e.intro ?? '') as string
  const timeRaw = (e.time ?? e.created_at ?? e.date ?? e.timestamp ?? 0) as number | string
  let receivedAt = Date.now()
  if (typeof timeRaw === 'number' && timeRaw > 0) {
    receivedAt = timeRaw > 1e12 ? timeRaw : timeRaw * 1000
  } else if (typeof timeRaw === 'string' && timeRaw) {
    const t = Date.parse(timeRaw)
    if (!Number.isNaN(t)) receivedAt = t
  }
  const id = String(e.id ?? e.mail_id ?? e.uid ?? `${from}-${subject}-${receivedAt}`)
  return {
    remoteId: id,
    from: String(from),
    subject: String(subject),
    preview: stripHtml(String(body)).slice(0, 200),
    fullText: stripHtml(String(body)),
    receivedAt,
    raw: JSON.stringify(e)
  }
}

export class LinshiyouxiangProvider implements MailProvider {
  meta = {
    id: 'linshiyouxiang' as const,
    name: '临时邮箱 (linshiyouxiang.net)',
    site: 'https://www.linshiyouxiang.net',
    notes: [
      '打开网页即自动分配邮箱，本客户端逆向其网页接口',
      '⚠️ 部分网络环境需要配置代理才能访问（如 FlClash http://127.0.0.1:7890）',
      '免费域名 8 个 + VIP 域名 7 个（VIP 域名需该站会员）',
      '支持 Gmail 别名邮箱（a.b.c@gmail.com 形式）',
      '官方仅保留 24 小时网页记忆，客户端保存 (邮箱, mailCode) 凭证可长期收信',
      '站点带 Cloudflare 防护，客户端使用真实浏览器网络栈请求'
    ],
    needProxy: true,
    canSend: false,
    canDeleteMail: false,
    canDeleteAddress: false,
    experimental: false,
    supportsPrefix: false,
    supportsDomain: true,
    canAttach: false
  }

  async listDomains(): Promise<DomainInfo[]> {
    try {
      const groups = await pJson<DomainGroup[]>(ID, `${BASE}/get-domains`, 'GET')
      const out: DomainInfo[] = []
      for (const g of groups ?? []) {
        for (const it of g.items ?? []) {
          out.push({
            domain: it.domain,
            isVip: !!it.is_vip || g.type === 'vip',
            kind:
              it.type === 'gmail_alias' ? 'gmail_alias' : it.type === 'gmail_full_random' ? 'gmail_full_random' : 'domain'
          })
        }
      }
      return out
    } catch (e) {
      throw withHint(e)
    }
  }

  /**
   * 创建方式：GET 首页（服务端在 HTML 注入新邮箱与 mailCode）。
   * 若指定域名与默认不同，再 POST /change-domain 换域；
   * 换域响应必须包含新邮箱与新 code，否则报错（绝不静默返回旧域名邮箱）。
   * 站点不支持自定义前缀（随机分配）。
   */
  createAddress(opts: CreateOptions): Promise<CreatedAccount> {
    const run = () => this.doCreateAddress(opts)
    const p = createChain.then(run, run)
    createChain = p.catch(() => {})
    return p
  }

  private async doCreateAddress(opts: CreateOptions): Promise<CreatedAccount> {
    // 独立干净会话获取新邮箱：清掉本 provider partition 的 cookie
    const ses = providerSession(ID)
    await ses.clearStorageData({ storages: ['cookies'] })

    const res = await pFetch(ID, `${BASE}/`, { timeoutMs: 40000 }).catch((e: unknown) => {
      throw withHint(e)
    })
    const html = await res.text()
    if (res.status === 429 || /need_captcha/.test(html)) {
      throw new ProviderError(RATE_LIMIT_MSG, ID)
    }
    const m1 = RE_TEMP_MAIL.exec(html)
    const m2 = RE_MAIL_CODE.exec(html)
    if (!m1 || !m2) {
      throw new ProviderError(
        '无法从页面解析邮箱凭证（可能被 Cloudflare 拦截，请配置代理后重试）',
        ID
      )
    }
    let email = m1[1]
    let mailCode = m2[1]

    const curDomain = email.split('@')[1]
    const target = opts.domain
    if (target && target !== curDomain && !target.startsWith('gmail')) {
      const r = await pJson<{ email?: string; temp_mail?: string; mail_code?: string; code?: string; success?: boolean }>(
        ID,
        `${BASE}/change-domain`,
        'POST',
        { domain: target },
        { timeoutMs: 40000 }
      ).catch((e: unknown) => {
        throw withHint(e)
      })
      const newEmail = r.email ?? r.temp_mail
      const newCode = r.mail_code ?? r.code
      if (newEmail && newCode) {
        email = newEmail
        mailCode = newCode
      } else if (newEmail) {
        // 站点换域成功时只返回新邮箱、不返回新 mailCode（旧 mailCode 对新邮箱无效），
        // 需重新打开首页，从服务端注入的 HTML 里取与新邮箱配套的 mailCode
        const retry = await pFetch(ID, `${BASE}/`, { timeoutMs: 40000 }).catch((e: unknown) => {
          throw withHint(e)
        })
        const html2 = await retry.text()
        if (retry.status === 429 || /need_captcha/.test(html2)) {
          throw new ProviderError(RATE_LIMIT_MSG, ID)
        }
        const m3 = RE_TEMP_MAIL.exec(html2)
        const m4 = RE_MAIL_CODE.exec(html2)
        if (!m3 || !m4) {
          throw new ProviderError('切换域名后无法从页面获取新邮箱凭证（可能被 Cloudflare 拦截）', ID)
        }
        email = m3[1]
        mailCode = m4[1]
        if (!email.endsWith(`@${target}`)) {
          throw new ProviderError(`切换域名失败：期望 @${target}，实际返回 ${email}`, ID)
        }
      } else {
        // 响应结构未知/换域失败时必须报错，不能静默返回旧域名的邮箱
        throw new ProviderError(
          `切换域名失败：响应中缺少新邮箱凭证（${JSON.stringify(r).slice(0, 120)}）`,
          ID
        )
      }
    }

    return { address: email, credential: { email, mailCode } }
  }

  async listMails(
    credential: Record<string, unknown>,
    _limit: number,
    _offset: number
  ): Promise<MailSummary[]> {
    const c = cred(credential)
    const r = await pJson<{ emails: Record<string, unknown>[] | null; success: boolean }>(
      ID,
      `${BASE}/get-messages`,
      'POST',
      { email: c.email, code: c.mailCode },
      { timeoutMs: 40000 }
    ).catch((e: unknown) => {
      throw withHint(e)
    })
    if (r.success === false) {
      throw new ProviderError('get-messages 返回失败（凭证可能已失效）', ID)
    }
    return (r.emails ?? []).map(mapMail)
  }

  async getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail> {
    // get-messages 返回全量列表，详情直接从插入时保存的 raw 解析
    const c = cred(credential)
    void c
    const r = await pJson<{ emails: Record<string, unknown>[] | null }>(
      ID,
      `${BASE}/get-messages`,
      'POST',
      { email: c.email, code: c.mailCode },
      { timeoutMs: 40000 }
    ).catch((e: unknown) => {
      throw withHint(e)
    })
    const e = (r.emails ?? []).find((x) => String(x.id ?? x.mail_id ?? '') === remoteId)
    const body = ((e?.content ?? e?.body ?? e?.text ?? e?.message ?? e?.html ?? '') as string) || ''
    const html = /<[^>]+>/.test(body) ? body : `<pre>${escapeHtml(body)}</pre>`
    return {
      remoteId,
      subject: ((e?.subject ?? e?.title ?? '') as string) || '(无主题)',
      from: ((e?.from ?? e?.sender ?? '') as string) || '',
      to: (e?.to ?? '') as string,
      html,
      text: stripHtml(body),
      receivedAt: e ? mapMail(e).receivedAt : Date.now()
    }
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
