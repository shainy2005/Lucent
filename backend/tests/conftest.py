"""Test configuration that isolates the suite from real Lucent data and from Ollama.

Order matters here. ``app.config`` reads ``LUCENT_DATA_DIR`` when it is first
imported, and ``app.api.routes`` opens a SQLite connection at import time
(``service = DocumentService()``). So this module must:

1. install the production-data guard,
2. point ``LUCENT_DATA_DIR`` at a throwaway directory,

before anything from ``app`` is imported.
"""
from __future__ import annotations

import gc
import hashlib
import json
import os
import shutil
import sys
import tempfile
import threading
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

if any(name == "app" or name.startswith("app.") for name in sys.modules):
    raise RuntimeError(
        "Lucent application modules were imported before tests/conftest.py could isolate the test "
        "environment. Refusing to run because the real database may already be open."
    )

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _normalize(path: str) -> str:
    return os.path.normcase(os.path.abspath(path))


# Every location that holds real user data. The default data folder is always
# protected; a LUCENT_DATA_DIR inherited from the shell is protected too.
PROTECTED_DIRS: List[str] = [_normalize(str(BACKEND_DIR / "data"))]
_inherited_data_dir = os.environ.get("LUCENT_DATA_DIR")
if _inherited_data_dir:
    PROTECTED_DIRS.append(_normalize(str(Path(_inherited_data_dir).expanduser())))

_ollama_url = urlparse(os.environ.get("OLLAMA_BASE_URL", "http://127.0.0.1:11434"))
OLLAMA_PORT = _ollama_url.port or 11434

TEST_ROOT = Path(tempfile.mkdtemp(prefix="lucent-tests-")).resolve()
if any(_normalize(str(TEST_ROOT)).startswith(protected) for protected in PROTECTED_DIRS):
    raise RuntimeError("The temporary test directory must not be inside the real Lucent data folder.")

os.environ["LUCENT_DATA_DIR"] = str(TEST_ROOT / "app-data")


class ProductionDataAccessError(PermissionError):
    """Raised when a test touches real Lucent data or the real Ollama server."""


VIOLATIONS: List[str] = []
_guard_state = threading.local()

_PATH_EVENTS = {
    "open",
    "sqlite3.connect",
    "os.remove",
    "os.rename",
    "os.replace",
    "os.rmdir",
    "os.mkdir",
    "os.listdir",
    "os.scandir",
    "os.truncate",
    "os.chmod",
    "os.utime",
    "shutil.copyfile",
    "shutil.copytree",
    "shutil.move",
    "shutil.rmtree",
}


def _target_path(event: str, args: tuple) -> Optional[str]:
    if not args:
        return None
    candidate = args[0]
    if isinstance(candidate, bytes):
        candidate = os.fsdecode(candidate)
    if isinstance(candidate, os.PathLike):
        candidate = os.fspath(candidate)
    if not isinstance(candidate, str) or not candidate or candidate == ":memory:":
        return None
    if event == "sqlite3.connect" and candidate.startswith("file:"):
        candidate = candidate[len("file:"):].split("?", 1)[0]
    return candidate


def _is_protected(path: str) -> bool:
    normalized = _normalize(path)
    return any(normalized == protected or normalized.startswith(protected + os.sep) for protected in PROTECTED_DIRS)


def _audit_guard(event: str, args: tuple) -> None:
    if getattr(_guard_state, "active", False):
        return
    if event not in _PATH_EVENTS and event != "socket.connect":
        return
    _guard_state.active = True
    try:
        if event == "socket.connect":
            address = args[1] if len(args) > 1 else None
            if isinstance(address, tuple) and len(address) >= 2 and address[1] == OLLAMA_PORT:
                message = f"Blocked a network connection to the Ollama port {address!r} during tests."
                VIOLATIONS.append(message)
                raise ProductionDataAccessError(message)
            return
        path = _target_path(event, args)
        if path is not None and _is_protected(path):
            message = f"Blocked {event} on real Lucent data during tests: {path}"
            VIOLATIONS.append(message)
            raise ProductionDataAccessError(message)
    finally:
        _guard_state.active = False


sys.addaudithook(_audit_guard)

# Only now is it safe to import the application.
import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

import app.config as app_config  # noqa: E402
from app.api import routes  # noqa: E402
from app.db import database as database_module  # noqa: E402
from app.db.database import DocumentDatabase  # noqa: E402
from app.main import app  # noqa: E402
from app.providers import ollama_client as ollama_module  # noqa: E402
from app.providers.ollama_client import OllamaClient  # noqa: E402
from app.services import document_service as document_service_module  # noqa: E402
from app.services import evaluation as evaluation_module  # noqa: E402
from app.services.document_service import DocumentService  # noqa: E402

if not _normalize(str(app_config.DB_PATH)).startswith(_normalize(str(TEST_ROOT)) + os.sep):
    raise RuntimeError(f"Test database path is not isolated: {app_config.DB_PATH}")
if _is_protected(str(app_config.UPLOAD_DIR)):
    raise RuntimeError(f"Test upload directory is not isolated: {app_config.UPLOAD_DIR}")


