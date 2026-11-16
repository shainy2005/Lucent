import json

from app.security.validation import validate_pdf_upload
from tests.pdf_fixtures import make_text_pdf


def _add_answer_evidence(service, text, page_number):
    document_id = service.db.add_document(
        name="26A - W05 - MCQ - Final",
        file_name="26A - W05 - MCQ - Final.pdf",
        file_hash=f"answer-evidence-{page_number}",
        size_bytes=len(text),
        page_count=page_number,
        file_path="unused-in-test.pdf",
        status="processed",
    )
    service.db.save_segments(
        document_id,
        [{"id": f"answer-evidence-{page_number}", "page_number": page_number, "text": text}],
    )
    return document_id


def _mock_generation(service, monkeypatch, response):
    prompts = {}

    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {
            "reachable": True,
            "generation_available": True,
            "embedding_available": False,
            "generation_model": service.client.model,
        },
    )

    def generate(system_prompt, user_prompt):
        prompts["system"] = system_prompt
        prompts["user"] = user_prompt
        return response

    monkeypatch.setattr(service.client, "generate", generate)
    return prompts


def _add_summary_document(service, page_count, texts):
    document_id = service.db.add_document(
        name="Summary Evidence",
        file_name="summary-evidence.pdf",
        file_hash=f"summary-evidence-{page_count}-{len(texts)}",
        size_bytes=sum(len(text) for _, text in texts),
        page_count=page_count,
        file_path="unused-in-test.pdf",
        status="processed",
    )
    service.db.save_segments(
        document_id,
        [
            {"id": f"summary-segment-{index}", "page_number": page, "text": text}
            for index, (page, text) in enumerate(texts)
        ],
    )
    return document_id


def _mock_summary_generation(service, monkeypatch, response):
    prompts = []
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {
            "reachable": True,
            "generation_available": True,
            "embedding_available": False,
            "generation_model": service.client.model,
        },
    )

    def generate_summary(system_prompt, user_prompt):
        prompts.append({"system": system_prompt, "user": user_prompt})
        return response

    monkeypatch.setattr(service.client, "generate_summary", generate_summary)
    monkeypatch.setattr(service.client, "generate_notes", generate_summary)
    return prompts


def test_extract_segments_returns_chunks(service):
    sample = "This is a sample paragraph. It contains several important details. Another sentence follows."
    chunks = service._split_text(sample)
    assert len(chunks) >= 1
    assert any("important" in chunk.lower() for chunk in chunks)


def test_summary_is_structured_grounded_and_removes_generic_intro(service, monkeypatch):
    evidence = "Rainfall feeds the watershed, which raises river levels downstream."
    document_id = _add_summary_document(service, 1, [(1, evidence)])
    response = json.dumps(
        {
            "overview": "The provided text is a summary of a document excerpt. "
            "Rainfall raises downstream river levels through the watershed [p.1].",
            "key_points": ["The watershed connects rainfall to downstream river levels [p.1]."],
        }
    )
    prompts = _mock_summary_generation(service, monkeypatch, response)

    result = service.summarize_document(document_id)

    assert "provided text is a summary" not in result["overview"].lower()
    # Inline page markers move out of the reading text into the Sources section.
    assert result["overview"] == "Rainfall raises downstream river levels through the watershed."
    assert result["key_points"] == ["The watershed connects rainfall to downstream river levels."]
    assert result["sections"] == [
        {"heading": "Key points", "points": ["The watershed connects rainfall to downstream river levels."], "pages": []}
    ]
    assert "SOURCE PASSAGES:" in prompts[0]["user"]
    assert evidence in prompts[0]["user"]
    assert "Use only the supplied evidence passages" in prompts[0]["system"]
    assert "invent" in prompts[0]["system"].lower()
    assert result["citations"][0]["page_number"] == 1
    assert result["is_partial"] is False


def test_long_document_summarizes_all_sections_and_discloses_missing_pages(service, monkeypatch):
    texts = [
        (1 if index < 4 else 3, f"EVIDENCE_SENTINEL_{index} " + ("supported source detail. " * 45))
        for index in range(7)
    ]
    document_id = _add_summary_document(service, 3, texts)
    prompts = _mock_summary_generation(
        service,
        monkeypatch,
        json.dumps(
            {
                "overview": "The document relates its evidence across sections [p.1] [p.3].",
                "key_points": ["The section evidence is connected [p.1] [p.3]."],
            }
        ),
    )

    result = service.summarize_document(document_id)

    map_prompts = [item["user"] for item in prompts if "SOURCE PASSAGES:" in item["user"]]
    assert len(map_prompts) > 1
    for index in range(7):
        assert any(f"EVIDENCE_SENTINEL_{index}" in prompt for prompt in map_prompts)
    assert result["is_partial"] is True
    assert "2 of 3 PDF pages" in result["coverage_note"]
    assert "page 2" in result["coverage_note"]


