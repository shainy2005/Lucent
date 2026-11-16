import { useEffect, useState } from 'react'
import { Check, Monitor, Moon, RefreshCw, RotateCcw, Sun } from 'lucide-react'
import { API_BASE } from '../lib/api'
import { defaultPrefs, type AppPrefs } from '../lib/prefs'
import { defaultTheme, isHexColor, normalizeHex, resolveMode, themePalettes } from '../lib/theme'
import type { ThemeColor, ThemeMode, ThemeSettings } from '../lib/types'
import { useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { useFeedback } from '../ui/feedback'
import { PageHeader, Segmented, Switch } from '../ui/primitives'

function ThemeCard({ id, active, mode, onSelect }: { id: ThemeColor; active: boolean; mode: 'light' | 'dark'; onSelect: () => void }) {
  const palette = themePalettes[id]
  return (
    <button type="button" role="radio" aria-checked={active} className="theme-option" onClick={onSelect}>
      {/* The preview carries its own palette attributes, so it renders with that theme's real tokens. */}
      <div className="theme-preview" data-palette={id} data-theme={mode} aria-hidden="true">
        <div className="theme-preview-side"><i /><i className="on" /><i /><i /></div>
        <div className="theme-preview-main">
          <div className="theme-preview-card"><i /><i /><i /></div>
          <div className="theme-preview-btn" />
        </div>
      </div>
      <span className="theme-option-label">
        <span>
          <strong>{palette.label}</strong>
          <small>{palette.description}</small>
        </span>
        {active ? <span className="theme-option-check"><Check size={12} strokeWidth={3} /></span> : null}
      </span>
    </button>
  )
}

export default function SettingsPage({ theme, onThemeChange, prefs, onPrefsChange }: {
  theme: ThemeSettings
  onThemeChange: (theme: ThemeSettings) => void
  prefs: AppPrefs
  onPrefsChange: (prefs: AppPrefs) => void
}) {
  const { runtime, backendHealth, refreshRuntime } = useAppData()
  const { toast } = useFeedback()
  const resolved = resolveMode(theme.mode)
  const [hexDraft, setHexDraft] = useState(theme.customAccent)
  const [hexError, setHexError] = useState('')

  useEffect(() => { setHexDraft(theme.customAccent) }, [theme.customAccent])

  function applyHex(value: string) {
    setHexDraft(value)
    if (!value.trim()) {
      setHexError('')
      onThemeChange({ ...theme, customAccent: '' })
      return
    }
    const normalized = normalizeHex(value)
    if (!normalized) {
      setHexError('Enter a 6-digit hex colour such as #3768e0.')
      return
    }
    setHexError('')
    onThemeChange({ ...theme, customAccent: normalized })
  }

  const accentPreview = isHexColor(theme.customAccent) ? theme.customAccent : themePalettes[theme.color][resolved][3]

  return (
    <div className="page settings-layout">
      <PageHeader eyebrow="Settings" title="Appearance and preferences" description="Changes apply instantly across Lucent and are remembered on this device." />

      <section className="card card-pad-lg stack-lg" aria-labelledby="appearance-heading">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div className="card-heading">
            <h2 id="appearance-heading" style={{ fontSize: '1.08rem' }}>Theme</h2>
            <p>Each theme restyles the background, sidebar, cards, buttons, inputs, borders and alerts together.</p>
          </div>
          <Segmented<ThemeMode>
            label="Colour mode"
            value={theme.mode}
            onChange={(mode) => onThemeChange({ ...theme, mode })}
            options={[
              { value: 'light', label: 'Light', icon: <Sun size={15} /> },
              { value: 'dark', label: 'Dark', icon: <Moon size={15} /> },
              { value: 'system', label: 'System', icon: <Monitor size={15} /> },
            ]}
          />
        </div>

        <div className="theme-grid" role="radiogroup" aria-label="Colour theme">
          {(Object.keys(themePalettes) as ThemeColor[]).map((id) => (
            <ThemeCard
              key={id}
              id={id}
              mode={resolved}
              active={theme.color === id}
              onSelect={() => onThemeChange({ ...theme, color: id })}
            />
          ))}
        </div>

        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Custom accent colour</strong>
            <span>Optional. Overrides the theme's accent for buttons, links and highlights. Leave empty to use the theme accent.</span>
          </div>
          <div className="cluster">
            <input
              type="color"
              className="color-input"
              value={accentPreview}
              onChange={(event) => applyHex(event.target.value)}
              aria-label="Pick a custom accent colour"
            />
            <input
              className="input"
              style={{ width: 130 }}
              value={hexDraft}
              placeholder={accentPreview}
              onChange={(event) => applyHex(event.target.value)}
              aria-invalid={Boolean(hexError)}
              aria-label="Custom accent hex value"
            />
            {theme.customAccent ? <Button variant="ghost" size="sm" onClick={() => applyHex('')}>Use theme accent</Button> : null}
          </div>
        </div>
        {hexError ? <span className="small" style={{ color: 'var(--danger)' }}>{hexError}</span> : null}
      </section>

      <section className="card card-pad-lg" aria-labelledby="prefs-heading">
        <h2 id="prefs-heading" style={{ fontSize: '1.08rem', marginBottom: 8 }}>Preferences</h2>
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Reduce motion</strong>
            <span>Turns off animations and transitions. Lucent also follows your operating system's reduced-motion setting.</span>
          </div>
          <Switch label="Reduce motion" checked={prefs.reduceMotion} onChange={(value) => onPrefsChange({ ...prefs, reduceMotion: value })} />
        </div>
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Compact sidebar</strong>
            <span>Show only icons in the navigation sidebar.</span>
          </div>
          <Switch label="Compact sidebar" checked={prefs.sidebarCollapsed} onChange={(value) => onPrefsChange({ ...prefs, sidebarCollapsed: value })} />
        </div>
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Default quiz length</strong>
            <span>Number of questions Study Mode suggests for a new quiz.</span>
          </div>
          <select className="select" style={{ width: 110 }} value={prefs.quizLength} onChange={(event) => onPrefsChange({ ...prefs, quizLength: Number(event.target.value) })} aria-label="Default quiz length">
            {[5, 6, 8, 10].map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </div>
        <div className="setting-row">
          <div className="setting-row-text">
            <strong>Reset appearance</strong>
            <span>Return to the Soft Blue light theme and default preferences.</span>
          </div>
          <Button
            variant="secondary"
            icon={<RotateCcw size={16} />}
            onClick={() => { onThemeChange(defaultTheme); onPrefsChange(defaultPrefs); toast('success', 'Appearance reset') }}
          >
            Reset to defaults
          </Button>
        </div>
      </section>

      <section className="card card-pad-lg" aria-labelledby="services-heading">
        <div className="card-header">
          <div className="card-heading">
            <h2 id="services-heading" style={{ fontSize: '1.08rem' }}>Local services</h2>
            <p>Lucent connects only to services on this computer.</p>
          </div>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={15} />} onClick={() => void refreshRuntime().then(() => toast('info', 'Connection checked'))}>Check connection</Button>
        </div>
        <dl className="meta-grid">
          <div><dt>API address</dt><dd className="mono">{API_BASE}</dd></div>
          <div><dt>Backend</dt><dd>{backendHealth === 'ok' ? 'Connected' : backendHealth === 'down' ? 'Unreachable' : 'Checking'}</dd></div>
          <div><dt>Ollama</dt><dd>{runtime ? (runtime.ollama_reachable ? 'Reachable' : 'Offline') : 'Unknown'}</dd></div>
          <div><dt>Models</dt><dd>{runtime ? `${runtime.generation_model}, ${runtime.embedding_model}` : 'Unknown'}</dd></div>
        </dl>
      </section>
    </div>
  )
}
