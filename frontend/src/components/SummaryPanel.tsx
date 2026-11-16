import { useCallback, useEffect, useRef, useState } from 'react'
import {
  BookMarked,
  Clock,
  History,
  ListChecks,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
} from 'lucide-react'
import { apiJson } from '../lib/api'
import { buildSummaryMarkdown } from '../lib/export'
import { formatDate, formatElapsed, formatRelative, plural } from '../lib/format'
import { SUMMARY_PRESETS, getStructuredSummary } from '../lib/summary-view'
import type { DocumentItem, SummaryLength, SummaryResult, SummaryVersionInfo } from '../lib/types'
import { useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { useFeedback } from '../ui/feedback'
import { Alert, Disclosure, EmptyState, ProgressBar, Segmented, SkeletonLines } from '../ui/primitives'
import ExportActions from './ExportActions'
import { PageLink, SourceCard } from './Sources'

const LENGTH_OPTIONS: Array<{ value: SummaryLength; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'short', label: 'Short' },
  { value: 'detailed', label: 'Detailed' },
]

const LENGTH_HINT: Record<SummaryLength, string> = {
  auto: 'About 100–500 words depending on the document, plus key points and terms.',
  short: 'A quick 80–150 word overview with the essential points.',
  detailed: 'A longer 400–700 word explanation with more depth.',
}

