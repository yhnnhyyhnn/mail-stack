/** 把网络/站点错误转译为本地化的用户可读文案；无法识别时返回原文 */
export type TFn = (key: string) => string

export function friendlyError(raw: string | null | undefined, t: TFn): string {
  if (!raw) return ''
  const msg = String(raw)
  if (/ERR_INTERNET_DISCONNECTED/i.test(msg)) return t('error.offline')
  if (/ERR_CONNECTION_TIMED_OUT|ETIMEDOUT|\btimed? ?out\b/i.test(msg)) return t('error.timeout')
  if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/i.test(msg)) return t('error.connRefused')
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|ERR_ADDRESS_UNREACHABLE|getaddrinfo/i.test(msg))
    return t('error.dns')
  if (/HTTP 429|rate ?limit|too many requests/i.test(msg)) return t('error.rateLimit')
  if (/no balance/i.test(msg)) return t('error.noBalance')
  if (/HTTP 5\d\d/i.test(msg)) return t('error.serverError')
  return msg
}
