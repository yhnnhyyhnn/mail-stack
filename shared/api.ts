// 渲染进程可用的桥接 API 类型（preload 实现此接口）
import type {
  Account,
  AppSettings,
  BatchCreateItem,
  BatchCreateRequest,
  DomainInfo,
  MailDetail,
  MailRow,
  ProviderId,
  SendMailRequest
} from './types'

export interface MailStackApi {
  providers: {
    list(): Promise<import('./types').ProviderMeta[]>
    domains(providerId: ProviderId): Promise<DomainInfo[]>
  }
  accounts: {
    list(): Promise<Account[]>
    createBatch(req: BatchCreateRequest): Promise<BatchCreateItem[]>
    update(id: number, patch: { label?: string; enabled?: boolean }): Promise<Account | null>
    delete(id: number, deleteRemote: boolean): Promise<void>
    check(id: number): Promise<MailRow[]>
    checkAll(): Promise<{ newCount: number; errors: unknown[] }>
    export(): Promise<string>
    import(json: string): Promise<{ imported: number; skipped: number }>
  }
  mails: {
    list(
      accountId: number,
      opts?: { limit?: number; offset?: number; unreadOnly?: boolean; search?: string }
    ): Promise<{ rows: MailRow[]; total: number }>
    detail(accountId: number, mailId: number): Promise<MailDetail>
    markRead(mailId: number): Promise<void>
    markAllRead(accountId: number): Promise<void>
    delete(accountId: number, mailId: number, deleteRemote: boolean): Promise<void>
  }
  send: {
    mail(req: SendMailRequest): Promise<void>
  }
  settings: {
    get(): Promise<AppSettings>
    set(patch: Partial<AppSettings>): Promise<AppSettings>
  }
  poll: {
    trigger(): Promise<boolean>
    restart(): Promise<boolean>
  }
  proxy: {
    test(providerId: ProviderId): Promise<{ ok: boolean; ms: number; error?: string }>
  }
  app: {
    openUserData(): Promise<void>
  }
  on: {
    mailNew(cb: (payload: unknown) => void): () => void
    pollDone(cb: (payload: unknown) => void): () => void
    unreadChanged(cb: (payload: unknown) => void): () => void
    notificationClicked(cb: (payload: unknown) => void): () => void
  }
}
