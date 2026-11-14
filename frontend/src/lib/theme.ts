import type { ThemeColor, ThemeMode, ThemePalette, ThemeSettings } from './types'

export const defaultTheme: ThemeSettings = {
  mode: 'system',
  color: 'sky-blue',
  customAccent: '',
}

export const themePalettes: Record<ThemeColor, ThemePalette> = {
  'sky-blue': { label: 'Sky Blue', tint: '#78aef1', lightAccent: '#356fe6', darkAccent: '#8cb8ff' },
  'ocean-blue': { label: 'Ocean Blue', tint: '#1986a8', lightAccent: '#087894', darkAccent: '#55c7d7' },
  lavender: { label: 'Lavender', tint: '#9172db', lightAccent: '#6848c8', darkAccent: '#b19aff' },
  mint: { label: 'Mint', tint: '#3aa982', lightAccent: '#187a61', darkAccent: '#69d7ad' },
  rose: { label: 'Rose', tint: '#d7778b', lightAccent: '#bd4f69', darkAccent: '#ff9aae' },
  'warm-neutral': { label: 'Warm Neutral', tint: '#aa8a63', lightAccent: '#82613b', darkAccent: '#d0ad7b' },
  midnight: { label: 'Midnight', tint: '#456384', lightAccent: '#304e72', darkAccent: '#99b9e2' },
}

const legacyThemeColors: Record<ThemeColor, string> = {
  'sky-blue': '#4f7cff',
  'ocean-blue': '#0969da',
  lavender: '#8a6df0',
  mint: '#2fae89',
  rose: '#ec6d74',
  'warm-neutral': '#8f7656',
  midnight: '#1b2b3d',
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
  return luminance > 0.179 ? '#17253a' : '#ffffff'
}

export function readStoredTheme(): ThemeSettings {
  try {
    const saved = localStorage.getItem('lucent-theme')
    if (!saved) return defaultTheme
    const parsed = JSON.parse(saved) as Partial<ThemeSettings>
    const color = isThemeColor(parsed.color) ? parsed.color : defaultTheme.color
    const legacyAccent = parsed.customAccent === legacyThemeColors[color]
    return {
      mode: isThemeMode(parsed.mode) ? parsed.mode : defaultTheme.mode,
      color,
      customAccent: !legacyAccent && isHexColor(parsed.customAccent) ? parsed.customAccent : '',
    }
  } catch {
    return defaultTheme
  }
}

export function applyTheme(theme: ThemeSettings) {
  const root = document.documentElement
  const palette = themePalettes[theme.color]
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  const resolved = theme.mode === 'system' ? (mediaQuery.matches ? 'dark' : 'light') : theme.mode
  const accent = isHexColor(theme.customAccent)
    ? theme.customAccent
    : resolved === 'dark'
      ? palette.darkAccent
      : palette.lightAccent

  root.dataset.theme = resolved
  root.dataset.palette = theme.color
  root.style.colorScheme = resolved
  root.style.setProperty('--palette-tint', palette.tint)
  root.style.setProperty('--color-accent', accent)
  root.style.setProperty('--color-accent-foreground', contrastTextColor(accent))
  return { resolved, accent }
}
