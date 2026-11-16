import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  BookOpenText,
  FileSearch,
  FolderOpen,
  GitCompare,
  GraduationCap,
  Home,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Sparkles,
  Sun,
} from 'lucide-react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import './App.css'
import { applyTheme, readStoredTheme, resolveMode, storeTheme } from './lib/theme'
import { readPrefs, storePrefs, type AppPrefs } from './lib/prefs'
import type { ThemeSettings } from './lib/types'
import { AppDataProvider, modelLabel, useAppData } from './state/AppData'
import { FeedbackProvider } from './ui/feedback'
import Button from './ui/Button'
import HomePage from './pages/HomePage'
import LibraryPage from './pages/LibraryPage'
import DocumentPage from './pages/DocumentPage'
import AskPage from './pages/AskPage'
import StudyPage from './pages/StudyPage'
import ComparePage from './pages/ComparePage'
import SearchPage from './pages/SearchPage'
import { EvaluationPage, GettingStartedPage, PrivacyPage } from './pages/InfoPages'
import SettingsPage from './pages/SettingsPage'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  subtitle: string
}

const workspaceNav: NavItem[] = [
  { to: '/', label: 'Home', icon: <Home size={18} />, subtitle: 'Your research at a glance' },
  { to: '/library', label: 'Your Library', icon: <FolderOpen size={18} />, subtitle: 'Upload, select and manage PDFs' },
  { to: '/ask', label: 'Ask', icon: <MessageSquareText size={18} />, subtitle: 'Evidence-backed answers from selected documents' },
  { to: '/study', label: 'Study Mode', icon: <GraduationCap size={18} />, subtitle: 'Quizzes, flashcards and notes from one document' },
  { to: '/compare', label: 'Compare Documents', icon: <GitCompare size={18} />, subtitle: 'How two PDFs relate' },
  { to: '/search', label: 'Search', icon: <FileSearch size={18} />, subtitle: 'Find passages across your library' },
]

const supportNav: NavItem[] = [
  { to: '/getting-started', label: 'Getting Started', icon: <BookOpenText size={18} />, subtitle: 'Set up Lucent in a few steps' },
  { to: '/evaluation', label: 'Evaluation', icon: <Sparkles size={18} />, subtitle: 'Measure retrieval quality locally' },
  { to: '/privacy', label: 'Privacy', icon: <Shield size={18} />, subtitle: 'What stays on this machine' },
  { to: '/settings', label: 'Settings', icon: <Settings size={18} />, subtitle: 'Appearance and preferences' },
]

const allNav = [...workspaceNav, ...supportNav]

function pageInfo(pathname: string): { title: string; subtitle: string } {
  if (pathname.startsWith('/library/')) return { title: 'Document', subtitle: 'Read, summarize and verify sources' }
  const item = allNav.find((entry) => (entry.to === '/' ? pathname === '/' : pathname.startsWith(entry.to)))
  return item ? { title: item.label, subtitle: item.subtitle } : { title: 'Lucent', subtitle: 'Clarity in every document.' }
}

