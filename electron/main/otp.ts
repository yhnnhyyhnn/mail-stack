/**
 * 从邮件内容提取验证码与激活链接。
 * 输入为纯文本（调用前先 stripHtml）。
 */

const CODE_CONTEXT_RE =
  /(?:验证码|校验码|识别码|动态码|码\s*为|code\s*(?:is|:)|verification\s*code|verify\s*code|one[-\s]?time(?:\s*(?:code|password|pin))?|otp|security\s*code|pin\s*code|passcode)[^0-9A-Za-z]{0,24}([0-9A-Z]{4,8}|[0-9a-z]{4,8})/i

const STANDALONE_CODE_RE = /(?:^|[^\d.])(\d{4,8})(?:[^\d.]|$)/

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi

const LINK_KEYWORDS = /(verify|confirm|activat|auth|login|signin|sign-in|reset|validate|token|magic)/i

/** 提取验证码：优先带上下文关键词且含数字的候选，其次孤立数字串 */
export function extractOtpCode(text: string): string | null {
  if (!text) return null
  const ctx = CODE_CONTEXT_RE.exec(text)
  // 纯字母候选（如 "code sent" 会匹配出 SENT）不算验证码，退回孤立数字逻辑
  if (ctx && /\d/.test(ctx[1])) return ctx[1].toUpperCase()
  const all = [...text.matchAll(new RegExp(STANDALONE_CODE_RE.source, 'g'))]
  if (!all.length) return null
  // 排除像年份/长数字片段的干扰
  const candidates = all
    .map((m) => m[1])
    .filter((c) => !/^(19|20)\d{2}$/.test(c) || c.length > 4)
  if (!candidates.length) return null
  return candidates[0]
}

/** 提取激活/验证链接：优先含关键词的 URL，其次第一个 URL */
export function extractOtpLink(text: string): string | null {
  if (!text) return null
  const urls = text.match(URL_RE)
  if (!urls || !urls.length) return null
  const cleaned = urls.map((u) => u.replace(/[.,;:]+$/, ''))
  const hit = cleaned.find((u) => LINK_KEYWORDS.test(u))
  return hit ?? cleaned[0]
}

export function extractOtp(text: string): { code: string | null; link: string | null } {
  return { code: extractOtpCode(text), link: extractOtpLink(text) }
}
