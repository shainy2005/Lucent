export const NO_SELECTION_MESSAGE = 'Select at least one document from Your Library to start asking questions.'

/** Lucent starts with nothing selected. An empty selection means zero documents in scope. */
export function initialDocumentSelection(): string[] {
  return []
}

export function toggleDocumentSelection(selectedIds: string[], documentId: string): string[] {
  return selectedIds.includes(documentId)
    ? selectedIds.filter((id) => id !== documentId)
    : [...selectedIds, documentId]
}

/**
 * Keep only selected IDs that still exist after the library is fetched or refreshed.
 * Never adds documents: an empty result stays empty.
 */
export function reconcileSelection(selectedIds: string[], documents: Array<{ id: string }>): string[] {
  const available = new Set(documents.map((document) => document.id))
  return selectedIds.filter((id, index) => available.has(id) && selectedIds.indexOf(id) === index)
}

/** The exact document IDs an Ask request may search. Empty when nothing valid is selected. */
export function resolveAskScope(selectedIds: string[], documents: Array<{ id: string }>): string[] {
  return reconcileSelection(selectedIds, documents)
}

export function getAskAvailability(selectedIds: string[], documents: Array<{ id: string }>): { canAsk: boolean; message: string } {
  const scope = resolveAskScope(selectedIds, documents)
  return scope.length
    ? { canAsk: true, message: '' }
    : { canAsk: false, message: NO_SELECTION_MESSAGE }
}

export function buildAskRequestBody(question: string, documentIds: string[], sessionId: string, topK = 5) {
  if (!documentIds.length) throw new Error(NO_SELECTION_MESSAGE)
  return { question, document_ids: [...documentIds], top_k: topK, session_id: sessionId }
}

export function documentPagePath(documentId: string): string {
  return `/library/${encodeURIComponent(documentId)}`
}

export function documentFilePath(
  documentId: string,
  page?: number,
  download = false,
  apiBase = '/api',
): string {
  const query = download ? '?download=true' : ''
  const hash = page && page > 0 ? `#page=${page}` : ''
  return `${apiBase}/documents/${documentId}/file${query}${hash}`
}
