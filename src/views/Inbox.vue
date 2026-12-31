<template>
  <div class="inbox">
    <!-- 左栏：账号列表 -->
    <div class="account-panel">
      <div class="panel-header">
        <span>{{ t('inbox.mailboxes') }}</span>
        <el-button
          size="small"
          circle
          :icon="Refresh"
          :loading="checkingAll"
          @click="checkAll"
          :title="t('inbox.refreshAll')"
        />
      </div>
      <el-input v-model="keyword" size="small" :placeholder="t('inbox.searchPh')" clearable style="margin: 8px" />
      <div class="account-list">
        <div
          v-for="a in filteredAccounts"
          :key="a.id"
          class="account-item"
          :class="{ active: a.id === selectedId }"
          @click="selectAccount(a.id)"
        >
          <div class="row1">
            <span class="addr" :title="a.address">{{ a.address }}</span>
            <el-badge v-if="a.unread > 0" :value="a.unread" :max="99" type="danger" />
          </div>
          <div class="row2">
            <span class="prov">{{ providerShort(a.provider) }}</span>
            <span v-if="a.label" class="label-tag">{{ a.label }}</span>
            <el-switch
              v-model="a.enabled"
              size="small"
              @click.stop
              @change="toggleAccount(a)"
              :title="t('inbox.autoPoll')"
            />
            <el-dropdown trigger="click" @command="(cmd: string) => onAccountCmd(cmd, a)" @click.stop>
              <el-button size="small" link :icon="MoreFilled" @click.stop />
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item command="copy">{{ t('inbox.copyAddress') }}</el-dropdown-item>
                  <el-dropdown-item command="label">{{ t('inbox.setLabel') }}</el-dropdown-item>
                  <el-dropdown-item command="check">{{ t('inbox.checkNow') }}</el-dropdown-item>
                  <el-dropdown-item command="delete" divided style="color: #f56c6c">
                    {{ t('inbox.deleteAccount') }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </div>
          <div v-if="a.lastError" class="err" :title="a.lastError">
            ⚠ {{ friendlyError(a.lastError, (k) => t(k)).slice(0, 60) }}
          </div>
        </div>
        <el-empty v-if="!filteredAccounts.length" :description="t('inbox.noAccounts')" :image-size="60">
          <el-button type="primary" size="small" @click="$router.push('/batch')">
            {{ t('dashboard.registerNew') }}
          </el-button>
        </el-empty>
      </div>
    </div>

    <!-- 中栏：邮件列表 -->
    <div class="mail-panel" v-if="selectedAccount">
      <div class="panel-header">
        <span>
          {{ t('common.inbox') }}
          <el-tag size="small" style="margin-left: 6px">{{ t('inbox.mailsCount', { n: mails.length }) }}</el-tag>
        </span>
        <span>
          <el-button size="small" link @click="markAllRead">{{ t('inbox.markAllRead') }}</el-button>
          <el-button size="small" link type="primary" :loading="checkingOne" @click="checkOne">
            {{ t('common.refresh') }}
          </el-button>
        </span>
      </div>
      <div class="mail-list">
        <div
          v-for="m in mails"
          :key="m.id"
          class="mail-item"
          :class="{ active: m.id === selectedMailId, unread: !m.read }"
          @click="openMail(m)"
        >
          <div class="row1">
            <span class="subject" :title="m.subject">
              <el-badge v-if="!m.read" is-dot class="dot" />{{ m.subject }}
            </span>
            <span class="row1-right">
              <span class="time">{{ formatTime(m.receivedAt) }}</span>
              <el-button
                class="mail-del"
                size="small"
                link
                type="danger"
                :icon="Delete"
                :title="t('inbox.deleteMail')"
                @click.stop="removeMail(m)"
              />
            </span>
          </div>
          <div class="row2">
            <span class="from">{{ m.fromAddr }}</span>
            <span
              v-if="m.otpCode"
              class="otp-badge"
              :title="t('inbox.copyOtpTitle')"
              @click.stop="copyText(m.otpCode!)"
            >
              {{ m.otpCode }}
            </span>
          </div>
          <div class="preview">{{ m.preview }}</div>
        </div>
        <el-empty v-if="!mails.length" :description="t('inbox.noMails')" :image-size="70" />
      </div>
    </div>
    <div v-else class="mail-panel empty-hint">
      <el-empty :description="t('inbox.selectAccountHint')" />
    </div>

    <!-- 右栏：邮件详情 -->
    <div class="detail-panel" v-if="detail">
      <div class="panel-header">
        <span class="detail-title">{{ detail.subject }}</span>
        <el-button size="small" circle :icon="Close" @click="detail = null" :title="t('common.cancel')" />
      </div>
      <div class="detail-meta">
        <div><b>{{ t('inbox.from') }}</b>{{ detail.from }}</div>
        <div v-if="detail.to"><b>{{ t('inbox.to') }}</b>{{ detail.to }}</div>
        <div><b>{{ t('inbox.time') }}</b>{{ formatTime(detail.receivedAt) }}</div>
        <div v-if="currentOtp" style="margin-top: 6px">
          <b>{{ t('inbox.otpDetected') }}</b>
          <span class="otp-badge" @click="copyText(currentOtp)">{{ currentOtp }}</span>
          <el-button
            v-if="currentLink"
            size="small"
            link
            type="primary"
            style="margin-left: 10px"
            @click="copyText(currentLink)"
          >
            {{ t('inbox.copyLink') }}
          </el-button>
        </div>
      </div>
      <iframe
        class="mail-html-view"
        :srcdoc="mailSrcdoc"
        sandbox="allow-popups allow-popups-to-escape-sandbox"
        style="width: 100%; flex: 1"
      />
    </div>
    <div v-else-if="selectedAccount" class="detail-panel empty-hint">
      <el-empty :description="t('inbox.selectMailHint')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { MoreFilled, Refresh, Close, Delete } from '@element-plus/icons-vue'
import { useAppStore } from '../stores/app'
import { friendlyError } from '../utils/errors'
import type { Account, MailDetail, MailRow } from '@shared/types'

const store = useAppStore()
const route = useRoute()
const { t } = useI18n()

const keyword = ref('')
const selectedId = ref<number | null>(null)
const mails = ref<MailRow[]>([])
const selectedMailId = ref<number | null>(null)
const detail = ref<MailDetail | null>(null)
const checkingOne = ref(false)
const checkingAll = ref(false)
const currentOtp = ref<string | null>(null)
const currentLink = ref<string | null>(null)

const filteredAccounts = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  if (!k) return store.accounts
  return store.accounts.filter(
    (a) => a.address.toLowerCase().includes(k) || (a.label ?? '').toLowerCase().includes(k)
  )
})
const selectedAccount = computed(() => store.accounts.find((a) => a.id === selectedId.value) ?? null)

