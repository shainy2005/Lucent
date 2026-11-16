import { useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Circle, Database, Gauge, HardDrive, RefreshCw, ShieldCheck, XCircle } from 'lucide-react'
import { apiJson } from '../lib/api'
import type { EvaluationResult } from '../lib/types'
import { isIndexed, useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, PageHeader } from '../ui/primitives'

function Check({ ok, label, detail }: { ok: boolean | null; label: string; detail?: string }) {
  return (
    <li>
      {ok === null ? <Circle size={18} color="var(--text-3)" /> : ok ? <CheckCircle2 size={18} color="var(--success)" /> : <XCircle size={18} color="var(--danger)" />}
      <span>{label}</span>
      {detail ? <span className="small subtle" style={{ marginLeft: 'auto' }}>{detail}</span> : null}
    </li>
  )
}

export function GettingStartedPage() {
  const { backendHealth, runtime, documents, refreshRuntime } = useAppData()
  const backendOk = backendHealth === 'unknown' ? null : backendHealth === 'ok'
  const steps = [
    { title: 'Start the backend', text: 'From the backend folder, start the API on 127.0.0.1:8001.', code: '.venv\\Scripts\\python -m uvicorn app.main:app --host 127.0.0.1 --port 8001' },
    { title: 'Start Ollama', text: 'Lucent uses two local models. Pull them once.', code: 'ollama pull llama3.2:3b\nollama pull nomic-embed-text' },
    { title: 'Start the frontend', text: 'From the frontend folder, start the web app on port 5174.', code: 'npm run dev' },
    { title: 'Upload and explore', text: 'Upload a PDF with selectable text, then summarize it, ask questions, or study it.', code: '' },
  ]
  return (
    <div className="page">
      <PageHeader eyebrow="Getting Started" title="Set up Lucent in four steps" description="Everything runs on this computer. Your documents are never sent to an online service." />
      <div className="grid-2">
        {steps.map((step, index) => (
          <section key={step.title} className="card step-card">
            <span className="step-number">{index + 1}</span>
            <h3>{step.title}</h3>
            <p className="muted">{step.text}</p>
            {step.code ? <code className="code-line">{step.code}</code> : <div><Link className="btn btn-primary btn-sm" to="/library">Open Your Library</Link></div>}
          </section>
        ))}
      </div>
      <section className="card card-pad">
        <div className="card-header">
          <div className="card-heading"><h2 style={{ fontSize: '1.08rem' }}>Live checklist</h2><p>Checked against your running services.</p></div>
          <Button variant="secondary" size="sm" icon={<RefreshCw size={15} />} onClick={() => void refreshRuntime()}>Check again</Button>
        </div>
        <ul className="check-list">
          <Check ok={backendOk} label="Backend reachable on 127.0.0.1:8001" />
          <Check ok={runtime ? runtime.ollama_reachable : null} label="Ollama running" />
          <Check ok={runtime ? runtime.generation_available : null} label="Generation model available" detail={runtime?.generation_model} />
          <Check ok={runtime ? runtime.embedding_available : null} label="Embedding model available" detail={runtime?.embedding_model} />
          <Check ok={documents.some(isIndexed)} label="At least one indexed PDF in your library" detail={`${documents.length} uploaded`} />
        </ul>
        {runtime?.recovery_hint ? <div style={{ marginTop: 14 }}><Alert tone="warning">{runtime.recovery_hint}</Alert></div> : null}
      </section>
    </div>
  )
}

