import { computed, ref } from 'vue'

const isDark = ref(false)
let initialized = false

function readSystemTheme() {
  try {
    const theme = uni.getAppBaseInfo().theme
    if (theme === 'dark' || theme === 'light') return theme === 'dark'
  }
  catch {}
  try {
    const theme = uni.getSystemInfoSync().theme
    if (theme === 'dark' || theme === 'light') return theme === 'dark'
  }
  catch {}
  // #ifdef H5
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
  }
  // #endif
  return false
}

function setDark(value: boolean) {
  isDark.value = value
}

export function refreshTheme() {
  setDark(readSystemTheme())
}

export function initTheme() {
  if (initialized) return
  initialized = true
  refreshTheme()
  if (typeof uni.onThemeChange === 'function') {
    uni.onThemeChange((res) => {
      setDark(res.theme === 'dark')
    })
  }
  // #ifdef H5
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', event => setDark(event.matches))
  }
  // #endif
}

export function useThemeClass() {
  initTheme()
  return computed(() => isDark.value ? 'theme-dark' : '')
}
