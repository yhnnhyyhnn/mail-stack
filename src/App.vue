<template>
  <el-config-provider :locale="epLocale">
    <div class="layout">
      <aside class="sidebar">
        <div class="brand">
          <span class="logo">M</span>
          MailStack
        </div>
        <nav>
          <router-link to="/"><el-icon><Odometer /></el-icon>{{ t('nav.dashboard') }}</router-link>
          <router-link to="/inbox">
            <el-icon><Message /></el-icon>{{ t('nav.inbox') }}
            <el-badge v-if="store.totalUnread > 0" :value="store.totalUnread" :max="99" class="nav-badge" />
          </router-link>
          <router-link to="/batch"><el-icon><Plus /></el-icon>{{ t('nav.batch') }}</router-link>
          <router-link to="/compose"><el-icon><Promotion /></el-icon>{{ t('nav.compose') }}</router-link>
          <router-link to="/settings"><el-icon><Setting /></el-icon>{{ t('nav.settings') }}</router-link>
        </nav>
        <div class="spacer" />
        <div class="footer-note">{{ t('nav.footer') }}</div>
      </aside>
      <main class="main">
        <router-view />
      </main>
    </div>
  </el-config-provider>
</template>

<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import zhTw from 'element-plus/es/locale/lang/zh-tw'
import en from 'element-plus/es/locale/lang/en'
import ja from 'element-plus/es/locale/lang/ja'
import { useAppStore } from './stores/app'
import { setLocale } from './i18n'
import { applyTheme, watchSystemTheme } from './composables/theme'

const store = useAppStore()
const { t } = useI18n()

const EP_LOCALES = {
  'zh-CN': zhCn,
  'zh-TW': zhTw,
  'en-US': en,
  'ja-JP': ja
} as const

const epLocale = computed(() => EP_LOCALES[store.settings.locale] ?? zhCn)

watch(
  () => [store.settings.locale, store.settings.theme, store.settings.accent],
  ([locale, theme, accent]) => {
    setLocale(locale)
    applyTheme(theme, accent)
  }
)

onMounted(() => {
  void store.init()
  watchSystemTheme()
})
</script>

<style scoped>
.nav-badge {
  margin-left: 6px;
  transform: scale(0.85);
}
</style>