class FakeOllamaClient(OllamaClient):
    """Deterministic stand-in for Ollama. It never sends HTTP requests.

    Embeddings are hashed bag-of-words vectors, so semantic retrieval still runs
    real cosine-similarity code with stable, wording-independent results.
    """

    EMBEDDING_DIMENSIONS = 64
    ANSWER_TEXT = (
        "Direct answer: The supplied evidence passages address this question.\n"
        "Explanation: This deterministic test response was produced without contacting Ollama."
    )
    SUMMARY_TEXT = json.dumps(
        {
            "overview": "Deterministic test summary of the supplied source passages.",
            "key_points": ["The supplied passages were summarized without contacting Ollama."],
        }
    )

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.calls: List[Dict[str, Any]] = []

    def status(self) -> Dict[str, Any]:
        self.calls.append({"method": "status"})
        return {
            "reachable": True,
            "models": [self.model, self.embedding_model],
            "generation_model": self.model,
            "embedding_model": self.embedding_model,
            "generation_available": True,
            "embedding_available": True,
            "error": None,
        }

    def embed_many(self, texts: List[str]) -> List[Optional[List[float]]]:
        self.calls.append({"method": "embed_many", "count": len(texts)})
        return [self._vector(text) for text in texts]

    def generate(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append({"method": "generate", "system": system_prompt, "user": user_prompt})
        return self.ANSWER_TEXT

    def generate_summary(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append({"method": "generate_summary", "system": system_prompt, "user": user_prompt})
        return self.SUMMARY_TEXT

    def generate_notes(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append({"method": "generate_notes", "system": system_prompt, "user": user_prompt})
        return self.SUMMARY_TEXT

    STUDY_TEXT = json.dumps({"supported": False, "message": "Deterministic test study response.", "items": []})

    def generate_json(self, system_prompt: str, user_prompt: str) -> str:
        self.calls.append({"method": "generate_json", "system": system_prompt, "user": user_prompt})
        return self.STUDY_TEXT

    def _generate(self, *args: Any, **kwargs: Any) -> str:  # pragma: no cover - safety net
        raise AssertionError("FakeOllamaClient must never perform a real Ollama HTTP request.")

    @classmethod
    def _vector(cls, text: str) -> List[float]:
        vector = [0.0] * cls.EMBEDDING_DIMENSIONS
        for word in text.lower().split():
            token = "".join(ch for ch in word if ch.isalnum())
            if not token:
                continue
            index = int(hashlib.sha256(token.encode("utf-8")).hexdigest(), 16) % cls.EMBEDDING_DIMENSIONS
            vector[index] += 1.0
        if not any(vector):
            vector[0] = 1.0
        return vector


@pytest.fixture(autouse=True)
def _offline_ollama_and_guard(monkeypatch):
    """Replace every default Ollama client with the fake and fail on guarded access."""
    fake = FakeOllamaClient()
    monkeypatch.setattr(routes, "ollama_client", fake)
    monkeypatch.setattr(ollama_module, "ollama_client", fake)
    monkeypatch.setattr(document_service_module, "ollama_client", fake)
    monkeypatch.setattr(evaluation_module, "OllamaClient", FakeOllamaClient)
    VIOLATIONS.clear()
    yield fake
    if VIOLATIONS:
        found = list(VIOLATIONS)
        VIOLATIONS.clear()
        pytest.fail("Test isolation violation:\n" + "\n".join(found), pytrace=False)


@pytest.fixture
def tmp_path():
    """Per-test temporary directory inside the session test root, removed afterwards."""
    path = TEST_ROOT / "tmp" / uuid.uuid4().hex
    path.mkdir(parents=True)
    yield path
    gc.collect()
    shutil.rmtree(path, ignore_errors=True)


@pytest.fixture
def fake_ollama(_offline_ollama_and_guard):
    return _offline_ollama_and_guard


@pytest.fixture
def isolation():
    """Isolation details for tests/test_isolation.py (avoids re-importing this conftest)."""
    from types import SimpleNamespace

    return SimpleNamespace(
        backend_dir=BACKEND_DIR,
        test_root=TEST_ROOT,
        ollama_port=OLLAMA_PORT,
        violations=VIOLATIONS,
        access_error=ProductionDataAccessError,
        fake_client_class=FakeOllamaClient,
    )


@pytest.fixture
def service(tmp_path):
    db = DocumentDatabase(str(tmp_path / "lucent-test.db"))
    uploads = tmp_path / "uploads"
    uploads.mkdir()
    instance = DocumentService(db=db, upload_dir=uploads, client=FakeOllamaClient())
    yield instance
    db.close()


@pytest.fixture
def client(service, monkeypatch):
    monkeypatch.setattr(routes, "service", service)
    return TestClient(app)


def pytest_sessionfinish(session, exitstatus):
    if VIOLATIONS:
        session.exitstatus = 1
    default_db = getattr(database_module, "_default_db", None)
    if default_db is not None:
        try:
            default_db.close()
        except Exception:
            pass
    gc.collect()
    shutil.rmtree(TEST_ROOT, ignore_errors=True)
    if TEST_ROOT.exists():
        sys.stderr.write(f"\nWARNING: temporary Lucent test data could not be fully removed: {TEST_ROOT}\n")
