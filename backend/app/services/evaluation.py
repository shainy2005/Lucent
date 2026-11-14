from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Dict, List

from app.db.database import DocumentDatabase
from app.providers.ollama_client import OllamaClient
from app.services.document_service import DocumentService


EVALUATION_EXAMPLES = [
    {
        "id": "evidence-review",
        "question": "What does the document say about evidence review?",
        "expected_document_name": "Lucent Evaluation Guide",
        "expected_page": 1,
        "expected_terms": ["evidence", "review", "citation"],
        "body": (
            "Lucent Evaluation Guide. Researchers should complete an evidence review before accepting any answer. "
            "Every citation must point to a retrieved passage. If the retrieved pages do not support a claim, "
            "the assistant must say the evidence is insufficient rather than invent a finding."
        ),
    },
    {
        "id": "privacy",
        "question": "Where is document processing supposed to run?",
        "expected_document_name": "Lucent Evaluation Guide",
        "expected_page": 2,
        "expected_terms": ["local", "device", "ollama"],
        "body": (
            "Privacy notes. Document processing is configured to run on this local device. "
            "Embeddings and answers should come from local Ollama models. Uploaded PDFs must not be sent to paid APIs."
        ),
    },
]


def run_evaluation(tmp_dir: Path | None = None) -> Dict[str, Any]:
    started = time.perf_counter()
    notes: List[str] = []
    unavailable: List[str] = []
    runs: List[Dict[str, Any]] = []
    errors = 0
    hits = 0
    citation_valid = 0
    citation_total = 0
    precision_hits = 0
    precision_total = 0

    workdir = Path(tmp_dir) if tmp_dir else Path(__file__).resolve().parents[2] / "tests" / ".eval-tmp"
    workdir.mkdir(parents=True, exist_ok=True)
    db_path = workdir / "eval.db"
    upload_dir = workdir / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    if db_path.exists():
        db_path.unlink()

    service = DocumentService(
        db=DocumentDatabase(str(db_path)),
        upload_dir=upload_dir,
        client=OllamaClient(),
    )

    page_bodies = [item["body"] for item in EVALUATION_EXAMPLES]
    # Store segments directly so evaluation does not depend on PDF operator parsing.
    from app.security.validation import sha256_bytes

    fake_bytes = b"%PDF-1.4 evaluation fixture"
    document_id = service.db.add_document(
        name="Lucent Evaluation Guide",
        file_name="evaluation-guide.pdf",
        file_hash=sha256_bytes(fake_bytes + str(time.time()).encode()),
        size_bytes=len(fake_bytes),
        page_count=len(page_bodies),
        file_path=str(upload_dir / "evaluation-guide.pdf"),
        warning=None,
        chunk_count=len(page_bodies),
        extractable_chars=sum(len(body) for body in page_bodies),
        status="processed",
    )
    (upload_dir / "evaluation-guide.pdf").write_bytes(fake_bytes)
    segments = []
    for index, body in enumerate(page_bodies, start=1):
        segments.append({"id": f"{document_id}-p{index}-c0", "page_number": index, "text": body, "embedding": None})
    service.db.save_segments(document_id, segments)

    k = 3
    for example in EVALUATION_EXAMPLES:
        try:
            retrieved = service.retrieve(example["question"], document_ids=[document_id], top_k=k, mode="keyword", min_score=0.0)
            expected_page = example["expected_page"]
            page_hit = any(item["page_number"] == expected_page for item in retrieved)
            term_hit = any(
                any(term.lower() in item["text"].lower() for term in example["expected_terms"])
                for item in retrieved
            )
            if page_hit and term_hit:
                hits += 1
            relevant_retrieved = [
                item
                for item in retrieved
                if item["page_number"] == expected_page
                or any(term.lower() in item["text"].lower() for term in example["expected_terms"])
            ]
            precision_hits += len(relevant_retrieved)
            precision_total += max(len(retrieved), 1)

            answer = service.answer_question(example["question"], document_ids=[document_id], top_k=k)
            for citation in answer.get("citations", []):
                citation_total += 1
                matches_retrieval = any(
                    citation.get("segment_id") == item.get("segment_id")
                    or citation.get("text") == item.get("text")
                    for item in retrieved
                )
                if matches_retrieval:
                    citation_valid += 1
            runs.append(
                {
                    "id": example["id"],
                    "question": example["question"],
                    "retrieved": [
                        {"page_number": item["page_number"], "score": item["score"], "segment_id": item["segment_id"]}
                        for item in retrieved
                    ],
                    "page_hit": page_hit,
                    "term_hit": term_hit,
                    "citation_count": len(answer.get("citations", [])),
                    "model_used": answer.get("model_used"),
                }
            )
        except Exception as exc:
            errors += 1
            runs.append({"id": example["id"], "error": "Evaluation example failed.", "detail": str(exc)[:180]})

    examples = len(EVALUATION_EXAMPLES)
    recall_at_k = hits / examples if examples else None
    precision_at_k = precision_hits / precision_total if precision_total else None
    citation_validity = citation_valid / citation_total if citation_total else None
    latency_ms = (time.perf_counter() - started) * 1000
    error_rate = errors / examples if examples else 0.0

    notes.append("Metrics are computed from the bundled local evaluation examples, not from your library.")
    notes.append("No LLM-as-judge score is reported because that would be subjective and unverifiable.")
    if not service.client.status().get("generation_available"):
        notes.append("Generation model was unavailable; answers used extractive fallback where needed.")
        unavailable.append("model_quality_judge")
    unavailable.append("human_relevance_labels_beyond_fixture")

    return {
        "dataset": "bundled-local-examples",
        "examples": examples,
        "recall_at_k": recall_at_k,
        "precision_at_k": precision_at_k,
        "citation_validity_rate": citation_validity,
        "latency_ms": round(latency_ms, 2),
        "error_rate": error_rate,
        "thresholds": {"k": k, "recall_at_k_target": 1.0, "citation_validity_target": 1.0},
        "notes": notes,
        "unavailable_metrics": unavailable,
        "runs": runs,
    }


if __name__ == "__main__":
    import json

    print(json.dumps(run_evaluation(), indent=2))
