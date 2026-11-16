from __future__ import annotations

from typing import Any, Dict, List

from typing import Optional

from fastapi import APIRouter, Body, File, HTTPException, Query, UploadFile, status
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse

from app.config import DATA_DIR, EMBEDDING_MODEL, OLLAMA_MODEL
from app.providers.ollama_client import ollama_client
from app.schemas.models import (
    AskRequest,
    AskResponse,
    CompareDocumentsRequest,
    CompareDocumentsResponse,
    DocumentOverviewResponse,
    DocumentRecord,
    EvaluationResult,
    HealthResponse,
    OverviewRequest,
    ResearchSession,
    SavedSummaryEnvelope,
    SearchRequest,
    SessionCreateRequest,
    SessionUpdateRequest,
    StudyGenerateRequest,
    StatusResponse,
    SummaryRequest,
    SummaryResponse,
    SummaryVersionInfo,
    UploadResult,
)
from app.services.document_service import (
    ComparisonOutputError,
    DocumentService,
    OverviewOutputError,
    SummaryGenerationError,
    SummaryInProgressError,
)
from app.services.evaluation import run_evaluation
from app.services.study import StudyOutputError

router = APIRouter()
service = DocumentService()


def _http_error(exc: Exception, code: int = status.HTTP_400_BAD_REQUEST) -> HTTPException:
    message = str(exc)
    if "Traceback" in message or "\\" in message and ":\\" in message:
        message = "The request could not be completed."
    return HTTPException(status_code=code, detail=message)


@router.get("/health", response_model=HealthResponse)
def healthcheck() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "lucent-api",
        "documents": len(service.list_documents()),
    }


@router.get("/status", response_model=StatusResponse)
def runtime_status() -> Dict[str, Any]:
    ollama = ollama_client.status()
    recovery = None
    if not ollama["reachable"]:
        recovery = "Start Ollama locally, then confirm llama3.2:3b and nomic-embed-text are installed."
    elif not ollama["generation_available"] or not ollama["embedding_available"]:
        recovery = (
            f"Ollama is running. Required models: {OLLAMA_MODEL} and {EMBEDDING_MODEL}. "
            "Use `ollama pull` for any missing model."
        )
    return {
        "backend": "ok",
        "ollama_reachable": ollama["reachable"],
        "generation_model": OLLAMA_MODEL,
        "generation_available": ollama["generation_available"],
        "embedding_model": EMBEDDING_MODEL,
        "embedding_available": ollama["embedding_available"],
        "documents": len(service.list_documents()),
        "data_location": "backend/data (SQLite database and uploaded PDFs on this machine)",
        "local_processing": True,
        "recovery_hint": recovery,
    }


@router.get("/documents", response_model=List[DocumentRecord])
def list_documents() -> List[Dict[str, Any]]:
    return service.list_documents()


