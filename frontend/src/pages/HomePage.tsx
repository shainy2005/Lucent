import { Link } from 'react-router-dom'
import {
  ArrowRight,
  FileText,
  FileUp,
  GitCompare,
  GraduationCap,
  Layers,
  MessageSquareText,
  ShieldCheck,
} from 'lucide-react'
import { documentPagePath } from '../lib/document-library'
import { formatRelative, plural } from '../lib/format'
import { isIndexed, modelLabel, useAppData } from '../state/AppData'
import { Alert, EmptyState } from '../ui/primitives'

export default function HomePage() {
  const { documents, isFetching, backendHealth, runtime, selectedIds } = useAppData()
  const recent = [...documents].sort((a, b) => b.upload_date.localeCompare(a.upload_date)).slice(0, 5)
  const totalPages = documents.reduce((sum, doc) => sum + (doc.page_count || 0), 0)
  const totalPassages = documents.reduce((sum, doc) => sum + (doc.chunk_count || 0), 0)
  const indexedCount = documents.filter(isIndexed).length
  const status = modelLabel(runtime, backendHealth)
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'

  const actions = [
    { to: '/library', icon: <FileUp size={19} />, title: 'Add documents', text: 'Upload PDFs and select the ones you want to work with.' },
    { to: '/ask', icon: <MessageSquareText size={19} />, title: 'Ask a question', text: selectedIds.length ? `Ask across ${plural(selectedIds.length, 'selected document')}.` : 'Get cited answers from the documents you select.' },
    { to: '/study', icon: <GraduationCap size={19} />, title: 'Study a document', text: 'Practice quizzes, flashcards and revision notes.' },
    { to: '/compare', icon: <GitCompare size={19} />, title: 'Compare two PDFs', text: 'See shared topics and key differences side by side.' },
  ]

  return (
    <div className="page">
      <section className="hero">
        <span className="hero-glyph" aria-hidden="true" />
        <span className="eyebrow">{greeting}</span>
        <h1>Understand your documents with clarity and confidence.</h1>
        <p>
          Summaries, answers, quizzes and comparisons generated on this computer, with every claim linked back to the page it came from.
        </p>
        <div className="button-row">
          <Link className="btn btn-primary btn-lg" to="/library">{documents.length ? 'Open your library' : 'Upload your first PDF'}</Link>
          <Link className="btn btn-secondary btn-lg" to="/ask">Ask a question</Link>
        </div>
      </section>

      {backendHealth === 'down' ? (
        <Alert tone="danger" title="The Lucent backend is not reachable">
          Start it on port 8001, then refresh. <Link to="/getting-started">See the commands</Link>.
        </Alert>
      ) : runtime && !runtime.generation_available ? (
        <Alert tone="warning" title="The local AI model is not ready">
          {runtime.recovery_hint || 'Start Ollama to enable summaries, answers and study tools.'}
        </Alert>
      ) : null}

      <div className="grid-4">
        <div className="card stat-card">
          <div className="stat-icon"><FileText size={19} /></div>
          <div><div className="stat-value">{isFetching ? '—' : documents.length}</div><div className="stat-label">Documents</div></div>
        </div>
        <div className="card stat-card">
          <div className="stat-icon"><Layers size={19} /></div>
          <div><div className="stat-value">{isFetching ? '—' : totalPages}</div><div className="stat-label">Pages in library</div></div>
        </div>
        <div className="card stat-card">
          <div className="stat-icon"><FileUp size={19} /></div>
          <div><div className="stat-value">{isFetching ? '—' : totalPassages}</div><div className="stat-label">Indexed passages</div></div>
        </div>
        <div className="card stat-card">
          <div className="stat-icon"><ShieldCheck size={19} /></div>
          <div><div className="stat-value" style={{ fontSize: '1.05rem' }}>{status.text}</div><div className="stat-label">{runtime?.generation_model || 'Local model'}</div></div>
        </div>
      </div>

      <div className="home-layout">
        <section className="card card-pad">
          <div className="card-header">
            <div className="card-heading">
              <h2 style={{ fontSize: '1.08rem' }}>Recent documents</h2>
              <p>{indexedCount} of {documents.length} ready for questions and study.</p>
            </div>
            <Link className="btn btn-ghost btn-sm" to="/library">View all <ArrowRight size={15} /></Link>
          </div>
          {isFetching ? (
            <div className="stack-sm" aria-hidden="true">
              {[0, 1, 2].map((index) => <div key={index} className="skeleton" style={{ height: 52 }} />)}
            </div>
          ) : recent.length === 0 ? (
            <EmptyState
              icon={<FileUp size={22} />}
              title="Your library is empty"
              actions={<Link className="btn btn-primary" to="/library">Upload a PDF</Link>}
            >
              Add a PDF with selectable text. It is processed and stored only on this computer.
            </EmptyState>
          ) : (
            <div className="stack-sm">
              {recent.map((doc) => (
                <Link key={doc.id} className="doc-row" to={documentPagePath(doc.id)}>
                  <span className="doc-icon"><FileText size={18} /></span>
                  <span className="doc-row-text">
                    <strong>{doc.name}</strong>
                    <span>{plural(doc.page_count, 'page')} · added {formatRelative(doc.upload_date)}</span>
                  </span>
                  <span className={`badge ${isIndexed(doc) ? 'badge-success' : 'badge-warning'}`}>{isIndexed(doc) ? 'Ready' : 'No text'}</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="stack">
          {actions.map((action) => (
            <Link key={action.to} to={action.to} className="card card-interactive action-card">
              <div className="cluster" style={{ justifyContent: 'space-between' }}>
                <span className="stat-icon">{action.icon}</span>
                <ArrowRight className="arrow" size={18} />
              </div>
              <strong>{action.title}</strong>
              <p>{action.text}</p>
            </Link>
          ))}
        </section>
      </div>
    </div>
  )
}
