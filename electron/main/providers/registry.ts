import type { ProviderId } from '@shared/types'
import type { MailProvider } from './types'
import { SbmlaiProvider } from './sbmlai'
import { LinshiyouxiangProvider } from './linshiyouxiang'
import { MailTmProvider } from './mailtm'
import { TempMailIoProvider } from './tempmailio'

const providers: Record<ProviderId, MailProvider> = {
  sbmlai: new SbmlaiProvider(),
  linshiyouxiang: new LinshiyouxiangProvider(),
  mailtm: new MailTmProvider(),
  tempmailio: new TempMailIoProvider()
}

export function getProvider(id: string): MailProvider {
  const p = providers[id as ProviderId]
  if (!p) throw new Error(`未知或已下线的站点: ${id}`)
  return p
}

export function listProviderMetas() {
  return Object.values(providers).map((p) => p.meta)
}
