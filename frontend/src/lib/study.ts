export interface StudyOption {
  id: string
  text: string
}

export interface StudyItem {
  heading?: string
  content?: string
  question?: string
  answer?: string
  options?: StudyOption[]
  correct_option_id?: string
  explanation?: string
  page_number: number
  segment_id?: string
  source_excerpt?: string
}

export interface StudyResult {
  tool: 'smart-notes' | 'mcq' | 'flashcards' | 'quiz'
  supported: boolean
  message: string
  document_id?: string
  document_name?: string
  items: StudyItem[]
  requested?: number
  excluded?: number
}

export function isValidQuizSelection(question: StudyItem, optionId: string): boolean {
  return Boolean(question.options?.some((option) => option.id === optionId))
}

export function scoreQuiz(questions: StudyItem[], selections: Record<number, string>) {
  const validSelections = questions.reduce((count, question, index) => (
    count + Number(isValidQuizSelection(question, selections[index]))
  ), 0)
  const correct = questions.reduce((count, question, index) => (
    count + Number(
      isValidQuizSelection(question, selections[index])
      && selections[index] === question.correct_option_id,
    )
  ), 0)

  return { correct, total: questions.length, answered: validSelections }
}

export function scorePercent(score: { correct: number; total: number }): number {
  return score.total ? Math.round((score.correct / score.total) * 100) : 0
}

export function scoreMessage(percent: number): string {
  if (percent >= 90) return 'Excellent work — you know this material well.'
  if (percent >= 70) return 'Good job. Review the questions you missed to lock it in.'
  if (percent >= 50) return 'A solid start. Revisit the sources for the questions you missed.'
  return 'Keep going — review the explanations below, then try again.'
}