def test_long_document_with_indexed_text_on_every_page_is_not_marked_partial(service, monkeypatch):
    texts = [
        (index % 3 + 1, f"COMPLETE_PAGE_EVIDENCE_{index} " + ("document facts and relations. " * 40))
        for index in range(9)
    ]
    document_id = _add_summary_document(service, 3, texts)
    _mock_summary_generation(
        service,
        monkeypatch,
        json.dumps({"overview": "The sections connect the documented concepts [p.1] [p.3].", "key_points": []}),
    )

    result = service.summarize_document(document_id)

    assert result["is_partial"] is False
    assert "all 3 PDF pages" in result["coverage_note"]
    cached = service.summarize_document(document_id)
    assert cached["cached"] is True
    assert cached["coverage_note"] == result["coverage_note"]


def test_legacy_v1_summary_is_kept_and_refresh_adds_a_new_version(service, monkeypatch):
    document_id = _add_summary_document(service, 1, [(1, "The evidence identifies a reliable water source.")])
    service.db.save_summary(
        document_id,
        {
            "overview": "The provided text is a summary of a document excerpt.",
            "key_points": [],
            "findings": "The provided text is a summary of a document excerpt.",
            "citations": [],
            "is_partial": True,
            "model_used": "legacy",
        },
    )
    service.db.connection.execute(
        "UPDATE document_summaries SET summary_version = 1 WHERE document_id = ?",
        (document_id,),
    )
    service.db.connection.commit()
    legacy_before = tuple(service.db.get_summary(document_id))
    prompts = _mock_summary_generation(
        service,
        monkeypatch,
        json.dumps({"overview": "The source identifies a reliable water source [p.1].", "key_points": []}),
    )

    # Opening the document shows the v1 summary as-is; it is never regenerated automatically.
    shown = service.summarize_document(document_id)
    assert shown["legacy"] is True
    assert shown["summary_version"] == 1
    assert shown["overview"] == "The provided text is a summary of a document excerpt."
    assert prompts == []

    # An explicit refresh generates fresh content and stores it as a new version.
    refreshed = service.summarize_document(document_id, refresh=True)
    assert refreshed["cached"] is False
    assert refreshed["legacy"] is False
    assert "provided text is a summary" not in refreshed["overview"].lower()
    assert len(service.db.list_summary_versions(document_id)) == 1
    assert service.get_saved_summary(document_id)["source"] == "saved"

    # The legacy row itself is untouched.
    assert tuple(service.db.get_summary(document_id)) == legacy_before
    assert service.db.get_summary(document_id)["summary_version"] == 1


def test_validate_pdf_lifecycle(service):
    payload = make_text_pdf(
        "Lucent stores private research locally. Evidence review is required before trusting an answer."
    )
    created = service.create_document("demo.pdf", payload, "Demo")
    assert created["name"] == "Demo"
    assert created["status"] in {"processed", "warning"}
    assert created["chunk_count"] >= 1
    assert any(document["id"] == created["id"] for document in service.list_documents())

    service.delete_document(created["id"])
    assert all(document["id"] != created["id"] for document in service.list_documents())


def test_empty_and_non_pdf_are_rejected(service):
    try:
        service.create_document("empty.pdf", b"")
        assert False, "empty file should fail"
    except ValueError as exc:
        assert "empty" in str(exc).lower()

    try:
        service.create_document("notes.txt", b"just text")
        assert False, "non-pdf should fail"
    except ValueError as exc:
        assert "pdf" in str(exc).lower()


def test_image_only_pdf_is_rejected(service):
    from pypdf import PdfWriter
    import io

    writer = PdfWriter()
    writer.add_blank_page(width=200, height=200)
    payload = io.BytesIO()
    writer.write(payload)
    try:
        service.create_document("blank.pdf", payload.getvalue())
        assert False, "blank pdf should fail"
    except ValueError as exc:
        assert "extractable text" in str(exc).lower()


def test_duplicate_upload_is_rejected(service):
    payload = make_text_pdf("Unique body for duplicate detection in Lucent tests.")
    service.create_document("dup.pdf", payload, "First")
    try:
        service.create_document("dup.pdf", payload, "Second")
        assert False, "duplicate should fail"
    except ValueError as exc:
        assert "already been uploaded" in str(exc).lower()


