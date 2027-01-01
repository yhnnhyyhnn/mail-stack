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

        <el-card shadow="never" style="margin-top: 14px">
          <template #header>{{ t('settings.defaultUsername') }}</template>
          <div style="font-size: 12px; color: var(--text-muted); margin-bottom: 10px">
            {{ t('settings.defaultUsernameHint') }}
          </div>
          <el-radio-group v-model="unameMode" @change="saveUsername">
            <el-radio value="random">{{ t('batch.modeRandom') }}</el-radio>
            <el-radio value="sequence">{{ t('batch.modeSequence') }}</el-radio>
            <el-radio value="template">{{ t('batch.modeTemplate') }}</el-radio>
          </el-radio-group>
          <el-form label-width="auto" style="margin-top: 10px">
            <el-form-item v-if="unameMode === 'sequence'" :label="t('batch.customPrefix')">
              <el-input v-model="unamePrefix" :placeholder="t('batch.customPrefixPh')" @change="saveUsername" />
            </el-form-item>
            <el-form-item v-if="unameMode === 'template'" :label="t('batch.template')">
              <el-input v-model="unameTemplate" placeholder="shop_{alpha:4}{n:3}" maxlength="80" @change="saveUsername" />
              <div style="width: 100%; margin-top: 6px">
                <div style="font-size: 12px; color: var(--text-muted)">{{ t('batch.templateHint') }}</div>
                <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px">
                  <code
                    v-for="v in templateVars"
                    :key="v.token"
                    :title="v.desc"
                    style="font-size: 12px; padding: 1px 6px; border-radius: 4px; background: rgba(127, 127, 127, 0.14)"
                    >{{ v.token }}</code
                  >
                </div>
              </div>
            </el-form-item>
          </el-form>
          <div v-if="unameError" style="color: #f56c6c; font-size: 12px; margin-bottom: 6px">
            {{ unameError }}
          </div>
          <div style="text-align: right">
            <el-button size="small" link type="primary" @click="resetUsername">
              {{ t('settings.defaultUsernameReset') }}
            </el-button>
          </div>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'
import type { AccentId, ProviderId, ThemeMode, UsernameSpec } from '@shared/types'
import { USERNAME_TEMPLATE_VARS, validateUsernameSpec } from '@shared/username'
import { usernameErrorKey } from '../utils/username'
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

// 默认用户名生成策略（批量注册页默认带入）
const unameMode = ref<UsernameSpec['mode']>('random')
const unamePrefix = ref('')
const unameTemplate = ref('')
const unameError = ref('')
const templateVars = USERNAME_TEMPLATE_VARS
const unameSpec = computed<UsernameSpec>(() => ({
  mode: unameMode.value,
  prefix: unameMode.value === 'sequence' ? unamePrefix.value : undefined,
  template: unameMode.value === 'template' ? unameTemplate.value : undefined
}))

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
  const def = store.settings.defaultUsername ?? { mode: 'random' }
  unameMode.value = def.mode
  unamePrefix.value = def.prefix ?? ''
  unameTemplate.value = def.template ?? ''
})

/** 保存默认用户名策略：按批量场景（≥2 个）校验，保证默认值可直接用于批量注册 */
async function saveUsername(): Promise<void> {
  unameError.value = ''
  const err = validateUsernameSpec(unameSpec.value, 2)
  if (err) {
    unameError.value = t(usernameErrorKey(err.code), { detail: err.detail ?? '' })
    return
  }
  await store.saveSettings({ defaultUsername: unameSpec.value })
}

async function resetUsername(): Promise<void> {
  unameMode.value = 'random'
  unamePrefix.value = ''
  unameTemplate.value = ''
  unameError.value = ''
  await store.saveSettings({ defaultUsername: { mode: 'random' } })
}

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
