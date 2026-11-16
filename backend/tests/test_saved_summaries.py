"""Phase 3A: versioned, add-only summary storage with safe refresh and loading."""
from __future__ import annotations

import json
import threading

import pytest

from app.services.document_service import SummaryGenerationError, SummaryInProgressError


def _document(service, name="Water report", pages=None, page_count=None):
    pages = pages or [(1, "Rainfall feeds the watershed, which raises river levels downstream.")]
    document_id = service.db.add_document(
        name=name,
        file_name=f"{name}.pdf",
        file_hash=f"summary-{name}",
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


def _model(service, monkeypatch, overview="Rainfall raises downstream river levels.", available=True, fail=False):
    calls = []
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {
            "reachable": available,
            "generation_available": available,
            "embedding_available": False,
            "generation_model": service.client.model,
        },
    )

    def generate_summary(system_prompt, user_prompt):
        calls.append(user_prompt)
        if fail:
            raise TimeoutError("model timed out")
        return json.dumps({"overview": overview, "key_points": [f"Detail for: {overview}"]})

    monkeypatch.setattr(service.client, "generate_summary", generate_summary)
    monkeypatch.setattr(service.client, "generate_notes", generate_summary)
    return calls


def _legacy_rows(service):
    return [tuple(row) for row in service.db.connection.execute("SELECT * FROM document_summaries ORDER BY document_id")]


def _save_legacy(service, document_id, version, overview, is_partial=True, created_at=None):
    service.db.save_summary(
        document_id,
        {
            "overview": overview,
            "key_points": ["Legacy point."],
            "findings": "Legacy point.",
            "citations": [],
            "is_partial": is_partial,
            "model_used": "legacy-model",
        },
    )
    service.db.connection.execute(
        "UPDATE document_summaries SET summary_version = ? WHERE document_id = ?", (version, document_id)
    )
    if created_at:
        service.db.connection.execute(
            "UPDATE document_summaries SET created_at = ? WHERE document_id = ?", (created_at, document_id)
        )
    service.db.connection.commit()


def _add_version(service, document_id, status, overview, created_at):
    """Insert a summary version with a fixed timestamp (temporary test database only)."""
    version_id = service.db.add_summary_version(document_id, 2, {"overview": overview}, status, {}, "test-model")
    service.db.connection.execute("UPDATE summary_versions SET created_at = ? WHERE id = ?", (created_at, version_id))
    service.db.connection.commit()
    return version_id


def _current_via_api(client, document_id):
    response = client.get(f"/api/documents/{document_id}/summary")
    assert response.status_code == 200
    return response.json()["summary"]


def test_get_returns_none_when_nothing_is_saved_and_never_calls_the_model(service, monkeypatch):
    document_id = _document(service)
    calls = _model(service, monkeypatch)

    assert service.get_saved_summary(document_id) is None
    assert calls == []


@pytest.mark.parametrize("legacy_version", [1, 2])
def test_legacy_rows_are_returned_as_is(service, monkeypatch, legacy_version):
    document_id = _document(service)
    _save_legacy(service, document_id, legacy_version, "**Overview** An older summary.")
    before = _legacy_rows(service)
    calls = _model(service, monkeypatch)

    saved = service.get_saved_summary(document_id)
    via_post = service.summarize_document(document_id)

    for result in (saved, via_post):
        assert result["legacy"] is True
        assert result["source"] == "legacy"
        assert result["summary_version"] == legacy_version
        assert result["overview"] == "**Overview** An older summary."
        assert result["key_points"] == ["Legacy point."]
    assert calls == []
    assert _legacy_rows(service) == before


def test_post_without_refresh_creates_once_then_reuses_the_saved_version(service, monkeypatch):
    document_id = _document(service)
    calls = _model(service, monkeypatch)

    first = service.summarize_document(document_id)
    second = service.summarize_document(document_id)

    assert first["saved"] is True and first["cached"] is False
    assert second["cached"] is True and second["version_id"] == first["version_id"]
    assert len(calls) == 1
    assert len(service.db.list_summary_versions(document_id)) == 1
    assert service.get_saved_summary(document_id)["overview"] == first["overview"]
    assert _legacy_rows(service) == []