def test_validate_pdf_upload_limits():
    payload = make_text_pdf("A modest PDF used only for validation.")
    result = validate_pdf_upload("paper.pdf", payload)
    assert result["page_count"] == 1
    assert result["hash"]


def test_java_finally_output_does_not_get_followed_by_contradictory_uncertainty(service, monkeypatch):
    evidence = (
        "Question 6: The Java program evaluates 5 / 0, catches ArithmeticException and prints "
        "'Error '. The finally block then prints 'Complete'. Correct output: Error Complete."
    )
    document_id = _add_answer_evidence(service, evidence, page_number=7)
    _mock_generation(
        service,
        monkeypatch,
        "The output is `Error Complete`. However, the evidence is insufficient to confirm the final output.",
    )

    result = service.answer_question("Question 6: What is the Java program output?", [document_id])

    assert result["answer"] == "The output is `Error Complete`."
    assert result["confidence"] == "high"
    assert result["citations"][0]["page_number"] == 7


def test_unverified_program_output_keeps_the_uncertainty_statement(service, monkeypatch):
    evidence = (
        "Question 6: A Java program divides by zero, catches ArithmeticException, and executes a finally block. "
        "The passage does not state the final printed output."
    )
    document_id = _add_answer_evidence(service, evidence, page_number=7)
    generated = (
        "The output is `Error Complete`. The evidence is insufficient to confirm the final output."
    )
    _mock_generation(service, monkeypatch, generated)

    result = service.answer_question("Question 6: What is the Java program output?", [document_id])

    assert result["answer"] == generated
    assert result["confidence"] == "medium"


def test_answer_prompt_requires_structured_code_output_and_source_grounding(service, monkeypatch):
    evidence = (
        "A short code example prints a value after running each statement in sequence. "
        "The printed result is 9."
    )
    document_id = _add_answer_evidence(service, evidence, page_number=2)
    prompts = _mock_generation(
        service,
        monkeypatch,
        "Direct answer: The output is 9.\nExplanation: The passage states the printed result is 9.\nExecution steps:\n1. Run the statements.\nOutput:\n```text\n9\n```",
    )

    service.answer_question("What is the Java code output?", [document_id])

    assert "Direct answer:, Explanation:, Execution steps:, Output:" in prompts["user"]
    assert "Do not invent sources, page numbers, quotations, or facts" in prompts["user"]


def test_java_hidden_result_field_answer_uses_subclass_field_and_prompt_explains_hiding(service, monkeypatch):
    evidence = (
        "Question 5: Parent declares int result = 3. Child extends Parent and declares int result = 9. "
        "The square and cube print statements are declared in Child and read result there. "
        "The Child field hides the Parent field. Correct output: Square: 9 Cube: 9."
    )
    document_id = _add_answer_evidence(service, evidence, page_number=5)
    prompts = _mock_generation(
        service,
        monkeypatch,
        "The output is **Square: 9 Cube: 9**. The Child field hides the Parent field, and the print statements declared in Child read Child.result.",
    )

    result = service.answer_question("Question 5: Explain the Java result field and output.", [document_id])

    assert result["answer"].startswith("The output is **Square: 9 Cube: 9**.")
    assert "field hiding" in prompts["system"].lower()
    assert "field access is resolved by the class in which the code is declared" in prompts["system"]
    assert "print statements are declared in Child and read result" in prompts["user"]
    assert result["confidence"] == "high"
    assert result["citations"][0]["page_number"] == 5


def _mock_study_generation(service, monkeypatch, response):
    """Patch the study model call. ``response`` may be a string or a list of
    strings returned on successive calls."""
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {"generation_available": True, "generation_model": service.client.model},
    )
    prompts = {"calls": 0}
    responses = list(response) if isinstance(response, list) else None

    def generate_json(system_prompt, user_prompt):
        prompts["system"] = system_prompt
        prompts["user"] = user_prompt
        prompts["calls"] += 1
        if responses is not None:
            return responses[min(prompts["calls"] - 1, len(responses) - 1)]
        return response

    monkeypatch.setattr(service.client, "generate_json", generate_json)
    return prompts


def _mcq(question, options, correct, source=1, explanation="The subclass field hides the parent field."):
    return {"question": question, "options": options, "correct_answer": correct, "explanation": explanation, "source": source}


