import { useEffect, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Send, X } from 'lucide-react'
import { buildStudyExport } from '../lib/export'
import { isValidQuizSelection, scoreMessage, scorePercent, scoreQuiz } from '../lib/study'
import type { StudyResult } from '../lib/study'
import Button from '../ui/Button'
import { useFeedback } from '../ui/feedback'
import { ProgressBar } from '../ui/primitives'
import ExportActions from './ExportActions'
import { PageLink } from './Sources'

const LETTERS = ['A', 'B', 'C', 'D']

export default function Quiz({ result, onRegenerate, regenerating }: {
  result: StudyResult
  onRegenerate: () => void
  regenerating: boolean
}) {
  const { confirm } = useFeedback()
  const items = result.items
  const [index, setIndex] = useState(0)
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const [selections, setSelections] = useState<Record<number, string>>({})
  const [submitted, setSubmitted] = useState(false)
  const score = scoreQuiz(items, selections)
  const percent = scorePercent(score)
  const item = items[index]
  const documentId = result.document_id || ''
  const documentName = result.document_name || 'Document'

  function go(next: number) {
    if (next < 0 || next >= items.length) return
    setDirection(next > index ? 'forward' : 'back')
    setIndex(next)
  }

  function choose(optionId: string) {
    if (submitted || !isValidQuizSelection(item, optionId)) return
    setSelections((current) => ({ ...current, [index]: optionId }))
  }

  async function submit() {
    const unanswered = items.length - score.answered
    if (unanswered > 0) {
      const ok = await confirm({
        title: 'Submit the quiz?',
        message: `You have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. Unanswered questions count as incorrect.`,
        confirmLabel: 'Submit quiz',
      })
      if (!ok) return
    }
    setSubmitted(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function retry() {
    setSelections({})
    setSubmitted(false)
    setDirection('back')
    setIndex(0)
  }

  useEffect(() => {
    if (submitted) return
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('input, textarea, select')) return
      const letter = LETTERS.indexOf(event.key.toUpperCase())
      const digit = Number(event.key) - 1
      const choice = letter >= 0 ? letter : digit >= 0 && digit < 4 ? digit : -1
      if (choice >= 0 && item?.options?.[choice]) choose(item.options[choice].id)
      if (event.key === 'ArrowRight') go(index + 1)
      if (event.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (submitted) {
    return (
      <div className="quiz-shell">
        <div className="score-hero">
          <div className="score-ring" style={{ '--target': percent } as React.CSSProperties} role="img" aria-label={`Score ${percent} percent`}>
            <strong>{percent}%</strong>
          </div>
          <div className="stack-sm" style={{ flex: '1 1 240px' }}>
            <span className="eyebrow">Quiz complete</span>
            <h2>{score.correct} of {score.total} correct</h2>
            <p className="muted">{scoreMessage(percent)}</p>
            <div className="button-row" style={{ marginTop: 6 }}>
              <Button variant="primary" icon={<RotateCcw size={16} />} onClick={retry}>Retry quiz</Button>
              <Button variant="secondary" icon={<RefreshCw size={16} />} loading={regenerating} onClick={onRegenerate}>New questions</Button>
              <ExportActions filename={`lucent-quiz-${documentName}`} markdown={() => buildStudyExport(result, selections, true, score)} />
            </div>
          </div>
        </div>

        <h3>Review your answers</h3>
        <div className="stack">
          {items.map((question, questionIndex) => {
            const chosen = selections[questionIndex]
            const correct = question.options?.find((option) => option.id === question.correct_option_id)
            const chosenOption = question.options?.find((option) => option.id === chosen)
            const state = !chosen ? 'skipped' : chosen === question.correct_option_id ? 'correct' : 'incorrect'
            return (
              <article key={questionIndex} className={`review-item ${state}`} style={{ '--i': questionIndex } as React.CSSProperties}>
                <div className="cluster" style={{ justifyContent: 'space-between' }}>
                  <span className="small subtle">Question {questionIndex + 1}</span>
                  <span className={`badge ${state === 'correct' ? 'badge-success' : state === 'incorrect' ? 'badge-danger' : 'badge-warning'}`}>
                    {state === 'correct' ? 'Correct' : state === 'incorrect' ? 'Incorrect' : 'Not answered'}
                  </span>
                </div>
                <strong>{question.question}</strong>
                <div className="review-answer">
                  {state !== 'correct' ? (
                    <span><X size={14} color="var(--danger)" style={{ verticalAlign: '-2px' }} /> Your answer: {chosenOption?.text ?? 'No answer'}</span>
                  ) : null}
                  <span><Check size={14} color="var(--success)" style={{ verticalAlign: '-2px' }} /> Correct answer: <strong>{correct?.text}</strong></span>
                </div>
                {question.explanation ? <p className="explanation">{question.explanation}</p> : null}
                <div className="cluster">
                  <span className="small subtle">Source</span>
                  <PageLink documentId={documentId} documentName={documentName} page={question.page_number} text={question.source_excerpt || question.question || ''} />
                  {question.source_excerpt ? <span className="small subtle" style={{ flex: 1, minWidth: 0 }}>“{question.source_excerpt.slice(0, 140)}{question.source_excerpt.length > 140 ? '…' : ''}”</span> : null}
                </div>
              </article>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className="quiz-shell">
      <div className="quiz-top">
        <span>Question <strong>{index + 1}</strong> of {items.length}</span>
        <span>{score.answered} answered</span>
      </div>
      <ProgressBar value={((index + 1) / items.length) * 100} label="Quiz progress" />
      <div className="question-dots" role="group" aria-label="Jump to question">
        {items.map((_, dotIndex) => (
          <button
            key={dotIndex}
            type="button"
            className={`question-dot ${selections[dotIndex] ? 'answered' : ''}`}
            aria-current={dotIndex === index}
            aria-label={`Question ${dotIndex + 1}${selections[dotIndex] ? ', answered' : ''}`}
            onClick={() => go(dotIndex)}
          >
            {dotIndex + 1}
          </button>
        ))}
      </div>

      <div key={index} className={`question-card ${direction === 'back' ? 'back' : ''}`}>
        <p className="question-text">{item.question}</p>
        <div className="options" role="radiogroup" aria-label={`Answer choices for question ${index + 1}`}>
          {(item.options || []).map((option, optionIndex) => (
            <button
              key={option.id}
              type="button"
              role="radio"
              className="option"
              aria-checked={selections[index] === option.id}
              onClick={() => choose(option.id)}
            >
              <span className="option-letter">{LETTERS[optionIndex]}</span>
              <span>{option.text}</span>
            </button>
          ))}
        </div>
        <span className="hint">Tip: press A–D to choose and the arrow keys to move between questions.</span>
      </div>

      <div className="button-row between">
        <Button variant="secondary" icon={<ChevronLeft size={16} />} disabled={index === 0} onClick={() => go(index - 1)}>Previous</Button>
        {index < items.length - 1 ? (
          <Button variant={selections[index] ? 'primary' : 'secondary'} onClick={() => go(index + 1)}>
            Next <ChevronRight size={16} />
          </Button>
        ) : (
          <Button variant="primary" icon={<Send size={16} />} onClick={() => void submit()}>Submit quiz</Button>
        )}
      </div>
    </div>
  )
}
