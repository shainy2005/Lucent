import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, Clock, GitCompare, Sparkles } from 'lucide-react'
import ExportActions from '../components/ExportActions'
import { buildCitationTarget } from '../lib/answer-format'
import { apiJson } from '../lib/api'
import { getIndexedComparisonDocuments, isValidComparisonSelection } from '../lib/comparison'
import type { ComparisonClaim, DocumentComparisonResult } from '../lib/comparison'
import { buildComparisonExport } from '../lib/export'
import { formatElapsed } from '../lib/format'
import { useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, PageHeader, ProgressBar, SkeletonLines } from '../ui/primitives'

function ClaimSources({ claim, documentAId }: { claim: ComparisonClaim; documentAId: string }) {
  if (!claim.citations.length) return null
  return (
    <div className="cluster" aria-label="Claim sources">
      {claim.citations.map((citation, index) => {
        const target = buildCitationTarget(citation)
        return target ? (
          <Link key={`${citation.document_id}-${citation.page_number}-${index}`} className="page-link" to={target} aria-label={`Open ${citation.document_name}, page ${citation.page_number}`}>
            {citation.document_id === documentAId ? 'A' : 'B'} · p.{citation.page_number}
          </Link>
        ) : null
      })}
    </div>
  )
}

function ClaimList({ claims, emptyText, documentAId }: { claims: ComparisonClaim[]; emptyText: string; documentAId: string }) {
  if (!claims.length) return <p className="small muted">{emptyText}</p>
  return (
    <ul className="claim-list">
      {claims.map((claim, index) => (
        <li className="claim" key={`${claim.text}-${index}`} style={{ '--i': index } as React.CSSProperties}>
          <p>{claim.text}</p>
          <ClaimSources claim={claim} documentAId={documentAId} />
        </li>
      ))}
    </ul>
  )
}