def test_study_mcq_generation_validates_four_options_and_selected_document_source(service, monkeypatch):
    evidence = "Java fields declared in a subclass hide fields of the same name in a parent class."
    _add_answer_evidence(service, evidence, page_number=5)
    document = service.db.list_documents()[0]
    response = json.dumps({"supported": True, "items": [
        _mcq("What happens to a parent class field when a subclass declares a field with the same name?",
             ["It is hidden by the subclass field", "It is deleted", "It is copied", "It becomes static"],
             "It is hidden by the subclass field"),
    ]})
    prompts = _mock_study_generation(service, monkeypatch, response)

    result = service.generate_study_content(document["id"], "mcq")

    assert result["supported"] is True
    assert result["document_id"] == document["id"]
    assert result["document_name"] == "26A - W05 - MCQ - Final"
    item = result["items"][0]
    # The page comes from the passage Lucent supplied, never from the model.
    assert item["page_number"] == 5
    assert item["segment_id"] == "answer-evidence-5"
    assert evidence[:40] in item["source_excerpt"]
    assert len(item["options"]) == 4
    assert {option["id"] for option in item["options"]} == {"a", "b", "c", "d"}
    correct = next(option for option in item["options"] if option["id"] == item["correct_option_id"])
    assert correct["text"] == "It is hidden by the subclass field"
    assert "[S1 | page 5]" in prompts["user"]
    assert "Document: 26A - W05 - MCQ - Final" in prompts["user"]


def test_quiz_item_without_page_number_is_accepted_using_its_cited_passage(service, monkeypatch):
    """The real failure: llama3.2 omitted page_number and returned a numeric answer id."""
    evidence = "The SDN controller can add, update and delete flow rules in the flow table of a switch."
    document_id = _add_answer_evidence(service, evidence, page_number=7)
    response = json.dumps({"supported": True, "items": [{
        "question": "What can the SDN controller do to flow rules in a switch flow table?",
        "options": [{"id": 1, "text": "Only read them"}, {"id": 2, "text": "Add, update and delete them"},
                    {"id": 3, "text": "Encrypt them"}, {"id": 4, "text": "Compress them"}],
        "correct_option_id": 2,
        "explanation": "The controller can add, update and delete flow rules in the flow table.",
    }]})
    _mock_study_generation(service, monkeypatch, response)

    result = service.generate_study_content(document_id, "quiz")

    assert result["supported"] is True
    item = result["items"][0]
    assert item["page_number"] == 7
    correct = next(option for option in item["options"] if option["id"] == item["correct_option_id"])
    assert correct["text"] == "Add, update and delete them"


def test_quiz_excludes_invalid_items_but_keeps_valid_ones(service, monkeypatch):
    evidence = (
        "Network Function Virtualization replaces physical network devices such as firewalls and routers with "
        "software running on standard servers, switches and storage."
    )
    document_id = _add_answer_evidence(service, evidence, page_number=2)
    good = _mcq("What does Network Function Virtualization replace physical network devices with?",
                ["Software running on standard servers", "Optical cables", "Paper records", "Satellite links"],
                "Software running on standard servers", explanation="NFV replaces devices with software on standard servers.")
    wrong_count = _mcq("Which devices can NFV replace?", ["Firewalls", "Monitors"], "Firewalls")
    fabricated = _mcq("Which physical devices does NFV replace with software?",
                      ["Firewalls and routers", "Keyboards", "Printers", "Speakers"], "Firewalls and routers", source=99)
    fabricated["page_number"] = 99
    bad_answer = _mcq("What runs network functions in NFV?", ["Servers", "Cables", "Paper", "Radios"], "Satellites")
    ungrounded = _mcq("Who invented the transistor?", ["Bardeen", "Edison", "Tesla", "Ohm"], "Bardeen",
                      explanation="Bardeen co-invented the transistor at Bell Labs.")
    reordered = _mcq("What does NFV separate?",
                     ["Hardware from network software", "Network software from hardware", "Routers", "Firewalls"],
                     "Hardware from network software")
    response = json.dumps({"supported": True, "items": [good, wrong_count, fabricated, bad_answer, ungrounded, reordered]})
    _mock_study_generation(service, monkeypatch, response)

    result = service.generate_study_content(document_id, "quiz")

    questions = [item["question"] for item in result["items"]]
    assert questions[0] == good["question"]
    # Source 99 / page 99 is never trusted: an item is kept only when its text is
    # verifiably contained in a supplied passage, and its page is then page 2.
    assert all(item["page_number"] == 2 for item in result["items"])
    assert "Who invented the transistor?" not in questions
    assert "Which devices can NFV replace?" not in questions
    assert "What runs network functions in NFV?" not in questions
    assert "What does NFV separate?" not in questions
    assert result["excluded"] >= 4
    assert "excluded" in result["message"]


