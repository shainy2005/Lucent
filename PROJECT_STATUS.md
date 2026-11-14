# Project status

## Current status

- Frontend is implemented with Vite, React, and TypeScript. It includes Home, Your Library, Ask, Getting Started, and Settings screens, PDF upload/search/select/delete controls, cited-answer display, and persisted theme settings.
- Backend is implemented with FastAPI, PyPDF, and SQLite. It includes health, document listing/upload/deletion, PDF validation and text extraction, retrieval, and local Ollama-backed answers.
- Backend evaluation support and document-service tests are present.
- Fixed the `DocumentRecord` timestamp field to match the `upload_date` value returned by the document service.
- Fixed the confirmed SQLite cross-thread access failure by allowing shared connections and serializing database operations with a lock.
- Improved the shared dashboard layout and responsive styles across the existing pages; removed the Vite starter root-width and centered-text constraints.
- Configured Vite for `localhost:5174` with `strictPort: true`.
- Configured the backend default port to `8001`, kept the default bind address at `127.0.0.1`, and allowed CORS from `localhost:5174` and `127.0.0.1:5174`.
- Consolidated frontend API requests on `VITE_API_BASE_URL`, defaulting to `http://127.0.0.1:8001/api`.
- Updated startup guidance and added `frontend/.env.example`.
- Repaired the application-wide theme system with shared semantic CSS tokens, seven coordinated palettes, Light/Dark/System modes, and persisted palette/accent preferences.
- Updated Java answer generation guidance to trace `finally` execution and distinguish Java field hiding from method overriding.
- Added a narrow answer-consistency guard: it removes a contradictory uncertainty tail only when an explicit output claim before it matches text in retrieved evidence. Directly supported output claims now receive high confidence even with a single supporting citation.
- Improved the Ask experience with a direct-answer/explanation layout, ordered code steps and output formatting, clickable citations to the existing document/page route, answer and answer-with-sources copy actions, visible clipboard feedback, contextual follow-up questions, and session-history restoration.
- Updated the local generation prompt to request structured answer sections and prohibit unsupported sources or claims. Follow-up suggestions are generated locally from the current question, answer, and cited source names, and omitted when citations or usable answer text are missing.
- Added focused frontend answer-format tests using Node's built-in test runner; no dependency was added.
- Added Study Mode at `/study` with Smart Notes, MCQ Generator, Flashcards, and Practice Quiz for one explicitly selected indexed PDF.
- Added a local `/api/study/generate` endpoint that retrieves passages only from the selected document, asks the configured Ollama model for strict JSON content, validates option count/correct-answer membership/page attribution, and returns an explicit unsupported-evidence result instead of inventing study materials.
- Study materials remain in page state only. Notes, questions, cards, and quiz explanations link to the selected document's cited page using the existing library route.
- Added frontend quiz scoring/answer validation and backend generation/API validation tests.
- Added an on-demand Document Overview section to the document detail page with Brief Summary, Key Topics, Important Concepts, and Revision Takeaways.
- Added `POST /api/documents/overview`, which retrieves only the selected document's indexed passages, uses the configured local Ollama model, validates generated JSON and page references, and returns source citations without writing generated overview data to SQLite.
- Added explicit empty/unsupported, malformed-output, missing-document, and local-generation failure handling. Invalid model output returns HTTP 502; unavailable local generation returns HTTP 503.
- Added token-based overview styling and a responsive two-column document page layout; overview citations navigate to the existing document page route.
- Added backend tests for grounded sections and page citations, empty and unsupported evidence, malformed output, fabricated pages, missing documents, and invalid-output HTTP handling. Verified the overview does not populate the existing summary cache.
- Added Compare Documents at `/compare` with a dedicated navigation entry, selection of exactly two distinct indexed PDFs, responsive comparison sections, and source links to the existing document/page viewer.
- Added `POST /api/documents/compare`. It retrieves passages independently for each selected document, uses the configured local Ollama model, validates generated document/page references against the corresponding retrieved passages, requires both sources for shared-topic, difference, and overall claims, and restricts unique-topic citations to the matching document.
- Unique-topic descriptions are explicitly qualified as applying only to the passages reviewed, not the full PDF. Empty evidence returns an explicit unsupported response; malformed output gets at most one correction retry; missing/identical selections and local model failures are reported without exposing exception details. Results remain in page state.
- Added backend tests for retrieval isolation, source/page attribution, shared citations, fabricated pages, empty retrieval, invalid selections, malformed-output retry, generation failure, insufficient evidence, and qualified unique claims; added frontend tests for indexed-document choices and distinct selection.
- Added Markdown and searchable/selectable PDF export actions for the current Document Overview, Study Mode results, Compare Documents result, and Ask answer. Exports use the content already in page state and do not call Ollama or persist generated content.
- Added shared local export utilities for Markdown formatting, PDF creation, safe filenames, and browser downloads. Study exports include generated notes, MCQs, all flashcard fronts/backs, or quiz questions and answer choices; quiz scores appear only after submission, with correct and selected answers distinguished.
- Exported citations and document names are drawn from the displayed content. The PDF writer uses built-in Helvetica fonts with WinAnsi encoding, so characters outside that encoding are replaced with `?`.

