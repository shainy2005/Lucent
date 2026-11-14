from pathlib import Path

import pytest

from tests.pdf_fixtures import make_text_pdf


def test_health_is_ok_without_ollama(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["service"] == "lucent-api"
    assert "documents" in payload


def test_status_does_not_claim_ollama_when_mocked_down(client, monkeypatch):
    from app.api import routes

    monkeypatch.setattr(
        routes.ollama_client,
        "status",
        lambda: {
            "reachable": False,
            "models": [],
            "generation_model": "llama3.2:3b",
            "embedding_model": "nomic-embed-text:latest",
            "generation_available": False,
            "embedding_available": False,
            "error": "down",
        },
    )
    response = client.get("/api/status")
    assert response.status_code == 200
    payload = response.json()
    assert payload["backend"] == "ok"
    assert payload["ollama_reachable"] is False
    assert payload["generation_available"] is False
    assert payload["local_processing"] is True
    assert payload["recovery_hint"]


def test_cors_allows_frontend_origin(client):
    response = client.options(
        "/api/health",
        headers={
            "Origin": "http://localhost:5174",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code in {200, 204}
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5174"


def test_document_list_response_matches_api_schema(client):
    response = client.get("/api/documents")
    assert response.status_code == 200
    assert response.json() == []


def test_document_overview_reports_missing_document(client):
    response = client.post("/api/documents/overview", json={"document_id": "missing-document"})
    assert response.status_code == 404
    assert "not found" in response.json()["detail"].lower()


def test_document_overview_reports_invalid_model_output(client, monkeypatch):
    from app.api import routes
    from app.services.document_service import OverviewOutputError

    def invalid_output(_document_id):
        raise OverviewOutputError("The local model returned an invalid overview.")

    monkeypatch.setattr(routes.service, "generate_document_overview", invalid_output)
    response = client.post("/api/documents/overview", json={"document_id": "doc-1"})
    assert response.status_code == 502
    assert "invalid overview" in response.json()["detail"].lower()


def test_compare_endpoint_rejects_identical_document_ids(client):
    response = client.post(
        "/api/documents/compare",
        json={"document_a_id": "same-document", "document_b_id": "same-document"},
    )
    assert response.status_code == 400
    assert "different documents" in response.json()["detail"].lower()


def test_upload_list_and_delete(client):
    payload = make_text_pdf("Lucent upload test document with enough extractable text for indexing.")
    response = client.post("/api/documents/upload", files={"file": ("notes.pdf", payload, "application/pdf")})
    assert response.status_code == 200, response.text
    body = response.json()
    assert "document" in body
    assert body["document"]["file_name"].endswith(".pdf")
    assert "upload_date" in body["document"]
    document_id = body["document"]["id"]

    listed = client.get("/api/documents")
    assert any(item["id"] == document_id for item in listed.json())

    deleted = client.delete(f"/api/documents/{document_id}")
    assert deleted.status_code == 200
    remaining = client.get("/api/documents")
    assert all(item["id"] != document_id for item in remaining.json())


def test_pdf_view_is_inline_and_explicit_download_is_an_attachment(client):
    payload = make_text_pdf("A PDF used to verify inline viewing and explicit downloads.")
    uploaded = client.post(
        "/api/documents/upload",
        files={"file": ("view-test.pdf", payload, "application/pdf")},
    )
    assert uploaded.status_code == 200
    document_id = uploaded.json()["document"]["id"]

    viewed = client.get(f"/api/documents/{document_id}/file")
    viewed_false = client.get(f"/api/documents/{document_id}/file?download=false")
    downloaded_one = client.get(f"/api/documents/{document_id}/file?download=1")
    downloaded = client.get(f"/api/documents/{document_id}/file?download=true")

    assert viewed.status_code == 200
    assert viewed.headers["content-type"] == "application/pdf"
    assert viewed.headers["content-disposition"].startswith("inline;")
    assert viewed.content == payload
    assert viewed_false.status_code == 200
    assert viewed_false.headers["content-type"] == "application/pdf"
    assert viewed_false.headers["content-disposition"].startswith("inline;")
    assert downloaded_one.status_code == 200
    assert downloaded_one.headers["content-disposition"].startswith("attachment;")
    assert downloaded.status_code == 200
    assert downloaded.headers["content-disposition"].startswith("attachment;")
    assert downloaded.content == payload


@pytest.mark.parametrize(
    "filename",
    [
        "notes with spaces.pdf",
        'quoted "notes".pdf',
        "résumé.pdf",
        r"..\private\notes.pdf",
        "../private/notes.pdf",
    ],
)
def test_pdf_file_endpoint_uses_safe_filenames(client, filename):
    payload = make_text_pdf(
        f"This filename safety test contains enough extractable ASCII text to index reliably. Name: {filename}."
    )
    uploaded = client.post(
        "/api/documents/upload",
        files={"file": (filename, payload, "application/pdf")},
    )
    assert uploaded.status_code == 200, uploaded.text
    document = uploaded.json()["document"]

    response = client.get(f"/api/documents/{document['id']}/file?download=true")
    safe_name = document["file_name"]

    assert response.status_code == 200
    assert safe_name.lower().endswith(".pdf")
    assert "/" not in safe_name
    assert "\\" not in safe_name
    assert ".." not in safe_name
    assert "\r" not in response.headers["content-disposition"]
    assert "\n" not in response.headers["content-disposition"]
    assert response.headers["content-disposition"].startswith("attachment;")


def test_pdf_file_endpoint_returns_clear_not_found_errors(client, service):
    missing_document = client.get("/api/documents/not-a-document/file")
    assert missing_document.status_code == 404
    assert "not found" in missing_document.json()["detail"].lower()

    payload = make_text_pdf("The file is removed only from this isolated test fixture.")
    uploaded = client.post(
        "/api/documents/upload",
        files={"file": ("missing-file.pdf", payload, "application/pdf")},
    )
    assert uploaded.status_code == 200, uploaded.text
    document_id = uploaded.json()["document"]["id"]
    stored = service.db.get_document(document_id)
    assert stored is not None
    Path(stored["file_path"]).unlink()

    missing_file = client.get(f"/api/documents/{document_id}/file")
    assert missing_file.status_code == 404
    assert "no longer available" in missing_file.json()["detail"].lower()


def test_pdf_file_endpoint_supports_range_requests(client):
    payload = make_text_pdf("A small PDF used to verify byte-range viewing.")
    uploaded = client.post(
        "/api/documents/upload",
        files={"file": ("range-test.pdf", payload, "application/pdf")},
    )
    assert uploaded.status_code == 200, uploaded.text
    document_id = uploaded.json()["document"]["id"]

    response = client.get(
        f"/api/documents/{document_id}/file",
        headers={"Range": "bytes=0-9"},
    )

    assert response.status_code == 206
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-range"] == f"bytes 0-9/{len(payload)}"
    assert response.content == payload[:10]


def test_upload_rejects_invalid_file(client):
    response = client.post("/api/documents/upload", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert response.status_code == 400
    assert "pdf" in response.json()["detail"].lower()


def test_ask_without_documents(client):
    response = client.post("/api/ask", json={"question": "What is this about?"})
    assert response.status_code == 200
    payload = response.json()
    assert payload["citations"] == []
    assert payload["confidence"] == "low"


def test_ask_returns_real_citations(client):
    payload = make_text_pdf(
        "Evidence review is required. Citations must match retrieved passages from this evaluation paper."
    )
    uploaded = client.post("/api/documents/upload", files={"file": ("guide.pdf", payload, "application/pdf")})
    assert uploaded.status_code == 200, uploaded.text
    document_id = uploaded.json()["document"]["id"]

    asked = client.post(
        "/api/ask",
        json={"question": "What is required for evidence review?", "document_ids": [document_id], "top_k": 3},
    )
    assert asked.status_code == 200, asked.text
    body = asked.json()
    assert body["citations"]
    for citation in body["citations"]:
        assert citation["document_id"] == document_id
        assert citation["page_number"] >= 1
        assert citation["text"]
        assert citation["segment_id"]


def test_study_generation_requires_a_supported_tool_and_existing_selected_document(client):
    invalid_tool = client.post(
        "/api/study/generate",
        json={"document_id": "missing-document", "tool": "essay-writer"},
    )
    assert invalid_tool.status_code == 422

    missing_document = client.post(
        "/api/study/generate",
        json={"document_id": "missing-document", "tool": "quiz"},
    )
    assert missing_document.status_code == 400
    assert "indexed document" in missing_document.json()["detail"].lower()
