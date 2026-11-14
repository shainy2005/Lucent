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
}

export interface StudyResult {
  tool: 'smart-notes' | 'mcq' | 'flashcards' | 'quiz'
  supported: boolean
  message: string
  document_id?: string
  document_name?: string
  items: StudyItem[]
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