def test_refresh_generates_fresh_content_and_keeps_older_versions(service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch, overview="First version of the summary.")
    first = service.summarize_document(document_id)

    calls = _model(service, monkeypatch, overview="Second, regenerated summary.")
    refreshed = service.summarize_document(document_id, refresh=True)

    assert len(calls) == 1
    assert refreshed["overview"] == "Second, regenerated summary."
    assert refreshed["version_id"] != first["version_id"]
    versions = service.db.list_summary_versions(document_id)
    assert [json.loads(v["content_json"])["overview"] for v in versions] == [
        "First version of the summary.",
        "Second, regenerated summary.",
    ]
    assert service.get_saved_summary(document_id)["version_id"] == refreshed["version_id"]


def test_refresh_with_model_unavailable_keeps_the_saved_summary(service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch, overview="Useful saved summary.")
    saved = service.summarize_document(document_id)

    _model(service, monkeypatch, available=False)
    with pytest.raises(SummaryGenerationError, match="has not been changed"):
        service.summarize_document(document_id, refresh=True)

    current = service.get_saved_summary(document_id)
    assert current["version_id"] == saved["version_id"]
    assert current["overview"] == "Useful saved summary."
    assert len(service.db.list_summary_versions(document_id)) == 1


def test_refresh_with_a_failed_section_is_not_saved(service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch, overview="Useful saved summary.")
    saved = service.summarize_document(document_id)

    _model(service, monkeypatch, fail=True)
    with pytest.raises(SummaryGenerationError):
        service.summarize_document(document_id, refresh=True)

    assert service.get_saved_summary(document_id)["version_id"] == saved["version_id"]
    assert len(service.db.list_summary_versions(document_id)) == 1


def test_refresh_never_replaces_a_legacy_summary_with_a_failed_result(service, monkeypatch):
    document_id = _document(service)
    _save_legacy(service, document_id, 1, "Legacy summary that must survive.")
    before = _legacy_rows(service)

    _model(service, monkeypatch, available=False)
    with pytest.raises(SummaryGenerationError):
        service.summarize_document(document_id, refresh=True)

    assert service.get_saved_summary(document_id)["overview"] == "Legacy summary that must survive."
    assert service.db.list_summary_versions(document_id) == []
    assert _legacy_rows(service) == before


def test_first_time_degraded_result_is_returned_but_never_saved(service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch, available=False)

    result = service.summarize_document(document_id)

    assert result["saved"] is False
    assert result["is_partial"] is True
    assert result["model_used"] == "extractive-fallback"
    assert service.get_saved_summary(document_id) is None
    assert service.db.list_summary_versions(document_id) == []
    assert _legacy_rows(service) == []


def test_missing_pages_are_saved_as_partial_and_a_complete_version_is_preferred(service, monkeypatch):
    complete_id = _document(service, name="Complete", pages=[(1, "Page one text."), (2, "Page two text.")])
    partial_id = _document(service, name="Gappy", pages=[(1, "Only page one has text.")], page_count=3)
    _model(service, monkeypatch)

    partial = service.summarize_document(partial_id)
    assert partial["status"] == "partial" and partial["saved"] is True
    assert "page" in partial["coverage_note"]

    first_complete = service.summarize_document(complete_id)
    service.db.add_summary_version(complete_id, 2, {"overview": "Newer but partial."}, "partial", {}, "test")
    assert service.get_saved_summary(complete_id)["version_id"] == first_complete["version_id"]


