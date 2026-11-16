import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { API_BASE, apiFetch, apiJson, parseApiError } from '../lib/api'
import { initialDocumentSelection, reconcileSelection } from '../lib/document-library'
import type { DocumentItem, HealthStatus, RuntimeStatus } from '../lib/types'
import { useFeedback } from '../ui/feedback'

export type BackendHealth = 'unknown' | 'ok' | 'down'

export interface UploadJob {
  id: number
  name: string
  progress: number
  phase: 'uploading' | 'indexing' | 'done' | 'error'
  error?: string
}

interface AppData {
  documents: DocumentItem[]
  isFetching: boolean
  loadError: string
  selectedIds: string[]
  setSelectedIds: (ids: string[] | ((current: string[]) => string[])) => void
  refreshDocuments: () => Promise<void>
  runtime: RuntimeStatus | null
  backendHealth: BackendHealth
  refreshRuntime: () => Promise<void>
  uploads: UploadJob[]
  uploadFiles: (files: File[]) => Promise<void>
  clearFinishedUploads: () => void
  deleteDocument: (documentId: string) => Promise<boolean>
}

const AppDataContext = createContext<AppData | null>(null)

let uploadCounter = 1

/** Upload with real progress events (fetch cannot report upload progress). */
function uploadWithProgress(file: File, onProgress: (percent: number) => void, onUploaded: () => void) {
  return new Promise<DocumentItem>((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', `${API_BASE}/documents/upload`)
    request.responseType = 'json'
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress((event.loaded / event.total) * 100)
    }
    request.upload.onload = () => onUploaded()
    request.onerror = () => reject(new Error('Cannot reach the Lucent backend. Start it on 127.0.0.1:8001 and try again.'))
    request.onload = () => {
      const payload = request.response as { document?: DocumentItem; detail?: unknown } | null
      if (request.status >= 200 && request.status < 300 && payload?.document) {
        resolve(payload.document)
        return
      }
      const detail = payload && typeof payload.detail === 'string' ? payload.detail : `Upload failed (${request.status}).`
      reject(new Error(detail))
    }
    const form = new FormData()
    form.append('file', file)
    request.send(form)
  })
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const { toast, confirm } = useFeedback()
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [isFetching, setIsFetching] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>(initialDocumentSelection)
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null)
  const [backendHealth, setBackendHealth] = useState<BackendHealth>('unknown')
  const [uploads, setUploads] = useState<UploadJob[]>([])

  const refreshDocuments = useCallback(async () => {
    setIsFetching(true)
    try {
      const next = await apiJson<DocumentItem[]>('/documents')
      setDocuments(next)
      setLoadError('')
      // Keep only still-valid selections; never select documents automatically.
      setSelectedIds((current) => reconcileSelection(current, next))
      setBackendHealth('ok')
    } catch (error) {
      setLoadError((error as Error).message)
      setBackendHealth('down')
    } finally {
      setIsFetching(false)
    }
  }, [])

  const refreshRuntime = useCallback(async () => {
    try {
      const health = await apiJson<HealthStatus>('/health')
      setBackendHealth(health.status === 'ok' ? 'ok' : 'down')
      setRuntime(await apiJson<RuntimeStatus>('/status'))
    } catch {
      setBackendHealth('down')
      setRuntime(null)
    }
  }, [])

  useEffect(() => {
    void refreshDocuments()
    void refreshRuntime()
    const timer = window.setInterval(() => void refreshRuntime(), 60000)
    return () => window.clearInterval(timer)
  }, [refreshDocuments, refreshRuntime])

  const updateJob = (id: number, patch: Partial<UploadJob>) => {
    setUploads((current) => current.map((job) => (job.id === id ? { ...job, ...patch } : job)))
  }

  const uploadFiles = useCallback(async (files: File[]) => {
    const accepted: Array<{ file: File; id: number }> = []
    for (const file of files) {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
      if (!isPdf) {
        toast('error', `${file.name} was not uploaded`, 'Only PDF files are supported.')
        continue
      }
      if (file.size === 0) {
        toast('error', `${file.name} was not uploaded`, 'The file is empty.')
        continue
      }
      accepted.push({ file, id: uploadCounter++ })
    }
    if (!accepted.length) return
    setUploads((current) => [
      ...current.filter((job) => job.phase === 'uploading' || job.phase === 'indexing'),
      ...accepted.map(({ file, id }) => ({ id, name: file.name, progress: 0, phase: 'uploading' as const })),
    ])
    // Sequential, so the local embedding model is not overloaded.
    for (const { file, id } of accepted) {
      try {
        const document = await uploadWithProgress(
          file,
          (percent) => updateJob(id, { progress: percent }),
          () => updateJob(id, { progress: 100, phase: 'indexing' }),
        )
        updateJob(id, { progress: 100, phase: 'done' })
        toast('success', 'Document ready', `${document.name} was extracted and indexed locally.`)
        await refreshDocuments()
      } catch (error) {
        const message = (error as Error).message
        updateJob(id, { phase: 'error', error: message })
        toast('error', `Could not add ${file.name}`, message)
      }
    }
  }, [refreshDocuments, toast])

  const clearFinishedUploads = useCallback(() => {
    setUploads((current) => current.filter((job) => job.phase === 'uploading' || job.phase === 'indexing'))
  }, [])

  const deleteDocument = useCallback(async (documentId: string) => {
    const target = documents.find((doc) => doc.id === documentId)
    const ok = await confirm({
      title: 'Delete this document?',
      message: `${target?.name ?? 'This document'} and its saved summaries will be removed from Lucent. This cannot be undone.`,
      confirmLabel: 'Delete document',
      tone: 'danger',
    })
    if (!ok) return false
    try {
      const response = await apiFetch(`/documents/${documentId}`, { method: 'DELETE' })
      if (!response.ok) throw new Error(await parseApiError(response))
      setSelectedIds((current) => current.filter((id) => id !== documentId))
      await refreshDocuments()
      toast('success', 'Document deleted', target?.name)
      return true
    } catch (error) {
      toast('error', 'Delete failed', (error as Error).message)
      return false
    }
  }, [confirm, documents, refreshDocuments, toast])

  const value = useMemo<AppData>(() => ({
    documents,
    isFetching,
    loadError,
    selectedIds,
    setSelectedIds,
    refreshDocuments,
    runtime,
    backendHealth,
    refreshRuntime,
    uploads,
    uploadFiles,
    clearFinishedUploads,
    deleteDocument,
  }), [documents, isFetching, loadError, selectedIds, refreshDocuments, runtime, backendHealth, refreshRuntime, uploads, uploadFiles, clearFinishedUploads, deleteDocument])

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>
}

export function useAppData(): AppData {
  const value = useContext(AppDataContext)
  if (!value) throw new Error('useAppData must be used inside AppDataProvider')
  return value
}

export function isIndexed(document: DocumentItem) {
  return document.status !== 'deleted' && (document.chunk_count ?? 0) > 0
}

export function modelLabel(runtime: RuntimeStatus | null, health: BackendHealth): { text: string; tone: 'ok' | 'warn' | 'down' } {
  if (health === 'down') return { text: 'Backend offline', tone: 'down' }
  if (!runtime) return { text: 'Checking…', tone: 'warn' }
  if (runtime.generation_available) return { text: 'Local AI ready', tone: 'ok' }
  if (runtime.ollama_reachable) return { text: 'Model missing', tone: 'warn' }
  return { text: 'Ollama offline', tone: 'down' }
}
