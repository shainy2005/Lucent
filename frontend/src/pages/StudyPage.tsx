import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BookOpenCheck, Clock, Layers, ListChecks, NotebookText, Sparkles, Wand2 } from 'lucide-react'
import ExportActions from '../components/ExportActions'
import Flashcards from '../components/Flashcards'
import Quiz from '../components/Quiz'
import { PageLink } from '../components/Sources'
import { apiJson } from '../lib/api'
import { buildStudyExport } from '../lib/export'
import { formatElapsed } from '../lib/format'
import type { StudyResult } from '../lib/study'
import { isIndexed, useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { Alert, EmptyState, PageHeader, ProgressBar, SkeletonLines } from '../ui/primitives'

const studyTools = [
  { id: 'quiz', label: 'Practice Quiz', description: 'Answer one question at a time, then review your score.', icon: <BookOpenCheck size={18} /> },
  { id: 'flashcards', label: 'Flashcards', description: 'Flip through key facts and definitions.', icon: <Layers size={18} /> },
  { id: 'smart-notes', label: 'Smart Notes', description: 'Concise revision notes with page references.', icon: <NotebookText size={18} /> },
  { id: 'mcq', label: 'MCQ Answer Key', description: 'Questions shown with answers and explanations.', icon: <ListChecks size={18} /> },
] as const

type StudyTool = typeof studyTools[number]['id']

const COUNT_OPTIONS: Record<StudyTool, number[]> = {
  quiz: [5, 6, 8, 10],
  mcq: [5, 6, 8, 10],
  flashcards: [6, 8, 10, 12],
  'smart-notes': [5, 8, 10],
}

export default function StudyPage({ defaultCount }: { defaultCount: number }) {
  const { documents, runtime } = useAppData()
  const [params] = useSearchParams()
  const indexedDocuments = useMemo(() => documents.filter(isIndexed), [documents])
  const [documentId, setDocumentId] = useState(params.get('document') || '')
  const [tool, setTool] = useState<StudyTool>('quiz')
  const [requestedCount, setCount] = useState<number>(defaultCount)
  const [result, setResult] = useState<StudyResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  const selectedDocument = indexedDocuments.find((document) => document.id === documentId)
  const modelReady = runtime ? runtime.generation_available : true
  // Each tool offers its own counts; fall back to a sensible one when switching tools.
  const countOptions = COUNT_OPTIONS[tool]
  const count = countOptions.includes(requestedCount)
    ? requestedCount
    : tool === 'flashcards' ? 10 : countOptions.includes(defaultCount) ? defaultCount : countOptions[1]

  async function generate() {
    if (!selectedDocument) {
      setError('Select one indexed document before generating study material.')
      return
    }
    setLoading(true)
    setError('')
    setElapsed(0)
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.round((Date.now() - started) / 1000)), 1000)
    try {
      const generated = await apiJson<StudyResult>('/study/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_id: selectedDocument.id, tool, count }),
      })
      setResult(generated)
    } catch (requestError) {
      setError((requestError as Error).message)
    } finally {
      window.clearInterval(timer)
      setLoading(false)
    }
  }

  const activeTool = studyTools.find((item) => item.id === tool)!
  const documentName = result?.document_name || selectedDocument?.name || 'Document'

  return (
    <div className="page">
      <PageHeader
        eyebrow="Study Mode"
        title="Learn from one document"
        description="Every question, card and note is generated locally from the selected PDF and checked against its source passage before it is shown."
      />

      <div className="study-layout">
        <section className="card card-pad stack study-controls" aria-label="Study options">
          <div className="field">
            <label className="label" htmlFor="study-document">Document</label>
            <select
              id="study-document"
              className="select"
              value={documentId}
              onChange={(event) => { setDocumentId(event.target.value); setResult(null); setError('') }}
            >
              <option value="">Select a PDF…</option>
              {indexedDocuments.map((document) => <option key={document.id} value={document.id}>{document.name}</option>)}
            </select>
          </div>
          {indexedDocuments.length === 0 ? (
            <Alert tone="info">No indexed PDFs yet. <Link to="/library">Upload one in Your Library</Link>.</Alert>
          ) : null}

          <div className="field">
            <span className="label">Study tool</span>
            <div className="tool-grid" role="group" aria-label="Study tool">
              {studyTools.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="tool-option"
                  aria-pressed={tool === item.id}
                  onClick={() => { setTool(item.id); setResult(null); setError('') }}
                >
                  <span className="stat-icon">{item.icon}</span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="label" htmlFor="study-count">{tool === 'flashcards' ? 'Number of cards' : tool === 'smart-notes' ? 'Number of notes' : 'Number of questions'}</label>
            <select id="study-count" className="select" value={count} onChange={(event) => setCount(Number(event.target.value))}>
              {COUNT_OPTIONS[tool].map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>

          <Button variant="primary" block size="lg" icon={<Wand2 size={17} />} loading={loading} disabled={!selectedDocument || !modelReady} onClick={() => void generate()}>
            {loading ? 'Generating…' : `Generate ${activeTool.label}`}
          </Button>
          {!modelReady ? <Alert tone="warning">The local model is unavailable. Start Ollama to generate study material.</Alert> : null}
        </section>

        <section className="card card-pad-lg" aria-live="polite" aria-label="Study material">
          {loading ? (
            <div className="stack">
              <div className="cluster" style={{ justifyContent: 'space-between' }}>
                <strong><Sparkles size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Creating your {activeTool.label.toLowerCase()}…</strong>
                <span className="badge"><Clock size={12} /> {formatElapsed(elapsed)}</span>
              </div>
              <ProgressBar indeterminate label="Generating study material" />
              <p className="small muted">Lucent samples passages from across {selectedDocument?.name}, writes the material locally, then checks every item against its source. This usually takes under a minute or two.</p>
              <SkeletonLines lines={5} />
            </div>
          ) : error ? (
            <div className="stack">
              <Alert tone="danger" title="Study material could not be generated">{error}</Alert>
              <div><Button variant="secondary" onClick={() => void generate()}>Try again</Button></div>
            </div>
          ) : !result ? (
            <EmptyState icon={<BookOpenCheck size={22} />} title={selectedDocument ? `Ready to create your ${activeTool.label.toLowerCase()}` : 'Choose a document to begin'}>
              {selectedDocument ? 'Press Generate when you are ready. Items that cannot be verified against the document are never shown.' : 'Pick one indexed PDF and a study tool on the left.'}
            </EmptyState>
          ) : !result.supported ? (
            <Alert tone="warning" title="Not enough material">{result.message || 'The indexed passages do not support this study tool.'}</Alert>
          ) : (
            <div className="stack-lg">
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div className="card-heading">
                  <span className="eyebrow">{activeTool.label}</span>
                  <h2 style={{ fontSize: '1.1rem' }}>{documentName}</h2>
                  {result.excluded ? <p className="small">{result.message}</p> : null}
                </div>
              </div>

              {result.tool === 'quiz' ? (
                <Quiz key={result.items.map((item) => item.question).join('|')} result={result} onRegenerate={() => void generate()} regenerating={loading} />
              ) : result.tool === 'flashcards' ? (
                <Flashcards result={result} onRegenerate={() => void generate()} regenerating={loading} />
              ) : result.tool === 'smart-notes' ? (
                <div className="stack">
                  {result.items.map((item, index) => (
                    <article key={`${item.page_number}-${index}`} className="card study-item" style={{ '--i': index } as React.CSSProperties}>
                      <div className="cluster" style={{ justifyContent: 'space-between' }}>
                        <h3>{item.heading}</h3>
                        <PageLink documentId={result.document_id || ''} documentName={documentName} page={item.page_number} text={item.source_excerpt || item.content || ''} />
                      </div>
                      <p className="prose" style={{ fontSize: '0.97rem' }}>{item.content}</p>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="stack">
                  {result.items.map((item, index) => (
                    <article key={`${item.page_number}-${index}`} className="card study-item" style={{ '--i': index } as React.CSSProperties}>
                      <div className="cluster" style={{ justifyContent: 'space-between' }}>
                        <span className="small subtle">Question {index + 1}</span>
                        <PageLink documentId={result.document_id || ''} documentName={documentName} page={item.page_number} text={item.source_excerpt || item.question || ''} />
                      </div>
                      <strong>{item.question}</strong>
                      <div className="options">
                        {(item.options || []).map((option, optionIndex) => (
                          <div key={option.id} className={`option ${option.id === item.correct_option_id ? 'correct' : ''}`} style={{ cursor: 'default', minHeight: 46 }}>
                            <span className="option-letter">{'ABCD'[optionIndex]}</span>
                            <span>{option.text}</span>
                          </div>
                        ))}
                      </div>
                      {item.explanation ? <p className="explanation">{item.explanation}</p> : null}
                    </article>
                  ))}
                </div>
              )}

              {result.tool === 'smart-notes' || result.tool === 'mcq' ? (
                <div className="button-row between">
                  <Button variant="secondary" size="sm" onClick={() => void generate()}>Generate again</Button>
                  <ExportActions filename={`lucent-study-${result.tool}-${documentName}`} markdown={() => buildStudyExport(result, {}, false, { correct: 0, total: 0, answered: 0 })} />
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
