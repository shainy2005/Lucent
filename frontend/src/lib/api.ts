import { documentFilePath } from './document-library'

const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim()
export const API_BASE = (configured && configured.length > 0 ? configured : '/api').replace(/\/+$/, '')

export function fileUrl(documentId: string, page?: number, download = false) {
  return documentFilePath(documentId, page, download, API_BASE)
}

export async function parseApiError(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    const payload = await response.json() as { detail?: unknown; message?: string }
    if (typeof payload.detail === 'string') return payload.detail
    if (Array.isArray(payload.detail)) {
      return payload.detail.map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && 'msg' in item) return String((item as { msg: string }).msg)
        return JSON.stringify(item)
      }).join(' ')
    }
    if (payload.message) return payload.message
  }
  if (response.status >= 500) return 'The Lucent backend could not complete this request.'
  return `Request failed (${response.status}).`
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_BASE}${path}`, init)
  } catch {
    throw new Error('Cannot reach the Lucent backend. Start it on 127.0.0.1:8001, then open the app at http://localhost:5174.')
  }
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init)
  if (!response.ok) {
    throw new Error(await parseApiError(response))
  }
  return await response.json() as T
}
