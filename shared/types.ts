// 主进程与渲染进程共享的类型定义

export type ProviderId =
  | 'sbmlai'
  | 'linshiyouxiang'
  | 'mailtm'
  | 'tempmailio'

export interface ProviderMeta {
  id: ProviderId
  name: string
  site: string
  /** 特点说明（UI 展示） */
  notes: string[]
  /** 国内直连是否需要代理 */
  needProxy: boolean
  /** 是否支持发送邮件 */
  canSend: boolean
  /** 是否支持删除邮件 */
  canDeleteMail: boolean
  /** 是否支持删除邮箱 */
  canDeleteAddress: boolean
  /** 是否为实验性（逆向无文档接口） */
  experimental: boolean
  /** 是否支持自定义邮箱前缀 */
  supportsPrefix: boolean
  /** 是否支持选择域名 */
  supportsDomain: boolean
  /** 是否支持发送附件 */
  canAttach: boolean
}

export interface DomainInfo {
  domain: string
  /** vip 域名需要该站会员 */
  isVip: boolean
  /** gmail 别名等特殊类型 */
  kind: 'domain' | 'gmail_alias' | 'gmail_full_random'
}

export interface CreateOptions {
  domain: string
  /** 自定义前缀；为空则随机 */
  prefix?: string
}

export interface CreatedAccount {
  address: string
  /** provider 凭证（JWT / mailCode 等），JSON 序列化存储 */
  credential: Record<string, unknown>
}

export interface MailSummary {
  remoteId: string
  from: string
  subject: string
  preview: string
  /** 全文纯文本（用于验证码提取，未截断；列表接口拿不到全文时与 preview 相同） */
  fullText: string
  receivedAt: number // epoch ms
  /** 原始数据（JSON 字符串），用于详情展示 */
  raw: string
}

export interface MailDetail {
  remoteId: string
  subject: string
  from: string
  to: string
  html: string
  text: string
  receivedAt: number
}

export interface Account {
  id: number
  provider: ProviderId
  address: string
  credential: Record<string, unknown>
  label: string
  createdAt: number
  lastCheckAt: number
  lastError: string | null
  unread: number
  enabled: boolean
}

export interface MailRow {
  id: number
  accountId: number
  remoteId: string
  fromAddr: string
  subject: string
  preview: string
  otpCode: string | null
  otpLink: string | null
  receivedAt: number
  read: boolean
}

/** 批量创建邮箱时的用户名（local-part）生成模式 */
export type UsernameMode = 'random' | 'sequence' | 'template'

/** 用户名生成策略参数（策略实现见 shared/username.ts） */
export interface UsernameSpec {
  mode: UsernameMode
  /** sequence 模式：固定前缀；count>1 时自动追加从 1 开始的序号 */
  prefix?: string
  /** template 模式：模板，支持 {n} {n:3} {rand:6} {alpha:4} {num:4} {hex:6} {date} {time} */
  template?: string
}

export interface BatchCreateRequest {
  provider: ProviderId
  domain: string
  count: number
  username: UsernameSpec
  label?: string
}

export interface BatchCreateItem {
  index: number
  ok: boolean
  address?: string
  error?: string
}

export interface SendAttachment {
  name: string
  type: string
  /** 文件内容的 base64 编码 */
  dataBase64: string
}

export interface SendMailRequest {
  accountId: number
  to: string
  subject: string
  content: string
  isHtml: boolean
  attachments?: SendAttachment[]
}

export type LocaleId = 'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP'
export type ThemeMode = 'light' | 'dark' | 'system'
export type AccentId = 'blue' | 'green' | 'purple' | 'orange' | 'red'

export interface AppSettings {
  /** 轮询间隔（秒） */
  pollIntervalSec: number
  /** 新邮件系统通知 */
  notify: boolean
  /** 每个站点的代理，如 http://127.0.0.1:7890；空串=跟随系统 */
  proxy: Partial<Record<ProviderId, string>>
  /** 界面语言 */
  locale: LocaleId
  /** 主题模式 */
  theme: ThemeMode
  /** 主题色 */
  accent: AccentId
  /** 默认用户名生成策略（批量注册页默认带入，可临时修改） */
  defaultUsername: UsernameSpec
}

export interface PollStatus {
  running: boolean
  nextRunAt: number
  accountsChecked: number
  lastRoundAt: number
}
