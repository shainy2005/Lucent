# Lucent

Lucent is a local-first document research workspace for reading, querying, and comparing PDFs without sending document content to external services.

## Getting started

1. Start the backend (the defaults are loopback-only on port 8001):
   cd backend
   python -m venv .venv
   .venv\Scripts\python -m pip install -r requirements.txt
   .venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
   Open the API documentation at http://127.0.0.1:8001/docs.
2. Start the frontend:
   cd frontend
   npm install
   Copy `.env.example` to `.env.local` only if you need to override the API base, then run `npm run dev`.
3. Open http://localhost:5174.

## Notes

- The frontend API base defaults to `http://127.0.0.1:8001/api`. To override it, set `VITE_API_BASE_URL` in `frontend\.env.local`; see `frontend\.env.example`.
- Backend environment defaults are documented in `backend\.env.example`; export any overrides in the shell before starting Uvicorn.
- Vite is configured for port `5174` with strict port enforcement.
- Local models are used through Ollama at http://127.0.0.1:11434.
- The default model is `llama3.2:3b`.
- The app never requires an API key and treats PDF content as untrusted input.
