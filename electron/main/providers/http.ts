import { net } from 'electron'
import { ensureProxy, providerSession } from './sessions'

/** 最小 Response 兼容结构 */
export interface MiniResponse {
  status: number
  ok: boolean
  text(): Promise<string>
  json(): Promise<TJson>
}
type TJson = any

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export interface PFetchInit {
  method?: string
  headers?: Record<string, string>
  /** 字符串按原样发送；FormData 按 multipart 发送（自动省略 Content-Type 以生成 boundary） */
  body?: string | FormData
  timeoutMs?: number
  /** 不附加浏览器伪装头（少数站点需要纯净头） */
  plainHeaders?: boolean
}

function browserHeaders(url: string, extra?: Record<string, string>): Record<string, string> {
  const u = new URL(url)
  const h: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'Sec-Ch-Ua': '"Chromium";v="131", "Not_A Brand";v="24"',
    'Sec-Ch-Ua-Mobile': '?0',
    'Sec-Ch-Ua-Platform': '"Windows"',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-origin',
    Referer: `${u.origin}/`,
    Origin: u.origin,
    ...extra
  }
  return h
}

/** 每个站点独立 partition（独立 Cookie 存储 + 独立代理配置） */
export { providerSession } from './sessions'

/**
 * 以指定站点会话发起 fetch：
 * - 优先使用 Electron session.fetch（走 Chromium 网络栈，TLS 指纹真实）
 * - 回退 net.request({ session })
 * - 自动带浏览器请求头以通过 Cloudflare 等防护
 */
export async function pFetch(providerId: string, url: string, init: PFetchInit = {}): Promise<MiniResponse> {
  const ses = providerSession(providerId)
  await ensureProxy(providerId)

  let headers =
    init.plainHeaders ? (init.headers ?? {}) : browserHeaders(url, init.headers)
  // multipart 请求必须让网络栈自己生成带 boundary 的 Content-Type
  if (init.body instanceof FormData) {
    headers = { ...headers }
    delete headers['Content-Type']
    delete headers['content-type']
  }

  const timeout = init.timeoutMs ?? 30000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeout)

  const sesFetch = (ses as unknown as {
    fetch?: (input: string, init?: unknown) => Promise<MiniResponse>
  }).fetch
  try {
    if (typeof sesFetch === 'function') {
      const res = await sesFetch.call(ses, url, {
        method: init.method ?? 'GET',
        headers,
        body: init.body,
        signal: controller.signal,
        credentials: 'include',
        redirect: 'follow'
      })
      clearTimeout(timer)
      return res
    }
    throw new Error('session.fetch unavailable, fallback')
  } catch (primaryErr) {
    // session.fetch 不可用时回退 net.request（自带超时控制）
    if (primaryErr instanceof Error && primaryErr.message === 'session.fetch unavailable, fallback') {
      clearTimeout(timer)
      return netRequestFetch(url, init, headers, ses)
    }
    clearTimeout(timer)
    throw primaryErr
  }
}

function netRequestFetch(
  url: string,
  init: PFetchInit,
  headers: Record<string, string>,
  ses: Electron.Session
): Promise<MiniResponse> {
  // net.request 无法直接发 FormData；multipart 请求仅在 session.fetch 可用时支持
  if (init.body instanceof FormData) {
    return Promise.reject(new Error('multipart body requires session.fetch'))
  }
  return new Promise((resolve, reject) => {
    const req = net.request({ url, method: init.method ?? 'GET', session: ses, redirect: 'follow' })
    let settled = false
    const finish = (fn: () => void) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    // ClientRequest 不支持 AbortSignal，手动超时中断
    const timer = setTimeout(() => {
      try {
        req.abort()
      } catch {
        /* ignore */
      }
      finish(() => reject(new Error(`timeout after ${init.timeoutMs ?? 30000}ms`)))
    }, init.timeoutMs ?? 30000)
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'content-type' && !init.body) continue
      req.setHeader(k, v)
    }
    if (typeof init.body === 'string') {
      req.write(init.body)
    }
    req.on('response', (response) => {
      const chunks: Buffer[] = []
      response.on('data', (c: Buffer) => chunks.push(c))
      response.on('end', () => {
        const buf = Buffer.concat(chunks)
        finish(() =>
          resolve({
            status: response.statusCode,
            ok: response.statusCode >= 200 && response.statusCode < 300,
            text: async () => buf.toString('utf-8'),
            json: async () => JSON.parse(buf.toString('utf-8'))
          })
        )
      })
      response.on('error', (e: Error) => {
        finish(() => reject(e))
      })
    })
    req.on('error', (e: Error) => {
      finish(() => reject(e))
    })
    req.end()
  })
}

/** JSON POST 快捷方法 */
export async function pJson<T>(
  providerId: string,
  url: string,
  method: string,
  body?: unknown,
  init: PFetchInit = {}
): Promise<T> {
  const res = await pFetch(providerId, url, {
    ...init,
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`)
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`非 JSON 响应: ${text.slice(0, 300)}`)
  }
}

export function randomLocalPart(min = 8, max = 12): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const len = min + Math.floor(Math.random() * (max - min + 1))
  let s = ''
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)]
  return s
}
