import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenText,
  ClipboardCopy,
  Download,
  FileSearch,
  FileUp,
  FolderSearch,
  GitCompare,
  GraduationCap,
  Home,
  NotebookPen,
  Search,
  Settings,
  Shield,
  Sparkles,
  Trash2,
  Upload,
  UserRoundSearch,
  X,
} from 'lucide-react'
import { BrowserRouter, Link, NavLink, Route, Routes, useParams, useSearchParams } from 'react-router-dom'
import './App.css'
import StudyPage from './StudyPage'
import ComparePage from './ComparePage'
import ExportActions from './ExportActions'
import { buildAnswerWithSources, buildCitationTarget, getFollowUpQuestions, parseAnswerSections } from './lib/answer-format'
import { apiFetch, apiJson, API_BASE, fileUrl, parseApiError } from './lib/api'
import {
  buildAskRequestBody,
  documentPagePath,
  getAskAvailability,
  initialDocumentSelection,
  reconcileSelection,
  resolveAskScope,
  toggleDocumentSelection,
} from './lib/document-library'
import { buildAnswerExport, buildOverviewExport } from './lib/export'
import { getSummaryPresentation } from './lib/summary-view'
import { applyTheme, defaultTheme, isHexColor, normalizeHex, readStoredTheme, themePalettes } from './lib/theme'
import type {
  CitationItem,
  DocumentOverviewResult,
  DocumentItem,
  EvaluationResult,
  HealthStatus,
  QuestionResult,
  ResearchSession,
  RuntimeStatus,
  SearchHit,
  SummaryResult,
  ThemeColor,
  ThemeMode,
  ThemeSettings,
} from './lib/types'

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDate(value: string) {
  try {
    return new Date(value).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  } catch {
    return value
  }
}

