from __future__ import annotations

from typing import Any, List, Literal, Optional

from pydantic import BaseModel, Field


class DocumentRecord(BaseModel):
    id: str
    name: str
    file_name: str
    size_bytes: int
    page_count: int
    upload_date: str
    status: str
    warning: Optional[str] = None
    is_deleted: bool = False
    file_hash: str
    chunk_count: int = 0
    extractable_chars: int = 0


class PassageReference(BaseModel):
    document_id: str
    document_name: str
    page_number: int
    text: str
    score: float
    citation: str
    segment_id: Optional[str] = None
    available: bool = True


class AskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=2000)
    document_ids: Optional[List[str]] = Field(default_factory=list)
    top_k: int = Field(5, ge=1, le=10)
    session_id: Optional[str] = None


class AskResponse(BaseModel):
    answer: str
    citations: List[PassageReference]
    evidence_summary: str
    confidence: str
    model_used: str
    warnings: List[str] = Field(default_factory=list)
    contributing_documents: List[str] = Field(default_factory=list)
    session_id: Optional[str] = None
    retrieval_mode: str = "hybrid"


class StudyGenerateRequest(BaseModel):
    document_id: str = Field(..., min_length=1)
    tool: Literal["smart-notes", "mcq", "flashcards", "quiz"]
    # Optional number of items; the service clamps it to 3-12.
    count: Optional[int] = Field(default=None, ge=3, le=12)


class UploadResult(BaseModel):
    document: DocumentRecord
    message: str


class ErrorResponse(BaseModel):
    detail: str
    error_code: Optional[str] = None
    data: Optional[Any] = None


class HealthResponse(BaseModel):
    status: Literal["ok"]
    service: str = "lucent-api"
    documents: int


class StatusResponse(BaseModel):
    backend: Literal["ok"]
    ollama_reachable: bool
    generation_model: str
    generation_available: bool
    embedding_model: str
    embedding_available: bool
    documents: int
    data_location: str
    local_processing: bool
    recovery_hint: Optional[str] = None


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=500)
    document_ids: Optional[List[str]] = Field(default_factory=list)
    mode: Literal["keyword", "semantic", "hybrid"] = "hybrid"
    top_k: int = Field(8, ge=1, le=20)


class SearchHit(BaseModel):
    document_id: str
    document_name: str
    page_number: int
    text: str
    score: float
    segment_id: str
    mode: str


class SessionCreateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=160)
    document_ids: Optional[List[str]] = Field(default_factory=list)


class SessionUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=160)
    document_ids: Optional[List[str]] = None


class SessionTurn(BaseModel):
    id: str
    question: str
    answer: str
    citations: List[PassageReference]
    evidence_summary: Optional[str] = None
    confidence: Optional[str] = None
    model_used: Optional[str] = None
    warnings: List[str] = Field(default_factory=list)
    created_at: str


class ResearchSession(BaseModel):
    id: str
    title: str
    created_at: str
    updated_at: str
    document_ids: List[str]
    turns: List[SessionTurn] = Field(default_factory=list)


class SummarySection(BaseModel):
    heading: str
    points: List[str] = Field(default_factory=list)
    pages: List[int] = Field(default_factory=list)


class SummaryTerm(BaseModel):
    term: str
    definition: str


class SummaryRequest(BaseModel):
    # Optional reader instructions, e.g. "exam-oriented revision notes".
    instructions: Optional[str] = Field(default=None, max_length=600)
    length: Literal["auto", "short", "detailed"] = "auto"


class SummaryResponse(BaseModel):
    document_id: str
    title: str = ""
    overview: str
    sections: List[SummarySection] = Field(default_factory=list)
    terms: List[SummaryTerm] = Field(default_factory=list)
    instructions: str = ""
    length: str = "auto"
    word_count: int = 0
    key_points: List[str]
    findings: str
    citations: List[PassageReference]
    is_partial: bool
    model_used: str
    coverage_note: str = ""
    cached: bool = False
    # Added in Phase 3A. All optional, so existing clients are unaffected.
    saved: bool = False
    source: Literal["saved", "legacy", "generated"] = "generated"
    summary_version: Optional[int] = None
    status: Optional[Literal["complete", "partial"]] = None
    created_at: Optional[str] = None
    version_id: Optional[str] = None
    legacy: bool = False
    # True when this is the summary GET returns (the one shown on reopening).
    is_current: bool = False


class SavedSummaryEnvelope(BaseModel):
    document_id: str
    summary: Optional[SummaryResponse] = None


class SummaryVersionInfo(BaseModel):
    version_id: str
    created_at: str
    status: str
    summary_version: int
    title: str = ""
    instructions: str = ""
    length: str = "auto"
    word_count: int = 0
    legacy: bool = False
    is_current: bool = False


class OverviewRequest(BaseModel):
    document_id: str = Field(..., min_length=1)


class OverviewSectionItem(BaseModel):
    text: str
    page_number: int


class OverviewConcept(BaseModel):
    term: str
    explanation: str
    page_number: int


class DocumentOverviewResponse(BaseModel):
    document_id: str
    document_name: str
    supported: bool
    message: str = ""
    brief_summary: str = ""
    key_topics: List[OverviewSectionItem] = Field(default_factory=list)
    important_concepts: List[OverviewConcept] = Field(default_factory=list)
    revision_takeaways: List[OverviewSectionItem] = Field(default_factory=list)
    citations: List[PassageReference] = Field(default_factory=list)


class CompareDocumentsRequest(BaseModel):
    document_a_id: str = Field(..., min_length=1)
    document_b_id: str = Field(..., min_length=1)


class ComparisonClaim(BaseModel):
    text: str
    citations: List[PassageReference] = Field(default_factory=list)


class ComparisonDocument(BaseModel):
    id: str
    name: str


class CompareDocumentsResponse(BaseModel):
    supported: bool
    message: str = ""
    document_a: ComparisonDocument
    document_b: ComparisonDocument
    shared_topics: List[ComparisonClaim] = Field(default_factory=list)
    key_differences: List[ComparisonClaim] = Field(default_factory=list)
    unique_to_a: List[ComparisonClaim] = Field(default_factory=list)
    unique_to_b: List[ComparisonClaim] = Field(default_factory=list)
    overall_takeaway: Optional[ComparisonClaim] = None


class EvaluationExample(BaseModel):
    id: str
    question: str
    expected_document_name: str
    expected_page: int
    expected_terms: List[str]


class EvaluationResult(BaseModel):
    dataset: str
    examples: int
    recall_at_k: Optional[float] = None
    precision_at_k: Optional[float] = None
    citation_validity_rate: Optional[float] = None
    latency_ms: float
    error_rate: float
    thresholds: dict
    notes: List[str]
    unavailable_metrics: List[str] = Field(default_factory=list)
    runs: List[dict] = Field(default_factory=list)
