<template>
  <div>
    <h2 class="page-title">{{ t('settings.title') }}</h2>

    <el-row :gutter="14">
      <el-col :span="12">
        <el-card shadow="never">
          <template #header>{{ t('settings.general') }}</template>
          <el-form label-width="auto">
            <el-form-item :label="t('settings.language')">
              <el-select v-model="localeSel" style="width: 220px" @change="saveAppearance">
                <el-option v-for="l in LOCALE_OPTIONS" :key="l.value" :value="l.value" :label="l.label" />
              </el-select>
            </el-form-item>
            <el-form-item :label="t('settings.themeMode')">
              <el-radio-group v-model="themeSel" @change="saveAppearance">
                <el-radio-button v-for="m in THEME_MODES" :key="m.value" :value="m.value">
                  {{ t(m.labelKey) }}
                </el-radio-button>
              </el-radio-group>
            </el-form-item>
            <el-form-item :label="t('settings.accent')">
              <span class="accent-row">
                <span
                  v-for="(a, id) in ACCENTS"
                  :key="id"
                  class="accent-dot"
                  :class="{ selected: accentSel === id }"
                  :style="{ background: a.color }"
                  :title="a.label"
                  @click="selectAccent(id)"
                />
              </span>
            </el-form-item>
            <el-form-item :label="t('settings.pollInterval')">
              <el-input-number
                v-model="pollInterval"
                :min="5"
                :max="600"
                :step="5"
                @change="saveDebounced"
              />
              <div style="font-size: 12px; color: var(--text-muted); width: 100%">
                {{ t('settings.pollIntervalHint') }}
              </div>
            </el-form-item>
            <el-form-item :label="t('settings.notifyToggle')">
              <el-switch v-model="notify" @change="saveDebounced" />
            </el-form-item>
            <el-form-item :label="t('settings.dataDir')">
              <el-button size="small" @click="openUserData">{{ t('settings.openDataDir') }}</el-button>
            </el-form-item>
          </el-form>
        </el-card>

        <el-card shadow="never" style="margin-top: 14px">
          <template #header>{{ t('settings.importExport') }}</template>
          <el-space>
            <el-button @click="doExport">
              <el-icon><Download /></el-icon>&nbsp;{{ t('settings.exportJson') }}
            </el-button>
            <el-button @click="doImport">
              <el-icon><Upload /></el-icon>&nbsp;{{ t('settings.importJson') }}
            </el-button>
          </el-space>
          <div style="font-size: 12px; color: var(--text-muted); margin-top: 8px">
            {{ t('settings.exportHint') }}
          </div>
        </el-card>
      </el-col>

      <el-col :span="12">
        <el-card shadow="never">
          <template #header>{{ t('settings.proxyTitle') }}</template>
          <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 10px">
            {{ t('settings.proxyHint') }}
          </div>
          <el-form label-width="auto">
            <el-form-item v-for="p in store.providers" :key="p.id" :label="providerShortName(p.id)">
              <div style="display: flex; gap: 6px; width: 100%">
                <el-input
                  v-model="proxyMap[p.id]"
                  :placeholder="t('settings.proxyPh')"
                  size="small"
                  @change="saveProxy"
                />
                <el-button size="small" :loading="testing === p.id" @click="testProxy(p.id)">
                  {{ t('settings.test') }}
                </el-button>
              </div>
            </el-form-item>
          </el-form>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'
import type { AccentId, ProviderId, ThemeMode } from '@shared/types'
import { LOCALE_OPTIONS } from '../i18n'
import { ACCENTS, THEME_MODES } from '../composables/theme'

const store = useAppStore()
const { t } = useI18n()

const pollInterval = ref(20)
const notify = ref(true)
const localeSel = ref<'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP'>('zh-CN')
const themeSel = ref<ThemeMode>('system')
const accentSel = ref<AccentId>('blue')
const proxyMap = reactive<Record<string, string>>({})
const testing = ref<string | null>(null)

let saveTimer: ReturnType<typeof setTimeout> | null = null

onMounted(async () => {
  await store.init()
  pollInterval.value = store.settings.pollIntervalSec
  notify.value = store.settings.notify
  localeSel.value = store.settings.locale
  themeSel.value = store.settings.theme
  accentSel.value = store.settings.accent
  for (const p of store.providers) {
    proxyMap[p.id] = store.settings.proxy?.[p.id] ?? ''
  }
})

function providerName(id: string): string {
  return t(`providers.${id}.name`)
}

function providerShortName(id: string): string {
  return providerName(id).split(/[ (]/)[0]
}

function openUserData(): void {
  void window.mailstack.app.openUserData()
}

/** 语言/主题/主题色立即保存（watcher 在 App.vue 中即时应用） */
async function saveAppearance(): Promise<void> {
  await store.saveSettings({
    locale: localeSel.value,
    theme: themeSel.value,
    accent: accentSel.value
  })
}

function selectAccent(id: AccentId): void {
  accentSel.value = id
  void saveAppearance()
}

function saveDebounced(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => {
    await store.saveSettings({ pollIntervalSec: pollInterval.value, notify: notify.value })
    await window.mailstack.poll.restart()
  }, 600)
}

async function saveProxy(): Promise<void> {
  const proxy: Partial<Record<ProviderId, string>> = {}
  for (const [k, v] of Object.entries(proxyMap)) {
    proxy[k as ProviderId] = v.trim()
  }
  await store.saveSettings({ proxy })
}

async function testProxy(id: ProviderId): Promise<void> {
  testing.value = id
  try {
    await saveProxy()
    const r = await window.mailstack.proxy.test(id)
    if (r.ok) {
      ElMessage.success(t('settings.proxyOk', { ms: r.ms }))
    } else {
      ElMessage.error(t('settings.proxyFail', { err: r.error ?? '', ms: r.ms }))
    }
  } finally {
    testing.value = null
  }
}

async function doExport(): Promise<void> {
  const json = await window.mailstack.accounts.export()
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `mailstack-accounts-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success(t('settings.exported'))
}

async function doImport(): Promise<void> {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    const text = await file.text()
    try {
      const r = await window.mailstack.accounts.import(text)
      await store.refreshAccounts()
      ElMessage.success(t('settings.importSuccess', { ok: r.imported, skip: r.skipped }))
    } catch (e) {
      ElMessage.error(t('settings.importFailed', { msg: e instanceof Error ? e.message : String(e) }))
    }
  }
  input.click()
}
</script>

<style scoped>
.accent-row {
  display: flex;
  gap: 10px;
  align-items: center;
}

.accent-dot {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  cursor: pointer;
  border: 2px solid transparent;
  transition:
    transform 0.12s,
    border-color 0.12s;
}

.accent-dot:hover {
  transform: scale(1.15);
}

.accent-dot.selected {
  border-color: var(--text);
  box-shadow: 0 0 0 2px var(--panel);
  transform: scale(1.15);
}
</style>
