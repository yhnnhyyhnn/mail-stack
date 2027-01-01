<template>
  <div>
    <h2 class="page-title">{{ t('batch.title') }}</h2>

    <el-card shadow="never" style="max-width: 720px; margin: 0 auto">
      <el-form :model="form" label-width="auto">
        <el-form-item :label="t('batch.site')">
          <el-select v-model="form.provider" style="width: 100%" @change="onProviderChange">
            <el-option
              v-for="p in store.providers"
              :key="p.id"
              :value="p.id"
              :label="providerName(p.id) + (p.needProxy ? ' · ' + t('dashboard.tagNeedProxy') : '')"
            />
          </el-select>
        </el-form-item>

        <el-alert
          v-if="currentMeta"
          :title="providerNotes(form.provider).join('；')"
          :type="currentMeta.needProxy ? 'warning' : 'info'"
          :closable="false"
          style="margin-bottom: 16px"
        />

        <el-form-item :label="t('batch.domain')">
          <el-select
            v-model="form.domain"
            style="width: 100%"
            :loading="loadingDomains"
            :disabled="!currentMeta?.supportsDomain"
          >
            <el-option
              v-for="d in domains"
              :key="d.domain + d.kind"
              :value="d.domain"
              :label="d.domain + domainSuffix(d)"
              :disabled="d.isVip || d.kind !== 'domain'"
            />
          </el-select>
          <div v-if="!currentMeta?.supportsDomain" style="font-size: 12px; color: var(--text-muted); width: 100%">
            {{ t('batch.domainLocked') }}
          </div>
          <div v-if="domainError" style="font-size: 12px; width: 100%">
            <div style="color: #f56c6c">{{ friendlyMsg }}</div>
            <el-button size="small" link type="primary" @click="$router.push('/settings')">
              {{ t('error.gotoSettings') }}
            </el-button>
          </div>
        </el-form-item>

        <el-form-item :label="t('batch.prefix')">
          <el-radio-group v-model="form.mode" :disabled="!currentMeta?.supportsPrefix">
            <el-radio value="random">{{ t('batch.modeRandom') }}</el-radio>
            <el-radio value="sequence">{{ t('batch.modeSequence') }}</el-radio>
            <el-radio value="template">{{ t('batch.modeTemplate') }}</el-radio>
          </el-radio-group>
          <div v-if="!currentMeta?.supportsPrefix" style="font-size: 12px; color: var(--text-muted); width: 100%">
            {{ t('batch.prefixLocked') }}
          </div>
          <div v-else style="width: 100%; margin-top: 2px">
            <el-button link type="primary" size="small" @click="$router.push('/settings')">
              {{ t('batch.editDefaults') }}
            </el-button>
          </div>
        </el-form-item>
        <el-form-item v-if="currentMeta?.supportsPrefix && form.mode === 'sequence'" :label="t('batch.customPrefix')">
          <el-input v-model="form.prefix" :placeholder="t('batch.customPrefixPh')" />
        </el-form-item>
        <template v-if="currentMeta?.supportsPrefix && form.mode === 'template'">
          <el-form-item :label="t('batch.template')">
            <el-input v-model="form.template" placeholder="shop_{alpha:4}{n:3}" maxlength="80" />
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
          <el-form-item :label="t('batch.preview')">
            <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center">
              <template v-if="preview.names.length">
                <span v-for="(name, i) in preview.names" :key="i" class="addr-chip">{{ name }}</span>
                <span v-if="form.count > preview.names.length" style="color: var(--text-muted)">
                  {{ t('batch.previewMore', { n: form.count - preview.names.length }) }}
                </span>
              </template>
              <span v-else-if="preview.error" style="color: #f56c6c; font-size: 12px">{{ preview.error }}</span>
              <span v-else style="color: var(--text-muted)">{{ t('batch.previewEmpty') }}</span>
            </div>
          </el-form-item>
        </template>

        <el-form-item :label="t('batch.count')">
          <el-input-number v-model="form.count" :min="1" :max="50" />
        </el-form-item>

        <el-form-item :label="t('batch.label')">
          <el-input v-model="form.label" :placeholder="t('batch.labelPh')" />
        </el-form-item>

        <el-form-item>
          <el-button type="primary" :loading="creating" @click="create">
            <el-icon><Plus /></el-icon>&nbsp;{{ t('batch.start') }}
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-if="results.length" shadow="never" style="margin: 16px auto 0; max-width: 720px">
      <template #header>
        <div style="display: flex; justify-content: space-between; align-items: center">
          <span>{{ t('batch.results', { ok: successCount, total: results.length }) }}</span>
          <el-button v-if="successCount > 0" size="small" type="primary" @click="$router.push('/inbox')">
            {{ t('batch.toInbox') }}
          </el-button>
        </div>
      </template>
      <el-table :data="results" size="small">
        <el-table-column label="#" width="50" prop="index" />
        <el-table-column :label="t('dashboard.colAddress')">
          <template #default="{ row }">
            <span v-if="row.ok" class="addr-chip" @click="copyText(row.address)">{{ row.address }}</span>
            <span v-else style="color: #f56c6c">{{ row.error }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('batch.status')" width="80">
          <template #default="{ row }">
            <el-tag :type="row.ok ? 'success' : 'danger'" size="small">{{
              row.ok ? t('batch.success') : t('batch.failed')
            }}</el-tag>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'
import { friendlyError } from '../utils/errors'
import { usernameErrorKey } from '../utils/username'
import type { BatchCreateItem, DomainInfo, UsernameSpec } from '@shared/types'
import { USERNAME_TEMPLATE_VARS, generateLocalPart, validateUsernameSpec } from '@shared/username'

const store = useAppStore()
const { t, tm } = useI18n()
const form = reactive({
  provider: 'sbmlai' as string,
  domain: '',
  mode: 'random' as UsernameSpec['mode'],
  prefix: '',
  template: '',
  count: 1,
  label: ''
})
const templateVars = USERNAME_TEMPLATE_VARS
const domains = ref<DomainInfo[]>([])
const loadingDomains = ref(false)
const domainError = ref('')
const creating = ref(false)
const results = ref<BatchCreateItem[]>([])

const currentMeta = computed(() => store.providerMap[form.provider])
const successCount = computed(() => results.value.filter((r) => r.ok).length)
const friendlyMsg = computed(() => friendlyError(domainError.value, (k) => t(k)))

const usernameSpec = computed<UsernameSpec>(() => ({
  mode: form.mode,
  prefix: form.mode === 'sequence' ? form.prefix : undefined,
  template: form.mode === 'template' ? form.template : undefined
}))

/** 模板/前缀模式的实时预览（前 3 个） */
const preview = computed<{ names: string[]; error: string }>(() => {
  if (!currentMeta.value?.supportsPrefix || form.mode === 'random') return { names: [], error: '' }
  const spec = usernameSpec.value
  const err = validateUsernameSpec(spec, form.count)
  if (err) {
    return { names: [], error: t(usernameErrorKey(err.code), { detail: err.detail ?? '' }) }
  }
  const n = Math.min(Math.max(1, form.count), 3)
  const names: string[] = []
  for (let i = 1; i <= n; i++) {
    const local = generateLocalPart(spec, i, form.count)
    if (local) names.push(`${local}@${form.domain || '…'}`)
  }
  return { names, error: '' }
})

function providerName(id: string): string {
  return t(`providers.${id}.name`)
}

function providerNotes(id: string): string[] {
  const arr = tm(`providers.${id}.notes`) as unknown
  return Array.isArray(arr) ? (arr as string[]) : []
}

function domainSuffix(d: DomainInfo): string {
  if (d.kind === 'gmail_alias' || d.kind === 'gmail_full_random') {
    return (d.kind === 'gmail_alias' ? t('batch.gmailAlias') : t('batch.gmailFullRandom')) + t('batch.notSupported')
  }
  if (d.isVip) return t('batch.vipDomain')
  return ''
}

onMounted(async () => {
  await store.init()
  if (store.providers.length && !store.providerMap[form.provider]) {
    form.provider = store.providers[0].id
  }
  // 带入设置页配置的默认用户名生成策略（本页仍可临时改动，不回写设置）
  const def = store.settings.defaultUsername
  if (def) {
    form.mode = def.mode
    form.prefix = def.prefix ?? ''
    form.template = def.template ?? ''
  }
  await onProviderChange()
})

async function onProviderChange(): Promise<void> {
  domains.value = []
  domainError.value = ''
  form.domain = ''
  // 域名固定的站点无需拉取域名列表
  if (!currentMeta.value?.supportsDomain) return
  loadingDomains.value = true
  try {
    domains.value = await window.mailstack.providers.domains(form.provider as never)
    const first = domains.value.find((d) => !d.isVip && d.kind === 'domain')
    if (first) form.domain = first.domain
    else if (domains.value.length) form.domain = domains.value[0].domain
  } catch (e) {
    domainError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loadingDomains.value = false
  }
}

async function create(): Promise<void> {
  if (!form.domain) {
    ElMessage.warning(t('batch.domainSelectFirst'))
    return
  }
  const spec = usernameSpec.value
  if (currentMeta.value?.supportsPrefix) {
    const err = validateUsernameSpec(spec, form.count)
    if (err) {
      ElMessage.warning(t(usernameErrorKey(err.code), { detail: err.detail ?? '' }))
      return
    }
  }
  creating.value = true
  results.value = []
  try {
    results.value = await window.mailstack.accounts.createBatch({
      provider: form.provider as never,
      domain: form.domain,
      count: form.count,
      username: spec,
      label: form.label || undefined
    })
    await store.refreshAccounts()
    ElMessage.success(t('batch.batchDone', { ok: successCount.value }))
  } catch (e) {
    ElMessage.error(t('batch.batchFailed', { msg: e instanceof Error ? e.message : String(e) }))
  } finally {
    creating.value = false
  }
}

function copyText(txt: string) {
  void navigator.clipboard.writeText(txt).then(() => ElMessage.success(t('common.copied')))
}
</script>
