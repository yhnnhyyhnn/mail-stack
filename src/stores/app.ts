import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Account, AppSettings, ProviderMeta } from '@shared/types'

export const useAppStore = defineStore('app', () => {
  const providers = ref<ProviderMeta[]>([])
  const accounts = ref<Account[]>([])
  const settings = ref<AppSettings>({
    pollIntervalSec: 20,
    notify: true,
    proxy: {},
    locale: 'zh-CN',
    theme: 'system',
    accent: 'blue',
    defaultUsername: { mode: 'random' }
  })
  const loaded = ref(false)

  const providerMap = computed(() =>
    Object.fromEntries(providers.value.map((p: ProviderMeta) => [p.id, p]))
  )
  const totalUnread = computed(() => accounts.value.reduce((s, a) => s + a.unread, 0))

  async function init(): Promise<void> {
    if (loaded.value) return
    providers.value = await window.mailstack.providers.list()
    await refreshAccounts()
    settings.value = await window.mailstack.settings.get()
    loaded.value = true

    window.mailstack.on.mailNew(() => void refreshAccounts())
    window.mailstack.on.unreadChanged(() => void refreshAccounts())
    window.mailstack.on.pollDone(() => void refreshAccounts())
    window.mailstack.on.notificationClicked((p) => {
      const { accountId } = p as { accountId: number }
      window.location.hash = `#/inbox?account=${accountId}`
    })
  }

  async function refreshAccounts(): Promise<void> {
    accounts.value = await window.mailstack.accounts.list()
  }

  async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
    settings.value = await window.mailstack.settings.set(patch)
  }

  return { providers, providerMap, accounts, settings, totalUnread, loaded, init, refreshAccounts, saveSettings }
})
