import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, Check, CheckCircle2, FileText, FileUp, MessageSquareText, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react'
import { documentPagePath, toggleDocumentSelection } from '../lib/document-library'
import { formatBytes, formatRelative, plural } from '../lib/format'
import { isIndexed, useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, PageHeader, ProgressBar, Segmented } from '../ui/primitives'

type SortKey = 'recent' | 'name' | 'pages'

export default function LibraryPage() {
  const {
    documents, isFetching, loadError, selectedIds, setSelectedIds, refreshDocuments,
    uploads, uploadFiles, clearFinishedUploads, deleteDocument,
  } = useAppData()
  const navigate = useNavigate()
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const busy = uploads.some((job) => job.phase === 'uploading' || job.phase === 'indexing')

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const filtered = needle
      ? documents.filter((doc) => `${doc.name} ${doc.file_name}`.toLowerCase().includes(needle))
      : documents
    return [...filtered].sort((a, b) => (
      sort === 'name' ? a.name.localeCompare(b.name)
        : sort === 'pages' ? b.page_count - a.page_count
          : b.upload_date.localeCompare(a.upload_date)
    ))
  }, [documents, query, sort])

  function handleFiles(list: FileList | null) {
    const files = Array.from(list || [])
    if (files.length) void uploadFiles(files)
  }

  const allVisibleSelected = visible.length > 0 && visible.every((doc) => selectedIds.includes(doc.id))

  return (
    <div className="page">
      <PageHeader
        eyebrow="Your Library"
        title="Documents"
        description="Select the documents you want to use in Ask. Nothing is selected automatically."
        actions={(
          <>
            <Button variant="ghost" icon={<RefreshCw size={16} />} onClick={() => void refreshDocuments()} loading={isFetching && documents.length > 0}>Refresh</Button>
            <Button variant="primary" icon={<Upload size={16} />} onClick={() => inputRef.current?.click()}>Upload PDF</Button>
          </>
        )}
      />

      <input ref={inputRef} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(event) => { handleFiles(event.target.files); event.target.value = '' }} />

      <div
        className={`dropzone ${dragOver ? 'active' : ''}`}
        role="button"
        tabIndex={0}
        aria-label="Upload PDFs: drop files here or press Enter to browse"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inputRef.current?.click() } }}
        onDragOver={(event) => { event.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(event) => { event.preventDefault(); setDragOver(false); handleFiles(event.dataTransfer.files) }}
      >
        <span className="doc-icon"><FileUp size={22} /></span>
        <div>
          <strong>{dragOver ? 'Drop to upload' : 'Drag and drop PDFs here, or click to browse'}</strong>
          <div className="small">PDFs with selectable text, up to 20 MB each. Processed and stored only on this computer.</div>
        </div>
      </div>

      {uploads.length ? (
        <div className="upload-list" aria-live="polite">
          {uploads.map((job) => (
            <div className="upload-item" key={job.id}>
              <div className="upload-item-head">
                {job.phase === 'done' ? <CheckCircle2 size={17} color="var(--success)" />
                  : job.phase === 'error' ? <AlertTriangle size={17} color="var(--danger)" />
                    : <FileText size={17} color="var(--accent-text)" />}
                <strong>{job.name}</strong>
                <span className="small muted">
                  {job.phase === 'uploading' ? `Uploading ${Math.round(job.progress)}%`
                    : job.phase === 'indexing' ? 'Extracting text and indexing…'
                      : job.phase === 'done' ? 'Ready' : 'Failed'}
                </span>
              </div>
              {job.phase === 'uploading' || job.phase === 'indexing' ? (
                <ProgressBar value={job.progress} indeterminate={job.phase === 'indexing'} label={`Upload progress for ${job.name}`} />
              ) : null}
              {job.error ? <div className="small" style={{ color: 'var(--danger)' }}>{job.error}</div> : null}
            </div>
          ))}
          {!busy ? <div><Button variant="ghost" size="sm" onClick={clearFinishedUploads}>Clear finished uploads</Button></div> : null}
        </div>
      ) : null}

      {loadError ? <Alert tone="danger" title="Could not load your library">{loadError}</Alert> : null}

      <div className="toolbar">
        <label className="input-icon">
          <Search size={16} />
          <input className="input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter documents by name" aria-label="Filter documents" />
        </label>
        <Segmented<SortKey>
          label="Sort documents"
          value={sort}
          onChange={setSort}
          options={[{ value: 'recent', label: 'Recent' }, { value: 'name', label: 'Name' }, { value: 'pages', label: 'Pages' }]}
        />
        {visible.length ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedIds(allVisibleSelected
              ? selectedIds.filter((id) => !visible.some((doc) => doc.id === id))
              : Array.from(new Set([...selectedIds, ...visible.filter(isIndexed).map((doc) => doc.id)])))}
          >
            {allVisibleSelected ? 'Deselect shown' : 'Select all shown'}
          </Button>
        ) : null}
      </div>

      {isFetching && !documents.length ? (
        <div className="document-grid" aria-label="Loading documents">
          {[0, 1, 2].map((index) => <div key={index} className="skeleton skeleton-card" />)}
        </div>
      ) : documents.length === 0 ? (
        <EmptyState
          icon={<FileUp size={22} />}
          title="No documents yet"
          actions={<Button variant="primary" icon={<Upload size={16} />} onClick={() => inputRef.current?.click()}>Upload a PDF</Button>}
        >
          Upload a PDF with selectable text to start summarizing, asking questions and studying.
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState icon={<Search size={22} />} title="No matching documents" actions={<Button onClick={() => setQuery('')}>Clear filter</Button>}>
          Nothing in your library matches “{query}”.
        </EmptyState>
      ) : (
        <div className="document-grid">
          {visible.map((doc, index) => {
            const selected = selectedIds.includes(doc.id)
            const ready = isIndexed(doc)
            return (
              <article
                key={doc.id}
                className={`card card-lift document-card ${selected ? 'selected' : ''}`}
                style={{ '--i': index } as React.CSSProperties}
              >
                <div className="document-card-top">
                  <span className="doc-icon"><FileText size={18} /></span>
                  <div className="document-card-title">
                    <Link to={documentPagePath(doc.id)} title={doc.name}>{doc.name}</Link>
                    <span>Added {formatRelative(doc.upload_date)}</span>
                  </div>
                  <button
                    type="button"
                    className="checkbox"
                    role="checkbox"
                    aria-checked={selected}
                    aria-label={selected ? `Deselect ${doc.name}` : `Select ${doc.name}`}
                    disabled={!ready}
                    title={ready ? (selected ? 'Selected for Ask' : 'Select for Ask') : 'No indexed text to search'}
                    onClick={() => setSelectedIds(toggleDocumentSelection(selectedIds, doc.id))}
                  >
                    <Check size={15} strokeWidth={3} />
                  </button>
                </div>
                <dl className="meta-grid">
                  <div><dt>Pages</dt><dd>{doc.page_count}</dd></div>
                  <div><dt>Passages</dt><dd>{doc.chunk_count ?? 0}</dd></div>
                  <div><dt>Size</dt><dd>{formatBytes(doc.size_bytes)}</dd></div>
                  <div><dt>Status</dt><dd>{ready ? (doc.status === 'warning' ? 'Keyword only' : 'Ready') : 'No text'}</dd></div>
                </dl>
                {doc.warning ? <div className="small" style={{ color: 'var(--warning)' }}>{doc.warning}</div> : null}
                <div className="document-card-footer">
                  <span className={`badge ${ready ? (doc.status === 'warning' ? 'badge-warning' : 'badge-success') : 'badge-warning'}`}>
                    {ready ? (doc.status === 'warning' ? 'Limited' : 'Indexed') : 'Needs text'}
                  </span>
                  <div className="button-row">
                    <Button variant="ghost" size="sm" iconOnly icon={<Trash2 size={16} />} aria-label={`Delete ${doc.name}`} tooltip="Delete" onClick={() => void deleteDocument(doc.id)} />
                    <Link className="btn btn-secondary btn-sm" to={documentPagePath(doc.id)}>Open</Link>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {selectedIds.length ? (
        <div className="selection-bar" role="region" aria-label="Selection">
          <strong>{plural(selectedIds.length, 'document')} selected</strong>
          <Button variant="ghost" size="sm" icon={<X size={15} />} onClick={() => setSelectedIds([])}>Clear</Button>
          <Button variant="primary" size="sm" icon={<MessageSquareText size={15} />} onClick={() => navigate('/ask')}>Ask selected</Button>
        </div>
      ) : null}
    </div>
  )
}
