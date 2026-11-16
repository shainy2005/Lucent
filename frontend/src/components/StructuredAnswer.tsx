import { parseAnswerSections } from '../lib/answer-format'

function Paragraphs({ text }: { text: string }) {
  const parts = text.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
  return (
    <div className="prose">
      {parts.map((part, index) => {
        const lines = part.split(/\r?\n/)
        const bullets = lines.every((line) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(line))
        if (bullets && lines.length > 1) {
          return (
            <ul key={index}>
              {lines.map((line, lineIndex) => <li key={lineIndex}>{line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')}</li>)}
            </ul>
          )
        }
        return <p key={index} style={{ whiteSpace: 'pre-wrap' }}>{part}</p>
      })}
    </div>
  )
}

export default function StructuredAnswer({ answer, isCodeQuestion }: { answer: string; isCodeQuestion: boolean }) {
  const sections = parseAnswerSections(answer)
  if (!sections.hasSections) return <Paragraphs text={answer} />

  const steps = sections.steps
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*])\s*/, '').trim())
    .filter(Boolean)
  const showSteps = isCodeQuestion && steps.length > 0
  const showOutput = isCodeQuestion && Boolean(sections.output)

  if (!sections.direct && !sections.explanation && !showSteps && !showOutput) return <Paragraphs text={answer} />

  return (
    <div className="stack">
      {sections.direct ? <Paragraphs text={sections.direct} /> : null}
      {sections.explanation ? (
        <section className="answer-section">
          <h4>Explanation</h4>
          <Paragraphs text={sections.explanation} />
        </section>
      ) : null}
      {showSteps ? (
        <section className="answer-section">
          <h4>Execution steps</h4>
          <ol className="execution-steps">
            {steps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}
          </ol>
        </section>
      ) : null}
      {showOutput ? (
        <section className="answer-section">
          <h4>Program output</h4>
          <pre className="answer-output"><code>{sections.output}</code></pre>
        </section>
      ) : null}
    </div>
  )
}
