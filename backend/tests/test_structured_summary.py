"""Structured summaries (format v3): default behaviour, custom instructions,
partial coverage, validation, version history and the API."""
from __future__ import annotations

import json

import pytest

from app.services import summary as summary_mod
from app.services.document_service import SummaryGenerationError

NETWORK_TEXT = (
    "Software Defined Networking (SDN) separates the control plane from the data plane. "
    "The SDN controller maintains a unified view of the network and installs flow rules in switches. "
    "Network Function Virtualization (NFV) replaces physical firewalls and routers with software on standard servers."
)


def _document(service, pages, page_count=None, name="Networks"):
    document_id = service.db.add_document(
        name=name,
        file_name=f"{name}.pdf",
        file_hash=f"structured-{name}-{len(pages)}-{page_count}",
        size_bytes=100,
        page_count=page_count or max(page for page, _ in pages),
        file_path="unused-in-test.pdf",
        status="processed",
    )
    service.db.save_segments(
        document_id,
        [{"id": f"{document_id}-{index}", "page_number": page, "text": text} for index, (page, text) in enumerate(pages)],
    )
    return document_id


def _structured(overview="SDN separates control from forwarding, and NFV moves network functions into software.", **extra):
    payload = {
        "title": "SDN and NFV",
        "overview": overview,
        "sections": [
            {"heading": "Software Defined Networking", "points": ["The controller keeps a unified network view [p.1].", "Flow rules are installed in switches."], "pages": [1, 42]},
            {"heading": "Network Function Virtualization", "points": ["Firewalls and routers become software on standard servers."], "pages": [2]},
        ],
        "terms": [
            {"term": "SDN controller", "definition": "Central software that manages flow rules."},
            {"term": "Quantum router", "definition": "Not in the document and must be removed."},
        ],
    }
    payload.update(extra)
    return json.dumps(payload)


def _model(service, monkeypatch, response=None, fail=False):
    calls = []
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {"reachable": True, "generation_available": True, "embedding_available": False, "generation_model": service.client.model},
    )

    def generate_summary(system_prompt, user_prompt):
        calls.append(user_prompt)
        if fail:
            raise TimeoutError("model timed out")
        if callable(response):
            return response(user_prompt)
        return response or _structured()

    monkeypatch.setattr(service.client, "generate_summary", generate_summary)
    monkeypatch.setattr(service.client, "generate_notes", generate_summary)
    return calls


def test_truncated_notes_keep_only_complete_points():
    partial = '{"points": ["SDN separates control from data.", "NFV virtualizes firewalls.", "YANG models configur'
    notes = summary_mod.salvage_notes(partial)
    assert notes["points"] == ["SDN separates control from data.", "NFV virtualizes firewalls."]
    with pytest.raises(summary_mod.SummaryOutputError):
        summary_mod.salvage_notes('{"points": ["only half a poi')


def test_truncated_notes_reply_is_salvaged_during_generation(service, monkeypatch):
    from app.providers.ollama_client import OutputTruncatedError

    pages = [(page, NETWORK_TEXT * 12) for page in range(1, 5)]
    document_id = _document(service, pages, name="Truncation")
    _model(service, monkeypatch)

    def truncated_notes(system_prompt, user_prompt):
        raise OutputTruncatedError("cut", partial='{"points": ["The SDN controller installs flow rules.", "NFV runs on servers.", "unfinish')

    monkeypatch.setattr(service.client, "generate_notes", truncated_notes)
    result = service.summarize_document(document_id)

    assert result["status"] == "complete"


def test_default_summary_is_structured_and_validated(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT), (2, NETWORK_TEXT)])
    calls = _model(service, monkeypatch)

    result = service.summarize_document(document_id)

    assert result["title"] == "SDN and NFV"
    assert result["overview"].startswith("SDN separates")
    assert [section["heading"] for section in result["sections"]] == ["Software Defined Networking", "Network Function Virtualization"]
    # Page markers never interrupt the reading text.
    assert all("[p." not in point for section in result["sections"] for point in section["points"])
    # Page 42 does not exist in this document, so it is dropped.
    assert result["sections"][0]["pages"] == [1]
    # Terms that do not appear in the document are removed.
    assert [term["term"] for term in result["terms"]] == ["SDN controller"]
    assert {citation["page_number"] for citation in result["citations"]} == {1, 2}
    assert result["status"] == "complete"
    assert result["summary_version"] == summary_mod.SUMMARY_FORMAT_VERSION
    assert result["word_count"] > 0
    # Single-batch documents are summarised directly from the source text.
    assert len(calls) == 1 and "SOURCE PASSAGES:" in calls[0]
    assert "100-180 words" in calls[0]


