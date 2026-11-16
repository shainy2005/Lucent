from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence

import httpx
import numpy as np

from app.config import (
    EMBED_TIMEOUT_SECONDS,
    EMBEDDING_MODEL,
    GENERATION_NUM_CTX,
    OLLAMA_BASE_URL,
    OLLAMA_HEALTH_TIMEOUT_SECONDS,
    OLLAMA_MODEL,
    OLLAMA_TIMEOUT_SECONDS,
)


def _model_matches(available: Sequence[str], wanted: str) -> bool:
    wanted_lower = wanted.lower()
    wanted_base = wanted_lower.split(":")[0]
    for name in available:
        current = name.lower()
        if current == wanted_lower:
            return True
        if current.split(":")[0] == wanted_base:
            return True
    return False


class OutputTruncatedError(ValueError):
    """The model stopped at its output token limit, so the reply is incomplete.
    ``partial`` holds the incomplete text so callers may salvage complete items."""

    def __init__(self, message: str, partial: str = "") -> None:
        super().__init__(message)
        self.partial = partial


class OllamaClient:
    def __init__(
        self,
        base_url: str = OLLAMA_BASE_URL,
        model: str = OLLAMA_MODEL,
        embedding_model: str = EMBEDDING_MODEL,
    ):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.embedding_model = embedding_model

    def status(self) -> Dict[str, Any]:
        reachable = False
        models: List[str] = []
        error: Optional[str] = None
        try:
            response = httpx.get(f"{self.base_url}/api/tags", timeout=OLLAMA_HEALTH_TIMEOUT_SECONDS)
            response.raise_for_status()
            reachable = True
            payload = response.json()
            models = [
                item.get("name") or item.get("model") or ""
                for item in payload.get("models", [])
                if item.get("name") or item.get("model")
            ]
        except Exception as exc:
            error = "Ollama is not reachable at the configured local URL."
            _ = exc

        return {
            "reachable": reachable,
            "models": models,
            "generation_model": self.model,
            "embedding_model": self.embedding_model,
            "generation_available": reachable and _model_matches(models, self.model),
            "embedding_available": reachable and _model_matches(models, self.embedding_model),
            "error": error,
        }

    def is_available(self) -> bool:
        return bool(self.status().get("reachable"))

    def embed(self, text: str) -> List[float]:
        vectors = self.embed_many([text])
        if not vectors or vectors[0] is None:
            raise ValueError("Ollama embedding response did not contain a vector")
        return vectors[0]

    def embed_many(self, texts: List[str]) -> List[Optional[List[float]]]:
        if not texts:
            return []
        payload = {
            "model": self.embedding_model,
            "input": texts,
        }
        response = httpx.post(
            f"{self.base_url}/api/embed",
            json=payload,
            timeout=EMBED_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        data = response.json()
        embedding = data.get("embeddings") or data.get("embedding")
        if isinstance(embedding, list) and embedding and isinstance(embedding[0], (int, float)):
            return [[float(value) for value in embedding]]
        if isinstance(embedding, list) and embedding and isinstance(embedding[0], list):
            result: List[Optional[List[float]]] = []
            for item in embedding:
                result.append([float(value) for value in item])
            while len(result) < len(texts):
                result.append(None)
            return result[: len(texts)]
        raise ValueError("Ollama embedding response did not contain a vector")

    def generate(self, system_prompt: str, user_prompt: str) -> str:
        return self._generate(system_prompt, user_prompt, {"temperature": 0.2, "num_ctx": GENERATION_NUM_CTX})

    def generate_summary(self, system_prompt: str, user_prompt: str) -> str:
        return self._generate(
            system_prompt,
            user_prompt,
            # A full structured summary (overview + sections + terms) can need
            # about 1,900 tokens; 1,400 truncated real summaries.
            {"temperature": 0.2, "num_ctx": GENERATION_NUM_CTX, "num_predict": 2600},
            response_format="json",
        )

    def generate_notes(self, system_prompt: str, user_prompt: str) -> str:
        """Condensed notes for one part of a long document (summary map step).
        A tighter output budget: dense pages otherwise produce endless notes."""
        return self._generate(
            system_prompt,
            user_prompt,
            {"temperature": 0.2, "num_ctx": GENERATION_NUM_CTX, "num_predict": 900},
            response_format="json",
        )

    def generate_json(self, system_prompt: str, user_prompt: str) -> str:
        """Structured output for study tools. Ollama's JSON mode guarantees
        syntactically valid JSON; the caller still validates every field."""
        return self._generate(
            system_prompt,
            user_prompt,
            {"temperature": 0.4, "num_ctx": GENERATION_NUM_CTX, "num_predict": 3200},
            response_format="json",
        )

    def _generate(
        self,
        system_prompt: str,
        user_prompt: str,
        options: Dict[str, Any],
        response_format: Optional[str] = None,
    ) -> str:
        payload = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "stream": False,
            "options": options,
        }
        if response_format:
            payload["format"] = response_format
        response = httpx.post(
            f"{self.base_url}/api/chat",
            json=payload,
            timeout=OLLAMA_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        data = response.json()
        content = str(data.get("message", {}).get("content", "")).strip()
        if data.get("done_reason") == "length":
            raise OutputTruncatedError("Ollama stopped the response at its output token limit.", partial=content)
        return content

    @staticmethod
    def cosine_similarity(a: List[float], b: List[float]) -> float:
        vector_a = np.asarray(a, dtype=float)
        vector_b = np.asarray(b, dtype=float)
        if vector_a.size == 0 or vector_b.size == 0 or vector_a.size != vector_b.size:
            return 0.0
        norm_a = np.linalg.norm(vector_a)
        norm_b = np.linalg.norm(vector_b)
        if norm_a == 0 or norm_b == 0:
            return 0.0
        return float(np.dot(vector_a, vector_b) / (norm_a * norm_b))

    @staticmethod
    def keyword_signal(text: str, query: str) -> float:
        terms = {word.lower() for word in query.replace("?", "").split() if len(word) > 2}
        if not terms:
            return 0.0
        haystack = text.lower()
        hits = sum(1 for term in terms if term in haystack)
        return min(hits / max(1, len(terms)), 1.0)


ollama_client = OllamaClient()