def test_concurrent_generation_for_the_same_document_is_rejected(service, monkeypatch):
    document_id = _document(service)
    started, release = threading.Event(), threading.Event()
    _model(service, monkeypatch)
    original = service.client.generate_summary

    def slow_generate(system_prompt, user_prompt):
        started.set()
        release.wait(timeout=5)
        return original(system_prompt, user_prompt)

    monkeypatch.setattr(service.client, "generate_summary", slow_generate)
    results = {}
    worker = threading.Thread(target=lambda: results.setdefault("first", service.summarize_document(document_id)))
    worker.start()
    assert started.wait(timeout=5)
    try:
        with pytest.raises(SummaryInProgressError):
            service.summarize_document(document_id, refresh=True)
    finally:
        release.set()
        worker.join(timeout=5)

    assert results["first"]["saved"] is True
    assert len(service.db.list_summary_versions(document_id)) == 1
    # The lock is released afterwards, including after a failed attempt.
    _model(service, monkeypatch, fail=True)
    with pytest.raises(SummaryGenerationError):
        service.summarize_document(document_id, refresh=True)
    _model(service, monkeypatch, overview="Works again after release.")
    assert service.summarize_document(document_id, refresh=True)["overview"] == "Works again after release."


def test_deleting_a_document_removes_only_its_summary_versions(service, monkeypatch):
    kept = _document(service, name="Kept")
    removed = _document(service, name="Removed")
    _model(service, monkeypatch)
    service.summarize_document(kept)
    service.summarize_document(removed)

    service.delete_document(removed)

    assert service.db.list_summary_versions(removed) == []
    assert len(service.db.list_summary_versions(kept)) == 1


def test_summary_api_get_and_refresh_contract(client, service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch, overview="API summary.")

    empty = client.get(f"/api/documents/{document_id}/summary")
    assert empty.status_code == 200
    assert empty.json() == {"document_id": document_id, "summary": None}
    assert client.get("/api/documents/missing/summary").status_code == 404

    created = client.post(f"/api/documents/{document_id}/summary")
    assert created.status_code == 200
    body = created.json()
    for field in ("document_id", "overview", "key_points", "findings", "citations", "is_partial", "coverage_note", "model_used", "cached"):
        assert field in body
    assert body["saved"] is True and body["source"] == "saved"

    loaded = client.get(f"/api/documents/{document_id}/summary").json()["summary"]
    assert loaded["version_id"] == body["version_id"]

    _model(service, monkeypatch, available=False)
    failed = client.post(f"/api/documents/{document_id}/summary?refresh=true")
    assert failed.status_code == 503
    assert "has not been changed" in failed.json()["detail"]
    assert client.get(f"/api/documents/{document_id}/summary").json()["summary"]["version_id"] == body["version_id"]


def test_summary_api_reports_generation_in_progress_as_conflict(client, service, monkeypatch):
    document_id = _document(service)
    _model(service, monkeypatch)
    service._summarizing.add(document_id)
    try:
        response = client.post(f"/api/documents/{document_id}/summary?refresh=true")
    finally:
        service._summarizing.discard(document_id)

    assert response.status_code == 409
    assert "already being generated" in response.json()["detail"]


# --- Priority between complete, partial and legacy summaries -------------------------------


@pytest.mark.parametrize("legacy_version", [1, 2])
def test_newer_partial_version_never_hides_a_complete_legacy_summary(client, service, monkeypatch, legacy_version):
    document_id = _document(service)
    _save_legacy(service, document_id, legacy_version, "Complete legacy summary.", is_partial=False,
                 created_at="2026-10-01T10:00:00Z")
    legacy_before = _legacy_rows(service)
    _add_version(service, document_id, "partial", "Newer partial version.", "2026-11-01T10:00:00Z")
    calls = _model(service, monkeypatch)

    current = _current_via_api(client, document_id)
    via_post = client.post(f"/api/documents/{document_id}/summary").json()

    for result in (current, via_post):
        assert result["overview"] == "Complete legacy summary."
        assert result["source"] == "legacy"
        assert result["status"] == "complete"
        assert result["summary_version"] == legacy_version
        assert result["is_current"] is True
    assert calls == []
    assert _legacy_rows(service) == legacy_before


