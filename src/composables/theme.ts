import type { AccentId, ThemeMode } from '@shared/types'

/** 主题色定义 */
export const ACCENTS: Record<AccentId, { label: string; color: string }> = {
  blue: { label: 'Blue', color: '#409EFF' },
  green: { label: 'Green', color: '#00B96B' },
  purple: { label: 'Purple', color: '#7C6CF0' },
  orange: { label: 'Orange', color: '#FF8800' },
  red: { label: 'Red', color: '#F53F3F' }
}

export const THEME_MODES: Array<{ value: ThemeMode; labelKey: string }> = [
  { value: 'light', labelKey: 'settings.themeLight' },
  { value: 'dark', labelKey: 'settings.themeDark' },
  { value: 'system', labelKey: 'settings.themeSystem' }
]

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16)
  ]
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${c(r)}${c(g)}${c(b)}`
}

/** 向目标色混合（ratio 为目标色占比） */
function mix(hex: string, target: [number, number, number], ratio: number): string {
  const [r, g, b] = hexToRgb(hex)
  return rgbToHex(
    r + (target[0] - r) * ratio,
    g + (target[1] - g) * ratio,
    b + (target[2] - b) * ratio
  )
}

let currentMode: ThemeMode = 'system'
let currentAccent: AccentId = 'blue'
let mediaQuery: MediaQueryList | null = null
let mediaHandler: (() => void) | null = null

/** 应用主题色：覆盖 Element Plus 的 --el-color-primary 系列 */
function applyAccentVars(): void {
  const base = ACCENTS[currentAccent].color
  const root = document.documentElement
  const dark = root.classList.contains('dark')
  // Element Plus light-N 在浅色下向白混合，在深色下向 #141414 混合
  const target: [number, number, number] = dark ? [20, 20, 20] : [255, 255, 255]
  root.style.setProperty('--el-color-primary', base)
  root.style.setProperty('--el-color-primary-dark-2', mix(base, [0, 0, 0], 0.2))
  root.style.setProperty('--el-color-primary-light-3', mix(base, target, 0.3))
  root.style.setProperty('--el-color-primary-light-5', mix(base, target, 0.5))
  root.style.setProperty('--el-color-primary-light-7', mix(base, target, 0.7))
  root.style.setProperty('--el-color-primary-light-8', mix(base, target, 0.8))
  root.style.setProperty('--el-color-primary-light-9', mix(base, target, 0.9))
}

function applyModeClass(): void {
  const dark =
    currentMode === 'dark' ||
    (currentMode === 'system' && !!mediaQuery?.matches)
  document.documentElement.classList.toggle('dark', dark)
}

export function applyTheme(mode: ThemeMode, accent: AccentId): void {
  currentMode = mode
  currentAccent = accent
  applyModeClass()
  applyAccentVars()
}

/** 跟随系统模式：监听系统深浅色变化 */
export function watchSystemTheme(): void {
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  mediaHandler = () => {
    if (currentMode === 'system') {
      applyModeClass()
      applyAccentVars()
    }
  }
  mediaQuery.addEventListener('change', mediaHandler)
}