export default function SummaryPanel({ document, onOpenPage }: { document: DocumentItem; onOpenPage: (page: number) => void }) {
  const { runtime } = useAppData()
  const { toast } = useFeedback()
  const [current, setCurrent] = useState<SummaryResult | null>(null)
  const [viewing, setViewing] = useState<SummaryResult | null>(null)
  const [versions, setVersions] = useState<SummaryVersionInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const [showComposer, setShowComposer] = useState(false)
  const [instructions, setInstructions] = useState('')
  const [length, setLength] = useState<SummaryLength>('auto')
  const timer = useRef<number | null>(null)
  const indexed = (document.chunk_count ?? 0) > 0
  const modelReady = runtime ? runtime.generation_available : true

  const loadVersions = useCallback(async () => {
    try {
      setVersions(await apiJson<SummaryVersionInfo[]>(`/documents/${document.id}/summary/versions`))
    } catch {
      setVersions([])
    }
  }, [document.id])

  const loadSaved = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const envelope = await apiJson<{ summary: SummaryResult | null }>(`/documents/${document.id}/summary`)
      setCurrent(envelope.summary)
      setViewing(null)
      await loadVersions()
    } catch (err) {
      setLoadError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }, [document.id, loadVersions])

  useEffect(() => {
    void loadSaved()
    return () => { if (timer.current) window.clearInterval(timer.current) }
  }, [loadSaved])

  async function generate(options: { instructions: string; length: SummaryLength } = { instructions, length }) {
    setGenerating(true)
    setError('')
    setElapsed(0)
    const started = Date.now()
    timer.current = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    try {
      const refresh = current ? '?refresh=true' : ''
      const result = await apiJson<SummaryResult>(`/documents/${document.id}/summary${refresh}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instructions: options.instructions.trim() || null, length: options.length }),
      })
      if (result.saved && result.is_current !== false) {
        setCurrent(result)
        toast('success', 'Summary saved', options.instructions.trim() ? 'Generated with your instructions.' : undefined)
      } else if (result.saved) {
        toast('warning', 'Partial summary saved', 'Your complete summary is still shown as the current one.')
        await loadSaved()
      } else {
        // Best-effort, unsaved result (model unavailable on the first run).
        setCurrent(result)
        toast('warning', 'Summary is incomplete', 'It was not saved. Try again when the local model is available.')
      }
      setViewing(null)
      setShowComposer(false)
      await loadVersions()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      if (timer.current) window.clearInterval(timer.current)
      timer.current = null
      setGenerating(false)
    }
  }

  async function openVersion(version: SummaryVersionInfo) {
    if (version.is_current) {
      setViewing(null)
      return
    }
    try {
      setViewing(await apiJson<SummaryResult>(`/documents/${document.id}/summary/versions/${version.version_id}`))
    } catch (err) {
      toast('error', 'Could not open that version', (err as Error).message)
    }
  }

  async function restoreVersion() {
    if (!viewing?.version_id && !viewing?.legacy) return
    try {
      const restored = await apiJson<SummaryResult>(
        `/documents/${document.id}/summary/versions/${viewing.legacy ? 'legacy' : viewing.version_id}/restore`,
        { method: 'POST' },
      )
      setCurrent(restored)
      setViewing(null)
      await loadVersions()
      toast('success', 'Version restored', 'It is now the current summary.')
    } catch (err) {
      toast('error', 'Could not restore', (err as Error).message)
    }
  }

  const shown = viewing ?? current
  const view = shown ? getStructuredSummary(shown, document.name) : null

  const composer = (
    <div className="summary-composer">
      <div className="field">
        <div className="label-row">
          <label className="label" htmlFor="summary-instructions">Your instructions <span className="subtle">(optional)</span></label>
          <span className="hint">{instructions.length}/600</span>
        </div>
        <textarea
          id="summary-instructions"
          className="textarea"
          rows={3}
          maxLength={600}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
          placeholder="For example: Give me an exam-oriented summary of the networking concepts."
        />
        <div className="preset-row" aria-label="Instruction presets">
          {SUMMARY_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="chip-button"
              aria-pressed={instructions === preset.instruction}
              onClick={() => setInstructions(instructions === preset.instruction ? '' : preset.instruction)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="label">Length</span>
        <Segmented<SummaryLength> label="Summary length" value={length} onChange={setLength} options={LENGTH_OPTIONS} />
        <span className="hint">{LENGTH_HINT[length]}</span>
      </div>
      <div className="button-row">
        <Button
          variant="primary"
          icon={<Wand2 size={16} />}
          loading={generating}
          disabled={!indexed || !modelReady}
          onClick={() => void generate()}
        >
          {generating ? 'Generating…' : current ? 'Generate new summary' : 'Generate summary'}
        </Button>
        {current && showComposer ? <Button variant="ghost" onClick={() => setShowComposer(false)} disabled={generating}>Cancel</Button> : null}
      </div>
      {!modelReady ? <Alert tone="warning">The local model is unavailable. Start Ollama to generate summaries.</Alert> : null}
      {current ? <p className="hint">Your current summary stays saved until the new one is generated successfully.</p> : null}
    </div>
  )

  return (
    <section className="card card-pad-lg stack-lg" aria-labelledby="summary-heading">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div className="card-heading">
          <span className="eyebrow">Summary</span>
          <h2 id="summary-heading" style={{ fontSize: '1.1rem' }}>Understand this document</h2>
        </div>
        {current && !generating ? (
          <div className="button-row">
            <Button
              variant={showComposer ? 'secondary' : 'ghost'}
              size="sm"
              icon={<SlidersHorizontal size={15} />}
              onClick={() => setShowComposer((value) => !value)}
              aria-expanded={showComposer}
            >
              Customize
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<RotateCcw size={15} />}
              disabled={!modelReady}
              onClick={() => { setInstructions(''); setLength('auto'); void generate({ instructions: '', length: 'auto' }) }}
            >
              Regenerate
            </Button>
          </div>
        ) : null}
      </div>

      {!indexed ? (
        <EmptyState icon={<BookMarked size={22} />} title="No text to summarize">
          This PDF has no indexed text. Scanned or image-only PDFs need selectable text before Lucent can summarize them.
        </EmptyState>
      ) : loading ? (
        <SkeletonLines lines={6} />
      ) : loadError ? (
        <Alert tone="danger" title="Could not load the saved summary">{loadError}</Alert>
      ) : (
        <>
          {(!current || showComposer) && !generating ? composer : null}

          {generating ? (
            <div className="generation-state" aria-live="polite">
              <div className="cluster" style={{ justifyContent: 'space-between' }}>
                <strong><Sparkles size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Writing your summary locally…</strong>
                <span className="badge"><Clock size={12} /> {formatElapsed(elapsed)}</span>
              </div>
              <ProgressBar indeterminate label="Generating summary" />
              <p className="small muted">
                Lucent reads every indexed page of this {plural(document.page_count, 'page')} PDF. Longer documents are condensed part by part,
                which can take a few minutes on a local model. You can keep using other pages meanwhile.
              </p>
              <SkeletonLines lines={4} />
            </div>
          ) : null}

          {error ? <Alert tone="danger" title="The summary could not be generated">{error}</Alert> : null}

          {view && shown && !generating ? (
            <article className="summary-doc">
              {viewing ? (
                <Alert tone="info" title="Viewing an earlier version">
                  <div className="button-row" style={{ marginTop: 6 }}>
                    {viewing.status === 'complete' ? <Button size="sm" variant="primary" onClick={() => void restoreVersion()}>Make this the current summary</Button> : null}
                    <Button size="sm" variant="secondary" onClick={() => setViewing(null)}>Back to current</Button>
                  </div>
                </Alert>
              ) : null}

              <header className="stack-sm">
                <h3 className="summary-title">{view.title}</h3>
                <div className="summary-meta">
                  <span className={`badge ${view.status === 'complete' ? 'badge-success' : 'badge-warning'}`}>
                    {view.status === 'complete' ? 'Complete' : 'Partial'}
                  </span>
                  {shown.saved === false ? <span className="badge badge-warning">Not saved</span> : null}
                  <span>{plural(view.wordCount, 'word')}</span>
                  {shown.created_at ? <span title={formatDate(shown.created_at)}>· {formatRelative(shown.created_at)}</span> : null}
                  {shown.model_used ? <span>· {shown.model_used}</span> : null}
                </div>
              </header>

              {view.status === 'partial' && view.coverageNote ? (
                <Alert tone="warning" title="This summary does not cover the whole document">{view.coverageNote}</Alert>
              ) : null}
              {view.isLegacyFormat ? (
                <Alert tone="info">This summary was created by an earlier version of Lucent. Use Regenerate for the new structured format with sections and key terms.</Alert>
              ) : null}
              {view.instructions ? (
                <div className="instruction-note"><Wand2 size={15} /><span>Generated with your instructions: “{view.instructions}”</span></div>
              ) : null}

              <section className="summary-section" style={{ '--i': 0 } as React.CSSProperties}>
                <h3>Brief summary</h3>
                <div className="overview-block prose">
                  {view.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
                </div>
              </section>

              {view.sections.map((section, index) => (
                <section className="summary-section" key={`${section.heading}-${index}`} style={{ '--i': index + 1 } as React.CSSProperties}>
                  <h3>{section.heading}</h3>
                  <div className="prose">
                    <ul>{section.points.map((point, pointIndex) => <li key={pointIndex}>{point}</li>)}</ul>
                  </div>
                </section>
              ))}

              {view.terms.length ? (
                <section className="summary-section" style={{ '--i': view.sections.length + 1 } as React.CSSProperties}>
                  <h3>Important terms</h3>
                  <div className="terms-grid">
                    {view.terms.map((term) => (
                      <div className="term-card" key={term.term}>
                        <strong>{term.term}</strong>
                        <span>{term.definition}</span>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <div className="stack-sm">
                {view.sources.length ? (
                  <Disclosure title="Sources & references" icon={<BookMarked size={17} />} badge={<span className="badge">{plural(view.sources.length, 'page')}</span>}>
                    <div className="stack">
                      {view.sections.some((section) => section.pages.length) ? (
                        <div className="stack-sm">
                          {view.sections.filter((section) => section.pages.length).map((section) => (
                            <div className="cluster" key={section.heading}>
                              <span className="small muted" style={{ minWidth: 0 }}>{section.heading}:</span>
                              {section.pages.map((page) => (
                                <PageLink key={page} documentId={document.id} documentName={document.name} page={page} onOpen={onOpenPage} />
                              ))}
                            </div>
                          ))}
                        </div>
                      ) : null}
                      <div className="source-list">
                        {view.sources.map((citation, index) => (
                          <SourceCard key={`${citation.page_number}-${index}`} citation={citation} index={index} />
                        ))}
                      </div>
                    </div>
                  </Disclosure>
                ) : null}

                {versions.length > 1 ? (
                  <Disclosure title="Summary history" icon={<History size={17} />} badge={<span className="badge">{versions.length}</span>}>
                    <div className="version-list">
                      {versions.map((version) => {
                        const isShown = viewing
                          ? (viewing.legacy ? version.legacy : version.version_id === viewing.version_id)
                          : version.is_current
                        return (
                          <button key={version.version_id} type="button" className="version-item" aria-current={isShown} onClick={() => void openVersion(version)}>
                            <ListChecks size={16} />
                            <span className="version-item-text">
                              <strong>{formatDate(version.created_at)}</strong>
                              <span>{version.instructions ? `“${version.instructions}”` : version.legacy ? 'Earlier Lucent format' : `Default · ${version.length}`}</span>
                            </span>
                            {version.is_current ? <span className="badge badge-accent">Current</span> : null}
                            {version.status === 'partial' ? <span className="badge badge-warning">Partial</span> : null}
                          </button>
                        )
                      })}
                    </div>
                  </Disclosure>
                ) : null}
              </div>

              <div className="button-row between">
                <span className="hint">Summaries are generated locally and saved on this computer.</span>
                <ExportActions
                  filename={`lucent-summary-${document.name}`}
                  markdown={() => buildSummaryMarkdown({ documentName: document.name, ...view })}
                />
              </div>
            </article>
          ) : null}
        </>
      )}
    </section>
  )
}
