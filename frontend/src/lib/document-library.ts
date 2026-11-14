export function toggleDocumentSelection(selectedIds: string[], documentId: string): string[] {
  return selectedIds.includes(documentId)
    ? selectedIds.filter((id) => id !== documentId)
    : [...selectedIds, documentId]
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
