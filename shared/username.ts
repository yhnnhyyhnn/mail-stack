// 批量创建邮箱的用户名（local-part）生成策略。
// 采用「策略模式 + 注册表」：每种生成方式是一个 UsernameStrategy 实现，
// 由 registry 统一按 mode 查找，调用方（主进程 IPC / 渲染进程预览）只依赖接口，
// 新增生成方式只需实现接口并在 registry 注册，无需改动调用方。
//
// 本文件同时被主进程与渲染进程引用，不能引入 Node 专属 API。
import type { UsernameMode, UsernameSpec } from './types'

/** 生成上下文：序号、批量总数、生成时刻 */
export interface GenerationContext {
  /** 当前序号，从 1 开始 */
  index: number
  /** 本批总数量 */
  total: number
  /** 生成时刻（用于 {date} / {time}，测试可注入固定时间） */
  now: Date
}

export type RandomSource = () => number

export interface UsernameStrategy {
  readonly mode: UsernameMode
  /** 校验参数（与单条生成无关的部分）；合法返回 null */
  validate(spec: UsernameSpec, ctx: Pick<GenerationContext, 'total'>): UsernameValidationError | null
  /**
   * 生成用户名。
   * 返回 null 表示「不指定前缀」，交由站点按自身规则随机生成。
   */
  generate(spec: UsernameSpec, ctx: GenerationContext, rng: RandomSource): string | null
}

export type UsernameErrorCode =
  | 'emptyPrefix'
  | 'invalidChar'
  | 'emptyTemplate'
  | 'invalidTemplate'
  | 'unknownVariable'
  | 'invalidVariableArg'
  | 'needsDynamicVariable'
  | 'tooLong'

export interface UsernameValidationError {
  code: UsernameErrorCode
  /** 附加信息：非法字符、未知变量名等 */
  detail?: string
}

export const USERNAME_MAX_LEN = 64

/** 邮箱 local-part 允许的字符（输入不区分大小写，生成时统一转小写） */
const LOCAL_CHARS_RE = /^[a-z0-9._-]+$/i
const ALPHA = 'abcdefghijklmnopqrstuvwxyz'
const DIGITS = '0123456789'
const ALNUM = ALPHA + DIGITS
const HEX = '0123456789abcdef'

interface VariableDef {
  /** n=序号；random=随机串；date/time=时间 */
  kind: 'index' | 'random' | 'date' | 'time'
  /** 随机类变量默认长度 */
  defaultLen?: number
  /** 是否属于「每个账号都不同」的动态变量 */
  dynamic: boolean
  /** 随机字符集 */
  charset?: string
}

/** 模板变量表：新增变量只需在此登记 */
const VARIABLES: Record<string, VariableDef> = {
  n: { kind: 'index', dynamic: true },
  rand: { kind: 'random', defaultLen: 6, dynamic: true, charset: ALNUM },
  alpha: { kind: 'random', defaultLen: 4, dynamic: true, charset: ALPHA },
  num: { kind: 'random', defaultLen: 4, dynamic: true, charset: DIGITS },
  hex: { kind: 'random', defaultLen: 6, dynamic: true, charset: HEX },
  date: { kind: 'date', dynamic: false },
  time: { kind: 'time', dynamic: false }
}

export const USERNAME_TEMPLATE_VARS: Array<{ token: string; desc: string }> = [
  { token: '{n}', desc: '序号（1 起），{n:3} 补零为 001' },
  { token: '{rand}', desc: '随机小写字母+数字，默认 6 位，{rand:8} 指定长度' },
  { token: '{alpha}', desc: '随机小写字母，默认 4 位，{alpha:6} 指定长度' },
  { token: '{num}', desc: '随机数字，默认 4 位，{num:5} 指定长度' },
  { token: '{hex}', desc: '随机十六进制，默认 6 位，{hex:8} 指定长度' },
  { token: '{date}', desc: '日期 yyyyMMdd' },
  { token: '{time}', desc: '时间 HHmmss' }
]

const TOKEN_RE = /\{([^{}]*)\}/g

