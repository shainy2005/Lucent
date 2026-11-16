export type ThemeMode = 'light' | 'dark' | 'system'
export type ThemeColor =
  | 'soft-blue'
  | 'midnight'
  | 'lavender'
  | 'sage'
  | 'rose'
  | 'warm-neutral'
  | 'ocean'
  | 'graphite'

export interface DocumentItem {
  id: string
  name: string
  file_name: string
  size_bytes: number
  page_count: number
  upload_date: string
  status: 'processed' | 'warning' | 'deleted' | string
  warning?: string | null
  file_hash: string
  chunk_count?: number
  extractable_chars?: number
}

export interface CitationItem {
  document_id: string
  document_name: string
  page_number: number
  text: string
  score: number
  citation: string
  segment_id?: string | null
  available?: boolean
}

export interface QuestionResult {
  answer: string
  citations: CitationItem[]
  evidence_summary: string
  confidence: 'low' | 'medium' | 'high' | string
  model_used: string
  warnings: string[]
  contributing_documents?: string[]
  session_id?: string | null
  retrieval_mode?: string
}

export interface ThemeSettings {
  mode: ThemeMode
  color: ThemeColor
  customAccent: string
}

export interface ThemePalette {
  label: string
  description: string
  /** Preview swatches: [background, sidebar, surface, accent] for light and dark. */
  light: [string, string, string, string]
  dark: [string, string, string, string]
}

export interface RuntimeStatus {
  backend: string
  ollama_reachable: boolean
  generation_model: string
  generation_available: boolean
  embedding_model: string
  embedding_available: boolean
  documents: number
  data_location: string
  local_processing: boolean
  recovery_hint?: string | null
}

export interface HealthStatus {
  status: string
  service: string
  documents: number
}

export interface SearchHit {
  document_id: string
  document_name: string
  page_number: number
  text: string
  score: number
  segment_id: string
  mode: string
}

export interface SessionTurn {
  id: string
  question: string
  answer: string
  citations: CitationItem[]
  evidence_summary?: string | null
  confidence?: string | null
  model_used?: string | null
  warnings: string[]
  created_at: string
}

export interface ResearchSession {
  id: string
  title: string
  created_at: string
  updated_at: string
  document_ids: string[]
  turns: SessionTurn[]
}

export interface SummarySection {
  heading: string
  points: string[]
  pages: number[]
}

export interface SummaryTerm {
  term: string
  definition: string
}

export type SummaryLength = 'auto' | 'short' | 'detailed'

export interface SummaryResult {
  document_id: string
  overview: string
  key_points: string[]
  findings: string
  citations: CitationItem[]
  is_partial: boolean
  coverage_note: string
  model_used: string
  cached: boolean
  title?: string
  sections?: SummarySection[]
  terms?: SummaryTerm[]
  instructions?: string
  length?: SummaryLength | string
  word_count?: number
  saved?: boolean
  source?: 'saved' | 'legacy' | 'generated'
  summary_version?: number | null
  status?: 'complete' | 'partial' | null
  created_at?: string | null
  version_id?: string | null
  legacy?: boolean
  is_current?: boolean
}

export interface SummaryVersionInfo {
  version_id: string
  created_at: string
  status: string
  summary_version: number
  title: string
  instructions: string
  length: string
  word_count: number
  legacy: boolean
  is_current: boolean
}

export interface DocumentOverviewResult {
  document_id: string
  document_name: string
  supported: boolean
  message: string
  brief_summary: string
  key_topics: Array<{ text: string; page_number: number }>
  important_concepts: Array<{ term: string; explanation: string; page_number: number }>
  revision_takeaways: Array<{ text: string; page_number: number }>
  citations: CitationItem[]
}

export interface EvaluationResult {
  dataset: string
  examples: number
  recall_at_k: number | null
  precision_at_k: number | null
  citation_validity_rate: number | null
  latency_ms: number
  error_rate: number
  thresholds: Record<string, number>
  notes: string[]
  unavailable_metrics: string[]
  runs: Array<Record<string, unknown>>
}
