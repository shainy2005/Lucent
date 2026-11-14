import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import ExportActions from './ExportActions'
import { apiJson } from './lib/api'
import { buildCitationTarget } from './lib/answer-format'
import { buildComparisonExport } from './lib/export'
import {
  getIndexedComparisonDocuments,
  isValidComparisonSelection,
} from './lib/comparison'
import type { ComparisonClaim, DocumentComparisonResult } from './lib/comparison'
import type { DocumentItem } from './lib/types'

function ClaimSources({ claim }: { claim: ComparisonClaim }) {
  if (!claim.citations.length) return null
  return (
    <div className="comparison-sources" aria-label="Claim sources">
      {claim.citations.map((citation, index) => {
        const target = buildCitationTarget(citation)
        const key = `${citation.document_id}-${citation.page_number}-${index}`
        return target ? (
          <Link
            className="comparison-source"
            key={key}
            to={target}
            aria-label={`Open ${citation.document_name}, page ${citation.page_number}`}
          >
            {citation.document_name} · p.{citation.page_number}
          </Link>
        ) : null
      })}
    </div>
  )
}

function ClaimList({ claims, emptyText }: { claims: ComparisonClaim[]; emptyText: string }) {
  if (!claims.length) return <p className="muted-copy">{emptyText}</p>
  return (
    <ul className="comparison-claim-list">
      {claims.map((claim, index) => (
        <li className="comparison-claim" key={`${claim.text}-${index}`}>
          <p>{claim.text}</p>
          <ClaimSources claim={claim} />
        </li>
      ))}
    </ul>
  )
}

export default function ComparePage({ documents, isFetching }: { documents: DocumentItem[]; isFetching: boolean }) {
  const indexedDocuments = useMemo(() => getIndexedComparisonDocuments(documents), [documents])
  const [documentAId, setDocumentAId] = useState('')
  const [documentBId, setDocumentBId] = useState('')
  const [result, setResult] = useState<DocumentComparisonResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const documentA = indexedDocuments.find((document) => document.id === documentAId)
  const documentB = indexedDocuments.find((document) => document.id === documentBId)

  function updateSelection(side: 'a' | 'b', value: string) {
    if (side === 'a') setDocumentAId(value)
    else setDocumentBId(value)
    setResult(null)
    setError('')
  }

  async function compareSelectedDocuments() {
    if (!isValidComparisonSelection(documentAId, documentBId, documents)) {
      setError('Select two different indexed PDFs before comparing.')
      return
    }
    setLoading(true)
    setError('')
    setResult(null)
    try {
      const comparison = await apiJson<DocumentComparisonResult>('/documents/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_a_id: documentAId, document_b_id: documentBId }),
      })
      setResult(comparison)
    } catch (requestError) {
      setError((requestError as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="compare-layout">
      <section className="card page-card compare-controls">
        <p className="eyebrow">Compare Documents</p>
        <h2>Explore how two PDFs relate</h2>
        <p className="lede">Lucent reviews indexed passages from each selected document separately. It does not treat an unreviewed passage as absent from the full PDF.</p>
        {isFetching ? (
          <div className="empty-state" aria-live="polite">Loading indexed documents from your library…</div>
        ) : indexedDocuments.length < 2 ? (
          <div className="empty-state muted" role="status">
            {documents.length === 0
              ? <>Your library is empty. Upload and index two PDFs in <Link to="/library">Your Library</Link> to compare them.</>
              : <>At least two PDFs with indexed text are needed. Add or index documents in <Link to="/library">Your Library</Link>.</>}
          </div>
        ) : (
          <div className="compare-selectors">
            <label className="theme-group">
              <span>Document A</span>
              <select value={documentAId} onChange={(event) => updateSelection('a', event.target.value)}>
                <option value="">Select Document A</option>
                {indexedDocuments.map((document) => (
                  <option key={document.id} value={document.id} disabled={document.id === documentBId}>{document.name}</option>
                ))}
              </select>
            </label>
            <label className="theme-group">
              <span>Document B</span>
              <select value={documentBId} onChange={(event) => updateSelection('b', event.target.value)}>
                <option value="">Select Document B</option>
                {indexedDocuments.map((document) => (
                  <option key={document.id} value={document.id} disabled={document.id === documentAId}>{document.name}</option>
                ))}
              </select>
            </label>
          </div>
        )}
        {documentA && documentB ? (
          <div className="comparison-document-labels" aria-live="polite">
            <span><strong>A</strong> {documentA.name}</span>
            <span><strong>B</strong> {documentB.name}</span>
          </div>
        ) : null}
        <button
          className="primary-button"
          type="button"
          disabled={loading || !isValidComparisonSelection(documentAId, documentBId, documents)}
          onClick={() => void compareSelectedDocuments()}
        >
          {loading ? 'Comparing locally…' : 'Compare Documents'}
        </button>
        {error ? <div className="notice error" role="alert">{error}</div> : null}
      </section>

      <section className="card page-card compare-results" aria-live="polite">
        <div className="answer-header">
          <div>
            <p className="eyebrow">Evidence-based comparison</p>
            <h3>{result ? `${result.document_a.name} and ${result.document_b.name}` : 'Your comparison will appear here'}</h3>
          </div>
        </div>
        {result?.supported ? (
          <ExportActions
            filename={`lucent-document-comparison-${result.document_a.name}-vs-${result.document_b.name}`}
            markdown={() => buildComparisonExport(result)}
          />
        ) : null}
        {loading ? (
          <div className="empty-state">Lucent is reviewing the selected documents separately…</div>
        ) : result?.supported === false ? (
          <div className="notice warning" role="status">{result.message || 'The retrieved passages do not provide enough evidence for a reliable comparison.'}</div>
        ) : !result ? (
          <div className="empty-state">Choose two different indexed PDFs, then compare them when ready.</div>
        ) : (
          <div className="comparison-content">
            <section className="overview-section">
              <h4>Shared Topics</h4>
              <ClaimList claims={result.shared_topics} emptyText="No shared topic was supported by the passages reviewed." />
            </section>
            <section className="overview-section">
              <h4>Key Differences</h4>
              <ClaimList claims={result.key_differences} emptyText="No meaningful difference was established by the retrieved evidence." />
            </section>
            <div className="comparison-unique-grid">
              <section className="overview-section">
                <h4>Unique to Document A <span className="muted-copy">· {result.document_a.name}</span></h4>
                <ClaimList claims={result.unique_to_a} emptyText="No supported unique topic was identified in the passages reviewed." />
              </section>
              <section className="overview-section">
                <h4>Unique to Document B <span className="muted-copy">· {result.document_b.name}</span></h4>
                <ClaimList claims={result.unique_to_b} emptyText="No supported unique topic was identified in the passages reviewed." />
              </section>
            </div>
            {result.overall_takeaway ? (
              <section className="overview-section">
                <h4>Overall Takeaway</h4>
                <p>{result.overall_takeaway.text}</p>
                <ClaimSources claim={result.overall_takeaway} />
              </section>
            ) : null}
          </div>
        )}
      </section>
    </div>
  )
}
