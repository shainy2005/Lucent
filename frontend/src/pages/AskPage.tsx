import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp, ClipboardCopy, FileDown, FolderOpen, MessageSquarePlus, MessageSquareText, Plus, Trash2, X } from 'lucide-react'
import ExportActions from '../components/ExportActions'
import { SourcesPanel } from '../components/Sources'
import StructuredAnswer from '../components/StructuredAnswer'
import { buildAnswerWithSources, getFollowUpQuestions } from '../lib/answer-format'
import { apiFetch, apiJson, parseApiError } from '../lib/api'
import { buildAskRequestBody, getAskAvailability, resolveAskScope } from '../lib/document-library'
import { buildAnswerExport } from '../lib/export'
import { formatRelative } from '../lib/format'
import type { QuestionResult, ResearchSession, SessionTurn } from '../lib/types'
import { isIndexed, useAppData } from '../state/AppData'
import Button from '../ui/Button'
import { useFeedback } from '../ui/feedback'
import { Alert, EmptyState } from '../ui/primitives'

const CODE_QUESTION = /\b(code|java|program|execution|output|snippet|compile|exception)\b/i

function turnToResult(turn: SessionTurn): QuestionResult {
  return {
    answer: turn.answer,
    citations: turn.citations,
    evidence_summary: turn.evidence_summary || '',
    confidence: turn.confidence || 'medium',
    model_used: turn.model_used || '',
    warnings: turn.warnings,
  }
}