def test_study_generation_retries_once_then_reports_unverifiable_output(service, monkeypatch):
    evidence = "A grounded passage with an indexed explanation of one concept."
    document_id = _add_answer_evidence(service, evidence, page_number=2)
    ungrounded = json.dumps({"supported": True, "items": [
        _mcq("What is the capital of France?", ["Paris", "Rome", "Oslo", "Bern"], "Paris", explanation="Paris is the capital."),
    ]})
    prompts = _mock_study_generation(service, monkeypatch, ungrounded)

    try:
        service.generate_study_content(document_id, "quiz")
        assert False, "ungrounded questions must never be shown"
    except ValueError as exc:
        assert "clearly supported by this document" in str(exc)
    # Bounded: never more than the maximum number of attempts.
    assert prompts["calls"] == 2


def test_study_generation_recovers_from_malformed_first_reply(service, monkeypatch):
    evidence = "Flashcards help learners recall the definition of photosynthesis, which converts light into chemical energy."
    document_id = _add_answer_evidence(service, evidence, page_number=4)
    valid = json.dumps({"supported": True, "items": [
        {"question": "What does photosynthesis convert light into?", "answer": "Photosynthesis converts light into chemical energy.", "source": 1},
        {"question": "What does photosynthesis convert light into?", "answer": "Chemical energy.", "source": 1},
    ]})
    prompts = _mock_study_generation(service, monkeypatch, ["not json at all", valid])

    result = service.generate_study_content(document_id, "flashcards")

    assert prompts["calls"] == 2
    assert result["supported"] is True
    # Duplicate cards are removed.
    assert len(result["items"]) == 1
    assert result["items"][0]["page_number"] == 4


def test_study_generation_only_uses_the_selected_document(service, monkeypatch):
    selected = _add_answer_evidence(service, "Selected document passage about mitochondria producing ATP energy.", page_number=1)
    other = service.db.add_document(
        name="Other", file_name="other.pdf", file_hash="other-doc", size_bytes=1, page_count=1,
        file_path="unused-in-test.pdf", status="processed",
    )
    service.db.save_segments(other, [{"id": "other-1", "page_number": 1, "text": "SECRET_OTHER_DOCUMENT text about volcanoes and lava flows."}])
    prompts = _mock_study_generation(service, monkeypatch, json.dumps({"supported": False, "message": "x", "items": []}))

    service.generate_study_content(selected, "flashcards")

    assert "SECRET_OTHER_DOCUMENT" not in prompts["user"]
    assert "mitochondria" in prompts["user"]


def test_study_generation_reports_empty_and_unsupported_evidence(service, monkeypatch):
    empty_document_id = service.db.add_document(
        name="Empty index",
        file_name="empty-index.pdf",
        file_hash="empty-study-index",
        size_bytes=1,
        page_count=1,
        file_path="unused-in-test.pdf",
        status="processed",
    )
    empty_result = service.generate_study_content(empty_document_id, "smart-notes")
    assert empty_result["supported"] is False
    assert empty_result["items"] == []

    evidence = "The selected source contains a short passage without sufficient study facts."
    unsupported_document_id = _add_answer_evidence(service, evidence, page_number=3)
    response = '{"supported":false,"message":"The passage does not support a quiz.","items":[]}'
    _mock_study_generation(service, monkeypatch, response)

    unsupported = service.generate_study_content(unsupported_document_id, "flashcards")

    assert unsupported["supported"] is False
    assert unsupported["items"] == []
    assert "does not support" in unsupported["message"]


def _mock_overview_generation(service, monkeypatch, response):
    prompts = {}
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {
            "generation_available": True,
            "embedding_available": False,
            "generation_model": service.client.model,
        },
    )

    def generate(system_prompt, user_prompt):
        prompts["system"] = system_prompt
        prompts["user"] = user_prompt
        return response

    monkeypatch.setattr(service.client, "generate", generate)
    return prompts