@router.get("/documents/{document_id}", response_model=DocumentRecord)
def get_document(document_id: str) -> Dict[str, Any]:
    try:
        return service.get_document(document_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.get("/documents/{document_id}/file")
def download_document(document_id: str, download: bool = Query(default=False)) -> FileResponse:
    try:
        path, file_name = service.open_file(document_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc
    return FileResponse(
        path,
        media_type="application/pdf",
        filename=file_name,
        content_disposition_type="attachment" if download else "inline",
    )


@router.get("/documents/{document_id}/summary", response_model=SavedSummaryEnvelope)
def get_saved_summary(document_id: str) -> Dict[str, Any]:
    """Return the saved summary (or null). Never calls the model."""
    try:
        return {"document_id": document_id, "summary": service.get_saved_summary(document_id)}
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.get("/documents/{document_id}/summary/versions", response_model=List[SummaryVersionInfo])
def list_summary_versions(document_id: str) -> List[Dict[str, Any]]:
    try:
        return service.list_summary_versions(document_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.get("/documents/{document_id}/summary/versions/{version_id}", response_model=SummaryResponse)
def get_summary_version(document_id: str, version_id: str) -> Dict[str, Any]:
    try:
        return service.get_summary_version(document_id, version_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.post("/documents/{document_id}/summary/versions/{version_id}/restore", response_model=SummaryResponse)
def restore_summary_version(document_id: str, version_id: str) -> Dict[str, Any]:
    try:
        return service.restore_summary_version(document_id, version_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_400_BAD_REQUEST) from exc


@router.post("/documents/{document_id}/summary", response_model=SummaryResponse)
def summarize_document(
    document_id: str,
    refresh: bool = Query(default=False),
    payload: Optional[SummaryRequest] = Body(default=None),
) -> Dict[str, Any]:
    """Without refresh: return the saved summary or create one. With refresh=true,
    custom instructions or a non-default length: always generate fresh content.
    A failed attempt leaves the saved summary unchanged."""
    options = payload or SummaryRequest()
    try:
        return service.summarize_document(
            document_id, refresh=refresh, instructions=options.instructions, length=options.length
        )
    except SummaryInProgressError as exc:
        raise _http_error(exc, status.HTTP_409_CONFLICT) from exc
    except SummaryGenerationError as exc:
        raise _http_error(exc, status.HTTP_503_SERVICE_UNAVAILABLE) from exc
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.post("/documents/overview", response_model=DocumentOverviewResponse)
def generate_document_overview(payload: OverviewRequest) -> Dict[str, Any]:
    try:
        return service.generate_document_overview(payload.document_id)
    except OverviewOutputError as exc:
        raise _http_error(exc, status.HTTP_502_BAD_GATEWAY) from exc
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc
    except RuntimeError as exc:
        raise _http_error(exc, status.HTTP_503_SERVICE_UNAVAILABLE) from exc


@router.post("/documents/compare", response_model=CompareDocumentsResponse)
def compare_documents(payload: CompareDocumentsRequest) -> Dict[str, Any]:
    try:
        return service.compare_documents(payload.document_a_id, payload.document_b_id)
    except ComparisonOutputError as exc:
        raise _http_error(exc, status.HTTP_502_BAD_GATEWAY) from exc
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_400_BAD_REQUEST) from exc
    except RuntimeError as exc:
        raise _http_error(exc, status.HTTP_503_SERVICE_UNAVAILABLE) from exc


@router.post("/documents/upload", response_model=UploadResult)
async def upload_document(file: UploadFile = File(...)) -> Dict[str, Any]:
    if not file.filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No file selected.")

    try:
        file_bytes = await file.read()
        document = service.create_document(file.filename, file_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Upload failed while saving the document.",
        )

    return {
        "document": DocumentRecord(**document),
        "message": "Document processed successfully.",
    }


@router.post("/ask", response_model=AskResponse)
def ask_question(payload: AskRequest) -> Dict[str, Any]:
    if not payload.question or not payload.question.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Question is required.")
    result = service.answer_question(
        payload.question.strip(),
        payload.document_ids or [],
        payload.top_k,
        payload.session_id,
    )
    return result


@router.post("/study/generate")
def generate_study_content(payload: StudyGenerateRequest) -> Dict[str, Any]:
    try:
        return service.generate_study_content(payload.document_id, payload.tool, payload.count)
    except StudyOutputError as exc:
        raise _http_error(exc, status.HTTP_502_BAD_GATEWAY) from exc
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_400_BAD_REQUEST) from exc
    except RuntimeError as exc:
        raise _http_error(exc, status.HTTP_503_SERVICE_UNAVAILABLE) from exc


@router.post("/search")
def search_documents(payload: SearchRequest) -> Dict[str, Any]:
    hits = service.search(payload.query.strip(), payload.document_ids or [], payload.mode, payload.top_k)
    return {"query": payload.query, "mode": payload.mode, "results": hits}


@router.get("/sessions", response_model=List[ResearchSession])
def list_sessions() -> List[Dict[str, Any]]:
    return service.list_sessions()


@router.post("/sessions", response_model=ResearchSession)
def create_session(payload: SessionCreateRequest) -> Dict[str, Any]:
    return service.create_session(payload.title, payload.document_ids or [])


@router.get("/sessions/{session_id}", response_model=ResearchSession)
def get_session(session_id: str) -> Dict[str, Any]:
    try:
        return service.get_session(session_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.patch("/sessions/{session_id}", response_model=ResearchSession)
def update_session(session_id: str, payload: SessionUpdateRequest) -> Dict[str, Any]:
    try:
        return service.update_session(session_id, payload.title, payload.document_ids)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc


@router.delete("/sessions/{session_id}")
def delete_session(session_id: str) -> JSONResponse:
    try:
        service.delete_session(session_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc
    return JSONResponse({"status": "deleted"})


@router.get("/sessions/{session_id}/export")
def export_session(session_id: str) -> PlainTextResponse:
    try:
        filename, content = service.export_session_markdown(session_id)
    except ValueError as exc:
        raise _http_error(exc, status.HTTP_404_NOT_FOUND) from exc
    return PlainTextResponse(
        content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/evaluate", response_model=EvaluationResult)
def evaluate() -> Dict[str, Any]:
    return run_evaluation()


@router.delete("/documents/{document_id}")
def delete_document(document_id: str) -> JSONResponse:
    try:
        service.delete_document(document_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return JSONResponse({"status": "deleted"})
