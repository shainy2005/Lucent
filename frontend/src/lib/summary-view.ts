import type { SummaryResult } from './types'

export interface SummaryPresentation {
  overview: string
  keyPoints: string[]
  coverageNote: string
}

function normalizeSummaryText(value: string): string {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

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
