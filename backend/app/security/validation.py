import hashlib
import io
from pathlib import Path

from pypdf import PdfReader

from app.config import MAX_PAGE_COUNT, MAX_UPLOAD_SIZE_BYTES, UPLOAD_DIR


def sha256_bytes(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def is_pdf_file(file_bytes: bytes) -> bool:
    if len(file_bytes) < 5:
        return False
    return file_bytes.startswith(b"%PDF")


def validate_pdf_upload(file_name: str, file_bytes: bytes) -> dict:
    if not file_name or not str(file_name).strip():
        raise ValueError("No file selected.")
    if len(file_bytes) == 0:
        raise ValueError("The uploaded file is empty.")
    if len(file_bytes) > MAX_UPLOAD_SIZE_BYTES:
        raise ValueError(f"File must be {MAX_UPLOAD_SIZE_BYTES // (1024 * 1024)} MB or smaller.")
    suffix = Path(file_name).suffix.lower()
    if suffix and suffix != ".pdf":
        raise ValueError("Only PDF files are supported.")
    if not is_pdf_file(file_bytes):
        raise ValueError("The uploaded file does not appear to be a valid PDF.")

    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        page_count = len(reader.pages)
    except Exception as exc:  # pragma: no cover - defensive path
        raise ValueError("This PDF could not be opened for text extraction.") from exc

    if page_count == 0:
        raise ValueError("This PDF does not contain any pages.")
    if page_count > MAX_PAGE_COUNT:
        raise ValueError(f"This document exceeds the page limit of {MAX_PAGE_COUNT} pages.")

    return {"page_count": page_count, "hash": sha256_bytes(file_bytes)}


def sanitize_text(value: str) -> str:
    cleaned = value.replace("\x00", "").replace("\r", "\n")
    return " ".join(cleaned.split())


def safe_file_name(name: str) -> str:
    candidate = Path(name).name
    cleaned = candidate.replace("..", "").replace("\\", "_").replace("/", "_").strip()
    if not cleaned.lower().endswith(".pdf"):
        cleaned = f"{cleaned or 'document'}.pdf"
    return cleaned or "document.pdf"


def resolve_stored_path(stored: str, root: Path | None = None) -> Path:
    path = Path(stored).resolve()
    base = (root or UPLOAD_DIR).resolve()
    try:
        path.relative_to(base)
    except ValueError as exc:
        raise ValueError("The stored file path is not valid.") from exc
    return path