function Shell({ theme, setTheme, prefs, setPrefs }: {
  theme: ThemeSettings
  setTheme: (theme: ThemeSettings) => void
  prefs: AppPrefs
  setPrefs: (prefs: AppPrefs) => void
}) {
  const location = useLocation()
  const { runtime, backendHealth, documents } = useAppData()
  const [mobileOpen, setMobileOpen] = useState(false)
  const navRef = useRef<HTMLElement | null>(null)
  const info = pageInfo(location.pathname)
  const collapsed = prefs.sidebarCollapsed
  const status = modelLabel(runtime, backendHealth)

  useEffect(() => {
    setMobileOpen(false)
    document.title = `${info.title} · Lucent`
  }, [location.pathname, info.title])

  // Animated active-navigation indicator: slides to the active link.
  const moveIndicator = useCallback(() => {
    const nav = navRef.current
    if (!nav) return
    const active = nav.querySelector<HTMLElement>('.nav-link.active')
    if (!active) {
      nav.style.setProperty('--indicator-opacity', '0')
      return
    }
    nav.style.setProperty('--indicator-y', `${active.offsetTop}px`)
    nav.style.setProperty('--indicator-opacity', '1')
  }, [])

  useLayoutEffect(() => {
    moveIndicator()
  }, [location.pathname, collapsed, moveIndicator])

  useEffect(() => {
    window.addEventListener('resize', moveIndicator)
    return () => window.removeEventListener('resize', moveIndicator)
  }, [moveIndicator])

  const resolved = resolveMode(theme.mode)
  const renderLink = (item: NavItem) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) => `nav-link${isActive || (item.to === '/library' && location.pathname.startsWith('/library')) ? ' active' : ''}`}
      title={collapsed ? item.label : undefined}
    >
      {item.icon}
      <span className="nav-label">{item.label}</span>
    </NavLink>
  )

  return (
    <div className={`app-shell${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`}>
      <aside className="sidebar" aria-label="Sidebar">
        <Link to="/" className="brand" aria-label="Lucent home">
          <span className="brand-mark"><Sparkles size={19} /></span>
          <span className="brand-text">
            <span className="brand-name">Lucent</span>
            <span className="brand-tag">Clarity in every document.</span>
          </span>
        </Link>

        <nav className="nav" aria-label="Main navigation" ref={navRef}>
          <span className="nav-indicator" aria-hidden="true" />
          <span className="nav-section-label">Workspace</span>
          {workspaceNav.map(renderLink)}
          <span className="nav-section-label">Help &amp; settings</span>
          {supportNav.map(renderLink)}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-status" aria-live="polite">
            <div className="sidebar-status-row">
              <span className={`status-dot ${backendHealth === 'ok' ? 'ok' : backendHealth === 'down' ? 'down' : 'warn'}`} />
              <span>Backend</span>
              <strong style={{ marginLeft: 'auto' }}>{backendHealth === 'ok' ? 'Connected' : backendHealth === 'down' ? 'Offline' : '…'}</strong>
            </div>
            <div className="sidebar-status-row">
              <span className={`status-dot ${status.tone}`} />
              <span>Local AI</span>
              <strong style={{ marginLeft: 'auto' }}>{status.tone === 'ok' ? 'Ready' : status.tone === 'warn' ? 'Check' : 'Offline'}</strong>
            </div>
            <div className="sidebar-status-row">
              <Shield size={13} />
              <span>{documents.length} documents · stored locally</span>
            </div>
          </div>
          <button
            type="button"
            className="collapse-button"
            onClick={() => setPrefs({ ...prefs, sidebarCollapsed: !collapsed })}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span className="collapse-label">Collapse sidebar</span>
          </button>
        </div>
      </aside>
      {mobileOpen ? <div className="sidebar-scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" /> : null}

      <div className="main">
        <header className="topbar">
          <Button
            className="menu-button"
            variant="ghost"
            iconOnly
            icon={<Menu size={20} />}
            aria-label="Open navigation"
            onClick={() => setMobileOpen(true)}
          />
          <div className="topbar-title">
            <strong>{info.title}</strong>
            <span>{info.subtitle}</span>
          </div>
          <div className="topbar-actions">
            <span className="status-pill" title={runtime?.recovery_hint || undefined}>
              <span className={`status-dot ${status.tone} ${status.tone === 'ok' ? '' : 'pulse'}`} />
              <span className="pill-text">{status.text}</span>
            </span>
            <Button
              variant="ghost"
              iconOnly
              icon={resolved === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
              aria-label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              tooltip={resolved === 'dark' ? 'Light mode' : 'Dark mode'}
              data-tooltip-pos="bottom"
              onClick={() => setTheme({ ...theme, mode: resolved === 'dark' ? 'light' : 'dark' })}
            />
          </div>
        </header>

        <main className="content" id="main-content">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/library/:documentId" element={<DocumentPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="/study" element={<StudyPage defaultCount={prefs.quizLength} />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/getting-started" element={<GettingStartedPage />} />
            <Route path="/evaluation" element={<EvaluationPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/settings" element={<SettingsPage theme={theme} onThemeChange={setTheme} prefs={prefs} onPrefsChange={setPrefs} />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

function NotFound() {
  return (
    <div className="page">
      <div className="empty">
        <div className="empty-icon"><FileSearch size={22} /></div>
        <h3>Page not found</h3>
        <p>This address does not match a Lucent page.</p>
        <div className="button-row"><Link className="btn btn-primary" to="/">Go home</Link></div>
      </div>
    </div>
  )
}

export default function App() {
  const [theme, setThemeState] = useState<ThemeSettings>(() => readStoredTheme())
  const [prefs, setPrefsState] = useState<AppPrefs>(() => readPrefs())
  const firstApply = useRef(true)

  useLayoutEffect(() => {
    applyTheme(theme, !firstApply.current)
    firstApply.current = false
    storeTheme(theme)
    if (theme.mode !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(theme, true)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [theme])

  useLayoutEffect(() => {
    if (prefs.reduceMotion) document.documentElement.dataset.motion = 'reduced'
    else delete document.documentElement.dataset.motion
    storePrefs(prefs)
  }, [prefs])

  return (
    <BrowserRouter>
      <FeedbackProvider>
        <AppDataProvider>
          <Shell theme={theme} setTheme={setThemeState} prefs={prefs} setPrefs={setPrefsState} />
        </AppDataProvider>
      </FeedbackProvider>
    </BrowserRouter>
  )
}