def test_default_summary_overview_is_capped_near_500_words(service, monkeypatch):
    long_text = " ".join(f"Sentence {index} explains SDN controller behaviour in detail." for index in range(200))
    document_id = _document(service, [(1, NETWORK_TEXT)])
    _model(service, monkeypatch, _structured(overview=long_text))

    result = service.summarize_document(document_id)

    assert summary_mod.word_count(result["overview"]) <= 180 + 40
    assert result["overview"].endswith(".")


def test_word_targets_scale_with_document_size_and_never_exceed_500_by_default():
    assert summary_mod.word_target(1000, "auto") == (100, 180)
    assert summary_mod.word_target(10000, "auto")[1] <= 300
    assert summary_mod.word_target(10_000_000, "auto")[1] == 500
    assert summary_mod.word_target(10_000_000, "short")[1] <= 150
    assert summary_mod.word_target(1000, "detailed")[1] > 500


def test_custom_instructions_generate_a_new_current_version(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    _model(service, monkeypatch)
    first = service.summarize_document(document_id)

    calls = _model(service, monkeypatch, _structured(overview="Exam notes: SDN separates the control plane."))
    custom = service.summarize_document(document_id, instructions="Give me an exam-oriented summary")

    assert '"Give me an exam-oriented summary"' in calls[0]
    assert "READER'S REQUEST" in calls[0]
    assert custom["instructions"] == "Give me an exam-oriented summary"
    assert custom["is_current"] is True
    assert service.get_saved_summary(document_id)["overview"].startswith("Exam notes")
    assert len(service.db.list_summary_versions(document_id)) == 2
    # The earlier version is still stored.
    assert service.get_summary_version(document_id, first["version_id"])["overview"] == first["overview"]


def test_failed_custom_generation_keeps_the_saved_summary(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    _model(service, monkeypatch)
    saved = service.summarize_document(document_id)

    _model(service, monkeypatch, fail=True)
    with pytest.raises(SummaryGenerationError):
        service.summarize_document(document_id, instructions="Focus only on formulas")

    assert len(service.db.list_summary_versions(document_id)) == 1
    assert service.get_saved_summary(document_id)["version_id"] == saved["version_id"]


def test_invalid_model_output_is_retried_then_never_saved(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    calls = _model(service, monkeypatch, "this is not json")

    with pytest.raises(SummaryGenerationError):
        service.summarize_document(document_id, refresh=True)

    assert len(calls) == 2  # one corrective retry, then stop
    assert service.db.list_summary_versions(document_id) == []


def test_missing_pages_produce_a_clearly_partial_summary(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT), (3, NETWORK_TEXT)], page_count=4)
    _model(service, monkeypatch)

    result = service.summarize_document(document_id)

    assert result["is_partial"] is True
    assert result["status"] == "partial"
    assert "2 of 4 PDF pages" in result["coverage_note"]
    assert "pages 2, 4" in result["coverage_note"]


def test_long_documents_are_condensed_then_composed(service, monkeypatch):
    pages = [(page, f"PART_SENTINEL_{page} " + NETWORK_TEXT * 12) for page in range(1, 7)]
    document_id = _document(service, pages)

    def respond(prompt):
        if "Extract study notes" in prompt or "Merge these notes" in prompt:
            return json.dumps({"points": ["The SDN controller installs flow rules."], "terms": []})
        return _structured()

    calls = _model(service, monkeypatch, respond)
    result = service.summarize_document(document_id)

    map_calls = [call for call in calls if "Extract study notes" in call]
    assert len(map_calls) > 1
    for page in range(1, 7):
        assert any(f"PART_SENTINEL_{page}" in call for call in map_calls)
    assert "SECTION NOTES:" in calls[-1]
    assert result["status"] == "complete"


def test_a_part_left_out_by_the_model_is_added_from_its_own_notes(service, monkeypatch):
    pages = [(1, "SDNPART " + NETWORK_TEXT * 12), (2, "Simple Network Management Protocol SNMP uses UDP and MIB objects. " * 60)]
    document_id = _document(service, pages, name="Coverage")

    def respond(prompt):
        if "Extract study notes" in prompt and "SNMP uses UDP" in prompt:
            return json.dumps({"topic": "SNMP management protocol", "points": ["SNMP uses UDP as its transport.", "SNMP reads MIB objects."], "terms": []})
        if "Extract study notes" in prompt:
            return json.dumps({"topic": "Software Defined Networking", "points": ["The SDN controller installs flow rules."], "terms": []})
        # The model only writes about SDN and forgets SNMP.
        return json.dumps({"title": "SDN", "overview": "SDN separates the control plane.", "sections": [
            {"heading": "Software Defined Networking", "points": ["The controller installs flow rules in switches."], "pages": [1]}
        ], "terms": []})

    _model(service, monkeypatch, respond)
    result = service.summarize_document(document_id)

    headings = [section["heading"] for section in result["sections"]]
    assert "SNMP management protocol" in headings
    added = result["sections"][headings.index("SNMP management protocol")]
    assert added["points"] == ["SNMP uses UDP as its transport.", "SNMP reads MIB objects."]
    assert added["pages"] == [2]


def test_coverage_safeguard_respects_narrowing_instructions():
    draft = {"title": "T", "overview": "SDN separates planes.", "sections": [
        {"heading": "SDN", "points": ["The controller installs flow rules."], "pages": [1]}], "terms": []}
    parts = [{"topic": "SNMP protocol", "points": ["SNMP uses UDP transport.", "SNMP reads MIB objects."], "pages": [2]}]
    common = dict(source_text="x", valid_pages=[1, 2], target=(100, 180), length="auto", parts=parts)
    exam = summary_mod.finalize(draft, has_instructions=True, instructions="Give me an exam-oriented summary", **common)
    narrow = summary_mod.finalize(draft, has_instructions=True, instructions="Focus only on SDN", **common)
    assert "SNMP protocol" in [s["heading"] for s in exam["sections"]]
    assert "SNMP protocol" not in [s["heading"] for s in narrow["sections"]]


def test_long_headings_are_shortened_at_a_word_boundary():
    heading = "Internet of Things, Machine-to-Machine, Software-Defined Networking and Network Function Virtualization"
    short = summary_mod.shorten(heading, 90)
    assert short.endswith("…") and len(short) <= 91
    assert "Virtualizati…" not in short


def test_one_sentence_per_line_overview_becomes_paragraphs():
    text = "\n".join(f"Sentence number {index} explains a concept." for index in range(7))
    result = summary_mod.paragraphs(text)
    assert "\n\n" in result
    assert all(part.count(".") >= 2 for part in result.split("\n\n"))


def test_instructions_are_cleaned_and_capped():
    assert summary_mod.clean_instructions("  Explain simply  ") == "Explain simply"
    assert len(summary_mod.clean_instructions("x" * 5000)) == summary_mod.MAX_INSTRUCTION_CHARS
    assert summary_mod.clean_instructions(None) == ""


def test_versions_list_and_restore_are_add_only(service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    _model(service, monkeypatch)
    first = service.summarize_document(document_id)
    _model(service, monkeypatch, _structured(overview="A second, different summary of SDN."))
    second = service.summarize_document(document_id, refresh=True)

    versions = service.list_summary_versions(document_id)
    assert [entry["version_id"] for entry in versions] == [second["version_id"], first["version_id"]]
    assert versions[0]["is_current"] is True

    restored = service.restore_summary_version(document_id, first["version_id"])

    assert restored["overview"] == first["overview"]
    assert service.get_saved_summary(document_id)["overview"] == first["overview"]
    assert len(service.db.list_summary_versions(document_id)) == 3


def test_summary_api_accepts_instructions_length_and_lists_versions(client, service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    calls = _model(service, monkeypatch)

    created = client.post(
        f"/api/documents/{document_id}/summary",
        json={"instructions": "Prepare concise revision notes", "length": "short"},
    )
    assert created.status_code == 200
    body = created.json()
    assert body["instructions"] == "Prepare concise revision notes"
    assert body["length"] == "short"
    assert body["sections"] and body["title"]
    assert "80-150 words" in calls[0]

    versions = client.get(f"/api/documents/{document_id}/summary/versions")
    assert versions.status_code == 200
    assert versions.json()[0]["instructions"] == "Prepare concise revision notes"

    one = client.get(f"/api/documents/{document_id}/summary/versions/{body['version_id']}")
    assert one.status_code == 200 and one.json()["overview"] == body["overview"]

    assert client.post(f"/api/documents/{document_id}/summary", json={"length": "enormous"}).status_code == 422
    assert client.get(f"/api/documents/{document_id}/summary/versions/missing").status_code == 404


def test_summary_api_failure_returns_503_and_keeps_saved(client, service, monkeypatch):
    document_id = _document(service, [(1, NETWORK_TEXT)])
    _model(service, monkeypatch)
    saved = client.post(f"/api/documents/{document_id}/summary").json()

    _model(service, monkeypatch, fail=True)
    failed = client.post(f"/api/documents/{document_id}/summary", json={"instructions": "Explain simply"})

    assert failed.status_code == 503
    assert "has not been changed" in failed.json()["detail"]
    current = client.get(f"/api/documents/{document_id}/summary").json()["summary"]
    assert current["version_id"] == saved["version_id"]
