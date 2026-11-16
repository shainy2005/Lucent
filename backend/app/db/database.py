from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from threading import RLock
from typing import Any, Dict, List, Optional

from app.config import DB_PATH


# Read-only count of the passages actually stored for a document. Older rows can
# hold a stale documents.chunk_count (the column was added later with DEFAULT 0),
# so reads derive the count instead of trusting the stored value.
_LIVE_SEGMENT_COUNT = (
    "(SELECT COUNT(*) FROM segments WHERE segments.document_id = documents.id) AS indexed_segment_count"
)


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class DocumentDatabase:
    def __init__(self, db_path: str = str(DB_PATH)):
        self.db_path = db_path
        self._lock = RLock()
        self.connection = sqlite3.connect(self.db_path, check_same_thread=False)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys = ON")
        self._initialize()

    def _initialize(self) -> None:
        with self._lock:
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    file_name TEXT NOT NULL,
                    file_hash TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    uploaded_at TEXT NOT NULL,
                    page_count INTEGER NOT NULL,
                    status TEXT NOT NULL,
                    warning TEXT,
                    file_path TEXT NOT NULL,
                    is_deleted INTEGER NOT NULL DEFAULT 0,
                    chunk_count INTEGER NOT NULL DEFAULT 0,
                    extractable_chars INTEGER NOT NULL DEFAULT 0
                )
                """
            )
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS segments (
                    id TEXT PRIMARY KEY,
                    document_id TEXT NOT NULL,
                    page_number INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    embedding TEXT,
                    score REAL DEFAULT 0,
                    FOREIGN KEY(document_id) REFERENCES documents(id)
                )
                """
            )
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS research_sessions (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    document_ids TEXT NOT NULL
                )
                """
            )
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS session_turns (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    question TEXT NOT NULL,
                    answer TEXT NOT NULL,
                    citations TEXT NOT NULL,
                    evidence_summary TEXT,
                    confidence TEXT,
                    model_used TEXT,
                    warnings TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(session_id) REFERENCES research_sessions(id) ON DELETE CASCADE
                )
                """
            )
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS document_summaries (
                    document_id TEXT PRIMARY KEY,
                    overview TEXT NOT NULL,
                    key_points TEXT NOT NULL,
                    findings TEXT NOT NULL,
                    citations TEXT NOT NULL,
                    is_partial INTEGER NOT NULL DEFAULT 0,
                    model_used TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    coverage_note TEXT NOT NULL DEFAULT '',
                    summary_version INTEGER NOT NULL DEFAULT 1,
                    FOREIGN KEY(document_id) REFERENCES documents(id)
                )
                """
            )
            # Add-only, versioned summary storage. Rows are only ever inserted, never
            # updated, so a failed or degraded regeneration cannot overwrite a saved
            # summary. The legacy document_summaries table is left as it is.
            self.connection.execute(
                """
                CREATE TABLE IF NOT EXISTS summary_versions (
                    id TEXT PRIMARY KEY,
                    document_id TEXT NOT NULL,
                    format_version INTEGER NOT NULL,
                    content_json TEXT NOT NULL,
                    status TEXT NOT NULL,
                    coverage_json TEXT NOT NULL DEFAULT '{}',
                    model_used TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(document_id) REFERENCES documents(id)
                )
                """
            )
            self.connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_summary_versions_document "
                "ON summary_versions(document_id, created_at)"
            )
            self.connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_segments_document ON segments(document_id)"
            )
            self.connection.execute(
                "CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents(file_hash)"
            )
            self._ensure_column("documents", "chunk_count", "INTEGER NOT NULL DEFAULT 0")
            self._ensure_column("documents", "extractable_chars", "INTEGER NOT NULL DEFAULT 0")
            self._ensure_column("document_summaries", "coverage_note", "TEXT NOT NULL DEFAULT ''")
            self._ensure_column("document_summaries", "summary_version", "INTEGER NOT NULL DEFAULT 1")
            self.connection.commit()

    def _ensure_column(self, table: str, column: str, ddl: str) -> None:
        rows = self.connection.execute(f"PRAGMA table_info({table})").fetchall()
        existing = {row[1] for row in rows}
        if column not in existing:
            self.connection.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")

    def add_document(
        self,
        name: str,
        file_name: str,
        file_hash: str,
        size_bytes: int,
        page_count: int,
        file_path: str,
        warning: Optional[str] = None,
        chunk_count: int = 0,
        extractable_chars: int = 0,
        status: Optional[str] = None,
    ) -> str:
        document_id = str(uuid.uuid4())
        resolved_status = status or ("processed" if warning is None else "warning")
        with self._lock:
            self.connection.execute(
                """
                INSERT INTO documents (
                    id, name, file_name, file_hash, size_bytes, uploaded_at, page_count,
                    status, warning, file_path, is_deleted, chunk_count, extractable_chars
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                """,
                (
                    document_id,
                    name,
                    file_name,
                    file_hash,
                    size_bytes,
                    utc_now(),
                    page_count,
                    resolved_status,
                    warning,
                    file_path,
                    chunk_count,
                    extractable_chars,
                ),
            )
            self.connection.commit()
        return document_id

    def get_document(self, document_id: str, include_deleted: bool = False) -> Optional[sqlite3.Row]:
        with self._lock:
            if include_deleted:
                row = self.connection.execute(
                    f"SELECT documents.*, {_LIVE_SEGMENT_COUNT} FROM documents WHERE id = ?",
                    (document_id,),
                ).fetchone()
            else:
                row = self.connection.execute(
                    f"SELECT documents.*, {_LIVE_SEGMENT_COUNT} FROM documents WHERE id = ? AND is_deleted = 0",
                    (document_id,),
                ).fetchone()
        return row

    def list_documents(self) -> List[sqlite3.Row]:
        with self._lock:
            rows = self.connection.execute(
                f"SELECT documents.*, {_LIVE_SEGMENT_COUNT} FROM documents "
                "WHERE is_deleted = 0 ORDER BY uploaded_at DESC"
            ).fetchall()
        return rows

    def find_document_by_hash(self, file_hash: str) -> Optional[sqlite3.Row]:
        with self._lock:
            row = self.connection.execute(
                "SELECT * FROM documents WHERE file_hash = ? AND is_deleted = 0 LIMIT 1",
                (file_hash,),
            ).fetchone()
        return row

    def save_segments(self, document_id: str, segments: List[Dict[str, Any]]) -> None:
        with self._lock:
            for segment in segments:
                embedding = segment.get("embedding")
                self.connection.execute(
                    """
                    INSERT INTO segments (id, document_id, page_number, text, embedding, score)
                    VALUES (?, ?, ?, ?, ?, 0)
                    """,
                    (
                        segment["id"],
                        document_id,
                        segment["page_number"],
                        segment["text"],
                        json.dumps(embedding) if embedding else None,
                    ),
                )
            self.connection.execute(
                "UPDATE documents SET chunk_count = ? WHERE id = ?",
                (len(segments), document_id),
            )
            self.connection.commit()

    def get_segments(self, document_ids: Optional[List[str]] = None) -> List[sqlite3.Row]:
        with self._lock:
            if not document_ids:
                rows = self.connection.execute(
                    """
                    SELECT s.* FROM segments s
                    JOIN documents d ON d.id = s.document_id
                    WHERE d.is_deleted = 0
                    ORDER BY s.page_number ASC
                    """
                ).fetchall()
                return rows
            placeholders = ", ".join("?" for _ in document_ids)
            rows = self.connection.execute(
                f"""
                SELECT s.* FROM segments s
                JOIN documents d ON d.id = s.document_id
                WHERE d.is_deleted = 0 AND s.document_id IN ({placeholders})
                ORDER BY s.page_number ASC
                """,
                tuple(document_ids),
            ).fetchall()
        return rows

    def fetch_segments_for_document(self, document_id: str) -> List[sqlite3.Row]:
        with self._lock:
            rows = self.connection.execute(
                """
                SELECT s.* FROM segments s
                JOIN documents d ON d.id = s.document_id
                WHERE s.document_id = ? AND d.is_deleted = 0
                ORDER BY s.page_number ASC
                """,
                (document_id,),
            ).fetchall()
        return rows

    def get_segment(self, segment_id: str) -> Optional[sqlite3.Row]:
        with self._lock:
            row = self.connection.execute(
                """
                SELECT s.*, d.name AS document_name, d.file_name, d.is_deleted
                FROM segments s
                JOIN documents d ON d.id = s.document_id
                WHERE s.id = ?
                """,
                (segment_id,),
            ).fetchone()
        return row

    def delete_document(self, document_id: str) -> None:
        with self._lock:
            self.connection.execute(
                "UPDATE documents SET is_deleted = 1, status = 'deleted' WHERE id = ?",
                (document_id,),
            )
            self.connection.execute(
                "DELETE FROM segments WHERE document_id = ?",
                (document_id,),
            )
            self.connection.execute(
                "DELETE FROM document_summaries WHERE document_id = ?",
                (document_id,),
            )
            self.connection.execute(
                "DELETE FROM summary_versions WHERE document_id = ?",
                (document_id,),
            )
            self.connection.commit()

    def create_session(self, title: str, document_ids: List[str]) -> sqlite3.Row:
        session_id = str(uuid.uuid4())
        now = utc_now()
        with self._lock:
            self.connection.execute(
                """
                INSERT INTO research_sessions (id, title, created_at, updated_at, document_ids)
                VALUES (?, ?, ?, ?, ?)
                """,
                (session_id, title, now, now, json.dumps(document_ids)),
            )
            self.connection.commit()
            row = self.connection.execute(
                "SELECT * FROM research_sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
        return row

    def list_sessions(self) -> List[sqlite3.Row]:
        with self._lock:
            rows = self.connection.execute(
                "SELECT * FROM research_sessions ORDER BY updated_at DESC"
            ).fetchall()
        return rows

    def get_session(self, session_id: str) -> Optional[sqlite3.Row]:
        with self._lock:
            row = self.connection.execute(
                "SELECT * FROM research_sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
        return row

    def update_session(self, session_id: str, title: Optional[str] = None, document_ids: Optional[List[str]] = None) -> None:
        with self._lock:
            row = self.connection.execute(
                "SELECT * FROM research_sessions WHERE id = ?",
                (session_id,),
            ).fetchone()
            if row is None:
                raise ValueError("Research session not found.")
            next_title = title if title is not None else row["title"]
            next_ids = json.dumps(document_ids) if document_ids is not None else row["document_ids"]
            self.connection.execute(
                """
                UPDATE research_sessions
                SET title = ?, document_ids = ?, updated_at = ?
                WHERE id = ?
                """,
                (next_title, next_ids, utc_now(), session_id),
            )
            self.connection.commit()

    def delete_session(self, session_id: str) -> None:
        with self._lock:
            self.connection.execute("DELETE FROM session_turns WHERE session_id = ?", (session_id,))
            self.connection.execute("DELETE FROM research_sessions WHERE id = ?", (session_id,))
            self.connection.commit()

    def add_turn(self, session_id: str, payload: Dict[str, Any]) -> sqlite3.Row:
        turn_id = str(uuid.uuid4())
        now = utc_now()
        with self._lock:
            self.connection.execute(
                """
                INSERT INTO session_turns (
                    id, session_id, question, answer, citations, evidence_summary,
                    confidence, model_used, warnings, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    turn_id,
                    session_id,
                    payload["question"],
                    payload["answer"],
                    json.dumps(payload.get("citations", [])),
                    payload.get("evidence_summary"),
                    payload.get("confidence"),
                    payload.get("model_used"),
                    json.dumps(payload.get("warnings", [])),
                    now,
                ),
            )
            self.connection.execute(
                "UPDATE research_sessions SET updated_at = ? WHERE id = ?",
                (now, session_id),
            )
            self.connection.commit()
            row = self.connection.execute(
                "SELECT * FROM session_turns WHERE id = ?",
                (turn_id,),
            ).fetchone()
        return row

    def list_turns(self, session_id: str) -> List[sqlite3.Row]:
        with self._lock:
            rows = self.connection.execute(
                "SELECT * FROM session_turns WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            ).fetchall()
        return rows

    def save_summary(self, document_id: str, payload: Dict[str, Any]) -> None:
        with self._lock:
            self.connection.execute(
                "DELETE FROM document_summaries WHERE document_id = ?",
                (document_id,),
            )
            self.connection.execute(
                """
                INSERT INTO document_summaries (
                    document_id, overview, key_points, findings, citations, is_partial, model_used,
                    created_at, coverage_note, summary_version
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    document_id,
                    payload["overview"],
                    json.dumps(payload["key_points"]),
                    payload["findings"],
                    json.dumps(payload.get("citations", [])),
                    1 if payload.get("is_partial") else 0,
                    payload["model_used"],
                    utc_now(),
                    payload.get("coverage_note", ""),
                    2,
                ),
            )
            self.connection.commit()

    def get_summary(self, document_id: str) -> Optional[sqlite3.Row]:
        with self._lock:
            row = self.connection.execute(
                "SELECT * FROM document_summaries WHERE document_id = ?",
                (document_id,),
            ).fetchone()
        return row

    def add_summary_version(
        self,
        document_id: str,
        format_version: int,
        content: Dict[str, Any],
        status: str,
        coverage: Dict[str, Any],
        model_used: str,
    ) -> str:
        """Insert a new summary version. Existing versions are never modified."""
        if status not in {"complete", "partial"}:
            raise ValueError("Summary status must be 'complete' or 'partial'.")
        version_id = str(uuid.uuid4())
        with self._lock:
            self.connection.execute(
                """
                INSERT INTO summary_versions (
                    id, document_id, format_version, content_json, status, coverage_json, model_used, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    version_id,
                    document_id,
                    format_version,
                    json.dumps(content, ensure_ascii=False),
                    status,
                    json.dumps(coverage, ensure_ascii=False),
                    model_used,
                    utc_now(),
                ),
            )
            self.connection.commit()
        return version_id

    def get_latest_summary_version(self, document_id: str, status: str) -> Optional[sqlite3.Row]:
        """Newest version of a document with the given status ('complete' or 'partial')."""
        with self._lock:
            row = self.connection.execute(
                """
                SELECT * FROM summary_versions
                WHERE document_id = ? AND status = ?
                ORDER BY created_at DESC, rowid DESC
                LIMIT 1
                """,
                (document_id, status),
            ).fetchone()
        return row

    def get_summary_version(self, document_id: str, version_id: str) -> Optional[sqlite3.Row]:
        with self._lock:
            row = self.connection.execute(
                "SELECT * FROM summary_versions WHERE document_id = ? AND id = ?",
                (document_id, version_id),
            ).fetchone()
        return row

    def list_summary_versions(self, document_id: str) -> List[sqlite3.Row]:
        with self._lock:
            rows = self.connection.execute(
                "SELECT * FROM summary_versions WHERE document_id = ? ORDER BY created_at ASC, rowid ASC",
                (document_id,),
            ).fetchall()
        return rows

    def close(self) -> None:
        with self._lock:
            self.connection.close()


_default_db: Optional[DocumentDatabase] = None


def get_database(db_path: Optional[str] = None) -> DocumentDatabase:
    global _default_db
    if db_path:
        return DocumentDatabase(db_path)
    if _default_db is None:
        _default_db = DocumentDatabase()
    return _default_db
