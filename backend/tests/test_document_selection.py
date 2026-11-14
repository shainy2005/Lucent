"""Phase 1: an empty or missing selection means zero documents, never the whole library."""
from __future__ import annotations

import json

from tests.pdf_fixtures import make_text_pdf


def _two_documents(service):
    first = service.create_document(
        "alpha.pdf",
        make_text_pdf("Alpha report: the watershed evidence explains river flooding in the northern valley."),
        "Alpha report",
    )
    second = service.create_document(
        "beta.pdf",
        make_text_pdf("Beta report: the watershed evidence explains river flooding in the southern delta."),
        "Beta report",
    )
    return first["id"], second["id"]


def _generation_calls(service):
    return [call for call in service.client.calls if call["method"] == "generate"]


def test_explicit_empty_or_missing_selection_scopes_to_no_documents(service):
    _two_documents(service)

    assert service._scoped_document_ids([]) == []
    assert service._scoped_document_ids(None) == []
    assert service.retrieve("watershed river flooding", document_ids=[]) == []
    assert service.retrieve("watershed river flooding", document_ids=None) == []
    assert service.search("watershed river flooding", document_ids=[]) == []


def test_empty_selection_never_becomes_all_documents_for_ask(service):
    _two_documents(service)

    result = service.answer_question("What explains river flooding?", [])

    assert result["citations"] == []
    assert result["contributing_documents"] == []
    assert result["model_used"] == "none"
    assert result["confidence"] == "low"
    assert "No documents are selected" in result["answer"]
    assert "Select at least one document from Your Library" in result["answer"]
    assert _generation_calls(service) == [], "the model must not be called without a selection"


def test_populated_selection_retrieves_only_selected_documents(service):
    alpha_id, beta_id = _two_documents(service)

    retrieved = service.retrieve("watershed river flooding", document_ids=[alpha_id], top_k=10)
    answer = service.answer_question("What explains river flooding?", [alpha_id], top_k=10)

    assert retrieved and {item["document_id"] for item in retrieved} == {alpha_id}
    assert answer["citations"]
    assert {citation["document_id"] for citation in answer["citations"]} == {alpha_id}
    prompt = _generation_calls(service)[-1]["user"]
    assert "Alpha report" in prompt
    assert "Beta report" not in prompt
    assert beta_id not in prompt


def test_invalid_ids_do_not_expand_the_scope(service):
    alpha_id, _beta_id = _two_documents(service)

    assert service._scoped_document_ids(["missing-id"]) == []
    assert service._scoped_document_ids(["missing-id", alpha_id, alpha_id]) == [alpha_id]

    only_invalid = service.answer_question("What explains river flooding?", ["missing-id"])
    assert only_invalid["citations"] == []
    assert "None of the selected documents are available" in only_invalid["answer"]
    assert _generation_calls(service) == []

    mixed = service.answer_question("What explains river flooding?", ["missing-id", alpha_id], top_k=10)
    assert {citation["document_id"] for citation in mixed["citations"]} == {alpha_id}


def test_deleted_documents_are_not_retrieved(service):
    alpha_id, beta_id = _two_documents(service)
    service.delete_document(beta_id)

    both = service.answer_question("What explains river flooding?", [alpha_id, beta_id], top_k=10)
    assert {citation["document_id"] for citation in both["citations"]} == {alpha_id}

    deleted_only = service.answer_question("What explains river flooding?", [beta_id])
    assert deleted_only["citations"] == []
    assert "None of the selected documents are available" in deleted_only["answer"]
    assert service.retrieve("watershed", document_ids=[beta_id]) == []


def test_ask_api_without_valid_documents_returns_a_clear_validation_response(client, service):
    _two_documents(service)

    response = client.post("/api/ask", json={"question": "What explains river flooding?", "document_ids": ["missing-id"]})

    assert response.status_code == 200
    body = response.json()
    assert body["citations"] == []
    assert body["model_used"] == "none"
    assert "None of the selected documents are available" in body["answer"]
    assert body["warnings"] == ["None of the selected documents are available."]


def test_ask_api_handles_a_missing_or_null_selection_field_safely(client, service):
    _two_documents(service)

    for payload in (
        {"question": "What explains river flooding?"},
        {"question": "What explains river flooding?", "document_ids": None},
        {"question": "What explains river flooding?", "document_ids": []},
    ):
        response = client.post("/api/ask", json=payload)
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["citations"] == [], payload
        assert body["contributing_documents"] == [], payload
        assert "No documents are selected" in body["answer"], payload
    assert _generation_calls(service) == []


def test_search_api_with_empty_selection_returns_no_passages(client, service):
    _two_documents(service)

    response = client.post("/api/search", json={"query": "watershed river flooding", "document_ids": []})

    assert response.status_code == 200
    assert response.json()["results"] == []


def test_existing_session_scope_is_not_rewritten_by_new_questions(service):
    alpha_id, beta_id = _two_documents(service)
    # A session saved earlier with both documents in scope, written directly as legacy data.
    legacy = service.db.create_session("Legacy research", [alpha_id, beta_id])
    stored_before = dict(service.db.get_session(legacy["id"]))

    service.answer_question("What explains river flooding?", [alpha_id], session_id=legacy["id"])
    service.update_session(legacy["id"], "Renamed", None)

    stored_after = service.db.get_session(legacy["id"])
    assert json.loads(stored_after["document_ids"]) == [alpha_id, beta_id]
    assert stored_after["document_ids"] == stored_before["document_ids"]
    session = service.get_session(legacy["id"])
    assert session["document_ids"] == [alpha_id, beta_id]
    assert len(session["turns"]) == 1
    assert {citation["document_id"] for citation in session["turns"][0]["citations"]} == {alpha_id}


def test_new_sessions_store_only_the_explicit_selection(service):
    alpha_id, _beta_id = _two_documents(service)

    assert service.create_session("Scoped", [alpha_id])["document_ids"] == [alpha_id]
    assert service.create_session("Empty", [])["document_ids"] == []
    assert service.create_session("Invalid", ["missing-id"])["document_ids"] == []
