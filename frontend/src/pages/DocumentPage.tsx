import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Download, ExternalLink, FileText, GraduationCap, MessageSquareText, Trash2 } from 'lucide-react'
import SummaryPanel from '../components/SummaryPanel'
import { fileUrl } from '../lib/api'
import { formatBytes, formatDate, plural } from '../lib/format'
import { useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, SkeletonLines } from '../ui/primitives'

export default function DocumentPage() {
  const { documentId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { documents, isFetching, selectedIds, setSelectedIds, deleteDocument } = useAppData()
  const document = documents.find((item) => item.id === documentId)
  const requestedPage = Number(params.get('page') || '1')
  const snippet = params.get('snippet') || ''
  const [page, setPage] = useState(requestedPage > 0 ? requestedPage : 1)

  useEffect(() => {
    setPage(requestedPage > 0 ? requestedPage : 1)
  }, [documentId, requestedPage])

  if (!document) {
    if (isFetching) {
      return <div className="page"><div className="card card-pad"><SkeletonLines lines={5} /></div></div>
    }
    return (
      <div className="page">
        <EmptyState icon={<FileText size={22} />} title="Document not found" actions={<Link className="btn btn-primary" to="/library">Back to library</Link>}>
          This document is not in your library. It may have been removed.
        </EmptyState>
      </div>
    )
  }

  const selected = selectedIds.includes(document.id)
  const openPage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="page">
      <div className="page-header">
        <div className="page-header-text">
          <Link to="/library" className="small" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><ArrowLeft size={14} /> Library</Link>
          <h1 style={{ overflowWrap: 'anywhere' }}>{document.name}</h1>
          <p>{plural(document.page_count, 'page')} · {plural(document.chunk_count ?? 0, 'indexed passage')} · {formatBytes(document.size_bytes)} · added {formatDate(document.upload_date)}</p>
        </div>
        <div className="button-row">
          <Button
            variant={selected ? 'secondary' : 'ghost'}
            icon={<MessageSquareText size={16} />}
            onClick={() => { if (!selected) setSelectedIds([...selectedIds, document.id]); navigate('/ask') }}
            disabled={(document.chunk_count ?? 0) === 0}
          >
            Ask this document
          </Button>
          <Link className="btn btn-ghost" to={`/study?document=${encodeURIComponent(document.id)}`}><GraduationCap size={16} /> Study</Link>
          <a className="btn btn-ghost btn-icon" href={fileUrl(document.id, undefined, true)} aria-label="Download PDF" data-tooltip="Download PDF"><Download size={17} /></a>
          <Button
            variant="ghost"
            iconOnly
            icon={<Trash2 size={17} />}
            aria-label="Delete document"
            tooltip="Delete"
            onClick={async () => { if (await deleteDocument(document.id)) navigate('/library') }}
          />
        </div>
      </div>

      {document.warning ? <Alert tone="warning">{document.warning}</Alert> : null}

      <div className="document-layout">
        <section className="card viewer-card" aria-label="PDF viewer">
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <span className="small muted">Showing page {page} of {document.page_count}</span>
            <a className="btn btn-ghost btn-sm" href={fileUrl(document.id, page)} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open in new tab</a>
          </div>
          {snippet && page === requestedPage ? (
            <div className="evidence-callout">
              <strong className="small">Cited passage · p.{page}</strong>
              <p>{snippet}</p>
            </div>
          ) : null}
          <div className="viewer-frame">
            {/* Keyed by page so the built-in PDF viewer jumps to the requested page. */}
            <iframe key={`${document.id}-${page}`} title={`PDF viewer for ${document.name}`} src={fileUrl(document.id, page)} />
          </div>
        </section>

        <SummaryPanel document={document} onOpenPage={openPage} />
      </div>
    </div>
  )
}
