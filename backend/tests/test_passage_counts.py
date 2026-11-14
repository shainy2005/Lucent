"""Phase 2: passage counts are derived from stored passages at read time, without writes."""
from __future__ import annotations

from tests.pdf_fixtures import make_text_pdf


def _legacy_document(service, name, passages):
    """Reproduce an older row: passages exist, but the stored chunk_count was left at 0."""
    document_id = service.db.add_document(
        name=name,
        file_name=f"{name}.pdf",
        file_hash=f"legacy-{name}",
        size_bytes=100,
        page_count=max(1, len(passages)),
        file_path="unused-in-test.pdf",
        status="processed",
    )
    with service.db._lock:
        for index, text in enumerate(passages):
            service.db.connection.execute(
                "INSERT INTO segments (id, document_id, page_number, text, embedding, score) VALUES (?, ?, ?, ?, NULL, 0)",
                (f"{document_id}-p{index + 1}-c{index}", document_id, index + 1, text),
            )
        service.db.connection.commit()
    return document_id


def _stored_columns(service, document_id):
    row = service.db.connection.execute(
        "SELECT chunk_count, extractable_chars FROM documents WHERE id = ?",
        (document_id,),
    ).fetchone()
    return row["chunk_count"], row["extractable_chars"]


def test_legacy_row_with_stale_stored_count_reports_its_real_passages(service):
    document_id = _legacy_document(service, "sample_upload", ["A single stored passage of extractable text."])
    assert _stored_columns(service, document_id) == (0, 0)

    listed = next(item for item in service.list_documents() if item["id"] == document_id)
    fetched = service.get_document(document_id)

    assert listed["chunk_count"] == 1
    assert fetched["chunk_count"] == 1


def test_reading_counts_never_writes_the_stored_columns(service):
    document_id = _legacy_document(service, "validation_sample", ["One passage.", "Another passage."])
    before = _stored_columns(service, document_id)
    changes_before = service.db.connection.total_changes

    for _ in range(3):
        service.list_documents()
        service.get_document(document_id)

    assert service.db.connection.total_changes == changes_before
    assert _stored_columns(service, document_id) == before == (0, 0)


def test_api_returns_the_live_count_with_the_same_response_shape(client, service):
    document_id = _legacy_document(service, "api_legacy", ["Passage one.", "Passage two.", "Passage three."])

    listed = client.get("/api/documents")
    fetched = client.get(f"/api/documents/{document_id}")

    assert listed.status_code == 200 and fetched.status_code == 200
    listed_item = next(item for item in listed.json() if item["id"] == document_id)
    assert listed_item["chunk_count"] == 3
    assert fetched.json()["chunk_count"] == 3
    assert set(fetched.json()) == set(listed_item)
    assert "indexed_segment_count" not in fetched.json()


def test_document_without_passages_reports_zero_not_the_stored_value(service):
    document_id = service.db.add_document(
        name="No passages",
        file_name="no-passages.pdf",
        file_hash="no-passages",
        size_bytes=1,
        page_count=1,
        file_path="unused-in-test.pdf",
        chunk_count=7,
        status="processed",
    )

    assert service.get_document(document_id)["chunk_count"] == 0
    assert _stored_columns(service, document_id)[0] == 7


def test_counts_are_kept_separate_per_document(service):
    one = _legacy_document(service, "one_passage", ["Only passage."])
    three = _legacy_document(service, "three_passages", ["First.", "Second.", "Third."])

    counts = {item["id"]: item["chunk_count"] for item in service.list_documents()}

    assert counts[one] == 1
    assert counts[three] == 3


def test_normal_upload_reports_the_number_of_passages_created(service):
    created = service.create_document(
        "upload.pdf",
        make_text_pdf(
            "First page with enough extractable text to become a stored passage.",
            "Second page with enough extractable text to become another passage.",
        ),
        "Upload",
    )
    actual = len(service.db.fetch_segments_for_document(created["id"]))

    assert actual == 2
    assert created["chunk_count"] == actual
    assert service.get_document(created["id"])["chunk_count"] == actual
    assert _stored_columns(service, created["id"])[0] == actual


def test_deleted_documents_keep_existing_filters(service):
    kept = _legacy_document(service, "kept", ["Kept passage."])
    removed = _legacy_document(service, "removed", ["Removed passage."])
    service.db.delete_document(removed)

    listed = {item["id"]: item["chunk_count"] for item in service.list_documents()}
    assert listed == {kept: 1}
    assert service.db.get_document(removed) is None
    deleted_row = service.db.get_document(removed, include_deleted=True)
    assert deleted_row is not None
    assert deleted_row["is_deleted"] == 1
    assert deleted_row["indexed_segment_count"] == 0


def test_stored_count_is_only_a_fallback_when_the_live_field_is_missing(service):
    class LegacyRow(dict):
        def keys(self):
            return list(super().keys())

    without_live = LegacyRow(chunk_count=5)
    with_live_zero = LegacyRow(chunk_count=5, indexed_segment_count=0)

    assert service._passage_count(without_live, without_live.keys()) == 5
    assert service._passage_count(with_live_zero, with_live_zero.keys()) == 0
