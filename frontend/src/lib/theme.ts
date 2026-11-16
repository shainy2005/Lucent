import type { ThemeColor, ThemeMode, ThemePalette, ThemeSettings } from './types'

/**
 * Themes are applied as two attributes on <html>: data-palette (one of eight
 * colour families) and data-theme (light/dark). Every surface, border, text,
 * input, selection and alert colour is a CSS token defined per palette and
 * mode in App.css, so a theme change restyles the whole application.
 */
export const defaultTheme: ThemeSettings = {
  mode: 'light',
  color: 'soft-blue',
  customAccent: '',
}

export const STORAGE_KEY = 'lucent-theme'

export const themePalettes: Record<ThemeColor, ThemePalette> = {
  'soft-blue': {
    label: 'Soft Blue',
    description: 'Clean and professional',
    light: ['#f5f8fd', '#eef3fb', '#ffffff', '#3768e0'],
    dark: ['#0f1522', '#121a29', '#172133', '#7da7ff'],
  },
  midnight: {
    label: 'Midnight',
    description: 'Elegant deep blue',
    light: ['#f3f5fa', '#1b2440', '#ffffff', '#3b4fb8'],
    dark: ['#0a0e1c', '#0d1226', '#131a33', '#8ea2ff'],
  },
  lavender: {
    label: 'Lavender',
    description: 'Soft, calm purple',
    light: ['#f8f6fd', '#f1edfb', '#ffffff', '#6b4fd1'],
    dark: ['#141122', '#18142a', '#1e1934', '#b4a0ff'],
  },
  sage: {
    label: 'Sage',
    description: 'Muted, restful green',
    light: ['#f5f8f5', '#ecf2ec', '#ffffff', '#2f7a57'],
    dark: ['#0f1612', '#121a15', '#17211b', '#77cfa2'],
  },
  rose: {
    label: 'Rose',
    description: 'Subtle, warm pink',
    light: ['#fcf6f7', '#f8ecef', '#ffffff', '#c0436a'],
    dark: ['#1a1013', '#1f1317', '#27181d', '#ff98b5'],
  },
  'warm-neutral': {
    label: 'Warm Neutral',
    description: 'Cream and beige for long reads',
    light: ['#faf7f1', '#f3eee3', '#fffdf9', '#8a5a2b'],
    dark: ['#17140f', '#1b1712', '#221d16', '#e0b27a'],
  },
  ocean: {
    label: 'Ocean',
    description: 'Fresh teal and blue',
    light: ['#f3f9fa', '#e8f3f5', '#ffffff', '#0b7d90'],
    dark: ['#0b1618', '#0e1b1e', '#122226', '#5ccfdf'],
  },
  graphite: {
    label: 'Graphite',
    description: 'Modern neutral grey',
    light: ['#f6f6f7', '#ededef', '#ffffff', '#2f3542'],
    dark: ['#111214', '#151619', '#1b1c20', '#c9ced8'],
  },
}

/** Theme ids from earlier Lucent versions, mapped to their closest new palette. */
const legacyColorIds: Record<string, ThemeColor> = {
  'sky-blue': 'soft-blue',
  'ocean-blue': 'ocean',
  mint: 'sage',
}

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function isThemeColor(value: unknown): value is ThemeColor {
  return typeof value === 'string' && Object.hasOwn(themePalettes, value)
}

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
}

export function normalizeHex(value: string): string | null {
  const trimmed = value.trim()
  if (isHexColor(trimmed)) return trimmed
  if (/^[\da-f]{6}$/i.test(trimmed)) return `#${trimmed}`
  return null
}

export function contrastTextColor(hexColor: string) {
  const channels = hexColor.slice(1).match(/.{2}/g)?.map((channel) => parseInt(channel, 16) / 255) ?? [0, 0, 0]
  const luminance = channels
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0)
  return luminance > 0.36 ? '#111827' : '#ffffff'
}

export function readStoredTheme(): ThemeSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return defaultTheme
    const parsed = JSON.parse(saved) as Partial<ThemeSettings> & { color?: string }
    const migrated = typeof parsed.color === 'string' ? (legacyColorIds[parsed.color] ?? parsed.color) : undefined
    return {
      mode: isThemeMode(parsed.mode) ? parsed.mode : defaultTheme.mode,
      color: isThemeColor(migrated) ? migrated : defaultTheme.color,
      customAccent: isHexColor(parsed.customAccent) ? parsed.customAccent : '',
    }
  } catch {
    return defaultTheme
  }
}

export function storeTheme(theme: ThemeSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(theme))
  } catch {
    // Storage can be unavailable (private mode); the theme still applies now.
  }
}

export function resolveMode(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'system') return mode
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: ThemeSettings, animate = false) {
  const root = document.documentElement
  const resolved = resolveMode(theme.mode)
  if (animate) {
    root.classList.add('theme-transition')
    window.setTimeout(() => root.classList.remove('theme-transition'), 450)
  }
  root.dataset.theme = resolved
  root.dataset.palette = theme.color
  root.style.colorScheme = resolved
  if (isHexColor(theme.customAccent)) {
    root.style.setProperty('--accent', theme.customAccent)
    root.style.setProperty('--on-accent', contrastTextColor(theme.customAccent))
  } else {
    root.style.removeProperty('--accent')
    root.style.removeProperty('--on-accent')
  }
  return { resolved }
}