/** 注入 <base target="_blank">：邮件内链接点击走弹窗拦截 → 系统浏览器打开 */
const mailSrcdoc = computed(() => {
  if (!detail.value) return ''
  const html = detail.value.html || `<pre>${detail.value.text}</pre>`
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head([^>]*)>/i, '<head$1><base target="_blank">')
  return `<base target="_blank">` + html
})

function providerShort(id: string): string {
  return t(`providers.${id}.name`).split(/[ (]/)[0]
}

function selectAccount(id: number): void {
  selectedId.value = id
  detail.value = null
  selectedMailId.value = null
  currentOtp.value = null
  currentLink.value = null
  void loadMails()
}

async function loadMails(): Promise<void> {
  if (!selectedId.value) return
  const r = await window.mailstack.mails.list(selectedId.value, { limit: 200 })
  mails.value = r.rows
}

async function openMail(m: MailRow): Promise<void> {
  selectedMailId.value = m.id
  if (!m.read) {
    await window.mailstack.mails.markRead(m.id)
    m.read = true
    const acc = store.accounts.find((a) => a.id === selectedId.value)
    if (acc && acc.unread > 0) acc.unread--
  }
  try {
    detail.value = await window.mailstack.mails.detail(m.accountId, m.id)
    currentOtp.value = m.otpCode
    currentLink.value = m.otpLink
  } catch (e) {
    ElMessage.error(t('inbox.detailFailed', { msg: e instanceof Error ? e.message : String(e) }))
  }
}

async function checkOne(): Promise<void> {
  if (!selectedAccount.value) return
  checkingOne.value = true
  try {
    await window.mailstack.accounts.check(selectedAccount.value.id)
    await loadMails()
    await store.refreshAccounts()
    ElMessage.success(t('common.refreshed'))
  } catch (e) {
    ElMessage.error(t('inbox.checkFailed', { msg: e instanceof Error ? e.message : String(e) }))
  } finally {
    checkingOne.value = false
  }
}

async function checkAll(): Promise<void> {
  checkingAll.value = true
  try {
    const r = await window.mailstack.accounts.checkAll()
    await store.refreshAccounts()
    if (selectedId.value) await loadMails()
    ElMessage.success(t('inbox.roundDone', { n: r.newCount }))
  } catch (e) {
    ElMessage.error(t('inbox.checkFailed', { msg: e instanceof Error ? e.message : String(e) }))
  } finally {
    checkingAll.value = false
  }
}

async function markAllRead(): Promise<void> {
  if (!selectedId.value) return
  await window.mailstack.mails.markAllRead(selectedId.value)
  await loadMails()
  await store.refreshAccounts()
}

async function removeMail(m: MailRow): Promise<void> {
  try {
    await window.mailstack.mails.delete(m.accountId, m.id, false)
    mails.value = mails.value.filter((x) => x.id !== m.id)
    if (!m.read) {
      const acc = store.accounts.find((a) => a.id === m.accountId)
      if (acc && acc.unread > 0) acc.unread--
    }
    if (selectedMailId.value === m.id) {
      detail.value = null
      selectedMailId.value = null
    }
    ElMessage.success(t('common.deleted'))
  } catch (e) {
    ElMessage.error(e instanceof Error ? e.message : String(e))
  }
}

async function toggleAccount(a: Account): Promise<void> {
  await window.mailstack.accounts.update(a.id, { enabled: a.enabled })
}

async function onAccountCmd(cmd: string, a: Account): Promise<void> {
  if (cmd === 'copy') {
    copyText(a.address)
  } else if (cmd === 'check') {
    try {
      await window.mailstack.accounts.check(a.id)
      await store.refreshAccounts()
      if (a.id === selectedId.value) await loadMails()
      ElMessage.success(t('common.refreshed'))
    } catch (e) {
      ElMessage.error(String(e instanceof Error ? e.message : e))
    }
  } else if (cmd === 'label') {
    try {
      const { value } = await ElMessageBox.prompt(t('inbox.labelField'), t('inbox.labelTitle'), {
        inputValue: a.label,
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel')
      })
      await window.mailstack.accounts.update(a.id, { label: value })
      a.label = value
    } catch {
      /* 取消 */
    }
  } else if (cmd === 'delete') {
    try {
      await ElMessageBox.confirm(
        t('inbox.confirmDeleteMsg', {
          address: a.address,
          remote: store.providerMap[a.provider]?.canDeleteAddress ? t('inbox.confirmDeleteRemote') : ''
        }),
        t('inbox.confirmDeleteTitle'),
        { type: 'warning', confirmButtonText: t('common.delete'), cancelButtonText: t('common.cancel') }
      )
    } catch {
      return
    }
    await window.mailstack.accounts.delete(a.id, true)
    if (selectedId.value === a.id) {
      selectedId.value = null
      mails.value = []
      detail.value = null
    }
    await store.refreshAccounts()
    ElMessage.success(t('common.deleted'))
  }
}

function copyText(txt: string): void {
  void navigator.clipboard.writeText(txt).then(() => ElMessage.success(t('common.copied')))
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleString(store.settings.locale, { hour12: false })
}

let offMailNew: (() => void) | null = null

onMounted(async () => {
  await store.init()
  const q = Number(route.query.account)
  const target = q && store.accounts.some((a) => a.id === q) ? q : store.accounts[0]?.id ?? null
  if (target) selectAccount(target)
  offMailNew = window.mailstack.on.mailNew(() => {
    void store.refreshAccounts()
    if (selectedId.value) void loadMails()
  })
})

onUnmounted(() => {
  offMailNew?.()
})

watch(
  () => store.accounts.length,
  () => {
    if (!selectedId.value && store.accounts.length) selectAccount(store.accounts[0].id)
  }
)
</script>

<style scoped>
.inbox {
  display: flex;
  gap: 12px;
  height: calc(100vh - 36px);
  margin: -18px -22px;
  padding: 18px 22px;
}

.account-panel {
  width: 300px;
  flex-shrink: 0;
  background: var(--panel);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  font-weight: 600;
  flex-shrink: 0;
}

.account-list {
  flex: 1;
  overflow: auto;
  padding: 6px;
}

.account-item {
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
  border: 1px solid transparent;
}

.account-item:hover {
  background: var(--panel-hover);
}

.account-item.active {
  background: var(--panel-active);
  border-color: var(--panel-active-border);
}

.account-item .row1 {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.account-item .addr {
  font-family: Consolas, monospace;
  font-size: 12.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-item .row2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-muted);
}

.account-item .prov {
  background: var(--tag-bg);
  border-radius: 3px;
  padding: 1px 5px;
}

.account-item .label-tag {
  background: var(--label-bg);
  color: var(--label-text);
  border-radius: 3px;
  padding: 1px 5px;
  max-width: 90px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 1;
}

.account-item .row2 :deep(.el-switch) {
  margin-left: auto;
  transform: scale(0.8);
}

.account-item .err {
  font-size: 11px;
  color: #f56c6c;
  margin-top: 3px;
}

.mail-panel {
  width: 360px;
  flex-shrink: 0;
  background: var(--panel);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.mail-list {
  flex: 1;
  overflow: auto;
  padding: 6px;
}

.mail-item {
  padding: 8px 10px;
  border-radius: 6px;
  cursor: pointer;
  border-bottom: 1px dashed var(--border-dashed);
}

.mail-item:hover {
  background: var(--panel-hover);
}

.mail-item.active {
  background: var(--panel-active);
}

.mail-item .row1 {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  align-items: center;
}

.mail-item .row1-right {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.mail-del {
  opacity: 0;
  transition: opacity 0.15s;
}

.mail-item:hover .mail-del {
  opacity: 1;
}

.mail-item .subject {
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  display: flex;
  align-items: center;
  gap: 4px;
}

.mail-item.unread .subject {
  font-weight: 700;
}

.mail-item .time {
  font-size: 11px;
  color: var(--text-muted);
  flex-shrink: 0;
}

.mail-item .row2 {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-top: 3px;
}

.mail-item .from {
  font-size: 11.5px;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mail-item .preview {
  font-size: 12px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}

.detail-panel {
  flex: 1;
  background: var(--panel);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  min-width: 0;
}

.detail-title {
  font-size: 14px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-meta {
  padding: 10px 14px;
  font-size: 12.5px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border);
  line-height: 1.8;
  flex-shrink: 0;
}

.empty-hint {
  align-items: center;
  justify-content: center;
  display: flex;
}

.dot {
  transform: scale(0.8);
}
</style>