def test_document_overview_returns_grounded_sections_and_page_citations(service, monkeypatch):
    document_id = _add_answer_evidence(
        service,
        "A class can declare fields and methods. A subclass field hides a parent field with the same name.",
        page_number=5,
    )
    document = service.db.get_document(document_id)
    response = (
        '{"supported":true,"message":"","brief_summary":"The passage explains Java class fields and inheritance.",'
        '"key_topics":[{"text":"Field hiding in subclasses","page_number":5}],'
        '"important_concepts":[{"term":"Field hiding","explanation":"A subclass field with the same name hides the parent field.","page_number":5}],'
        '"revision_takeaways":[{"text":"Check where a field is declared before interpreting its value.","page_number":5}]}'
    )
    prompts = _mock_overview_generation(service, monkeypatch, response)

    overview = service.generate_document_overview(document_id)

    assert overview["supported"] is True
    assert overview["document_name"] == document["name"]
    assert overview["brief_summary"].startswith("The passage explains")
    assert overview["key_topics"][0]["page_number"] == 5
    assert overview["important_concepts"][0]["term"] == "Field hiding"
    assert overview["revision_takeaways"][0]["page_number"] == 5
    assert overview["citations"][0]["document_id"] == document_id
    assert overview["citations"][0]["page_number"] == 5
    assert overview["citations"][0]["segment_id"] == f"answer-evidence-5"
    assert service.db.get_summary(document_id) is None
    assert "[Page 5 | Passage 1]" in prompts["user"]
    assert "Do not invent topics, facts, quotations, or page references" in prompts["user"]


def test_document_overview_handles_empty_and_unsupported_retrieval(service, monkeypatch):
    empty_document_id = service.db.add_document(
        name="No indexed text",
        file_name="no-index.pdf",
        file_hash="overview-empty-index",
        size_bytes=1,
        page_count=1,
        file_path="unused-in-test.pdf",
        status="processed",
    )
    empty = service.generate_document_overview(empty_document_id)
    assert empty["supported"] is False
    assert empty["citations"] == []

    unsupported_document_id = _add_answer_evidence(
        service,
        "The indexed page contains only an incomplete fragment without coherent subject matter.",
        page_number=2,
    )
    _mock_overview_generation(
        service,
        monkeypatch,
        '{"supported":false,"message":"Retrieved passages do not support a reliable overview.","brief_summary":"","key_topics":[],"important_concepts":[],"revision_takeaways":[]}',
    )
    unsupported = service.generate_document_overview(unsupported_document_id)
    assert unsupported["supported"] is False
    assert unsupported["key_topics"] == []
    assert unsupported["citations"] == []
    assert "do not support" in unsupported["message"]


def test_document_overview_rejects_malformed_json_and_fabricated_page(service, monkeypatch):
    document_id = _add_answer_evidence(
        service,
        "This passage describes a useful topic that supports an overview item.",
        page_number=3,
    )
    _mock_overview_generation(service, monkeypatch, "This is not JSON.")
    try:
        service.generate_document_overview(document_id)
        assert False, "invalid model JSON should fail explicitly"
    except ValueError as exc:
        assert "invalid overview" in str(exc).lower()

    fabricated_page = (
        '{"supported":true,"brief_summary":"Summary.",'
        '"key_topics":[{"text":"Topic","page_number":99}],'
        '"important_concepts":[],"revision_takeaways":[]}'
    )
    _mock_overview_generation(service, monkeypatch, fabricated_page)
    try:
        service.generate_document_overview(document_id)
        assert False, "page attribution must be limited to retrieved source pages"
    except ValueError as exc:
        assert "page not present" in str(exc).lower()


def _add_comparison_document(service, name, page, text):
    document_id = service.db.add_document(
        name=name,
        file_name=f"{name}.pdf",
        file_hash=f"compare-{name}-{page}",
        size_bytes=len(text),
        page_count=page,
        file_path="unused-in-test.pdf",
        status="processed",
    )
    service.db.save_segments(
        document_id,
        [{"id": f"compare-{name}-{page}", "page_number": page, "text": text}],
    )
    return service.db.get_document(document_id)


def _comparison_passage(document, page, text, segment_id, score=0.91):
    return {
        "document_id": document["id"],
        "document_name": document["name"],
        "page_number": page,
        "text": text,
        "score": score,
        "citation": f"{document['name']} p.{page}",
        "segment_id": segment_id,
        "available": True,
    }


def _valid_comparison_payload(document_a_id, document_b_id):
    return {
        "supported": True,
        "message": "",
        "shared_topics": [{
            "text": "Both documents explain local data protection.",
            "sources": [
                {"document_id": document_a_id, "page_number": 2},
                {"document_id": document_b_id, "page_number": 6},
            ],
        }],
        "key_differences": [{
            "text": "Document A focuses on encryption, while Document B describes access controls.",
            "sources": [
                {"document_id": document_a_id, "page_number": 2},
                {"document_id": document_b_id, "page_number": 6},
            ],
        }],
        "unique_to_a": [{
            "text": "Document A describes key rotation.",
            "sources": [{"document_id": document_a_id, "page_number": 2}],
        }],
        "unique_to_b": [{
            "text": "Document B describes audit logs.",
            "sources": [{"document_id": document_b_id, "page_number": 6}],
        }],
        "overall_takeaway": {
            "text": "The documents address related safeguards through different approaches.",
            "sources": [
                {"document_id": document_a_id, "page_number": 2},
                {"document_id": document_b_id, "page_number": 6},
            ],
        },
    }


