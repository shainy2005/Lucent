import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, RefreshCw, RotateCw, Shuffle } from 'lucide-react'
import { buildStudyExport } from '../lib/export'
import type { StudyItem, StudyResult } from '../lib/study'
import Button from '../ui/Button'
import { ProgressBar } from '../ui/primitives'
import ExportActions from './ExportActions'
import { PageLink } from './Sources'

export default function Flashcards({ result, onRegenerate, regenerating }: {
  result: StudyResult
  onRegenerate: () => void
  regenerating: boolean
}) {
  const [cards, setCards] = useState<StudyItem[]>(result.items)
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [direction, setDirection] = useState<'forward' | 'back'>('forward')
  const [reviewed, setReviewed] = useState<Set<number>>(new Set())
  const card = cards[index]
  const documentName = result.document_name || 'Document'

  useEffect(() => {
    setCards(result.items)
    setIndex(0)
    setFlipped(false)
    setReviewed(new Set())
  }, [result])

  function go(next: number) {
    if (next < 0 || next >= cards.length) return
    setDirection(next > index ? 'forward' : 'back')
    setFlipped(false)
    setIndex(next)
  }

  function flip() {
    setFlipped((value) => !value)
    setReviewed((current) => new Set(current).add(index))
  }

  function shuffle() {
    const next = [...cards]
    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[next[i], next[j]] = [next[j], next[i]]
    }
    setCards(next)
    setIndex(0)
    setFlipped(false)
    setReviewed(new Set())
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement).closest('input, textarea, select, button')) return
      if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); flip() }
      if (event.key === 'ArrowRight') go(index + 1)
      if (event.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!card) return null

  return (
    <div className="quiz-shell">
      <div className="quiz-top">
        <span>Card <strong>{index + 1}</strong> of {cards.length}</span>
        <span>{reviewed.size} reviewed</span>
      </div>
      <ProgressBar value={((index + 1) / cards.length) * 100} label="Flashcard progress" />

      <div key={index} className={`flashcard-slide ${direction === 'back' ? 'back' : ''}`}>
        <div className="flashcard-stage">
          <button
            type="button"
            className={`flashcard ${flipped ? 'flipped' : ''}`}
            onClick={flip}
            aria-label={flipped ? `Answer: ${card.answer}. Activate to show the question.` : `Question: ${card.question}. Activate to reveal the answer.`}
          >
            <span className="flashcard-face front" aria-hidden={flipped}>
              <span className="badge badge-accent">Question</span>
              <span className="face-text">{card.question}</span>
              <span className="hint"><RotateCw size={12} style={{ verticalAlign: '-2px' }} /> Click or press Space to flip</span>
            </span>
            <span className="flashcard-face back" aria-hidden={!flipped}>
              <span className="badge badge-success">Answer</span>
              <span className="face-text">{card.answer}</span>
              <span className="hint">From page {card.page_number}</span>
            </span>
          </button>
        </div>
      </div>

      <div className="button-row between">
        <Button variant="secondary" icon={<ChevronLeft size={16} />} disabled={index === 0} onClick={() => go(index - 1)}>Previous</Button>
        <div className="cluster">
          <span className="small subtle">Source</span>
          <PageLink documentId={result.document_id || ''} documentName={documentName} page={card.page_number} text={card.source_excerpt || card.answer || ''} />
        </div>
        <Button variant={flipped ? 'primary' : 'secondary'} disabled={index >= cards.length - 1} onClick={() => go(index + 1)}>
          Next <ChevronRight size={16} />
        </Button>
      </div>

      <div className="button-row">
        <Button variant="ghost" size="sm" icon={<Shuffle size={15} />} onClick={shuffle}>Shuffle</Button>
        <Button variant="ghost" size="sm" icon={<RefreshCw size={15} />} loading={regenerating} onClick={onRegenerate}>New cards</Button>
        <ExportActions filename={`lucent-flashcards-${documentName}`} markdown={() => buildStudyExport(result, {}, false, { correct: 0, total: 0, answered: 0 })} />
      </div>
    </div>
  )
}
