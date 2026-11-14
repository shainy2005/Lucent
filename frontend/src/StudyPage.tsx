import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import ExportActions from './ExportActions'
import { apiJson } from './lib/api'
import { buildCitationTarget } from './lib/answer-format'
import { buildStudyExport } from './lib/export'
import { isValidQuizSelection, scoreQuiz } from './lib/study'
import type { DocumentItem } from './lib/types'
import type { StudyItem, StudyResult } from './lib/study'

const studyTools = [
  { id: 'smart-notes', label: 'Smart Notes', description: 'Organized revision notes with page references.' },
  { id: 'mcq', label: 'MCQ Generator', description: 'Four-choice questions with answers and explanations.' },
  { id: 'flashcards', label: 'Flashcards', description: 'Review one question at a time.' },
  { id: 'quiz', label: 'Practice Quiz', description: 'Answer questions, submit, and review your score.' },
] as const

type StudyTool = typeof studyTools[number]['id']

function StudySource({ documentId, documentName, pageNumber, text }: {
  documentId: string
  documentName: string
  pageNumber: number
  text: string
}) {
  const href = buildCitationTarget({
    document_id: documentId,
    document_name: documentName,
    page_number: pageNumber,
    text,
    available: true,
  })

  if (!href) return <span className="study-source">Source unavailable</span>
  return <Link className="study-source" to={href}>{documentName} · p.{pageNumber}</Link>
}

function QuestionCard({ item, index, documentId, documentName, selectedOption, submitted, onSelect }: {
  item: StudyItem
  index: number
  documentId: string
  documentName: string
  selectedOption?: string
  submitted: boolean
  onSelect: (questionIndex: number, optionId: string) => void
}) {
  return (
    <article className="study-item">
      <h4>{index + 1}. {item.question}</h4>
      <fieldset className="study-options" disabled={submitted}>
        <legend className="sr-only">Answer choices for question {index + 1}</legend>
        {(item.options || []).map((option) => (
          <label className={`study-option ${submitted && option.id === item.correct_option_id ? 'correct' : ''} ${submitted && selectedOption === option.id && option.id !== item.correct_option_id ? 'incorrect' : ''}`} key={option.id}>
            <input
              type="radio"
              name={`study-question-${index}`}
              value={option.id}
              checked={selectedOption === option.id}
              onChange={() => onSelect(index, option.id)}
            />
            <span>{option.text}</span>
          </label>
        ))}
      </fieldset>
      {submitted ? (
        <div className="study-review" aria-live="polite">
          <p><strong>{selectedOption === item.correct_option_id ? 'Correct' : selectedOption ? 'Not quite' : 'Not answered'}.</strong> Correct answer: {item.options?.find((option) => option.id === item.correct_option_id)?.text}</p>
          <p>{item.explanation}</p>
        </div>
      ) : null}
      {item.page_number ? <StudySource documentId={documentId} documentName={documentName} pageNumber={item.page_number} text={item.question || ''} /> : null}
    </article>
  )
}