function App() {
  const [theme, setTheme] = useState<ThemeSettings>(() => readStoredTheme())
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>(initialDocumentSelection)
  const [libraryQuery, setLibraryQuery] = useState('')
  const [status, setStatus] = useState('')
  const [notice, setNotice] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const [isFetching, setIsFetching] = useState(true)
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null)
  const [backendHealth, setBackendHealth] = useState<'unknown' | 'ok' | 'down'>('unknown')

  useLayoutEffect(() => {
    applyTheme(theme)
    try {
      localStorage.setItem('lucent-theme', JSON.stringify(theme))
    } catch {
      // Theme still applies for this session.
    }
    if (theme.mode !== 'system') return
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme(theme)
    mediaQuery.addEventListener('change', onChange)
    return () => mediaQuery.removeEventListener('change', onChange)
  }, [theme])

  useEffect(() => {
    void fetchDocuments()
    void fetchRuntime()
  }, [])

  async function fetchRuntime() {
    try {
      const health = await apiJson<HealthStatus>('/health')
      setBackendHealth(health.status === 'ok' ? 'ok' : 'down')
      const next = await apiJson<RuntimeStatus>('/status')
      setRuntime(next)
    } catch {
      setBackendHealth('down')
      setRuntime(null)
    }
  }

  async function fetchDocuments() {
    setIsFetching(true)
    try {
      const nextDocuments = await apiJson<DocumentItem[]>('/documents')
      setDocuments(nextDocuments)
      setStatus('')
      // Keep only still-valid selections; never select documents automatically.
      setSelectedIds((current) => reconcileSelection(current, nextDocuments))
      setBackendHealth('ok')
    } catch (error) {
      setStatus((error as Error).message)
      setBackendHealth('down')
    } finally {
      setIsFetching(false)
    }
  }

  async function handleUpload(file: File) {
    setIsUploading(true)
    setNotice('')
    setStatus('')
    if (file.size === 0) {
      setStatus('The selected file is empty.')
      setIsUploading(false)
      return
    }
    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setStatus('Only PDF files are supported.')
      setIsUploading(false)
      return
    }
    try {
      const formData = new FormData()
      formData.append('file', file)
      const response = await apiFetch('/documents/upload', { method: 'POST', body: formData })
      const payload = await response.json() as { document?: DocumentItem; detail?: string }
      if (!response.ok) {
        throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Upload failed.')
      }
      setNotice(`Indexed ${payload.document?.name ?? file.name}.`)
      await fetchDocuments()
    } catch (error) {
      setStatus((error as Error).message)
    } finally {
      setIsUploading(false)
    }
  }

  async function handleDelete(documentId: string) {
    const target = documents.find((doc) => doc.id === documentId)
    if (!window.confirm(`Delete ${target?.name ?? 'this document'} from Lucent? This cannot be undone.`)) return
    try {
      const response = await apiFetch(`/documents/${documentId}`, { method: 'DELETE' })
      if (!response.ok) throw new Error(await parseApiError(response))
      setSelectedIds((current) => current.filter((id) => id !== documentId))
      await fetchDocuments()
      setNotice('Document removed from your library.')
    } catch (error) {
      setStatus((error as Error).message)
    }
  }

  const filteredDocuments = useMemo(() => {
    const query = libraryQuery.trim().toLowerCase()
    if (!query) return documents
    return documents.filter((document) => {
      const haystack = `${document.name} ${document.file_name} ${document.status}`.toLowerCase()
      return haystack.includes(query)
    })
  }, [documents, libraryQuery])

  const ollamaLabel = !runtime
    ? (backendHealth === 'ok' ? 'Checking models' : 'Backend unreachable')
    : runtime.generation_available
      ? 'Ollama ready'
      : runtime.ollama_reachable
        ? 'Model unavailable'
        : 'Ollama offline'

  return (
    <BrowserRouter>
      <div className="app-shell">
        <aside className="sidebar">
          <div className="brand-wrap">
            <div className="brand-mark">L</div>
            <div>
              <div className="brand-name">Lucent</div>
              <div className="brand-tag">Clarity in every document.</div>
            </div>
          </div>

          <nav className="nav" aria-label="Main navigation">
            <NavLink to="/" end><Home size={18} /> Home</NavLink>
            <NavLink to="/library"><FolderSearch size={18} /> Your Library</NavLink>
            <NavLink to="/ask"><NotebookPen size={18} /> Ask</NavLink>
            <NavLink to="/study"><GraduationCap size={18} /> Study Mode</NavLink>
            <NavLink to="/compare"><GitCompare size={18} /> Compare Documents</NavLink>
            <NavLink to="/search"><FileSearch size={18} /> Search</NavLink>
            <NavLink to="/getting-started"><BookOpenText size={18} /> Getting Started</NavLink>
            <NavLink to="/evaluation"><Sparkles size={18} /> Evaluation</NavLink>
            <NavLink to="/privacy"><Shield size={18} /> Privacy</NavLink>
            <NavLink to="/settings"><Settings size={18} /> Settings</NavLink>
          </nav>

          <div className="sidebar-card">
            <div className="mini-label">Privacy</div>
            <p>Local processing keeps your papers on this device by default.</p>
          </div>
        </aside>

        <main className="main-panel">
          <header className="topbar">
            <div>
              <p className="eyebrow">Document research workspace</p>
              <h1>Lucent</h1>
            </div>
            <div className="header-badges">
              <span className={`status-pill ${backendHealth === 'ok' ? 'success' : 'warning'}`}>
                {backendHealth === 'ok' ? 'Backend connected' : backendHealth === 'down' ? 'Backend offline' : 'Checking backend'}
              </span>
              <span className={`status-pill ${runtime?.generation_available ? 'success' : 'warning'}`}>{ollamaLabel}</span>
            </div>
          </header>

          {notice ? <div className="notice success" role="status">{notice}</div> : null}
          {status ? <div className="notice error" role="alert">{status}</div> : null}

          <Routes>
            <Route path="/" element={<HomePage documents={documents} backendHealth={backendHealth} />} />
            <Route
              path="/library"
              element={
                <LibraryPage
                  documents={filteredDocuments}
                  selectedIds={selectedIds}
                  onSelect={setSelectedIds}
                  onDelete={handleDelete}
                  onUpload={handleUpload}
                  onRefresh={() => void fetchDocuments()}
                  query={libraryQuery}
                  setQuery={setLibraryQuery}
                  isUploading={isUploading}
                  isFetching={isFetching}
                />
              }
            />
            <Route path="/library/:documentId" element={<DocumentPage documents={documents} />} />
            <Route
              path="/ask"
              element={
                <AskPage
                  documents={documents}
                  selectedIds={selectedIds}
                  onSelect={setSelectedIds}
                />
              }
            />
            <Route path="/study" element={<StudyPage documents={documents} />} />
            <Route path="/compare" element={<ComparePage documents={documents} isFetching={isFetching} />} />
            <Route path="/search" element={<SearchPage documents={documents} />} />
            <Route path="/getting-started" element={<GettingStartedPage />} />
            <Route path="/evaluation" element={<EvaluationPage />} />
            <Route path="/privacy" element={<PrivacyPage runtime={runtime} backendHealth={backendHealth} onRefresh={() => void fetchRuntime()} />} />
            <Route path="/settings" element={<SettingsPage theme={theme} onThemeChange={setTheme} runtime={runtime} backendHealth={backendHealth} onRefresh={() => void fetchRuntime()} />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}

function HomePage({ documents, backendHealth }: { documents: DocumentItem[]; backendHealth: 'unknown' | 'ok' | 'down' }) {
  const recent = documents.slice(0, 3)
  return (
    <div className="page-grid">
      <section className="hero-panel card">
        <div>
          <p className="eyebrow">Research workspace</p>
          <h2>Ask your documents with confidence.</h2>
        </div>
        <p className="lede">
          Upload papers, compare viewpoints, and check the exact source behind every answer. Lucent stays on this machine.
        </p>
        <div className="hero-actions">
          <Link className="primary-button" to="/library">{documents.length ? 'Open your library' : 'Upload your first PDF'}</Link>
          <Link className="secondary-button" to="/ask">Ask a question</Link>
        </div>
        {backendHealth === 'down' ? (
          <p className="lede">Start the backend on port 8001 before uploading. The Getting Started page lists the commands.</p>
        ) : null}
      </section>

      <div className="stats-grid">
        <div className="stat-card card">
          <div className="stat-icon"><FileUp size={18} /></div>
          <div>
            <strong>{documents.length}</strong>
            <span>Documents</span>
          </div>
        </div>
        <div className="stat-card card">
          <div className="stat-icon"><UserRoundSearch size={18} /></div>
          <div>
            <strong>{recent.length}</strong>
            <span>Recent reads</span>
          </div>
        </div>
        <div className="stat-card card">
          <div className="stat-icon"><Search size={18} /></div>
          <div>
            <strong>Evidence</strong>
            <span>Always cited</span>
          </div>
        </div>
      </div>

      <section className="card panel-section">
        <div className="section-header">
          <h3>Recent documents</h3>
          <Link className="text-link" to="/library">View all</Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty-state muted">Your library is empty. Add a PDF to begin.</div>
        ) : (
          <div className="document-list compact">
            {recent.map((document) => (
              <Link className="document-row" key={document.id} to={`/library/${document.id}`}>
                <div className="document-meta-block">
                  <div className="mini-pill">PDF</div>
                  <div>
                    <strong>{document.name}</strong>
                    <small>{formatDate(document.upload_date)}</small>
                  </div>
                </div>
                <span className={`status-badge ${document.status}`}>{document.status === 'processed' ? 'Ready' : document.status}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function LibraryPage({
  documents,
  selectedIds,
  onSelect,
  onDelete,
  onUpload,
  onRefresh,
  query,
  setQuery,
  isUploading,
  isFetching,
}: {
  documents: DocumentItem[]
  selectedIds: string[]
  onSelect: (value: string[]) => void
  onDelete: (id: string) => void
  onUpload: (file: File) => void
  onRefresh: () => void
  query: string
  setQuery: (value: string) => void
  isUploading: boolean
  isFetching: boolean
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragOver, setDragOver] = useState(false)

  function toggleSelection(documentId: string) {
    onSelect(toggleDocumentSelection(selectedIds, documentId))
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (file) onUpload(file)
    event.target.value = ''
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) onUpload(file)
  }

  return (
    <div className="card page-card">
      <div className="section-header split">
        <div>
          <p className="eyebrow">Your Library</p>
          <h2>Uploaded documents</h2>
        </div>
        <div className="hero-actions">
          <button className="secondary-button" type="button" onClick={onRefresh}>Refresh</button>
          <button className="primary-button narrow" type="button" onClick={() => inputRef.current?.click()} disabled={isUploading}>
            <Upload size={16} /> {isUploading ? 'Processing...' : 'Upload PDF'}
          </button>
        </div>
      </div>

      <input ref={inputRef} type="file" accept="application/pdf" hidden onChange={handleFileChange} />

      <div className="toolbar">
        <label className="search-box" aria-label="Search documents">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by name or status" />
        </label>
        <div className="hero-actions" aria-live="polite">
          <span className="empty-caption">
            {selectedIds.length
              ? `${selectedIds.length} document${selectedIds.length === 1 ? '' : 's'} selected`
              : 'No documents selected. Use Select on a document to add it to Ask.'}
          </span>
          {selectedIds.length ? (
            <>
              <button className="secondary-button" type="button" onClick={() => onSelect([])}>Clear selection</button>
              <Link className="text-link" to="/ask">Ask across {selectedIds.length} selected</Link>
            </>
          ) : null}
        </div>
      </div>

      <div
        className={`upload-dropzone ${dragOver ? 'active' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inputRef.current?.click() } }}
      >
        <FileUp size={20} />
        <span>{isUploading ? 'Extracting text and indexing locally...' : 'Drag and drop PDFs here or browse from your device.'}</span>
      </div>

      {isFetching ? (
        <div className="empty-state">Loading your library...</div>
      ) : documents.length === 0 ? (
        <div className="empty-state">No PDFs yet. Upload one with selectable text to start exploring your research.</div>
      ) : (
        <div className="document-grid">
          {documents.map((document) => (
            <article className={`document-card ${selectedIds.includes(document.id) ? 'selected' : ''}`} key={document.id}>
              <div className="document-card-header">
                <div className="document-card-topline">
                  <div className="mini-pill">PDF</div>
                  <button
                    type="button"
                    className="selection-toggle"
                    aria-label={selectedIds.includes(document.id) ? `Deselect ${document.name}` : `Select ${document.name}`}
                    aria-pressed={selectedIds.includes(document.id)}
                    onClick={() => toggleSelection(document.id)}
                  >
                    {selectedIds.includes(document.id) ? 'Selected' : 'Select'}
                  </button>
                </div>
                <h3><Link to={documentPagePath(document.id)}>{document.name}</Link></h3>
              </div>
              <dl className="meta-list">
                <div><dt>Pages</dt><dd>{document.page_count}</dd></div>
                <div><dt>Chunks</dt><dd>{document.chunk_count ?? '—'}</dd></div>
                <div><dt>Uploaded</dt><dd>{formatDate(document.upload_date)}</dd></div>
                <div><dt>Size</dt><dd>{formatBytes(document.size_bytes)}</dd></div>
              </dl>
              {document.warning ? <p className="warning-copy">{document.warning}</p> : null}
              <div className="document-card-footer">
                <span className={`status-badge ${document.status}`}>{document.status === 'processed' ? 'Ready' : document.status}</span>
                <div className="hero-actions">
                  <Link className="secondary-button" to={documentPagePath(document.id)}>Open</Link>
                  <button type="button" className="icon-button danger" onClick={() => onDelete(document.id)} aria-label={`Delete ${document.name}`}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

function DocumentPage({ documents }: { documents: DocumentItem[] }) {
  const { documentId = '' } = useParams()
  const [params] = useSearchParams()
  const page = Number(params.get('page') || '1')
  const snippet = params.get('snippet') || ''
  const document = documents.find((item) => item.id === documentId)
  const [overview, setOverview] = useState<DocumentOverviewResult | null>(null)
  const [overviewError, setOverviewError] = useState('')
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [summary, setSummary] = useState<SummaryResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const summaryPresentation = summary ? getSummaryPresentation(summary) : null

  async function generateOverview() {
    setOverviewLoading(true)
    setOverviewError('')
    setOverview(null)
    try {
      const generated = await apiJson<DocumentOverviewResult>('/documents/overview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_id: documentId }),
      })
      setOverview(generated)
    } catch (err) {
      setOverviewError((err as Error).message)
    } finally {
      setOverviewLoading(false)
    }
  }

  async function loadSummary() {
    setLoading(true)
    setError('')
    try {
      const result = await apiJson<SummaryResult>(`/documents/${documentId}/summary`, { method: 'POST' })
      setSummary(result)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  if (!document) {
    return <div className="card page-card empty-state">This document is not in your library. It may have been removed.</div>
  }

  return (
    <div className="document-page-layout">
      <section className="card page-card document-viewer-panel">
        <p className="eyebrow">Document</p>
        <h2>{document.name}</h2>
        <p className="lede">{document.page_count} pages · {document.chunk_count ?? 0} indexed passages · {formatDate(document.upload_date)}</p>
        <a className="secondary-button" href={fileUrl(document.id, undefined, true)}>
          <Download size={16} /> Download PDF
        </a>
        {document.warning ? <div className="notice error">{document.warning}</div> : null}
        <div className="viewer-frame">
          <iframe title={`PDF viewer for ${document.name}`} src={fileUrl(document.id, page)} />
        </div>
        {snippet ? (
          <div className="evidence-box">
            <strong>Cited passage{page ? ` · p.${page}` : ''}</strong>
            <p>{snippet}</p>
          </div>
        ) : null}
      </section>
      <section className="card page-card document-overview-panel">
        <p className="eyebrow">Document Overview</p>
        <h3>Understand this document</h3>
        <p className="lede">Generate a concise, source-linked overview from this PDF's indexed passages.</p>
        <button className="primary-button" type="button" onClick={() => void generateOverview()} disabled={overviewLoading || (document.chunk_count ?? 0) === 0}>
          {overviewLoading ? 'Generating overview…' : overview ? 'Regenerate overview' : 'Generate Overview'}
        </button>
        {overviewError ? <div className="notice error" role="alert">{overviewError}</div> : null}
        {overviewLoading ? <div className="empty-state" aria-live="polite">Lucent is reviewing indexed passages from this PDF…</div> : null}
        {overview?.supported ? (
          <div className="document-overview">
            <section className="overview-section">
              <h4>Brief Summary</h4>
              <p>{overview.brief_summary}</p>
            </section>
            <section className="overview-section">
              <h4>Key Topics</h4>
              <ul>
                {overview.key_topics.map((item, index) => (
                  <li key={`topic-${item.page_number}-${index}`}>
                    {item.text}{' '}
                    <CitationPageLink citation={overview.citations.find((citation) => citation.page_number === item.page_number)} />
                  </li>
                ))}
              </ul>
            </section>
            <section className="overview-section">
              <h4>Important Concepts</h4>
              {overview.important_concepts.length ? (
                <ul>
                  {overview.important_concepts.map((item, index) => (
                    <li key={`concept-${item.page_number}-${index}`}>
                      <strong>{item.term}:</strong> {item.explanation}{' '}
                      <CitationPageLink citation={overview.citations.find((citation) => citation.page_number === item.page_number)} />
                    </li>
                  ))}
                </ul>
              ) : <p className="muted-copy">No distinct concepts were identified in the retrieved passages.</p>}
            </section>
            <section className="overview-section">
              <h4>Revision Takeaways</h4>
              {overview.revision_takeaways.length ? (
                <ul>
                  {overview.revision_takeaways.map((item, index) => (
                    <li key={`takeaway-${item.page_number}-${index}`}>
                      {item.text}{' '}
                      <CitationPageLink citation={overview.citations.find((citation) => citation.page_number === item.page_number)} />
                    </li>
                  ))}
                </ul>
              ) : <p className="muted-copy">No additional takeaways were supported by the retrieved passages.</p>}
            </section>
            <ExportActions
              filename={`lucent-document-overview-${document.name}`}
              markdown={() => buildOverviewExport(overview)}
            />
            <CitationList citations={overview.citations} />
          </div>
        ) : overview ? (
          <div className="notice warning" role="status">{overview.message || 'The indexed passages do not support a reliable overview.'}</div>
        ) : (document.chunk_count ?? 0) === 0 ? (
          <div className="empty-state muted">This PDF has no indexed text to summarize.</div>
        ) : (
          <div className="empty-state muted">Generate an overview when you're ready. Lucent will use only indexed passages from this document.</div>
        )}
      </section>
      <section className="card page-card document-summary-panel">
        <p className="eyebrow">Summary</p>
        <h3>Detailed document summary</h3>
        <button className="primary-button" type="button" onClick={() => void loadSummary()} disabled={loading}>
          {loading ? 'Summarizing...' : summary ? 'Refresh summary' : 'Summarize this document'}
        </button>
        {error ? <div className="notice error" role="alert">{error}</div> : null}
        {loading ? <div className="empty-state" aria-live="polite">Lucent is summarizing all indexed sections of this PDF…</div> : null}
        {summary ? (
          <>
            {summary.is_partial && summaryPresentation?.coverageNote ? (
              <div className="notice warning" role="status">{summaryPresentation.coverageNote}</div>
            ) : null}
            <section className="summary-section">
              <h4>Overview</h4>
              <p className="answer-copy">{summaryPresentation?.overview}</p>
            </section>
            {summaryPresentation?.keyPoints.length ? (
              <section className="summary-section">
                <h4>Key points</h4>
                <ul className="checklist-box">
                  {summaryPresentation.keyPoints.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </section>
            ) : null}
            <CitationList citations={summary.citations} />
          </>
        ) : !loading && !error ? (
          <div className="empty-state muted">Summaries are generated locally from indexed text, not guessed.</div>
        ) : null}
      </section>
    </div>
  )
}

function CitationList({ citations }: { citations: CitationItem[] }) {
  if (!citations.length) return <div className="empty-state muted">No retrieved passages were available.</div>
  return (
    <div className="source-list">
      {citations.map((citation, index) => (
        <CitationCard citation={citation} key={`${citation.segment_id || citation.document_id}-${index}`} />
      ))}
    </div>
  )
}

function CitationCard({ citation }: { citation: CitationItem }) {
  const unavailable = citation.available === false
  const target = buildCitationTarget(citation)
  const body = (
    <>
      <div className="source-header">
        <span>{citation.document_name}</span>
        <span>p.{citation.page_number}</span>
      </div>
      <p>{citation.text}</p>
      {unavailable ? <small>This source was removed from the library.</small> : null}
    </>
  )
  if (!target) return <div className="source-item">{body}</div>
  return (
    <Link
      className="source-item source-link"
      to={target}
      aria-label={`Open ${citation.document_name}, page ${citation.page_number}`}
    >
      {body}
    </Link>
  )
}

function CitationPageLink({ citation }: { citation: CitationItem | undefined }) {
  if (!citation) return null
  const target = buildCitationTarget(citation)
  return target ? (
    <Link
      className="overview-citation"
      to={target}
      aria-label={`Open ${citation.document_name}, page ${citation.page_number}`}
    >
      p.{citation.page_number}
    </Link>
  ) : null
}

function StructuredAnswer({ answer, isCodeQuestion }: { answer: string; isCodeQuestion: boolean }) {
  const sections = parseAnswerSections(answer)
  if (!sections.hasSections) {
    return <p className="answer-copy">{answer}</p>
  }

  const steps = sections.steps
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*])\s*/, '').trim())
    .filter(Boolean)

  return (
    <div className="structured-answer">
      {sections.direct ? (
        <section className="answer-section">
          <h4>Direct answer</h4>
          <p className="answer-copy">{sections.direct}</p>
        </section>
      ) : null}
      {sections.explanation ? (
        <section className="answer-section">
          <h4>Explanation</h4>
          <p className="answer-copy">{sections.explanation}</p>
        </section>
      ) : null}
      {isCodeQuestion && steps.length ? (
        <section className="answer-section">
          <h4>Execution steps</h4>
          <ol className="execution-steps">
            {steps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}
          </ol>
        </section>
      ) : null}
      {isCodeQuestion && sections.output ? (
        <section className="answer-section">
          <h4>Program output</h4>
          <pre className="answer-output"><code>{sections.output}</code></pre>
        </section>
      ) : null}
      {!sections.direct && !sections.explanation && !(isCodeQuestion && steps.length) && !(isCodeQuestion && sections.output) ? (
        <p className="answer-copy">{answer}</p>
      ) : null}
    </div>
  )
}

function AskPage({
  documents,
  selectedIds,
  onSelect,
}: {
  documents: DocumentItem[]
  selectedIds: string[]
  onSelect: (value: string[]) => void
}) {
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<QuestionResult | null>(null)
  const [currentQuestion, setCurrentQuestion] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [copyFeedback, setCopyFeedback] = useState('')
  const [sessions, setSessions] = useState<ResearchSession[]>([])
  const [sessionTurns, setSessionTurns] = useState<ResearchSession['turns']>([])
  const [sessionId, setSessionId] = useState('')
  const [sessionTitle, setSessionTitle] = useState('Untitled research')
  const [sessionScopeIds, setSessionScopeIds] = useState<string[] | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const askScope = resolveAskScope(selectedIds, documents)
  const askAvailability = getAskAvailability(selectedIds, documents)

  useEffect(() => {
    void loadSessions()
  }, [])

  async function loadSessions() {
    try {
      const next = await apiJson<ResearchSession[]>('/sessions')
      setSessions(next)
    } catch {
      setSessions([])
    }
  }

  async function ensureSession(scope: string[]) {
    if (sessionId) return sessionId
    const created = await apiJson<ResearchSession>('/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: sessionTitle.trim() || 'Untitled research', document_ids: scope }),
    })
    setSessionId(created.id)
    setSessionScopeIds(created.document_ids)
    await loadSessions()
    return created.id
  }

  async function selectSession(nextSessionId: string) {
    setSessionId(nextSessionId)
    setSessionTurns([])
    setResult(null)
    setCurrentQuestion('')
    setSessionScopeIds(null)
    if (!nextSessionId) return

    try {
      const selectedSession = await apiJson<ResearchSession>(`/sessions/${nextSessionId}`)
      setSessionTitle(selectedSession.title)
      // Show the session's saved scope for reference only; it does not replace the current selection.
      setSessionScopeIds(selectedSession.document_ids)
      setSessionTurns(selectedSession.turns)
      const latestTurn = selectedSession.turns.at(-1)
      if (latestTurn) {
        setCurrentQuestion(latestTurn.question)
        setQuestion(latestTurn.question)
        setResult({
          answer: latestTurn.answer,
          citations: latestTurn.citations,
          evidence_summary: latestTurn.evidence_summary || '',
          confidence: latestTurn.confidence || 'medium',
          model_used: latestTurn.model_used || '',
          warnings: latestTurn.warnings,
        })
      }
      setError('')
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function handleAsk(submittedQuestion = question) {
    // Only the explicitly selected, still-available documents. Never all documents.
    const activeIds = resolveAskScope(selectedIds, documents)
    const normalizedQuestion = submittedQuestion.trim()
    if (activeIds.length === 0) {
      setError(askAvailability.message)
      return
    }
    if (!normalizedQuestion) {
      setError('Type a question to ask about the selected documents.')
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    setError('')
    setCopyFeedback('')
    try {
      const activeSession = await ensureSession(activeIds)
      const response = await apiFetch('/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAskRequestBody(normalizedQuestion, activeIds, activeSession, 5)),
        signal: controller.signal,
      })
      const payload = await response.json() as QuestionResult & { detail?: string }
      if (!response.ok) throw new Error(typeof payload.detail === 'string' ? payload.detail : 'Question failed.')
      setResult(payload)
      setCurrentQuestion(normalizedQuestion)
      setQuestion(normalizedQuestion)
      await loadSessions()
      const savedSession = await apiJson<ResearchSession>(`/sessions/${activeSession}`)
      setSessionTurns(savedSession.turns)
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  async function handleExport() {
    if (!sessionId) return
    const response = await apiFetch(`/sessions/${sessionId}/export`)
    if (!response.ok) {
      setError(await parseApiError(response))
      return
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `lucent-research.md`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function copyAnswer() {
    if (!result?.answer) return
    await copyText(result.answer, 'Answer copied.')
  }

  async function copyAnswerWithSources() {
    if (!result?.answer) return
    await copyText(buildAnswerWithSources(result.answer, result.citations), 'Answer and sources copied.')
  }

  async function copyText(content: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(content)
      setCopyFeedback(successMessage)
    } catch {
      setCopyFeedback('Clipboard access was blocked. Select and copy the answer manually.')
    }
  }

  const selectedDocs = askScope
    .map((id) => documents.find((document) => document.id === id))
    .filter((document): document is DocumentItem => Boolean(document))
  const sessionScopeNames = (sessionScopeIds ?? []).map((id) => (
    documents.find((document) => document.id === id)?.name ?? 'Removed document'
  ))
  const activeSession = sessions.find((item) => item.id === sessionId)
  const followUpQuestions = result ? getFollowUpQuestions(currentQuestion, result.answer, result.citations) : []

  return (
    <div className="ask-grid">
      <section className="card page-card question-panel">
        <p className="eyebrow">Ask</p>
        <h2>Ask your documents</h2>
        <p className="lede">
          Scope: {selectedDocs.length
            ? `${selectedDocs.length} selected document${selectedDocs.length === 1 ? '' : 's'}`
            : 'no documents selected'}.
        </p>

        <div className="toolbar">
          <label className="theme-group" style={{ marginTop: 0, width: '100%' }}>
            <span>Research session</span>
            <select
              value={sessionId}
              onChange={(event) => void selectSession(event.target.value)}
            >
              <option value="">New session</option>
              {sessions.map((session) => (
                <option key={session.id} value={session.id}>{session.title}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="theme-group">
          <span>Session title</span>
          <input value={sessionTitle} onChange={(event) => setSessionTitle(event.target.value)} />
        </label>

        <div className="selected-docs-wrap">
          {selectedDocs.length ? selectedDocs.map((doc) => (
            <button
              key={doc.id}
              className="tag-chip"
              type="button"
              aria-label={`Remove ${doc.name} from the question scope`}
              onClick={() => onSelect(selectedIds.filter((id) => id !== doc.id))}
            >
              {doc.name} <X size={14} />
            </button>
          )) : (
            <span className="empty-caption" role="status">
              {askAvailability.message} <Link className="text-link" to="/library">Open Your Library</Link>
            </span>
          )}
        </div>
        {sessionScopeIds ? (
          <p className="empty-caption">
            This session was started with: {sessionScopeNames.length ? sessionScopeNames.join(', ') : 'no saved documents'}.
            New questions use your current selection above.
          </p>
        ) : null}

        <label className="question-box" htmlFor="question-input">
          <textarea
            id="question-input"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about a policy, a finding, or a comparison across documents..."
            rows={6}
          />
        </label>

        <div className="ask-actions">
          <button
            className="primary-button"
            type="button"
            onClick={() => void handleAsk()}
            disabled={loading || !askAvailability.canAsk}
            title={askAvailability.canAsk ? undefined : askAvailability.message}
          >
            {loading ? 'Searching evidence...' : 'Ask Lucent'}
          </button>
          <button className="secondary-button" type="button" onClick={() => {
            abortRef.current?.abort()
            setLoading(false)
            setQuestion('')
            setResult(null)
            setCurrentQuestion('')
            setSessionTurns([])
            setCopyFeedback('')
            setError('')
            setSessionId('')
            setSessionScopeIds(null)
          }}>
            New question
          </button>
          <Link className="secondary-button" to="/library">Select documents</Link>
        </div>
        {error ? <div className="notice error">{error}</div> : null}

        {sessionTurns.length || activeSession?.turns?.length ? (
          <div className="session-history">
            <h3>Saved in this session</h3>
            {sessionTurns.map((turn) => (
              <button key={turn.id} className="history-item" type="button" onClick={() => {
                setQuestion(turn.question)
                setCurrentQuestion(turn.question)
                setResult({ answer: turn.answer, citations: turn.citations, evidence_summary: turn.evidence_summary || '', confidence: turn.confidence || 'medium', model_used: turn.model_used || '', warnings: turn.warnings })
              }}>
                <strong>{turn.question}</strong>
                <small>{formatDate(turn.created_at)}</small>
              </button>
            ))}
          </div>
        ) : null}
      </section>

      <section className="card page-card answer-panel">
        <p className="eyebrow">Answer</p>
        {result ? (
          <>
            <div className="answer-header">
              <h3>Evidence-backed answer</h3>
              <span className={`status-badge ${result.confidence}`}>{result.confidence}</span>
            </div>
            {currentQuestion ? (
              <div className="question-callout">
                <strong>Your question</strong>
                <p>{currentQuestion}</p>
              </div>
            ) : null}
            <StructuredAnswer answer={result.answer} isCodeQuestion={/\b(code|java|program|execution|output|snippet|compile|exception)\b/i.test(currentQuestion)} />
            <div className="ask-actions">
              <button className="secondary-button" type="button" onClick={() => void copyAnswer()}><ClipboardCopy size={16} /> Copy answer</button>
              <button className="secondary-button" type="button" onClick={() => void copyAnswerWithSources()}><ClipboardCopy size={16} /> Copy answer with sources</button>
              <button className="secondary-button" type="button" onClick={() => void handleExport()} disabled={!sessionId}><Download size={16} /> Export session Markdown</button>
            </div>
            <ExportActions
              filename={`lucent-answer-${currentQuestion || 'research'}`}
              markdown={() => buildAnswerExport(currentQuestion, result)}
            />
            {copyFeedback ? <p className="copy-feedback" role="status" aria-live="polite">{copyFeedback}</p> : null}
            <div className="evidence-box">
              <strong>Sources</strong>
              <p>{result.evidence_summary}</p>
              {result.contributing_documents?.length ? <p>Contributing documents: {result.contributing_documents.join(', ')}</p> : null}
            </div>
            <CitationList citations={result.citations} />
            {followUpQuestions.length ? (
              <div className="follow-up-panel">
                <h4>Explore further</h4>
                <p>Suggested questions only; they are not verified claims.</p>
                <div className="follow-up-list">
                  {followUpQuestions.map((suggestion) => (
                    <button
                      className="follow-up-button"
                      key={suggestion}
                      type="button"
                      disabled={loading || !askAvailability.canAsk}
                      onClick={() => {
                        setQuestion(suggestion)
                        void handleAsk(suggestion)
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {result.warnings.length ? (
              <ul className="warning-list">
                {result.warnings.map((item) => <li key={item}>{item}</li>)}
              </ul>
            ) : null}
          </>
        ) : (
          <div className="empty-state" aria-live="polite">
            {loading ? 'Searching your selected documents for supporting evidence…' : 'Your answer will appear here with citations and supporting passages.'}
          </div>
        )}
        {loading && result ? <p className="copy-feedback" role="status">Researching your follow-up…</p> : null}
      </section>
    </div>
  )
}

function SearchPage({ documents }: { documents: DocumentItem[] }) {
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<'keyword' | 'semantic' | 'hybrid'>('hybrid')
  const [results, setResults] = useState<SearchHit[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function runSearch() {
    if (!query.trim()) return
    setLoading(true)
    setError('')
    try {
      const payload = await apiJson<{ results: SearchHit[] }>('/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, mode, document_ids: documents.map((doc) => doc.id), top_k: 8 }),
      })
      setResults(payload.results)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card page-card">
      <p className="eyebrow">Search</p>
      <h2>Discover passages in your library</h2>
      <p className="lede">Keyword search matches words. Semantic search uses local embeddings when they are available. Hybrid combines both.</p>
      <div className="toolbar">
        <label className="search-box">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search indexed passages" />
        </label>
        <select value={mode} onChange={(event) => setMode(event.target.value as 'keyword' | 'semantic' | 'hybrid')}>
          <option value="hybrid">Hybrid</option>
          <option value="keyword">Keyword</option>
          <option value="semantic">Semantic</option>
        </select>
        <button className="primary-button" type="button" onClick={() => void runSearch()} disabled={loading}>{loading ? 'Searching...' : 'Search'}</button>
      </div>
      {error ? <div className="notice error">{error}</div> : null}
      {results.length === 0 ? (
        <div className="empty-state muted">No passage results yet. Indexed documents are required.</div>
      ) : (
        <div className="source-list">
          {results.map((hit) => (
            <CitationCard
              key={hit.segment_id}
              citation={{
                document_id: hit.document_id,
                document_name: hit.document_name,
                page_number: hit.page_number,
                text: hit.text,
                score: hit.score,
                citation: `${hit.document_name} p.${hit.page_number}`,
                segment_id: hit.segment_id,
                available: true,
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function GettingStartedPage() {
  const steps = [
    { title: 'Start the backend', text: 'From backend, run uvicorn on 127.0.0.1:8001.', icon: <Shield size={18} /> },
    { title: 'Upload PDFs', text: 'Drop in research papers with selectable text.', icon: <Upload size={18} /> },
    { title: 'Ask focused questions', text: 'Use Ask to explore one document or several at once.', icon: <NotebookPen size={18} /> },
    { title: 'Check evidence', text: 'Open each citation to verify the exact passage.', icon: <Search size={18} /> },
  ]
  return (
    <div className="card page-card">
      <p className="eyebrow">Getting Started</p>
      <h2>Simple flow for confident reading.</h2>
      <div className="steps-grid">
        {steps.map((step) => (
          <div className="step-card" key={step.title}>
            <div className="step-icon">{step.icon}</div>
            <h3>{step.title}</h3>
            <p>{step.text}</p>
          </div>
        ))}
      </div>
      <div className="checklist-box">
        <h3>Checklist</h3>
        <ul>
          <li>Backend listening on 127.0.0.1:8001</li>
          <li>Frontend at http://localhost:5174</li>
          <li>Ollama running with llama3.2:3b and nomic-embed-text</li>
          <li>Upload a PDF with selectable text</li>
          <li>Ask a question and open citations</li>
        </ul>
      </div>
    </div>
  )
}

function EvaluationPage() {
  const [result, setResult] = useState<EvaluationResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function run() {
    setLoading(true)
    setError('')
    try {
      setResult(await apiJson<EvaluationResult>('/evaluate', { method: 'POST' }))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="card page-card">
      <p className="eyebrow">Evaluation Centre</p>
      <h2>Measure retrieval on a local fixture</h2>
      <p className="lede">This uses bundled example questions, not your private library. Scores are only shown when they were calculated.</p>
      <button className="primary-button" type="button" onClick={() => void run()} disabled={loading}>
        {loading ? 'Running evaluation...' : 'Run local evaluation'}
      </button>
      {error ? <div className="notice error">{error}</div> : null}
      {!result ? (
        <div className="empty-state muted">No measured values yet. Run the evaluation to compute recall, precision, citation validity, latency, and error rate.</div>
      ) : (
        <div className="stats-grid" style={{ marginTop: 24 }}>
          <div className="stat-card card"><div><strong>{result.recall_at_k ?? 'n/a'}</strong><span>Recall@k</span></div></div>
          <div className="stat-card card"><div><strong>{result.precision_at_k ?? 'n/a'}</strong><span>Precision@k</span></div></div>
          <div className="stat-card card"><div><strong>{result.citation_validity_rate ?? 'n/a'}</strong><span>Citation validity</span></div></div>
          <div className="stat-card card"><div><strong>{result.latency_ms} ms</strong><span>Run latency</span></div></div>
          <div className="stat-card card"><div><strong>{result.error_rate}</strong><span>Error rate</span></div></div>
        </div>
      )}
      {result ? (
        <div className="checklist-box">
          <h3>Notes</h3>
          <ul>
            {result.notes.map((note) => <li key={note}>{note}</li>)}
            <li>Unavailable metrics: {result.unavailable_metrics.join(', ') || 'none'}</li>
            <li>Targets: recall {result.thresholds.recall_at_k_target}, citation validity {result.thresholds.citation_validity_target}, k={result.thresholds.k}</li>
          </ul>
        </div>
      ) : null}
    </div>
  )
}

function PrivacyPage({ runtime, backendHealth, onRefresh }: { runtime: RuntimeStatus | null; backendHealth: 'unknown' | 'ok' | 'down'; onRefresh: () => void }) {
  return (
    <div className="card page-card settings-panel">
      <p className="eyebrow">Local AI and Privacy Centre</p>
      <h2>What stays on this machine</h2>
      <button className="secondary-button" type="button" onClick={onRefresh}>Refresh status</button>
      <dl className="meta-list" style={{ marginTop: 20 }}>
        <div><dt>Backend</dt><dd>{backendHealth === 'ok' ? 'Reachable' : backendHealth === 'down' ? 'Unreachable' : 'Checking'}</dd></div>
        <div><dt>Ollama</dt><dd>{runtime?.ollama_reachable ? 'Reachable' : 'Not reachable'}</dd></div>
        <div><dt>Generation model</dt><dd>{runtime ? `${runtime.generation_model} · ${runtime.generation_available ? 'available' : 'missing'}` : 'Unknown'}</dd></div>
        <div><dt>Embedding model</dt><dd>{runtime ? `${runtime.embedding_model} · ${runtime.embedding_available ? 'available' : 'missing'}` : 'Unknown'}</dd></div>
        <div><dt>Document processing</dt><dd>{runtime?.local_processing ? 'Local services only' : 'Unknown'}</dd></div>
        <div><dt>Data location</dt><dd>{runtime?.data_location || 'backend/data on this computer'}</dd></div>
      </dl>
      {runtime?.recovery_hint ? <div className="notice error">{runtime.recovery_hint}</div> : null}
      <div className="checklist-box">
        <h3>Backup guidance</h3>
        <ul>
          <li>Copy `backend/data/lucent.db` and the `backend/data/uploads` folder to back up your library.</li>
          <li>Lucent does not send PDFs to paid APIs.</li>
          <li>This page does not claim third-party audits or certifications.</li>
        </ul>
      </div>
    </div>
  )
}

function SettingsPage({
  theme,
  onThemeChange,
  runtime,
  backendHealth,
  onRefresh,
}: {
  theme: ThemeSettings
  onThemeChange: (next: ThemeSettings) => void
  runtime: RuntimeStatus | null
  backendHealth: 'unknown' | 'ok' | 'down'
  onRefresh: () => void
}) {
  const paletteOptions = Object.entries(themePalettes) as [ThemeColor, typeof themePalettes['sky-blue']][]
  const selectedPresetAccent = theme.mode === 'dark' ? themePalettes[theme.color].darkAccent : themePalettes[theme.color].lightAccent
  const customAccent = isHexColor(theme.customAccent) ? theme.customAccent : selectedPresetAccent
  const [hexDraft, setHexDraft] = useState(theme.customAccent || selectedPresetAccent)
  const [hexError, setHexError] = useState('')

  useEffect(() => {
    setHexDraft(theme.customAccent || selectedPresetAccent)
  }, [theme.customAccent, selectedPresetAccent])

  function applyHex(value: string) {
    setHexDraft(value)
    const normalized = normalizeHex(value)
    if (!normalized) {
      setHexError('Enter a 6-digit hex color such as #356fe6.')
      return
    }
    setHexError('')
    onThemeChange({ ...theme, customAccent: normalized })
  }

  return (
    <div className="card page-card settings-panel">
      <p className="eyebrow">Settings</p>
      <h2>Connection and appearance</h2>

      <div className="checklist-box">
        <h3>Local services</h3>
        <p>API base: {API_BASE}</p>
        <p>Backend: {backendHealth === 'ok' ? 'connected' : backendHealth === 'down' ? 'unreachable' : 'checking'}</p>
        <p>Ollama: {runtime ? (runtime.ollama_reachable ? 'reachable' : 'offline') : 'unknown until the backend responds'}</p>
        {runtime?.recovery_hint ? <p>{runtime.recovery_hint}</p> : null}
        <button className="secondary-button" type="button" onClick={onRefresh}>Check connection</button>
      </div>

      <div className="theme-group">
        <label>
          <span>Mode</span>
          <select value={theme.mode} onChange={(event) => onThemeChange({ ...theme, mode: event.target.value as ThemeMode })}>
            <option value="light">Light mode</option>
            <option value="dark">Dark mode</option>
            <option value="system">System preference</option>
          </select>
        </label>
      </div>

      <div className="swatches" role="list">
        {paletteOptions.map(([key, palette]) => (
          <button
            key={key}
            type="button"
            className={`swatch ${theme.color === key && !theme.customAccent ? 'selected' : ''}`}
            style={{ background: palette.lightAccent }}
            onClick={() => onThemeChange({ ...theme, color: key, customAccent: '' })}
            aria-label={`Set color preset ${palette.label}`}
            aria-pressed={theme.color === key && !theme.customAccent}
            title={palette.label}
          />
        ))}
      </div>
      <p className="lede">Presets: {paletteOptions.map(([, palette]) => palette.label).join(', ')}. Active: {themePalettes[theme.color].label}{theme.customAccent ? ' with custom accent' : ''}.</p>

      <div className="theme-preview card">
        <strong>Live preview</strong>
        <p>Page, sidebar, cards, and buttons follow the selected tokens.</p>
        <button className="primary-button" type="button">Primary action</button>
      </div>

      <div className="theme-group custom-color-row">
        <label>
          <span>Custom accent</span>
          <input
            type="color"
            value={customAccent}
            onChange={(event) => onThemeChange({ ...theme, customAccent: event.target.value })}
          />
        </label>
        <label className="hex-field">
          <span>Hex</span>
          <input
            type="text"
            value={hexDraft}
            onChange={(event) => applyHex(event.target.value)}
            placeholder="#356fe6"
            aria-invalid={Boolean(hexError)}
            aria-label="Custom accent hex value"
          />
        </label>
      </div>
      {hexError ? <p className="warning-copy">{hexError}</p> : null}

      <button type="button" className="secondary-button" onClick={() => onThemeChange(defaultTheme)}>
        Reset to defaults
      </button>
    </div>
  )
}

export default App
