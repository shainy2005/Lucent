import { Link } from 'react-router-dom'
import { BookMarked, FileText } from 'lucide-react'
import { buildCitationTarget } from '../lib/answer-format'
import type { CitationItem } from '../lib/types'
import { Disclosure } from '../ui/primitives'

export function SourceCard({ citation, index = 0, showScore = false, highlight }: {
  citation: CitationItem
  index?: number
  showScore?: boolean
  highlight?: string
}) {
  const target = buildCitationTarget(citation)
  const body = (
    <>
      <div className="source-meta">
        <FileText size={14} />
        <span>{citation.document_name}</span>
        <span className="subtle">· p.{citation.page_number}</span>
        {showScore ? <span className="badge">{Math.round(citation.score * 100)}% match</span> : null}
      </div>
      <p className="source-text">{highlight ? <Highlighted text={citation.text} query={highlight} /> : citation.text}</p>
      {citation.available === false ? <small className="subtle">This source was removed from the library.</small> : null}
    </>
  )
  const style = { '--i': index } as React.CSSProperties
  if (!target) return <div className="source-card" style={style}>{body}</div>
  return (
    <Link className="source-card" style={style} to={target} aria-label={`Open ${citation.document_name}, page ${citation.page_number}`}>
      {body}
    </Link>
  )
}

/** Sources are collapsed by default so they never interrupt reading. */
export function SourcesPanel({ citations, title = 'Sources', defaultOpen = false }: {
  citations: CitationItem[]
  title?: string
  defaultOpen?: boolean
}) {
  if (!citations.length) return null
  return (
    <Disclosure
      title={title}
      icon={<BookMarked size={17} />}
      badge={<span className="badge">{citations.length}</span>}
      defaultOpen={defaultOpen}
    >
      <div className="source-list">
        {citations.map((citation, index) => (
          <SourceCard key={`${citation.segment_id || citation.document_id}-${citation.page_number}-${index}`} citation={citation} index={index} />
        ))}
      </div>
    </Disclosure>
  )
}

export function PageLink({ documentId, documentName, page, text = '', onOpen }: {
  documentId: string
  documentName: string
  page: number
  text?: string
  onOpen?: (page: number) => void
}) {
  if (onOpen) {
    return (
      <button type="button" className="page-link" onClick={() => onOpen(page)} aria-label={`Show page ${page} in the viewer`}>
        p.{page}
      </button>
    )
  }
  const target = buildCitationTarget({ document_id: documentId, document_name: documentName, page_number: page, text })
  return target ? <Link className="page-link" to={target} aria-label={`Open ${documentName}, page ${page}`}>p.{page}</Link> : null
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function Highlighted({ text, query }: { text: string; query: string }) {
  const terms = query.split(/\s+/).map((term) => term.trim()).filter((term) => term.length > 2)
  if (!terms.length) return <>{text}</>
  const pattern = new RegExp(`(${terms.map(escapeRegExp).join('|')})`, 'gi')
  return (
    <>
      {text.split(pattern).map((part, index) => (
        index % 2 === 1 ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>
      ))}
    </>
  )
}