def _mock_comparison(service, monkeypatch, response, passages_a, passages_b):
    prompts = []
    calls = []
    monkeypatch.setattr(
        service.client,
        "status",
        lambda: {"generation_available": True, "generation_model": service.client.model},
    )

    def retrieve(query, document_ids, top_k, mode):
        calls.append((list(document_ids), top_k, mode))
        return passages_a if document_ids[0] == passages_a[0]["document_id"] else passages_b

    def generate(system_prompt, user_prompt):
        prompts.append((system_prompt, user_prompt))
        if isinstance(response, list):
            return response.pop(0)
        return response

    monkeypatch.setattr(service, "retrieve", retrieve)
    monkeypatch.setattr(service.client, "generate", generate)
    return prompts, calls


def test_compare_documents_returns_isolated_grounded_claims_and_attributions(service, monkeypatch):
    document_a = _add_comparison_document(service, "Security Guide A", 2, "Encryption and key rotation protect stored records.")
    document_b = _add_comparison_document(service, "Security Guide B", 6, "Access controls and audit logs protect stored records.")
    passage_a = _comparison_passage(document_a, 2, "Encryption and key rotation protect stored records.", "a-p2")
    passage_b = _comparison_passage(document_b, 6, "Access controls and audit logs protect stored records.", "b-p6")
    prompts, calls = _mock_comparison(
        service,
        monkeypatch,
        json.dumps(_valid_comparison_payload(document_a["id"], document_b["id"])),
        [passage_a],
        [passage_b],
    )

    result = service.compare_documents(document_a["id"], document_b["id"])

    assert result["supported"] is True
    assert result["document_a"] == {"id": document_a["id"], "name": document_a["name"]}
    assert result["document_b"] == {"id": document_b["id"], "name": document_b["name"]}
    assert calls == [([document_a["id"]], 12, "hybrid"), ([document_b["id"]], 12, "hybrid")]
    assert f"ID {document_a['id']} | Page 2" in prompts[0][1]
    assert f"ID {document_b['id']} | Page 6" in prompts[0][1]
    assert result["shared_topics"][0]["citations"][0]["document_id"] == document_a["id"]
    assert result["shared_topics"][0]["citations"][0]["page_number"] == 2
    assert result["shared_topics"][0]["citations"][1]["document_id"] == document_b["id"]
    assert result["shared_topics"][0]["citations"][1]["page_number"] == 6
    assert result["key_differences"][0]["citations"][1]["segment_id"] == "b-p6"
    assert "not found in the retrieved passages reviewed for Security Guide B" in result["unique_to_a"][0]["text"]
    assert "not found in the retrieved passages reviewed for Security Guide A" in result["unique_to_b"][0]["text"]


def test_compare_documents_rejects_shared_claim_without_both_sources_after_one_retry(service, monkeypatch):
    document_a = _add_comparison_document(service, "Shared A", 1, "The documents share a subject.")
    document_b = _add_comparison_document(service, "Shared B", 4, "The documents share a subject.")
    passage_a = _comparison_passage(document_a, 1, "The documents share a subject.", "shared-a")
    passage_b = _comparison_passage(document_b, 4, "The documents share a subject.", "shared-b")
    payload = _valid_comparison_payload(document_a["id"], document_b["id"])
    payload["shared_topics"][0]["sources"] = [{"document_id": document_a["id"], "page_number": 1}]
    prompts, _ = _mock_comparison(service, monkeypatch, [json.dumps(payload), json.dumps(payload)], [passage_a], [passage_b])

    try:
        service.compare_documents(document_a["id"], document_b["id"])
        assert False, "shared-topic claims require sources from both documents"
    except ValueError as exc:
        assert "both documents" in str(exc).lower()
    assert len(prompts) == 2
    assert "Correction:" in prompts[1][1]


