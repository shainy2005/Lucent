"""Proves the test suite cannot reach real Lucent data or a real Ollama server."""
from __future__ import annotations

import os
import socket
import sqlite3
from pathlib import Path

import pytest

import app.config as app_config
from app.api import routes
from app.db import database as database_module
from app.providers import ollama_client as ollama_module
from app.services import evaluation as evaluation_module
from tests.pdf_fixtures import make_text_pdf


def _inside(path: Path, root: Path) -> bool:
    return os.path.normcase(str(Path(path).resolve())).startswith(os.path.normcase(str(Path(root).resolve())) + os.sep)


def _expect_blocked(isolation, action) -> None:
    with pytest.raises(isolation.access_error):
        action()
    assert isolation.violations, "the guard should record the blocked access"
    isolation.violations.clear()


def test_application_paths_point_to_the_temporary_test_root(isolation):
    production_db = isolation.backend_dir / "data" / "lucent.db"
    assert _inside(app_config.DB_PATH, isolation.test_root)
    assert _inside(app_config.UPLOAD_DIR, isolation.test_root)
    assert os.path.normcase(str(app_config.DB_PATH)) != os.path.normcase(str(production_db))


def test_import_time_database_connection_is_the_temporary_one(isolation):
    default_db = database_module._default_db
    assert default_db is not None, "routes.py opens the default database at import time"
    assert _inside(Path(default_db.db_path), isolation.test_root)
    assert routes.service.db is default_db


def test_fixture_service_uses_its_own_temporary_database_and_uploads(service, tmp_path, isolation):
    assert _inside(tmp_path, isolation.test_root)
    assert _inside(Path(service.db.db_path), tmp_path)
    assert _inside(service.upload_dir, tmp_path)
    assert isinstance(service.client, isolation.fake_client_class)


def test_guard_blocks_opening_the_real_database(isolation):
    production_db = isolation.backend_dir / "data" / "lucent.db"
    # Read-only URI first: even if the guard failed, nothing could be written.
    _expect_blocked(isolation, lambda: sqlite3.connect(f"file:{production_db.as_posix()}?mode=ro", uri=True))
    _expect_blocked(isolation, lambda: sqlite3.connect(str(production_db)))


def test_guard_blocks_reading_real_files_and_listing_real_uploads(isolation):
    _expect_blocked(isolation, lambda: open(isolation.backend_dir / "data" / "lucent.db", "rb"))
    _expect_blocked(isolation, lambda: os.listdir(isolation.backend_dir / "data" / "uploads"))


def test_guard_blocks_network_connections_to_ollama(isolation):
    probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    probe.settimeout(0.5)
    try:
        _expect_blocked(isolation, lambda: probe.connect(("127.0.0.1", isolation.ollama_port)))
    finally:
        probe.close()


def test_default_ollama_clients_are_replaced_with_the_fake(fake_ollama, isolation):
    assert routes.ollama_client is fake_ollama
    assert ollama_module.ollama_client is fake_ollama
    assert evaluation_module.OllamaClient is isolation.fake_client_class


def test_upload_and_ask_use_the_fake_client_only(client, service, isolation):
    payload = make_text_pdf("Isolation evidence says temporary databases protect real research data.")
    uploaded = client.post("/api/documents/upload", files={"file": ("isolation.pdf", payload, "application/pdf")})
    assert uploaded.status_code == 200, uploaded.text
    document_id = uploaded.json()["document"]["id"]

    stored = service.db.get_document(document_id)
    assert _inside(Path(stored["file_path"]), service.upload_dir)
    assert service.db.fetch_segments_for_document(document_id)[0]["embedding"]

    asked = client.post(
        "/api/ask",
        json={"question": "What protects real research data?", "document_ids": [document_id]},
    )
    assert asked.status_code == 200, asked.text
    body = asked.json()
    assert body["answer"] == isolation.fake_client_class.ANSWER_TEXT
    assert body["model_used"] == service.client.model
    methods = {call["method"] for call in service.client.calls}
    assert {"status", "embed_many", "generate"} <= methods


def test_fake_embeddings_are_deterministic(isolation):
    vector = isolation.fake_client_class._vector
    assert vector("Evidence review requires citations.") == vector("Evidence review requires citations.")
    assert vector("Evidence review requires citations.") != vector("Unrelated words about gardening tools.")