## Verified checks

- Frontend: `npm run build` — passed; TypeScript and Vite production build completed with Lucent's responsive stylesheet.
- Frontend tests: `npm test` — 17 passed, covering answer formatting/citation/copy/follow-up helpers, comparison selection, quiz selection/scoring, and Markdown/PDF export formatting, filenames, PDF structure, and download cleanup.
- Backend: `backend\.venv\Scripts\python.exe -m pytest -q` — 38 passed, 1 dependency deprecation warning.
- Backend coverage includes previous answer regressions and Study Mode tests for four-option and correct-answer validation, document/page source attribution, empty/unsupported evidence, and invalid API tool/document requests.
- Frontend production build: `npm run build` — passed.
- The backend test run reports one Starlette/AnyIO deprecation warning from the installed test-client dependency.
- Current Pylance check reports that `pypdf` cannot be resolved and `_warning` is unused in `backend/app/services/document_service.py`; the backend suite passes using `backend\.venv\Scripts\python.exe`. The Pylance interpreter/configuration warning was not changed as part of this feature.
- Source/config search found no remaining old-port references; the only `8000` substring is incidental text inside a package-lock integrity hash.
- Theme browser verification previously confirmed Sky Blue, Midnight, Lavender, custom accent changes, and preference persistence. This answer-generation change did not modify frontend code.
- The Java answer tests use isolated synthetic passages and mocked generation; a live Ollama response and the user's original PDF were not tested in this run.
- The shared browser showed the backend as unreachable and API requests returned 502. Browser-level interaction against a live backend/Ollama (including actual clipboard permission and navigation) could not be verified; route/copy/follow-up formatting logic is covered by focused frontend unit tests.
- Study Mode route and empty-library UI were opened in the shared browser. No indexed PDF was available in that browser session, so actual Study Mode generation and quiz/flashcard interactions against a live local Ollama were not verified.
- Document Overview verification used mocked Ollama responses; live generation with the configured model and browser interaction were not tested. No database migration or generated-content persistence was added.
- Compare Documents backend verification used mocked Ollama responses. The shared browser loaded `/compare`, showed the navigation entry and two indexed PDFs, and accepted distinct selections. Browser automation could not activate the compare button (click timed out), so live generation with Ollama and rendered comparison-result interaction were not verified.
- Export verification: `frontend> npm test` — 17 passed; `frontend> npm run build` — passed (`tsc -b` and Vite production build). Backend suite was run for this export change with `backend\.venv\Scripts\python.exe -m pytest -q` — 38 passed, 1 existing Starlette/AnyIO deprecation warning; no backend files were changed.
- Browser downloads and opening generated PDFs in a PDF reader were not manually verified. Automated tests validate PDF structure and searchable text, but not cross-reader rendering or actual browser download behavior. Live Ollama generation was not tested for export.
- Exported PDFs use standard Helvetica fonts with WinAnsi encoding; characters outside that encoding are replaced with `?`.

## Answer-generation investigation

- Root cause: the generation prompt asked Lucent to report thin evidence without distinguishing direct answer text from weaker supporting context. A generated answer could therefore state a source-supported output and then append a generic uncertainty disclaimer. Confidence was based only on citation count, so it did not reflect an exact output match in the cited evidence.
- The frontend renders the answer as ordinary React text rather than parsing Markdown. That rendering path was not the source of the contradictory content, so no Markdown renderer or escaping behavior was changed.
- Regression coverage and the prompt/consistency changes are in `backend/app/services/document_service.py` and `backend/tests/test_document_service.py`.

## Local requirements

- Python 3.13.12
- Node.js 22.20.0
- Ollama with `llama3.2:3b` and `nomic-embed-text:latest`

## Privacy and security

- Processing remains local by default.
- No API key is required.
- Uploaded PDF content is only processed on the local machine.
- Deletion removes the document file and extracted metadata/search data.
