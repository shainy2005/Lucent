import type { CitationItem, SummaryResult, SummarySection, SummaryTerm } from './types'

export interface SummaryPresentation {
  overview: string
  keyPoints: string[]
  coverageNote: string
}

function normalizeSummaryText(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Legacy helper: one overview plus key points that do not repeat it. */
export function getSummaryPresentation(summary: SummaryResult): SummaryPresentation {
  const overview = summary.overview.trim()
  const overviewParts = overview
    .split(/(?<=[.!?])\s+|\n+/)
    .map(normalizeSummaryText)
    .filter(Boolean)
  const seen = new Set(overviewParts)
  const keyPoints: string[] = []

  for (const point of summary.key_points) {
    const text = point.trim()
    const normalized = normalizeSummaryText(text)
    if (normalized && !seen.has(normalized)) {
      keyPoints.push(text)
      seen.add(normalized)
    }
  }

  return {
    overview,
    keyPoints,
    coverageNote: summary.coverage_note.trim(),
  }
}

const PAGE_MARKER = /\s*(?:\[(?:p\.?|pp\.?|page|pages)\s*[\d,\s\-–]+\]|\((?:p\.?|pp\.?|page|pages)\s*[\d,\s\-–]+\))/gi

/** Remove inline page markers; sources are shown in their own panel. */
export function stripPageMarkers(text: string): string {
  return text.replace(PAGE_MARKER, '').replace(/[ \t]{2,}/g, ' ').trim()
}

export interface StructuredSummaryView {
  title: string
  paragraphs: string[]
  sections: SummarySection[]
  terms: SummaryTerm[]
  sources: CitationItem[]
  wordCount: number
  status: 'complete' | 'partial'
  isLegacyFormat: boolean
  coverageNote: string
  instructions: string
}

function countWords(text: string): number {
  return (text.match(/[\p{L}\p{N}'-]+/gu) || []).length
}

/**
 * Normalise any saved summary (new structured v3, or older v1/v2 that only
 * have an overview and key points) into one readable shape.
 */
export function getStructuredSummary(summary: SummaryResult, fallbackTitle: string): StructuredSummaryView {
  const presentation = getSummaryPresentation(summary)
  const overview = stripPageMarkers(presentation.overview)
  const paragraphs = overview.split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)
  const structured = Array.isArray(summary.sections) && summary.sections.length > 0
  const sections: SummarySection[] = structured
    ? summary.sections!.map((section) => ({
      heading: section.heading,
      points: section.points.map(stripPageMarkers).filter(Boolean),
      pages: section.pages || [],
    })).filter((section) => section.points.length)
    : presentation.keyPoints.length
      ? [{ heading: 'Key points', points: presentation.keyPoints.map(stripPageMarkers).filter(Boolean), pages: [] }]
      : []
  return {
    title: summary.title?.trim() || fallbackTitle,
    paragraphs,
    sections,
    terms: summary.terms || [],
    sources: summary.citations || [],
    wordCount: summary.word_count || countWords(overview),
    status: summary.is_partial || summary.status === 'partial' ? 'partial' : 'complete',
    isLegacyFormat: Boolean(summary.legacy) || (summary.summary_version ?? 3) < 3,
    coverageNote: presentation.coverageNote,
    instructions: summary.instructions?.trim() || '',
  }
}

export const SUMMARY_PRESETS: Array<{ label: string; instruction: string }> = [
  { label: 'Simple language', instruction: 'Explain this topic in simple language for a beginner.' },
  { label: 'Exam-oriented', instruction: 'Give me an exam-oriented summary that highlights likely exam topics and definitions.' },
  { label: 'Key concepts only', instruction: 'Focus only on the most important concepts.' },
  { label: 'Formulas & maths', instruction: 'Summarize the mathematical concepts and formulas.' },
  { label: 'Technical deep-dive', instruction: 'Give me a detailed technical explanation.' },
  { label: 'Revision notes', instruction: 'Prepare concise revision notes.' },
]
