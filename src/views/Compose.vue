<template>
  <div>
    <h2 class="page-title">{{ t('compose.title') }}</h2>

    <el-alert
      type="info"
      :closable="false"
      style="max-width: 860px; margin: 0 auto 16px"
      :title="t('compose.alert')"
    />

    <!-- 无可发账号 -->
    <el-card v-if="!sendableAccounts.length" shadow="never" style="max-width: 860px; margin: 0 auto">
      <el-empty :description="t('compose.noSendable')">
        <el-button type="primary" @click="$router.push('/batch')">{{ t('dashboard.registerNew') }}</el-button>
      </el-empty>
    </el-card>

    <!-- 写邮件主卡片 -->
    <div
      v-else
      class="compose-card"
      @keydown.ctrl.enter.prevent="send"
    >
      <!-- 收件人 -->
      <div class="mail-row">
        <span class="row-label">{{ t('compose.to') }}</span>
        <div class="chip-box" @click="focusInput(toInputRef)">
          <span
            v-for="(r, i) in toList"
            :key="'t' + i"
            class="chip"
            :class="{ invalid: !r.valid }"
            :title="r.valid ? '' : t('compose.invalidRecipient')"
          >
            {{ r.text }}
            <el-icon class="chip-x" @click.stop="removeChip(toList, i)"><Close /></el-icon>
          </span>
          <input
            ref="toInputRef"
            v-model="toInput"
            class="chip-input"
            :placeholder="toList.length ? '' : t('compose.toPh')"
            @keydown.enter.prevent="addChip(toList, toInput)"
            @keydown.backspace="backspaceChip(toList, toInput)"
            @paste="pasteChips($event, toList)"
          />
        </div>
        <span class="row-actions">
          <el-button v-if="!showCc" link size="small" @click="showCc = true">{{ t('compose.addCc') }}</el-button>
          <el-button v-if="!showBcc" link size="small" @click="showBcc = true">{{ t('compose.addBcc') }}</el-button>
        </span>
      </div>

      <!-- 抄送 -->
      <div v-if="showCc" class="mail-row">
        <span class="row-label">{{ t('compose.cc') }}</span>
        <div class="chip-box" @click="focusInput(ccInputRef)">
          <span
            v-for="(r, i) in ccList"
            :key="'c' + i"
            class="chip"
            :class="{ invalid: !r.valid }"
          >
            {{ r.text }}
            <el-icon class="chip-x" @click.stop="removeChip(ccList, i)"><Close /></el-icon>
          </span>
          <input
            ref="ccInputRef"
            v-model="ccInput"
            class="chip-input"
            :placeholder="ccList.length ? '' : t('compose.toPh')"
            @keydown.enter.prevent="addChip(ccList, ccInput)"
            @keydown.backspace="backspaceChip(ccList, ccInput)"
            @paste="pasteChips($event, ccList)"
          />
        </div>
        <span class="row-actions">
          <el-button link size="small" @click="showCc = false">{{ t('common.delete') }}</el-button>
        </span>
      </div>

      <!-- 密送 -->
      <div v-if="showBcc" class="mail-row">
        <span class="row-label">{{ t('compose.bcc') }}</span>
        <div class="chip-box" @click="focusInput(bccInputRef)">
          <span
            v-for="(r, i) in bccList"
            :key="'b' + i"
            class="chip"
            :class="{ invalid: !r.valid }"
          >
            {{ r.text }}
            <el-icon class="chip-x" @click.stop="removeChip(bccList, i)"><Close /></el-icon>
          </span>
          <input
            ref="bccInputRef"
            v-model="bccInput"
            class="chip-input"
            :placeholder="bccList.length ? '' : t('compose.toPh')"
            @keydown.enter.prevent="addChip(bccList, bccInput)"
            @keydown.backspace="backspaceChip(bccList, bccInput)"
            @paste="pasteChips($event, bccList)"
          />
        </div>
        <span class="row-actions">
          <el-button link size="small" @click="showBcc = false">{{ t('common.delete') }}</el-button>
        </span>
      </div>

      <!-- 主题 -->
      <div class="mail-row subject-row">
        <input v-model="subject" class="subject-input" :placeholder="t('compose.subjectPh')" />
      </div>

      <!-- 工具栏 -->
      <div class="toolbar" @mousedown.prevent>
        <button class="tb" :title="t('compose.ttBold')" @click="exec('bold')"><b>B</b></button>
        <button class="tb i" :title="t('compose.ttItalic')" @click="exec('italic')"><i>I</i></button>
        <button class="tb u" :title="t('compose.ttUnderline')" @click="exec('underline')"><u>U</u></button>
        <button class="tb s" :title="t('compose.ttStrike')" @click="exec('strikeThrough')"><s>S</s></button>
        <span class="tb-sep" />
        <el-color-picker
          v-model="textColor"
          size="small"
          :predefine="PRESET_COLORS"
          :title="t('compose.ttColor')"
          @change="(c: string | null) => execWithRestore(() => execCmd('foreColor', c ?? '#333333'))"
        />
        <el-dropdown trigger="click" @command="onFontSize">
          <button class="tb" :title="t('compose.ttSize')">{{ t('compose.ttSize') }}<el-icon><ArrowDown /></el-icon></button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="2">{{ t('compose.sizeSmall') }}</el-dropdown-item>
              <el-dropdown-item command="3">{{ t('compose.sizeNormal') }}</el-dropdown-item>
              <el-dropdown-item command="5">{{ t('compose.sizeLarge') }}</el-dropdown-item>
              <el-dropdown-item command="6">{{ t('compose.sizeHuge') }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <span class="tb-sep" />
        <button class="tb" :title="t('compose.ttUl')" @click="exec('insertUnorderedList')">≡•</button>
        <button class="tb" :title="t('compose.ttOl')" @click="exec('insertOrderedList')">≡1</button>
        <button class="tb q" :title="t('compose.ttQuote')" @click="execWithRestore(() => execCmd('formatBlock', 'blockquote'))">❝</button>
        <button class="tb" :title="t('compose.ttLink')" @click="insertLink"><el-icon><Link /></el-icon></button>
        <button class="tb" :title="t('compose.ttClear')" @click="exec('removeFormat')">T×</button>
        <span class="tb-sep" />
        <el-dropdown trigger="click" @command="insertTemplate">
          <button class="tb" :title="t('compose.template')"><el-icon><Document /></el-icon><el-icon><ArrowDown /></el-icon></button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="verify">{{ t('compose.tplVerify') }}</el-dropdown-item>
              <el-dropdown-item command="notice">{{ t('compose.tplNotice') }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <span class="tb-sep" />
        <button
          class="tb"
          :class="{ disabled: !canAttach }"
          :title="canAttach ? t('compose.attach') : t('compose.attachUnsupported')"
          :disabled="!canAttach"
          @click="pickFiles"
        >
          <el-icon><Paperclip /></el-icon>
        </button>
        <span class="tb-flex" />
        <button
          class="tb mode"
          :title="mode === 'rich' ? t('compose.ttSource') : t('compose.ttRich')"
          @click="toggleMode"
        >
          {{ mode === 'rich' ? '</>' : t('compose.richText') }}
        </button>
      </div>

      <!-- 附件列表 -->
      <div v-if="attachments.length" class="attach-list">
        <div v-for="(a, i) in attachments" :key="a.name + i" class="attach-item" :title="a.name">
          <el-icon><Document /></el-icon>
          <span class="attach-name">{{ a.name }}</span>
          <span class="attach-size">{{ formatSize(a.size) }}</span>
          <el-icon class="chip-x" @click="removeAttachment(i)"><Close /></el-icon>
        </div>
        <span class="attach-total">{{ t('compose.attachTotal') }} {{ formatSize(totalAttachSize) }}</span>
      </div>

      <!-- 编辑区 -->
      <div
        class="editor-zone"
        :class="{ dragging }"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <input
          ref="fileInputRef"
          type="file"
          multiple
          style="display: none"
          @change="onFileChange"
        />
        <div
          v-if="mode === 'rich'"
          ref="editorRef"
          class="editor"
          contenteditable="true"
          :data-placeholder="t('compose.bodyPh')"
          @input="onEditorInput"
          @keyup="saveSelection"
          @mouseup="saveSelection"
        />
        <el-input
          v-else
          v-model="htmlSource"
          type="textarea"
          :rows="15"
          class="source-area"
          spellcheck="false"
        />
        <div class="meta-line">
          <span>{{ contentLen }} {{ t('compose.chars') }}</span>
          <span class="hint">{{ t('compose.shortcutHint') }}</span>
        </div>
      </div>

      <!-- 底部操作栏 -->
      <div class="compose-footer">
        <el-select v-model="accountId" class="from-select" size="default">
          <template #prefix>
            <span class="from-label">{{ t('compose.from') }}</span>
          </template>
          <el-option
            v-for="a in sendableAccounts"
            :key="a.id"
            :value="a.id"
            :label="`${a.address}（${providerShort(a.provider)}）`"
          />
        </el-select>
        <span class="footer-flex" />
        <el-checkbox v-model="isPlain" size="small" :disabled="mode === 'html'">
          {{ t('compose.plainTextSend') }}
        </el-checkbox>
        <el-button :icon="Delete" text @click="discard">{{ t('compose.discard') }}</el-button>
        <el-button type="primary" :loading="sending" class="send-btn" @click="send">
          {{ t('compose.send') }} <el-icon><Promotion /></el-icon>
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, Close, Delete, Document, Link, Paperclip, Promotion } from '@element-plus/icons-vue'
import { useAppStore } from '../stores/app'
import { friendlyError } from '../utils/errors'

interface Chip {
  text: string
  valid: boolean
}

interface AttachmentItem {
  name: string
  type: string
  size: number
  dataBase64: string
}

const store = useAppStore()
const { t } = useI18n()

const toList = ref<Chip[]>([])
const ccList = ref<Chip[]>([])
const bccList = ref<Chip[]>([])
const toInput = ref('')
const ccInput = ref('')
const bccInput = ref('')
const toInputRef = ref<HTMLInputElement | null>(null)
const ccInputRef = ref<HTMLInputElement | null>(null)
const bccInputRef = ref<HTMLInputElement | null>(null)
const showCc = ref(false)
const showBcc = ref(false)

const subject = ref('')
const mode = ref<'rich' | 'html'>('rich')
const editorRef = ref<HTMLElement | null>(null)
const htmlSource = ref('')
const textColor = ref('#409EFF')
const isPlain = ref(false)
const contentLen = ref(0)

const accountId = ref<number | null>(null)
const sending = ref(false)

const attachments = ref<AttachmentItem[]>([])
const dragging = ref(false)
const fileInputRef = ref<HTMLInputElement | null>(null)

const ATTACH_LIMIT = 50 * 1024 * 1024
const totalAttachSize = computed(() => attachments.value.reduce((s, a) => s + a.size, 0))
const canAttach = computed(() => !!accountId.value && !!store.providerMap[currentProvider.value]?.canAttach)
const currentProvider = computed(
  () => sendableAccounts.value.find((a) => a.id === accountId.value)?.provider ?? ''
)

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
const PRESET_COLORS = ['#333333', '#409EFF', '#00B96B', '#F53F3F', '#FF8800', '#7C6CF0']

const sendableAccounts = computed(() => store.accounts.filter((a) => store.providerMap[a.provider]?.canSend))

function providerShort(id: string): string {
  return t(`providers.${id}.name`).split(/[ (]/)[0]
}

// ---------- 收件人芯片 ----------
// 模板传入的是解包后的响应式数组，直接操作即可保持响应性

function focusInput(el: HTMLInputElement | null): void {
  el?.focus()
}

function addChip(list: Chip[], raw: string): void {
  const parts = raw
    .split(/[,;，；\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return
  for (const p of parts) {
    if (!list.some((c) => c.text.toLowerCase() === p.toLowerCase())) {
      list.push({ text: p, valid: EMAIL_RE.test(p) })
    }
  }
  toInput.value = ''
  ccInput.value = ''
  bccInput.value = ''
}

function removeChip(list: Chip[], index: number): void {
  list.splice(index, 1)
}

function backspaceChip(list: Chip[], input: HTMLInputElement | null): void {
  if (input?.value) return
  list.pop()
}

function pasteChips(e: ClipboardEvent, list: Chip[]): void {
  const text = e.clipboardData?.getData('text') ?? ''
  if (!text) return
  e.preventDefault()
  addChip(list, text)
}

// ---------- 富文本编辑 ----------

let savedRange: Range | null = null

function saveSelection(): void {
  const sel = window.getSelection()
  if (sel && sel.rangeCount && editorRef.value?.contains(sel.anchorNode)) {
    savedRange = sel.getRangeAt(0).cloneRange()
  }
}

function restoreSelection(): void {
  editorRef.value?.focus()
  const sel = window.getSelection()
  if (savedRange && sel) {
    sel.removeAllRanges()
    sel.addRange(savedRange)
  }
}

function execCmd(cmd: string, val?: string): void {
  document.execCommand(cmd, false, val)
  onEditorInput()
}

function exec(cmd: string): void {
  restoreSelection()
  execCmd(cmd)
}

function execWithRestore(fn: () => void): void {
  restoreSelection()
  fn()
}

function onFontSize(size: string): void {
  restoreSelection()
  execCmd('fontSize', size)
}

function insertLink(): void {
  void ElMessageBox.prompt(t('compose.linkPromptTitle'), t('compose.ttLink'), {
    inputValue: 'https://',
    inputPattern: /^https?:\/\//,
    inputErrorMessage: t('compose.linkInvalid'),
    confirmButtonText: t('common.confirm'),
    cancelButtonText: t('common.cancel')
  })
    .then(({ value }) => {
      restoreSelection()
      const sel = window.getSelection()
      const selectedText = sel?.toString() ?? ''
      if (selectedText) {
        execCmd('createLink', value)
      } else {
        execCmd(
          'insertHTML',
          `<a href="${value}">${value}</a>`
        )
      }
    })
    .catch(() => {})
}

const TPL_VERIFY = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e5e5;border-radius:8px">
<h2 style="color:#333;margin-top:0">您的验证码</h2>
<p>您好，</p>
<p>您的验证码为：<span style="font-size:28px;font-weight:bold;color:#409EFF;letter-spacing:4px">483920</span></p>
<p>验证码 5 分钟内有效，请勿泄露给他人。</p>
<p style="color:#999;font-size:12px">如非本人操作，请忽略此邮件。</p>
</div>`

const TPL_NOTICE = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e5e5e5;border-radius:8px">
<h3 style="color:#333;margin-top:0">系统通知</h3>
<p>您好，</p>
<p>您有一条新的系统通知，请登录查看详情。</p>
<p style="color:#999;font-size:12px">此邮件由系统自动发送，请勿回复。</p>
</div>`

function insertTemplate(name: string): void {
  const tpl = name === 'verify' ? TPL_VERIFY : TPL_NOTICE
  if (mode.value === 'html') {
    htmlSource.value = htmlSource.value + '\n' + tpl
    return
  }
  restoreSelection()
  execCmd('insertHTML', tpl)
}

function toggleMode(): void {
  if (mode.value === 'rich') {
    htmlSource.value = editorRef.value?.innerHTML ?? ''
    mode.value = 'html'
  } else {
    mode.value = 'rich'
    void nextTick(() => {
      if (editorRef.value) editorRef.value.innerHTML = htmlSource.value
      onEditorInput()
    })
  }
}

function onEditorInput(): void {
  contentLen.value = (editorRef.value?.innerText ?? '').replace(/\s/g, '').length
}

// ---------- 附件 ----------

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function pickFiles(): void {
  fileInputRef.value?.click()
}

function onFileChange(e: Event): void {
  const files = (e.target as HTMLInputElement).files
  if (files?.length) void addFiles(Array.from(files))
  ;(e.target as HTMLInputElement).value = ''
}

function onDrop(e: DragEvent): void {
  dragging.value = false
  if (!canAttach.value) return
  const files = Array.from(e.dataTransfer?.files ?? [])
  if (files.length) void addFiles(files)
}

async function addFiles(files: File[]): Promise<void> {
  let addSize = 0
  for (const f of files) addSize += f.size
  if (totalAttachSize.value + addSize > ATTACH_LIMIT) {
    ElMessage.error(t('compose.attachTooLarge'))
    return
  }
  for (const f of files) {
    try {
      attachments.value.push({
        name: f.name,
        type: f.type || 'application/octet-stream',
        size: f.size,
        dataBase64: await fileToBase64(f)
      })
    } catch {
      ElMessage.error(t('compose.attachFailRead'))
    }
  }
}

async function fileToBase64(f: File): Promise<string> {
  const bytes = new Uint8Array(await f.arrayBuffer())
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function removeAttachment(index: number): void {
  attachments.value.splice(index, 1)
}

// ---------- 发送 ----------

function htmlToText(html: string): string {
  const el = document.createElement('div')
  el.innerHTML = html
  return el.innerText
}

function stripTags(html: string): string {
  return htmlToText(html).trim()
}

async function send(): Promise<void> {
  const all = [...toList.value, ...ccList.value, ...bccList.value]
  const invalid = all.filter((r) => !r.valid)
  if (invalid.length) {
    ElMessage.error(t('compose.invalidRecipients', { list: invalid.map((r) => r.text).join(', ') }))
    return
  }
  if (!all.length) {
    ElMessage.warning(t('compose.noRecipients'))
    return
  }
  if (!accountId.value) {
    ElMessage.warning(t('compose.noSendable'))
    return
  }
  let content: string
  if (mode.value === 'html') {
    content = htmlSource.value
  } else {
    content = editorRef.value?.innerHTML ?? ''
  }
  const finalContent = isPlain.value ? htmlToText(content) : content
  if (!stripTags(finalContent)) {
    ElMessage.warning(t('compose.emptyBody'))
    return
  }
  let finalSubject = subject.value.trim()
  if (!finalSubject) {
    try {
      await ElMessageBox.confirm(t('compose.emptySubjectConfirm'), t('compose.title'), {
        type: 'warning',
        confirmButtonText: t('common.confirm'),
        cancelButtonText: t('common.cancel')
      })
    } catch {
      return
    }
  }
  finalSubject = finalSubject || t('common.noSubject')

  sending.value = true
  const ok: string[] = []
  const failed: Array<{ addr: string; err: string }> = []
  const attachPayload = attachments.value.map((a) => ({
    name: a.name,
    type: a.type,
    dataBase64: a.dataBase64
  }))
  for (const r of all) {
    try {
      await window.mailstack.send.mail({
        accountId: accountId.value!,
        to: r.text,
        subject: finalSubject,
        content: finalContent,
        isHtml: !isPlain.value,
        attachments: attachPayload.length ? attachPayload : undefined
      })
      ok.push(r.text)
    } catch (e) {
      failed.push({ addr: r.text, err: e instanceof Error ? e.message : String(e) })
    }
  }
  sending.value = false

  if (!failed.length) {
    ElMessage.success(t('compose.sendResult', { ok: ok.length, fail: 0 }))
    resetDraft()
    return
  }
  ElMessage.warning(t('compose.sendResult', { ok: ok.length, fail: failed.length }))
  const detail = failed
    .map((f) => `${f.addr} — ${friendlyError(f.err, (k) => t(k))}`)
    .join('\n')
  void ElMessageBox.alert(detail, t('compose.failedDetail'), {
    confirmButtonText: t('common.confirm'),
    customStyle: { maxWidth: '560px' }
  })
  // 移除已成功的收件人，保留失败的便于重发
  const okSet = new Set(ok.map((a) => a.toLowerCase()))
  toList.value = toList.value.filter((r) => !okSet.has(r.text.toLowerCase()))
  ccList.value = ccList.value.filter((r) => !okSet.has(r.text.toLowerCase()))
  bccList.value = bccList.value.filter((r) => !okSet.has(r.text.toLowerCase()))
}

function resetDraft(): void {
  toList.value = []
  ccList.value = []
  bccList.value = []
  toInput.value = ccInput.value = bccInput.value = ''
  subject.value = ''
  htmlSource.value = ''
  attachments.value = []
  if (editorRef.value) editorRef.value.innerHTML = ''
  contentLen.value = 0
}

async function discard(): Promise<void> {
  try {
    await ElMessageBox.confirm(t('compose.discardConfirm'), t('compose.discard'), {
      type: 'warning',
      confirmButtonText: t('common.confirm'),
      cancelButtonText: t('common.cancel')
    })
  } catch {
    return
  }
  resetDraft()
  ElMessage.success(t('common.deleted'))
}

onMounted(async () => {
  await store.init()
  if (sendableAccounts.value.length) accountId.value = sendableAccounts.value[0].id
  document.execCommand('styleWithCSS', false, 'true')
})
</script>

<style scoped>
.compose-card {
  max-width: 860px;
  margin: 0 auto;
  background: var(--panel);
  border-radius: 12px;
  border: 1px solid var(--border);
  overflow: hidden;
}

.mail-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 18px;
  border-bottom: 1px solid var(--border);
}

.row-label {
  width: 52px;
  flex-shrink: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 30px;
  text-align: right;
}

.chip-box {
  flex: 1;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  min-height: 30px;
  cursor: text;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  border-radius: 12px;
  padding: 2px 10px;
  font-size: 12.5px;
  font-family: Consolas, monospace;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chip.invalid {
  background: #fef0f0;
  color: #f56c6c;
  text-decoration: line-through;
}

html.dark .chip.invalid {
  background: #3a2020;
}

.chip-x {
  cursor: pointer;
  font-size: 12px;
  opacity: 0.7;
}

.chip-x:hover {
  opacity: 1;
}

.chip-input {
  flex: 1;
  min-width: 160px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 13.5px;
  height: 28px;
}

.row-actions {
  flex-shrink: 0;
  line-height: 30px;
  display: flex;
  gap: 2px;
}

.subject-row {
  padding: 12px 18px;
}

.subject-input {
  flex: 1;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
}

.subject-input::placeholder,
.chip-input::placeholder {
  color: var(--text-faint);
}

/* 工具栏 */
.toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--panel);
  position: sticky;
  top: 0;
  z-index: 2;
  flex-wrap: wrap;
}

.tb {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  width: 30px;
  height: 28px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13.5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 1px;
  padding: 0;
  font-family: Georgia, serif;
}

.tb:hover {
  background: var(--panel-hover);
  color: var(--el-color-primary);
}

.tb.mode {
  width: auto;
  padding: 0 8px;
  font-family: Consolas, monospace;
  font-size: 12px;
}

.toolbar :deep(.el-dropdown) {
  width: auto;
}

.toolbar :deep(.el-dropdown > .tb) {
  width: auto;
  padding: 0 8px;
  font-family: inherit;
  font-size: 12.5px;
  gap: 2px;
}

.tb.i {
  font-style: italic;
}

.tb.u {
  text-decoration: underline;
}

.tb.s {
  text-decoration: line-through;
}

.tb-sep {
  width: 1px;
  height: 18px;
  background: var(--border);
  margin: 0 6px;
}

.tb-flex {
  flex: 1;
}

.toolbar :deep(.el-color-picker__trigger) {
  width: 28px;
  height: 28px;
  border-radius: 6px;
}

/* 编辑区 */
/* 附件列表 */
.attach-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--border);
  background: var(--panel-hover);
  align-items: center;
}

.attach-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: 6px;
  padding: 4px 10px;
  font-size: 12px;
  max-width: 240px;
}