function pick(chars: string, len: number, rng: RandomSource): string {
  let s = ''
  for (let i = 0; i < len; i++) s += chars[Math.floor(rng() * chars.length) % chars.length]
  return s
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatDate(now: Date): string {
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`
}

function formatTime(now: Date): string {
  return `${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`
}

function formatIndex(n: number, width: number): string {
  const s = String(n)
  return width > s.length ? s.padStart(width, '0') : s
}

/** 解析 {name} 或 {name:arg}；返回规范化后的参数或错误 */
function parseToken(
  body: string
): { name: string; def: VariableDef; arg?: number } | { error: UsernameValidationError } {
  const parts = body.split(':')
  if (parts.length > 2) {
    return { error: { code: 'invalidTemplate', detail: `{${body}}` } }
  }
  const name = parts[0].trim().toLowerCase()
  const def = VARIABLES[name]
  if (!def) return { error: { code: 'unknownVariable', detail: `{${body}}` } }
  if (parts.length === 1 || parts[1] === '') return { name, def }
  const rawArg = parts[1].trim()
  if (!/^\d+$/.test(rawArg)) {
    return { error: { code: 'invalidVariableArg', detail: `{${body}}` } }
  }
  const arg = Number(rawArg)
  const max = def.kind === 'index' ? 8 : 32
  if (arg < 1 || arg > max) {
    return { error: { code: 'invalidVariableArg', detail: `{${body}}` } }
  }
  if (def.kind === 'date' || def.kind === 'time') {
    return { error: { code: 'invalidVariableArg', detail: `{${body}}` } }
  }
  return { name, def, arg }
}

function checkLiteral(text: string): UsernameValidationError | null {
  if (!text) return null
  for (const ch of text) {
    if (!LOCAL_CHARS_RE.test(ch)) {
      return { code: 'invalidChar', detail: ch }
    }
  }
  return null
}

/** 随机模式：交给站点原生随机规则（不指定前缀，保持各站点自己的长度/字符集） */
class RandomStrategy implements UsernameStrategy {
  readonly mode = 'random' as const

  validate(): UsernameValidationError | null {
    return null
  }

  generate(): string | null {
    return null
  }
}

/** 固定前缀策略：单个时用裸前缀，批量时自动追加 1 起的序号（myapp1、myapp2…） */
class SequenceStrategy implements UsernameStrategy {
  readonly mode = 'sequence' as const

  validate(spec: UsernameSpec, ctx: Pick<GenerationContext, 'total'>): UsernameValidationError | null {
    const prefix = (spec.prefix ?? '').trim()
    if (!prefix) return { code: 'emptyPrefix' }
    const charErr = checkLiteral(prefix)
    if (charErr) return charErr
    const suffixLen = ctx.total > 1 ? String(ctx.total).length : 0
    if (prefix.length + suffixLen > USERNAME_MAX_LEN) return { code: 'tooLong' }
    return null
  }

  generate(spec: UsernameSpec, ctx: GenerationContext): string {
    const prefix = (spec.prefix ?? '').trim().toLowerCase()
    return ctx.total > 1 ? `${prefix}${ctx.index}` : prefix
  }
}

/** 模板策略：字面量 + 变量占位符，如 shop_{rand:4}_{n:3} */
class TemplateStrategy implements UsernameStrategy {
  readonly mode = 'template' as const

  validate(spec: UsernameSpec, ctx: Pick<GenerationContext, 'total'>): UsernameValidationError | null {
    const raw = (spec.template ?? '').trim()
    if (!raw) return { code: 'emptyTemplate' }
    let hasDynamic = false
    let minLen = 0
    let cursor = 0
    TOKEN_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TOKEN_RE.exec(raw)) !== null) {
      const literal = raw.slice(cursor, m.index)
      const litErr = checkLiteral(literal)
      if (litErr) return litErr
      minLen += literal.length
      cursor = TOKEN_RE.lastIndex
      const parsed = parseToken(m[1])
      if ('error' in parsed) return parsed.error
      const { def, arg } = parsed
      if (def.dynamic) hasDynamic = true
      if (def.kind === 'index') minLen += arg && arg > 1 ? arg : 1
      else if (def.kind === 'random') minLen += arg ?? def.defaultLen ?? 4
      else if (def.kind === 'date') minLen += 8
      else minLen += 6
    }
    const tail = raw.slice(cursor)
    if (tail.includes('{') || tail.includes('}')) {
      return { code: 'invalidTemplate', detail: tail }
    }
    const tailErr = checkLiteral(tail)
    if (tailErr) return tailErr
    minLen += tail.length
    if (minLen > USERNAME_MAX_LEN) return { code: 'tooLong' }
    if (ctx.total > 1 && !hasDynamic) return { code: 'needsDynamicVariable' }
    return null
  }

  generate(spec: UsernameSpec, ctx: GenerationContext, rng: RandomSource): string {
    const raw = (spec.template ?? '').trim()
    let out = ''
    let cursor = 0
    TOKEN_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = TOKEN_RE.exec(raw)) !== null) {
      out += raw.slice(cursor, m.index)
      cursor = TOKEN_RE.lastIndex
      const parsed = parseToken(m[1])
      if ('error' in parsed) throw new Error(describeUsernameError(parsed.error))
      const { def, arg } = parsed
      if (def.kind === 'index') out += formatIndex(ctx.index, arg ?? 0)
      else if (def.kind === 'random') out += pick(def.charset!, arg ?? def.defaultLen ?? 4, rng)
      else if (def.kind === 'date') out += formatDate(ctx.now)
      else out += formatTime(ctx.now)
    }
    out += raw.slice(cursor)
    if (out.length > USERNAME_MAX_LEN) {
      throw new Error(describeUsernameError({ code: 'tooLong' }))
    }
    return out.toLowerCase()
  }
}

/** 策略注册表：新增生成方式在此登记即可 */
const registry: Record<UsernameMode, UsernameStrategy> = {
  random: new RandomStrategy(),
  sequence: new SequenceStrategy(),
  template: new TemplateStrategy()
}

export function getUsernameStrategy(mode: UsernameMode): UsernameStrategy {
  const strategy = registry[mode]
  if (!strategy) throw new Error(`未知的用户名生成策略: ${String(mode)}`)
  return strategy
}

export function getUsernameModes(): UsernameMode[] {
  return Object.keys(registry) as UsernameMode[]
}

/** 校验整批生成参数；合法返回 null */
export function validateUsernameSpec(spec: UsernameSpec, total: number): UsernameValidationError | null {
  return getUsernameStrategy(spec.mode).validate(spec, { total })
}

/**
 * 生成第 index 个（从 1 开始）用户名；
 * 返回 null 表示交由站点自身随机生成（随机模式）。
 */
export function generateLocalPart(
  spec: UsernameSpec,
  index: number,
  total: number,
  opts: { now?: Date; rng?: RandomSource } = {}
): string | null {
  const err = validateUsernameSpec(spec, total)
  if (err) throw new Error(describeUsernameError(err))
  const ctx: GenerationContext = { index, total, now: opts.now ?? new Date() }
  const out = getUsernameStrategy(spec.mode).generate(spec, ctx, opts.rng ?? Math.random)
  if (out === null) return null
  const normalized = out.toLowerCase()
  if (!normalized || !LOCAL_CHARS_RE.test(normalized)) {
    throw new Error(describeUsernameError({ code: 'invalidChar', detail: normalized }))
  }
  return normalized
}

const ERROR_TEXT: Record<UsernameErrorCode, string> = {
  emptyPrefix: '固定前缀不能为空',
  invalidChar: '包含非法字符 {detail}（仅允许字母、数字、点 .、下划线 _、短横线 -）',
  emptyTemplate: '用户名模板不能为空',
  invalidTemplate: '模板语法错误：{detail}',
  unknownVariable: '未知的模板变量：{detail}',
  invalidVariableArg: '模板变量参数不合法：{detail}',
  needsDynamicVariable: '批量生成多个邮箱时，模板至少需要一个变化的变量（如 {n} 或 {rand}）',
  tooLong: `生成的用户名过长（上限 ${USERNAME_MAX_LEN} 个字符）`
}

/** 将校验错误转成中文提示（主进程抛错 / 日志用） */
export function describeUsernameError(err: UsernameValidationError): string {
  const msg = ERROR_TEXT[err.code] ?? err.code
  return err.detail ? msg.replace('{detail}', err.detail) : msg.replace(/\s*\{detail\}/, '')
}