export default function StudyPage({ documents }: { documents: DocumentItem[] }) {
  const indexedDocuments = useMemo(
    () => documents.filter((document) => document.status !== 'deleted' && (document.chunk_count ?? 0) > 0),
    [documents],
  )
  const [documentId, setDocumentId] = useState('')
  const [tool, setTool] = useState<StudyTool>('smart-notes')
  const [result, setResult] = useState<StudyResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [flashcardIndex, setFlashcardIndex] = useState(0)
  const [showFlashcardAnswer, setShowFlashcardAnswer] = useState(false)
  const [selections, setSelections] = useState<Record<number, string>>({})
  const [submitted, setSubmitted] = useState(false)
  const selectedDocument = indexedDocuments.find((document) => document.id === documentId)
  const quizItems = result?.items || []
  const score = scoreQuiz(quizItems, selections)
  const currentFlashcard = result?.items[flashcardIndex]

  async function generateContent() {
    if (!selectedDocument) {
      setError('Select one indexed document before generating study content.')
      return
    }

    setLoading(true)
    setError('')
    setResult(null)
    setSelections({})
    setSubmitted(false)
    setFlashcardIndex(0)
    setShowFlashcardAnswer(false)
    try {
      const generated = await apiJson<StudyResult>('/study/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ document_id: selectedDocument.id, tool }),
      })
      setResult(generated)
    } catch (requestError) {
      setError((requestError as Error).message)
    } finally {
      setLoading(false)
    }
  }

  function chooseAnswer(questionIndex: number, optionId: string) {
    const item = quizItems[questionIndex]
    if (!item || submitted || !isValidQuizSelection(item, optionId)) return
    setSelections((current) => ({ ...current, [questionIndex]: optionId }))
  }

  const activeTool = studyTools.find((item) => item.id === tool)
  const canGenerate = Boolean(selectedDocument) && !loading

  return (
    <div className="study-layout">
      <section className="card page-card study-controls">
        <p className="eyebrow">Study Mode</p>
        <h2>Study one document at a time</h2>
        <p className="lede">Generate local study aids grounded only in the selected PDF's indexed passages.</p>
        <label className="theme-group">
          <span>Indexed document</span>
          <select value={documentId} onChange={(event) => {
            setDocumentId(event.target.value)
            setResult(null)
            setError('')
          }}>
            <option value="">Select a PDF</option>
            {indexedDocuments.map((document) => <option key={document.id} value={document.id}>{document.name}</option>)}
          </select>
        </label>
        {indexedDocuments.length === 0 ? (
          <div className="empty-state muted">No indexed PDFs are available. Upload and index a document in <Link to="/library">Your Library</Link> first.</div>
        ) : null}

        <div className="study-tools" role="group" aria-label="Study tool">
          {studyTools.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`study-tool ${tool === item.id ? 'selected' : ''}`}
              aria-pressed={tool === item.id}
              onClick={() => {
                setTool(item.id)
                setResult(null)
                setError('')
              }}
            >
              <strong>{item.label}</strong>
              <small>{item.description}</small>
            </button>
          ))}
        </div>
        <button className="primary-button" type="button" disabled={!canGenerate} onClick={() => void generateContent()}>
          {loading ? 'Generating locally…' : `Generate ${activeTool?.label ?? 'study content'}`}
        </button>
        {error ? <div className="notice error" role="alert">{error}</div> : null}
      </section>

      <section className="card page-card study-results" aria-live="polite">
        <div className="answer-header">
          <div>
            <p className="eyebrow">Study materials</p>
            <h3>{selectedDocument?.name || 'Choose a document'}</h3>
          </div>
        </div>
        {result?.supported && result.items.length > 0 ? (
          <ExportActions
            filename={`lucent-study-${result.tool}-${result.document_name || selectedDocument?.name || 'document'}`}
            markdown={() => buildStudyExport(result, selections, submitted, score)}
          />
        ) : null}
        {loading ? (
          <div className="empty-state">Lucent is reviewing indexed passages from this document…</div>
        ) : result?.supported === false ? (
          <div className="notice warning" role="status">{result.message || 'The selected passages do not support this study material.'}</div>
        ) : !result ? (
          <div className="empty-state">Choose one indexed PDF and a study tool to begin.</div>
        ) : tool === 'smart-notes' ? (
          <div className="study-item-list">
            {result.items.map((item, index) => (
              <article className="study-item" key={`${item.page_number}-${index}`}>
                <h4>{item.heading}</h4>
                <p>{item.content}</p>
                <StudySource documentId={result.document_id || ''} documentName={result.document_name || selectedDocument?.name || 'Document'} pageNumber={item.page_number} text={item.content || ''} />
              </article>
            ))}
          </div>
        ) : tool === 'mcq' ? (
          <div className="study-item-list">
            {result.items.map((item, index) => (
              <QuestionCard
                key={`${item.page_number}-${index}`}
                item={item}
                index={index}
                documentId={result.document_id || ''}
                documentName={result.document_name || selectedDocument?.name || 'Document'}
                submitted
                selectedOption={item.correct_option_id}
                onSelect={() => undefined}
              />
            ))}
          </div>
        ) : tool === 'flashcards' ? (
          currentFlashcard ? (
            <div className="flashcard-wrap">
              <button
                type="button"
                className="flashcard"
                aria-label={showFlashcardAnswer ? 'Show flashcard question' : 'Reveal flashcard answer'}
                onClick={() => setShowFlashcardAnswer((value) => !value)}
              >
                <span className="mini-label">{showFlashcardAnswer ? 'Answer' : 'Question'} · Card {flashcardIndex + 1} of {result.items.length}</span>
                <span>{showFlashcardAnswer ? currentFlashcard.answer : currentFlashcard.question}</span>
                <small>Activate to flip</small>
              </button>
              <StudySource documentId={result.document_id || ''} documentName={result.document_name || selectedDocument?.name || 'Document'} pageNumber={currentFlashcard.page_number} text={`${currentFlashcard.question || ''} ${currentFlashcard.answer || ''}`} />
              <div className="hero-actions">
                <button className="secondary-button" type="button" disabled={flashcardIndex === 0} onClick={() => { setFlashcardIndex((index) => index - 1); setShowFlashcardAnswer(false) }}>Previous</button>
                <button className="secondary-button" type="button" disabled={flashcardIndex >= result.items.length - 1} onClick={() => { setFlashcardIndex((index) => index + 1); setShowFlashcardAnswer(false) }}>Next</button>
              </div>
            </div>
          ) : <div className="empty-state">No flashcards were generated.</div>
        ) : (
          <div className="study-item-list">
            {result.items.map((item, index) => (
              <QuestionCard
                key={`${item.page_number}-${index}`}
                item={item}
                index={index}
                documentId={result.document_id || ''}
                documentName={result.document_name || selectedDocument?.name || 'Document'}
                selectedOption={selections[index]}
                submitted={submitted}
                onSelect={chooseAnswer}
              />
            ))}
            {submitted ? (
              <div className="study-score" role="status">
                Score: {score.correct} / {score.total} correct · {score.answered} answered.
              </div>
            ) : (
              <button className="primary-button" type="button" disabled={result.items.length === 0} onClick={() => setSubmitted(true)}>Submit quiz</button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