.attach-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
}

.attach-size {
  color: var(--text-muted);
  flex-shrink: 0;
}

.attach-total {
  font-size: 11.5px;
  color: var(--text-muted);
  margin-left: 4px;
}

.tb.disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.tb.disabled:hover {
  background: transparent;
  color: var(--text-secondary);
}

.editor-zone {
  position: relative;
}

.editor-zone.dragging::after {
  content: '';
  position: absolute;
  inset: 0;
  border: 2px dashed var(--el-color-primary);
  border-radius: 4px;
  background: var(--el-color-primary-light-9);
  opacity: 0.5;
  pointer-events: none;
  z-index: 3;
}

.editor {
  min-height: 300px;
  max-height: 480px;
  overflow: auto;
  padding: 18px 20px;
  outline: none;
  font-size: 14px;
  line-height: 1.7;
  color: var(--text);
}

.editor:empty::before {
  content: attr(data-placeholder);
  color: var(--text-faint);
  pointer-events: none;
}

.editor :deep(blockquote) {
  border-left: 3px solid var(--el-color-primary-light-7);
  margin: 8px 0;
  padding: 2px 12px;
  color: var(--text-secondary);
}

.editor :deep(a) {
  color: var(--el-color-primary);
}

.source-area :deep(textarea) {
  font-family: Consolas, monospace;
  font-size: 12.5px;
}

.meta-line {
  display: flex;
  justify-content: space-between;
  padding: 4px 20px 8px;
  font-size: 11.5px;
  color: var(--text-faint);
  border-top: 1px dashed var(--border-dashed);
}

/* 底部 */
.compose-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border-top: 1px solid var(--border);
  background: var(--panel);
}

.from-select {
  width: 320px;
}

.from-label {
  font-size: 12px;
  color: var(--text-muted);
  margin-right: 6px;
}

.footer-flex {
  flex: 1;
}

.send-btn {
  min-width: 96px;
}
</style>
