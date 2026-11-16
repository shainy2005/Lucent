import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.getenv("LUCENT_DATA_DIR", str(BASE_DIR / "data"))).resolve()
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "lucent.db"

HOST = os.getenv("LUCENT_HOST", "127.0.0.1")
PORT = int(os.getenv("LUCENT_PORT", "8001"))
MAX_UPLOAD_SIZE_MB = int(os.getenv("LUCENT_MAX_UPLOAD_SIZE_MB", "20"))
MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024
MAX_PAGE_COUNT = int(os.getenv("LUCENT_MAX_PAGES", "500"))
CHUNK_SIZE = int(os.getenv("LUCENT_CHUNK_SIZE", "900"))
CHUNK_OVERLAP = int(os.getenv("LUCENT_CHUNK_OVERLAP", "140"))
MIN_EXTRACTABLE_CHARS = int(os.getenv("LUCENT_MIN_EXTRACTABLE_CHARS", "40"))
RETRIEVAL_MIN_SCORE = float(os.getenv("LUCENT_RETRIEVAL_MIN_SCORE", "0.12"))
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2:3b")
EMBEDDING_MODEL = os.getenv("OLLAMA_EMBEDDING_MODEL", "nomic-embed-text:latest")
OLLAMA_TIMEOUT_SECONDS = float(os.getenv("OLLAMA_TIMEOUT_SECONDS", "240"))
# Context window for generation. 4096 tokens truncated the study and comparison
# prompts (about 12k characters of evidence), so the model never saw all of it.
GENERATION_NUM_CTX = int(os.getenv("LUCENT_NUM_CTX", "8192"))
EMBED_TIMEOUT_SECONDS = float(os.getenv("OLLAMA_EMBED_TIMEOUT_SECONDS", "60"))
OLLAMA_HEALTH_TIMEOUT_SECONDS = float(os.getenv("OLLAMA_HEALTH_TIMEOUT_SECONDS", "8"))

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