def test_complete_new_version_takes_priority_over_a_complete_legacy_summary(client, service):
    document_id = _document(service)
    # The legacy row is even newer here, to show that priority does not depend on timestamps.
    _save_legacy(service, document_id, 2, "Complete legacy summary.", is_partial=False,
                 created_at="2026-12-01T10:00:00Z")
    version_id = _add_version(service, document_id, "complete", "Complete new version.", "2026-11-01T10:00:00Z")

    current = _current_via_api(client, document_id)

    assert current["overview"] == "Complete new version."
    assert current["version_id"] == version_id
    assert current["source"] == "saved"


def test_complete_new_version_takes_priority_over_a_newer_partial_version(client, service):
    document_id = _document(service)
    complete_id = _add_version(service, document_id, "complete", "Complete version.", "2026-10-01T10:00:00Z")
    _add_version(service, document_id, "partial", "Newer partial version.", "2026-11-01T10:00:00Z")

    assert _current_via_api(client, document_id)["version_id"] == complete_id


@pytest.mark.parametrize(
    "legacy_at, partials, expected",
    [
        # Two partial versions and no legacy row: the newest partial version.
        (None, [("Older partial.", "2026-10-01T10:00:00Z"), ("Newest partial.", "2026-11-01T10:00:00Z")], "Newest partial."),
        # Older partial legacy row, newer partial version: the newer version.
        ("2026-10-01T10:00:00Z", [("Newer partial version.", "2026-11-01T10:00:00Z")], "Newer partial version."),
        # Older partial version, newer partial legacy row: the newer legacy row.
        ("2026-12-01T10:00:00Z", [("Older partial version.", "2026-11-01T10:00:00Z")], "Partial legacy summary."),
        # Only a partial legacy row (like the existing v1 summaries).
        ("2026-10-01T10:00:00Z", [], "Partial legacy summary."),
    ],
)
def test_newest_partial_summary_is_shown_when_no_complete_one_exists(client, service, legacy_at, partials, expected):
    document_id = _document(service)
    if legacy_at:
        _save_legacy(service, document_id, 1, "Partial legacy summary.", is_partial=True, created_at=legacy_at)
    for overview, created_at in partials:
        _add_version(service, document_id, "partial", overview, created_at)

    current = _current_via_api(client, document_id)

    assert current["overview"] == expected
    assert current["status"] == "partial"


def test_a_partial_refresh_is_saved_but_does_not_replace_a_complete_legacy_summary(client, service, monkeypatch):
    # Page 2 has no text, so even a fully generated summary is partial.
    document_id = _document(service, pages=[(1, "Only page one has extractable text.")], page_count=2)
    _save_legacy(service, document_id, 2, "Complete legacy summary.", is_partial=False,
                 created_at="2026-10-01T10:00:00Z")
    legacy_before = _legacy_rows(service)
    _model(service, monkeypatch, overview="Fresh but partial summary.")

    refreshed = client.post(f"/api/documents/{document_id}/summary?refresh=true").json()

    assert refreshed["saved"] is True
    assert refreshed["status"] == "partial"
    assert refreshed["is_current"] is False
    assert len(service.db.list_summary_versions(document_id)) == 1
    assert _current_via_api(client, document_id)["overview"] == "Complete legacy summary."
    assert _legacy_rows(service) == legacy_before


def test_a_complete_refresh_becomes_current(client, service, monkeypatch):
    document_id = _document(service)
    _save_legacy(service, document_id, 1, "Partial legacy summary.", is_partial=True, created_at="2026-10-01T10:00:00Z")
    _model(service, monkeypatch, overview="Fresh complete summary.")

    refreshed = client.post(f"/api/documents/{document_id}/summary?refresh=true").json()

    assert refreshed["status"] == "complete" and refreshed["is_current"] is True
    assert _current_via_api(client, document_id)["version_id"] == refreshed["version_id"]
