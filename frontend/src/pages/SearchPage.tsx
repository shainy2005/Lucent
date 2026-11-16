import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { FileSearch, Search } from 'lucide-react'
import { SourceCard } from '../components/Sources'
import { apiJson } from '../lib/api'
import { plural } from '../lib/format'
import type { SearchHit } from '../lib/types'
import { isIndexed, useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, PageHeader, Segmented } from '../ui/primitives'

type Mode = 'hybrid' | 'keyword' | 'semantic'

export default function SearchPage() {
  const { documents, selectedIds } = useAppData()
  const [query, setQuery] = useState('')
  const [lastQuery, setLastQuery] = useState('')
  const [mode, setMode] = useState<Mode>('hybrid')
  const [scope, setScope] = useState<string>('all')
  const [results, setResults] = useState<SearchHit[] | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const indexed = documents.filter(isIndexed)
  const selectedInLibrary = selectedIds.filter((id) => indexed.some((doc) => doc.id === id))

  // The scope is always explicit and visible: the whole library, the documents
  // selected in Your Library, or one document.
  const scopeIds = scope === 'all' ? indexed.map((doc) => doc.id)
    : scope === 'selected' ? selectedInLibrary
      : [scope]

  async function runSearch(event?: FormEvent) {
    event?.preventDefault()
    const text = query.trim()
    if (!text) return
    if (!scopeIds.length) {
      setError('There are no documents in the chosen scope.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const payload = await apiJson<{ results: SearchHit[] }>('/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: text, mode, document_ids: scopeIds, top_k: 12 }),
      })
      setResults(payload.results)
      setLastQuery(text)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <PageHeader eyebrow="Search" title="Find passages" description="Search the exact text of your documents. Results link straight to the page they came from." />

      <form className="card card-pad stack" onSubmit={(event) => void runSearch(event)}>
        <div className="toolbar">
          <label className="input-icon" style={{ flex: '1 1 320px', maxWidth: 'none' }}>
            <Search size={16} />
            <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search for a term, definition or phrase" aria-label="Search query" />
          </label>
          <Button type="submit" variant="primary" loading={loading} disabled={!query.trim() || !indexed.length}>Search</Button>
        </div>
        <div className="toolbar">
          <Segmented<Mode>
            label="Search mode"
            value={mode}
            onChange={setMode}
            options={[{ value: 'hybrid', label: 'Hybrid' }, { value: 'keyword', label: 'Keyword' }, { value: 'semantic', label: 'Semantic' }]}
          />
          <select className="select" style={{ width: 'auto', minWidth: 220 }} value={scope} onChange={(event) => setScope(event.target.value)} aria-label="Search scope">
            <option value="all">All documents ({indexed.length})</option>
            <option value="selected" disabled={!selectedInLibrary.length}>Selected in library ({selectedInLibrary.length})</option>
            {indexed.map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
          </select>
          <span className="hint">
            {mode === 'hybrid' ? 'Combines meaning and exact words.' : mode === 'keyword' ? 'Matches the exact words you type.' : 'Matches meaning using local embeddings.'}
          </span>
        </div>
      </form>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!indexed.length ? (
        <EmptyState icon={<FileSearch size={22} />} title="Nothing to search yet" actions={<Link className="btn btn-primary" to="/library">Upload a PDF</Link>}>
          Upload a PDF with selectable text to search its passages.
        </EmptyState>
      ) : loading ? (
        <div className="source-list" aria-hidden="true">
          {[0, 1, 2].map((index) => <div key={index} className="skeleton" style={{ height: 96, borderRadius: 12 }} />)}
        </div>
      ) : results === null ? (
        <EmptyState icon={<Search size={22} />} title="Search your library">Type a word or phrase above and press Enter.</EmptyState>
      ) : results.length === 0 ? (
        <EmptyState icon={<Search size={22} />} title="No matching passages">Try different wording, or switch to Hybrid or Semantic mode.</EmptyState>
      ) : (
        <div className="stack-sm">
          <span className="small muted">{plural(results.length, 'passage')} for “{lastQuery}”</span>
          <div className="source-list">
            {results.map((hit, index) => (
              <SourceCard
                key={hit.segment_id}
                index={index}
                showScore
                highlight={lastQuery}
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
        </div>
      )}
    </div>
  )
}