export default function ComparePage() {
  const { documents, isFetching, runtime } = useAppData()
  const indexedDocuments = useMemo(() => getIndexedComparisonDocuments(documents), [documents])
  const [documentAId, setDocumentAId] = useState('')
  const [documentBId, setDocumentBId] = useState('')
  const [result, setResult] = useState<DocumentComparisonResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const valid = isValidComparisonSelection(documentAId, documentBId, documents)
  const modelReady = runtime ? runtime.generation_available : true

  function update(side: 'a' | 'b', value: string) {
    if (side === 'a') setDocumentAId(value)
    else setDocumentBId(value)
    setResult(null)
    setError('')
  }

  async function compare() {
    if (!valid) { setError('Select two different indexed PDFs before comparing.'); return }
    setLoading(true)
    setError('')
    setResult(null)
    setElapsed(0)
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    try {
      setResult(await apiJson<DocumentComparisonResult>('/documents/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_a_id: documentAId, document_b_id: documentBId }),
      }))
    } catch (requestError) {
      setError((requestError as Error).message)
    } finally {
      window.clearInterval(timer)
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Compare Documents"
        title="See how two PDFs relate"
        description="Lucent reviews passages from each document separately and cites both sides. It never treats an unreviewed passage as missing from the whole PDF."
      />

      <section className="card card-pad stack">
        {isFetching && !documents.length ? (
          <SkeletonLines lines={2} title={false} />
        ) : indexedDocuments.length < 2 ? (
          <EmptyState icon={<GitCompare size={22} />} title="Two indexed PDFs are needed" actions={<Link className="btn btn-primary" to="/library">Open Your Library</Link>}>
            {documents.length === 0 ? 'Your library is empty. Upload two PDFs to compare them.' : 'Add or index at least one more document with selectable text.'}
          </EmptyState>
        ) : (
          <>
            <div className="compare-pickers">
              <div className="field">
                <label className="label" htmlFor="compare-a"><span className="doc-tag a" style={{ marginRight: 6 }}>A</span>First document</label>
                <select id="compare-a" className="select" value={documentAId} onChange={(event) => update('a', event.target.value)}>
                  <option value="">Select Document A…</option>
                  {indexedDocuments.map((doc) => <option key={doc.id} value={doc.id} disabled={doc.id === documentBId}>{doc.name}</option>)}
                </select>
              </div>
              <Button
                variant="ghost"
                iconOnly
                icon={<ArrowLeftRight size={17} />}
                aria-label="Swap documents"
                tooltip="Swap"
                disabled={!documentAId && !documentBId}
                onClick={() => { setDocumentAId(documentBId); setDocumentBId(documentAId); setResult(null) }}
              />
              <div className="field">
                <label className="label" htmlFor="compare-b"><span className="doc-tag b" style={{ marginRight: 6 }}>B</span>Second document</label>
                <select id="compare-b" className="select" value={documentBId} onChange={(event) => update('b', event.target.value)}>
                  <option value="">Select Document B…</option>
                  {indexedDocuments.map((doc) => <option key={doc.id} value={doc.id} disabled={doc.id === documentAId}>{doc.name}</option>)}
                </select>
              </div>
            </div>
            <div className="button-row between">
              <span className="hint">{valid ? 'Ready to compare.' : 'Choose two different documents.'}</span>
              <Button variant="primary" icon={<GitCompare size={16} />} loading={loading} disabled={!valid || !modelReady} onClick={() => void compare()}>
                {loading ? 'Comparing…' : 'Compare documents'}
              </Button>
            </div>
            {!modelReady ? <Alert tone="warning">The local model is unavailable. Start Ollama to compare documents.</Alert> : null}
          </>
        )}
      </section>

      {loading ? (
        <section className="card card-pad stack" aria-live="polite">
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <strong><Sparkles size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Reviewing both documents…</strong>
            <span className="badge"><Clock size={12} /> {formatElapsed(elapsed)}</span>
          </div>
          <ProgressBar indeterminate label="Comparing documents" />
          <SkeletonLines lines={5} />
        </section>
      ) : error ? (
        <Alert tone="danger" title="The comparison could not be completed">{error}</Alert>
      ) : result && !result.supported ? (
        <Alert tone="warning" title="Not enough evidence">{result.message || 'The retrieved passages do not provide enough evidence for a reliable comparison.'}</Alert>
      ) : result ? (
        <section className="card card-pad-lg stack-lg" aria-live="polite">
          <div className="card-header" style={{ marginBottom: 0 }}>
            <div className="card-heading">
              <span className="eyebrow">Evidence-based comparison</span>
              <div className="cluster">
                <span className="doc-tag a">A</span><strong>{result.document_a.name}</strong>
                <span className="subtle">and</span>
                <span className="doc-tag b">B</span><strong>{result.document_b.name}</strong>
              </div>
            </div>
            <ExportActions filename={`lucent-comparison-${result.document_a.name}-vs-${result.document_b.name}`} markdown={() => buildComparisonExport(result)} />
          </div>

          {result.overall_takeaway ? (
            <div className="overview-block stack-sm">
              <span className="eyebrow">Overall takeaway</span>
              <p className="prose">{result.overall_takeaway.text}</p>
              <ClaimSources claim={result.overall_takeaway} documentAId={result.document_a.id} />
            </div>
          ) : null}

          <div className="grid-2">
            <section className="compare-section">
              <h3>Shared topics</h3>
              <ClaimList claims={result.shared_topics} documentAId={result.document_a.id} emptyText="No shared topic was supported by the passages reviewed." />
            </section>
            <section className="compare-section">
              <h3>Key differences</h3>
              <ClaimList claims={result.key_differences} documentAId={result.document_a.id} emptyText="No meaningful difference was established by the retrieved evidence." />
            </section>
            <section className="compare-section">
              <h3><span className="doc-tag a">A</span> Only in {result.document_a.name}</h3>
              <ClaimList claims={result.unique_to_a} documentAId={result.document_a.id} emptyText="No supported unique topic was identified in the passages reviewed." />
            </section>
            <section className="compare-section">
              <h3><span className="doc-tag b">B</span> Only in {result.document_b.name}</h3>
              <ClaimList claims={result.unique_to_b} documentAId={result.document_a.id} emptyText="No supported unique topic was identified in the passages reviewed." />
            </section>
          </div>
        </section>
      ) : null}
    </div>
  )
}
