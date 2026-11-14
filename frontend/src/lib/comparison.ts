import type { DocumentItem } from './types'

export interface ComparisonClaim {
  text: string
  citations: Array<{
    document_id: string
    document_name: string
    page_number: number
    text: string
    score: number
    citation: string
    segment_id?: string | null
    available?: boolean
  }>
}

export interface ComparisonDocument {
  id: string
  name: string
}

export interface DocumentComparisonResult {
  supported: boolean
  message: string
  document_a: ComparisonDocument
  document_b: ComparisonDocument
  shared_topics: ComparisonClaim[]
  key_differences: ComparisonClaim[]
  unique_to_a: ComparisonClaim[]
  unique_to_b: ComparisonClaim[]
  overall_takeaway: ComparisonClaim | null
}

export function getIndexedComparisonDocuments(documents: DocumentItem[]): DocumentItem[] {
  return documents.filter((document) => document.status !== 'deleted' && (document.chunk_count ?? 0) > 0)
}

export function isValidComparisonSelection(documentAId: string, documentBId: string, documents: DocumentItem[]): boolean {
  if (!documentAId || !documentBId || documentAId === documentBId) return false
  const indexedIds = new Set(getIndexedComparisonDocuments(documents).map((document) => document.id))
  return indexedIds.has(documentAId) && indexedIds.has(documentBId)
}
