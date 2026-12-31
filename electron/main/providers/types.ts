import type {
  CreateOptions,
  CreatedAccount,
  DomainInfo,
  MailDetail,
  MailSummary,
  ProviderMeta
} from '@shared/types'

/**
 * 临时邮箱站点适配器统一接口。
 * credential 由适配器自定义（JWT / mailCode / 密码等），
 * 客户端只负责持久化并在后续调用时原样传回。
 */
export interface MailProvider {
  meta: ProviderMeta

  /** 获取可用域名列表 */
  listDomains(): Promise<DomainInfo[]>

  /** 创建新邮箱地址 */
  createAddress(opts: CreateOptions): Promise<CreatedAccount>

  /** 拉取收件箱（增量由调用方对比 remoteId 完成） */
  listMails(credential: Record<string, unknown>, limit: number, offset: number): Promise<MailSummary[]>

  /** 获取单封邮件详情 */
  getMail(credential: Record<string, unknown>, remoteId: string): Promise<MailDetail>

  /** 删除单封邮件（可选） */
  deleteMail?(credential: Record<string, unknown>, remoteId: string): Promise<void>

  /** 删除/销毁邮箱（可选） */
  deleteAddress?(credential: Record<string, unknown>): Promise<void>

  /** 发送邮件（可选）；attachments 为 base64 编码的附件 */
  sendMail?(
    credential: Record<string, unknown>,
    to: string,
    subject: string,
    content: string,
    isHtml: boolean,
    attachments?: Array<{ name: string; type: string; dataBase64: string }>
  ): Promise<void>
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public readonly provider: string,
    public readonly cause?: unknown
  ) {
    super(message)
    this.name = 'ProviderError'
  }
}
