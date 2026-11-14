from app.services.evaluation import run_evaluation
from tests.pdf_fixtures import make_text_pdf


def test_research_session_roundtrip(client):
    payload = make_text_pdf("Session persistence keeps questions and cited answers on this device.")
    uploaded = client.post("/api/documents/upload", files={"file": ("session.pdf", payload, "application/pdf")})
    document_id = uploaded.json()["document"]["id"]

    created = client.post("/api/sessions", json={"title": "Pilot study", "document_ids": [document_id]})
    assert created.status_code == 200, created.text
    session_id = created.json()["id"]

    asked = client.post(
        "/api/ask",
        json={
            "question": "Where are cited answers kept?",
            "document_ids": [document_id],
            "session_id": session_id,
        },
    )
    assert asked.status_code == 200
    stored = client.get(f"/api/sessions/{session_id}")
    assert stored.status_code == 200
    assert stored.json()["turns"]
    assert stored.json()["turns"][0]["question"].startswith("Where")

    exported = client.get(f"/api/sessions/{session_id}/export")
    assert exported.status_code == 200
    assert "Pilot study" in exported.text
    assert "Where are cited answers kept?" in exported.text

    renamed = client.patch(f"/api/sessions/{session_id}", json={"title": "Renamed session"})
    assert renamed.json()["title"] == "Renamed session"

    deleted = client.delete(f"/api/sessions/{session_id}")
    assert deleted.status_code == 200
    missing = client.get(f"/api/sessions/{session_id}")
    assert missing.status_code == 404


def test_deleted_document_marks_citations_unavailable(service):
    payload = make_text_pdf("Removing a source should not keep pretending the file is still in the library.")
    created = service.create_document("source.pdf", payload, "Source")
    session = service.create_session("Citations", [created["id"]])
    service.answer_question("What happens after removing a source?", [created["id"]], session_id=session["id"])
    service.delete_document(created["id"])
    refreshed = service.get_session(session["id"])
    assert refreshed["turns"]
    assert refreshed["turns"][0]["citations"]
    assert refreshed["turns"][0]["citations"][0]["available"] is False


def test_evaluation_metrics_are_computed(tmp_path):
    result = run_evaluation(tmp_path)
    assert result["examples"] == 2
    assert result["recall_at_k"] == 1.0
    assert result["citation_validity_rate"] == 1.0
    assert result["error_rate"] == 0.0
    assert "model_quality_judge" in result["unavailable_metrics"] or result["unavailable_metrics"]
