<template>
  <div>
    <h2 class="page-title">{{ t('dashboard.title') }}</h2>

    <el-row :gutter="14" style="margin-bottom: 18px">
      <el-col :span="8">
        <el-card shadow="never">
          <el-statistic :title="t('dashboard.statAccounts')" :value="store.accounts.length">
            <template #suffix>
              <span style="font-size: 13px; color: var(--text-muted)">{{ t('dashboard.unitAccounts') }}</span>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="never">
          <el-statistic :title="t('dashboard.statUnread')" :value="store.totalUnread">
            <template #suffix>
              <span style="font-size: 13px; color: var(--text-muted)">{{ t('dashboard.unitMails') }}</span>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
      <el-col :span="8">
        <el-card shadow="never">
          <el-statistic :title="t('dashboard.statProviders')" :value="store.providers.length">
            <template #suffix>
              <span style="font-size: 13px; color: var(--text-muted)">{{ t('dashboard.unitAccounts') }}</span>
            </template>
          </el-statistic>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" style="margin-bottom: 18px">
      <template #header>
        <div style="display: flex; justify-content: space-between; align-items: center">
          <span>{{ t('dashboard.myMailboxes') }}</span>
          <el-button size="small" type="primary" @click="$router.push('/batch')">
            <el-icon><Plus /></el-icon>&nbsp;{{ t('dashboard.registerNew') }}
          </el-button>
        </div>
      </template>
      <el-empty v-if="!store.accounts.length" :description="t('dashboard.emptyAccounts')">
        <el-button type="primary" @click="$router.push('/batch')">{{ t('dashboard.registerNew') }}</el-button>
      </el-empty>
      <el-table v-else :data="store.accounts.slice(0, 10)" size="small">
        <el-table-column :label="t('dashboard.colAddress')" min-width="240">
          <template #default="{ row }">
            <span class="addr-chip" @click="copyText(row.address)" :title="t('dashboard.clickToCopy')">{{
              row.address
            }}</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('dashboard.colSite')" width="180">
          <template #default="{ row }">
            {{ providerName(row.provider) }}
          </template>
        </el-table-column>
        <el-table-column :label="t('dashboard.colLabel')" prop="label" width="120" show-overflow-tooltip />
        <el-table-column :label="t('dashboard.colUnread')" width="70">
          <template #default="{ row }">
            <el-tag v-if="row.unread > 0" type="danger" size="small" effect="dark">{{ row.unread }}</el-tag>
            <span v-else style="color: var(--text-faint)">0</span>
          </template>
        </el-table-column>
        <el-table-column :label="t('dashboard.colLastCheck')" width="170">
          <template #default="{ row }">
            <span :style="row.lastError ? 'color:#f56c6c' : ''" :title="row.lastError ?? ''">
              {{ row.lastCheckAt ? formatTime(row.lastCheckAt) : t('common.neverChecked') }}
            </span>
          </template>
        </el-table-column>
        <el-table-column :label="t('dashboard.colActions')" width="150" fixed="right">
          <template #default="{ row }">
            <el-button size="small" link type="primary" @click="$router.push(`/inbox?account=${row.id}`)">
              {{ t('common.inbox') }}
            </el-button>
            <el-button size="small" link type="danger" @click="copyText(row.address)">{{ t('common.copy') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <h3 style="margin: 4px 0 12px; font-size: 16px">{{ t('dashboard.providerNotesTitle') }}</h3>
    <el-row :gutter="14">
      <el-col v-for="p in store.providers" :key="p.id" :span="12" style="margin-bottom: 14px">
        <el-card shadow="never" class="provider-card">
          <template #header>
            <div style="display: flex; justify-content: space-between; align-items: center">
              <span style="font-weight: 600">{{ providerName(p.id) }}</span>
              <span>
                <el-tag v-if="p.needProxy" type="warning" size="small">{{ t('dashboard.tagNeedProxy') }}</el-tag>
                <el-tag v-if="p.canSend" type="success" size="small" style="margin-left: 4px">{{
                  t('dashboard.tagCanSend')
                }}</el-tag>
                <el-tag v-if="p.experimental" type="info" size="small" style="margin-left: 4px">{{
                  t('dashboard.tagExperimental')
                }}</el-tag>
              </span>
            </div>
          </template>
          <ul class="notes">
            <li v-for="(n, i) in providerNotes(p.id)" :key="i">{{ n }}</li>
          </ul>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { ElMessage } from 'element-plus'
import { useAppStore } from '../stores/app'

const store = useAppStore()
const { t, tm } = useI18n()

function providerName(id: string): string {
  return t(`providers.${id}.name`)
}

function providerNotes(id: string): string[] {
  const arr = tm(`providers.${id}.notes`) as unknown
  return Array.isArray(arr) ? (arr as string[]) : []
}

function copyText(t2: string) {
  void navigator.clipboard.writeText(t2).then(() => ElMessage.success(t('common.copied')))
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(store.settings.locale, { hour12: false })
}
</script>
