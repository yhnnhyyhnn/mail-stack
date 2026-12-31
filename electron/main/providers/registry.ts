import type { ProviderId } from '@shared/types'
import type { MailProvider } from './types'
import { SbmlaiProvider } from './sbmlai'
import { LinshiyouxiangProvider } from './linshiyouxiang'
import { MailTmProvider } from './mailtm'
import { GuerrillaProvider } from './guerrilla'
import { TempMailPlusProvider } from './tempmailplus'
import { TempMailIoProvider } from './tempmailio'

const providers: Record<ProviderId, MailProvider> = {
  sbmlai: new SbmlaiProvider(),
  linshiyouxiang: new LinshiyouxiangProvider(),
  mailtm: new MailTmProvider(),
  guerrilla: new GuerrillaProvider(),
  tempmailplus: new TempMailPlusProvider(),
  tempmailio: new TempMailIoProvider()
}

export function getProvider(id: string): MailProvider {
  const p = providers[id as ProviderId]
  if (!p) throw new Error(`未知 provider: ${id}`)
  return p
}

export function listProviderMetas() {
  return Object.values(providers).map((p) => p.meta)
}