export default function AskPage() {
  const { documents, selectedIds, setSelectedIds, runtime } = useAppData()
  const { toast, confirm } = useFeedback()
  const [sessions, setSessions] = useState<ResearchSession[]>([])
  const [sessionId, setSessionId] = useState('')
  const [title, setTitle] = useState('New research')
  const [turns, setTurns] = useState<SessionTurn[]>([])
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [lastWarnings, setLastWarnings] = useState<string[]>([])
  const threadRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const scope = resolveAskScope(selectedIds, documents)
  const availability = getAskAvailability(selectedIds, documents)
  const scopeDocs = scope.map((id) => documents.find((doc) => doc.id === id)).filter((doc): doc is NonNullable<typeof doc> => Boolean(doc))
  const addable = documents.filter((doc) => isIndexed(doc) && !scope.includes(doc.id))
  const loading = Boolean(pending)

  useEffect(() => { void loadSessions() }, [])

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: 'smooth' })
  }, [turns.length, pending])

  async function loadSessions() {
    try {
      setSessions(await apiJson<ResearchSession[]>('/sessions'))
    } catch {
      setSessions([])
    }
  }

  async function openSession(id: string) {
    abortRef.current?.abort()
    setPending('')
    setError('')
    setLastWarnings([])
    if (!id) {
      setSessionId('')
      setTurns([])
      setTitle('New research')
      return
    }
    try {
      const session = await apiJson<ResearchSession>(`/sessions/${id}`)
      setSessionId(session.id)
      setTitle(session.title)
      setTurns(session.turns)
    } catch (err) {
      toast('error', 'Could not open session', (err as Error).message)
    }
  }

  async function ensureSession(activeIds: string[]) {
    if (sessionId) return sessionId
    const created = await apiJson<ResearchSession>('/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: title.trim() || 'Untitled research', document_ids: activeIds }),
    })
    setSessionId(created.id)
    return created.id
  }

  async function ask(text = question) {
    // Only the explicitly selected, still-available documents. Never all documents.
    const activeIds = resolveAskScope(selectedIds, documents)
    const normalized = text.trim()
    if (!activeIds.length) { setError(availability.message); return }
    if (!normalized || loading) return
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setPending(normalized)
    setQuestion('')
    setError('')
    try {
      const activeSession = await ensureSession(activeIds)
      const response = await apiFetch('/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildAskRequestBody(normalized, activeIds, activeSession, 5)),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(await parseApiError(response))
      const result = await response.json() as QuestionResult
      setLastWarnings(result.warnings || [])
      const saved = await apiJson<ResearchSession>(`/sessions/${activeSession}`)
      setTurns(saved.turns)
      await loadSessions()
    } catch (err) {
      if ((err as Error).name === 'AbortError') return
      setError((err as Error).message)
      setQuestion(normalized)
    } finally {
      setPending('')
      inputRef.current?.focus()
    }
  }

  async function renameSession() {
    if (!sessionId || !title.trim()) return
    try {
      await apiJson(`/sessions/${sessionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim() }),
      })
      await loadSessions()
    } catch (err) {
      toast('error', 'Could not rename session', (err as Error).message)
    }
  }

  async function removeSession(session: ResearchSession) {
    const ok = await confirm({
      title: 'Delete this research session?',
      message: `“${session.title}” and its saved answers will be deleted. Your documents are not affected.`,
      confirmLabel: 'Delete session',
      tone: 'danger',
    })
    if (!ok) return
    try {
      const response = await apiFetch(`/sessions/${session.id}`, { method: 'DELETE' })
      if (!response.ok) throw new Error(await parseApiError(response))
      if (session.id === sessionId) await openSession('')
      await loadSessions()
      toast('success', 'Session deleted')
    } catch (err) {
      toast('error', 'Delete failed', (err as Error).message)
    }
  }

  async function exportSession() {
    if (!sessionId) return
    const response = await apiFetch(`/sessions/${sessionId}/export`)
    if (!response.ok) {
      toast('error', 'Export failed', await parseApiError(response))
      return
    }
    const url = URL.createObjectURL(await response.blob())
    const link = window.document.createElement('a')
    link.href = url
    link.download = 'lucent-research.md'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function copy(text: string, message: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('success', message)
    } catch {
      toast('error', 'Clipboard access was blocked', 'Select and copy the text manually.')
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void ask()
    }
  }

  const lastTurn = turns.at(-1)
  const followUps = useMemo(
    () => (lastTurn ? getFollowUpQuestions(lastTurn.question, lastTurn.answer, lastTurn.citations) : []),
    [lastTurn],
  )

  return (
    <div className="page">
      <div className="ask-layout">
        <aside className="card session-panel" aria-label="Research sessions">
          <Button variant="primary" block icon={<MessageSquarePlus size={16} />} onClick={() => void openSession('')}>New research</Button>
          <span className="eyebrow" style={{ marginTop: 4 }}>History</span>
          {sessions.length ? (
            <div className="session-list">
              {sessions.map((session) => (
                <div key={session.id} className="cluster" style={{ flexWrap: 'nowrap', gap: 2 }}>
                  <button type="button" className="session-item" style={{ flex: 1, minWidth: 0 }} aria-current={session.id === sessionId} onClick={() => void openSession(session.id)}>
                    <strong>{session.title}</strong>
                    <span>{formatRelative(session.updated_at)}</span>
                  </button>
                  <Button variant="ghost" size="sm" iconOnly icon={<Trash2 size={14} />} aria-label={`Delete session ${session.title}`} onClick={() => void removeSession(session)} />
                </div>
              ))}
            </div>
          ) : <p className="small subtle">Your questions are saved here as research sessions.</p>}
        </aside>

        <section className="card conversation" aria-label="Conversation">
          <div className="conversation-head">
            <input
              className="title-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              onBlur={() => void renameSession()}
              onKeyDown={(event) => { if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}
              aria-label="Session title"
              maxLength={160}
            />
            <Button variant="ghost" size="sm" icon={<FileDown size={15} />} disabled={!sessionId || !turns.length} onClick={() => void exportSession()}>Export session</Button>
            <div className="scope-bar" aria-label="Documents in scope">
              <span className="small muted" style={{ marginRight: 4 }}>Asking:</span>
              {scopeDocs.map((doc) => (
                <span key={doc.id} className="chip" title={doc.name}>
                  <span>{doc.name}</span>
                  <button type="button" aria-label={`Remove ${doc.name} from the question scope`} onClick={() => setSelectedIds(selectedIds.filter((id) => id !== doc.id))}><X size={13} /></button>
                </span>
              ))}
              {addable.length ? (
                <select
                  className="select"
                  style={{ width: 'auto', minHeight: 30, height: 30, fontSize: '0.84rem', borderRadius: 999 }}
                  value=""
                  aria-label="Add a document to the question scope"
                  onChange={(event) => { if (event.target.value) setSelectedIds([...selectedIds, event.target.value]) }}
                >
                  <option value="">+ Add document</option>
                  {addable.map((doc) => <option key={doc.id} value={doc.id}>{doc.name}</option>)}
                </select>
              ) : null}
              {!scopeDocs.length && !addable.length ? <Link className="small" to="/library">Upload documents in Your Library</Link> : null}
            </div>
          </div>

          <div className="thread" ref={threadRef} aria-live="polite">
            {!turns.length && !pending ? (
              <EmptyState
                icon={<MessageSquareText size={22} />}
                title={scopeDocs.length ? 'Ask about your selected documents' : 'Choose documents to ask about'}
                actions={scopeDocs.length ? null : <Link className="btn btn-primary" to="/library"><FolderOpen size={16} /> Open Your Library</Link>}
              >
                {scopeDocs.length
                  ? 'Answers use only the documents above, with every source cited.'
                  : 'Select at least one document with the “Add document” menu above or in Your Library. Lucent never searches documents you have not selected.'}
              </EmptyState>
            ) : null}

            {turns.map((turn, index) => {
              const result = turnToResult(turn)
              const isLast = index === turns.length - 1
              return (
                <article className="turn" key={turn.id}>
                  <div className="bubble-user">{turn.question}</div>
                  <div className="answer-block">
                    <span className="avatar" aria-hidden="true">L</span>
                    <div className="answer-body">
                      <StructuredAnswer answer={turn.answer} isCodeQuestion={CODE_QUESTION.test(turn.question)} />
                      {isLast && lastWarnings.length ? (
                        <Alert tone="warning">{lastWarnings.join(' ')}</Alert>
                      ) : null}
                      <div className="answer-tools">
                        <span className={`badge ${result.confidence === 'high' ? 'badge-success' : result.confidence === 'low' ? 'badge-warning' : ''}`}>
                          {result.confidence} confidence
                        </span>
                        <Button variant="ghost" size="sm" icon={<ClipboardCopy size={14} />} onClick={() => void copy(turn.answer, 'Answer copied')}>Copy</Button>
                        <Button variant="ghost" size="sm" icon={<ClipboardCopy size={14} />} onClick={() => void copy(buildAnswerWithSources(turn.answer, turn.citations), 'Answer and sources copied')}>Copy with sources</Button>
                        <ExportActions filename={`lucent-answer-${turn.question}`} markdown={() => buildAnswerExport(turn.question, result)} />
                      </div>
                      <SourcesPanel citations={turn.citations} />
                      {isLast && followUps.length && !pending ? (
                        <div className="stack-sm">
                          <span className="small subtle">Suggested follow-ups (not verified claims)</span>
                          <div className="follow-ups">
                            {followUps.map((suggestion) => (
                              <button key={suggestion} type="button" className="follow-up" disabled={!availability.canAsk} onClick={() => void ask(suggestion)}>
                                {suggestion}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </article>
              )
            })}

            {pending ? (
              <article className="turn">
                <div className="bubble-user">{pending}</div>
                <div className="answer-block">
                  <span className="avatar" aria-hidden="true">L</span>
                  <div className="answer-body">
                    <div className="typing" aria-label="Lucent is answering"><span /><span /><span /></div>
                    <span className="small subtle">Searching {scopeDocs.length === 1 ? scopeDocs[0].name : `${scopeDocs.length} documents`} for evidence…</span>
                  </div>
                </div>
              </article>
            ) : null}
          </div>

          <div className="composer">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            {runtime && !runtime.generation_available ? (
              <Alert tone="warning">The local model is unavailable, so answers will show the most relevant passages instead.</Alert>
            ) : null}
            <div className="composer-box">
              <textarea
                ref={inputRef}
                rows={1}
                value={question}
                onChange={(event) => {
                  setQuestion(event.target.value)
                  event.target.style.height = 'auto'
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 200)}px`
                }}
                onKeyDown={onKeyDown}
                placeholder={availability.canAsk ? 'Ask a question about the selected documents…' : 'Select a document to start asking…'}
                aria-label="Your question"
                disabled={!availability.canAsk && !scopeDocs.length && !addable.length}
              />
              <Button
                variant="primary"
                iconOnly
                icon={<ArrowUp size={18} />}
                aria-label="Ask Lucent"
                loading={loading}
                disabled={!availability.canAsk || !question.trim()}
                onClick={() => void ask()}
              />
            </div>
            <span className="hint">Enter to send · Shift + Enter for a new line · {scopeDocs.length ? `${scopeDocs.length} document${scopeDocs.length === 1 ? '' : 's'} in scope` : 'no documents selected'}</span>
          </div>
        </section>
      </div>
      {!addable.length && !scopeDocs.length && documents.length === 0 ? (
        <div className="button-row"><Link className="btn btn-secondary" to="/library"><Plus size={16} /> Add your first document</Link></div>
      ) : null}
    </div>
  )
}
