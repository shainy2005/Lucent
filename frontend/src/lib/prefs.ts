/** Small per-device interface preferences (not user data). */
export interface AppPrefs {
  sidebarCollapsed: boolean
  reduceMotion: boolean
  quizLength: number
}

const KEY = 'lucent-prefs'
export const defaultPrefs: AppPrefs = { sidebarCollapsed: false, reduceMotion: false, quizLength: 6 }

export function readPrefs(): AppPrefs {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<AppPrefs>
    return {
      sidebarCollapsed: parsed.sidebarCollapsed === true,
      reduceMotion: parsed.reduceMotion === true,
      quizLength: typeof parsed.quizLength === 'number' && parsed.quizLength >= 3 && parsed.quizLength <= 10
        ? Math.round(parsed.quizLength)
        : defaultPrefs.quizLength,
    }
  } catch {
    return defaultPrefs
  }
}

export function storePrefs(prefs: AppPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Preferences still apply for this session.
  }
}