def test_compare_documents_rejects_fabricated_pages_and_document_ids(service, monkeypatch):
    document_a = _add_comparison_document(service, "Attribution A", 2, "A passage about shared methods.")
    document_b = _add_comparison_document(service, "Attribution B", 6, "A passage about shared methods.")
    passage_a = _comparison_passage(document_a, 2, "A passage about shared methods.", "attr-a")
    passage_b = _comparison_passage(document_b, 6, "A passage about shared methods.", "attr-b")
    payload = _valid_comparison_payload(document_a["id"], document_b["id"])
    payload["key_differences"][0]["sources"][1]["page_number"] = 99
    _mock_comparison(service, monkeypatch, [json.dumps(payload), json.dumps(payload)], [passage_a], [passage_b])

    try:
        service.compare_documents(document_a["id"], document_b["id"])
        assert False, "fabricated pages must be rejected"
    except ValueError as exc:
        assert "not present" in str(exc).lower()


def test_compare_documents_handles_empty_retrieval_for_either_document(service, monkeypatch):
    document_a = _add_comparison_document(service, "Empty A", 1, "A usable indexed passage.")
    document_b = _add_comparison_document(service, "Empty B", 1, "Another usable indexed passage.")
    passage_a = _comparison_passage(document_a, 1, "A usable indexed passage.", "empty-a")
    passage_b = _comparison_passage(document_b, 1, "Another usable indexed passage.", "empty-b")
    for empty_side in ("a", "b"):
        def retrieve(query, document_ids, top_k, mode):
            if empty_side == "a" and document_ids[0] == document_a["id"]:
                return []
            if empty_side == "b" and document_ids[0] == document_b["id"]:
                return []
            return passage_a if document_ids[0] == document_a["id"] else passage_b

        monkeypatch.setattr(service, "retrieve", retrieve)
        monkeypatch.setattr(service.client, "generate", lambda *_args: (_ for _ in ()).throw(AssertionError("model must not be called")))
        result = service.compare_documents(document_a["id"], document_b["id"])
        assert result["supported"] is False
        assert result["shared_topics"] == []
        assert "no usable indexed passages" in result["message"].lower()


def test_compare_documents_rejects_missing_or_identical_documents(service):
    try:
        service.compare_documents("missing", "other-missing")
        assert False, "missing documents should fail"
    except ValueError as exc:
        assert "no longer available" in str(exc).lower()

    document = _add_comparison_document(service, "Same Document", 1, "A usable passage.")
    try:
        service.compare_documents(document["id"], document["id"])
        assert False, "same document cannot be compared to itself"
    except ValueError as exc:
        assert "different documents" in str(exc).lower()


def test_compare_documents_retries_malformed_output_once_and_reports_ollama_failure(service, monkeypatch):
    document_a = _add_comparison_document(service, "Retry A", 2, "A passage about data.")
    document_b = _add_comparison_document(service, "Retry B", 6, "A passage about data.")
    passage_a = _comparison_passage(document_a, 2, "A passage about data.", "retry-a")
    passage_b = _comparison_passage(document_b, 6, "A passage about data.", "retry-b")
    prompts, _ = _mock_comparison(
        service,
        monkeypatch,
        ["not JSON", "still not JSON"],
        [passage_a],
        [passage_b],
    )
    try:
        service.compare_documents(document_a["id"], document_b["id"])
        assert False, "malformed output must fail after its single retry"
    except ValueError as exc:
        assert "malformed" in str(exc).lower()
    assert len(prompts) == 2

    _mock_comparison(service, monkeypatch, "{}", [passage_a], [passage_b])
    monkeypatch.setattr(service.client, "generate", lambda *_args: (_ for _ in ()).throw(OSError("private transport detail")))
    try:
        service.compare_documents(document_a["id"], document_b["id"])
        assert False, "generation errors should be reported"
    except RuntimeError as exc:
        assert "local comparison generation request failed" in str(exc).lower()
        assert "private transport detail" not in str(exc)


def test_compare_documents_returns_explicit_insufficient_evidence(service, monkeypatch):
    document_a = _add_comparison_document(service, "Insufficient A", 2, "A brief passage.")
    document_b = _add_comparison_document(service, "Insufficient B", 6, "Another brief passage.")
    passage_a = _comparison_passage(document_a, 2, "A brief passage.", "insufficient-a")
    passage_b = _comparison_passage(document_b, 6, "Another brief passage.", "insufficient-b")
    unsupported = {
        "supported": False,
        "message": "There is not enough shared evidence.",
        "shared_topics": [],
        "key_differences": [],
        "unique_to_a": [],
        "unique_to_b": [],
        "overall_takeaway": None,
    }
    _mock_comparison(service, monkeypatch, json.dumps(unsupported), [passage_a], [passage_b])
    result = service.compare_documents(document_a["id"], document_b["id"])

    assert result["supported"] is False
    assert result["overall_takeaway"] is None
    assert result["unique_to_a"] == []
    assert "enough evidence" in result["message"].lower()
