export interface AnswerCitation {
  document_id: string
  document_name: string
  page_number: number
  text: string
  available?: boolean
}

export type AnswerSection = 'direct' | 'explanation' | 'steps' | 'output'

export function parseAnswerSections(answer: string) {
  const sections: Record<AnswerSection, string[]> = {
    direct: [],
    explanation: [],
    steps: [],
    output: [],
  }
  const headings: Record<string, AnswerSection> = {
    'direct answer': 'direct',
    answer: 'direct',
    explanation: 'explanation',
    'execution steps': 'steps',
    steps: 'steps',
    output: 'output',
    'program output': 'output',
  }
  let active: AnswerSection = 'direct'
  let foundHeading = false

  for (const line of answer.split(/\r?\n/)) {
    const heading = line.match(/^\s{0,3}(?:#{1,6}\s*)?(?:\*\*)?(direct answer|answer|explanation|execution steps|steps|program output|output)\s*:?(?:\*\*)?\s*(.*)$/i)
    if (heading) {
      active = headings[heading[1].toLowerCase()]
      foundHeading = true
      if (heading[2]) sections[active].push(heading[2].trim())
      continue
    }
    sections[active].push(line)
  }

  return {
    hasSections: foundHeading,
    direct: sections.direct.join('\n').trim(),
    explanation: sections.explanation.join('\n').trim(),
    steps: sections.steps.join('\n').trim(),
    output: sections.output.join('\n').trim().replace(/^```(?:[a-zA-Z0-9_-]+)?\s*\n?/, '').replace(/\n?```$/, '').trim(),
  }
}

export function buildCitationTarget(citation: AnswerCitation): string | null {
  if (citation.available === false) return null
  return `/library/${encodeURIComponent(citation.document_id)}?page=${citation.page_number}&snippet=${encodeURIComponent(citation.text.slice(0, 280))}`
}

export function buildAnswerWithSources(answer: string, citations: AnswerCitation[]): string {
  const sources = citations.map((citation) =>
    `[${citation.document_name}, p.${citation.page_number}]\n${citation.text}`,
  )
  return `${answer}\n\nSources\n${sources.length ? sources.join('\n\n') : 'No cited sources.'}`
}

export function getFollowUpQuestions(question: string, answer: string, citations: AnswerCitation[]): string[] {
  if (!citations.length) return []

  const answerText = parseAnswerSections(answer).direct || answer.split(/(?<=[.!?])\s+|\r?\n/)[0]
  const answerExcerpt = answerText.replace(/[`*#]/g, '').replace(/\s+/g, ' ').trim()
  if (answerExcerpt.length < 8) return []

  const quotedAnswer = answerExcerpt.slice(0, 80).replace(/["“”]/g, "'")
  const sourceName = citations[0].document_name
  const codeQuestion = /\b(code|java|program|execution|output|snippet|compile|exception)\b/i.test(question)
  return [
    `Can you explain “${quotedAnswer}” in more detail?`,
    sourceName
      ? `What evidence in ${sourceName} supports this answer?`
      : 'What evidence in the cited passages supports this answer?',
    codeQuestion
      ? 'Can you walk through the code execution in order?'
      : 'What limitations or uncertainty do the cited passages mention?',
  ]
}