export function EvaluationPage() {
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

  const metric = (value: number | null, asPercent = true) => (value === null || value === undefined ? 'n/a' : asPercent ? `${Math.round(value * 100)}%` : String(value))
  const metrics = result ? [
    { label: 'Recall@k', value: metric(result.recall_at_k), target: result.thresholds.recall_at_k_target },
    { label: 'Precision@k', value: metric(result.precision_at_k) },
    { label: 'Citation validity', value: metric(result.citation_validity_rate), target: result.thresholds.citation_validity_target },
    { label: 'Latency', value: `${Math.round(result.latency_ms)} ms` },
    { label: 'Error rate', value: metric(result.error_rate) },
  ] : []

  return (
    <div className="page">
      <PageHeader
        eyebrow="Evaluation"
        title="Measure retrieval quality"
        description="Runs bundled example questions against a temporary fixture — never your private library. Scores are only shown when they were actually calculated."
        actions={<Button variant="primary" icon={<Gauge size={16} />} loading={loading} onClick={() => void run()}>{loading ? 'Running…' : 'Run evaluation'}</Button>}
      />
      {error ? <Alert tone="danger" title="The evaluation could not run">{error}</Alert> : null}
      {!result ? (
        <EmptyState icon={<Gauge size={22} />} title="No measurements yet">
          Run the evaluation to compute recall, precision, citation validity, latency and error rate.
        </EmptyState>
      ) : (
        <>
          <div className="grid-3">
            {metrics.map((item) => (
              <div key={item.label} className="card card-pad stack-sm">
                <span className="small muted">{item.label}</span>
                <span className="metric-value">{item.value}</span>
                {item.target !== undefined ? <span className="hint">Target {Math.round(Number(item.target) * 100)}%</span> : null}
              </div>
            ))}
          </div>
          <section className="card card-pad stack-sm">
            <h3>Notes</h3>
            <div className="prose" style={{ fontSize: '0.93rem' }}>
              <ul>
                {result.notes.map((note) => <li key={note}>{note}</li>)}
                <li>Dataset: {result.dataset} · {result.examples} examples · k = {result.thresholds.k}</li>
                {result.unavailable_metrics.length ? <li>Not measured: {result.unavailable_metrics.join(', ')}</li> : null}
              </ul>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

export function PrivacyPage() {
  const { runtime, backendHealth, refreshRuntime } = useAppData()
  const rows = [
    { icon: <HardDrive size={18} />, label: 'Document processing', value: runtime?.local_processing ? 'Local services only' : 'Unknown' },
    { icon: <Database size={18} />, label: 'Where data is stored', value: runtime?.data_location || 'backend/data on this computer' },
    { icon: <ShieldCheck size={18} />, label: 'Generation model', value: runtime ? `${runtime.generation_model} · ${runtime.generation_available ? 'available' : 'missing'}` : 'Unknown' },
    { icon: <ShieldCheck size={18} />, label: 'Embedding model', value: runtime ? `${runtime.embedding_model} · ${runtime.embedding_available ? 'available' : 'missing'}` : 'Unknown' },
  ]
  return (
    <div className="page">
      <PageHeader
        eyebrow="Privacy"
        title="What stays on this machine"
        description="Lucent processes PDFs with local services. It does not use paid APIs or send your documents online."
        actions={<Button variant="secondary" icon={<RefreshCw size={16} />} onClick={() => void refreshRuntime()}>Refresh status</Button>}
      />
      <div className="grid-2">
        {rows.map((row) => (
          <div key={row.label} className="card stat-card">
            <span className="stat-icon">{row.icon}</span>
            <div><div className="small muted">{row.label}</div><strong>{row.value}</strong></div>
          </div>
        ))}
      </div>
      <Alert tone={backendHealth === 'ok' ? 'success' : 'warning'}>
        Backend {backendHealth === 'ok' ? 'reachable' : backendHealth === 'down' ? 'unreachable' : 'being checked'} · Ollama {runtime?.ollama_reachable ? 'reachable' : 'not reachable'}
      </Alert>
      <section className="card card-pad stack-sm">
        <h3>Backing up your library</h3>
        <div className="prose" style={{ fontSize: '0.93rem' }}>
          <ul>
            <li>Copy <span className="mono">backend/data/lucent.db</span> and the <span className="mono">backend/data/uploads</span> folder to back up everything.</li>
            <li>Saved summaries are versioned: regenerating adds a new version and never overwrites an earlier one.</li>
            <li>This page does not claim third-party audits or certifications.</li>
          </ul>
        </div>
      </section>
    </div>
  )
}
