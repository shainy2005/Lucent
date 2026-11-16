import pytest

from app.providers.ollama_client import OllamaClient


class MockResponse:
    def __init__(self, payload):
        self.payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return self.payload


def test_summary_generation_sets_output_budget(monkeypatch):
    requests = []

    def post(url, json, timeout):
        requests.append({"url": url, "payload": json, "timeout": timeout})
        return MockResponse({"message": {"content": '{"overview":"Grounded summary."}'}, "done_reason": "stop"})

    monkeypatch.setattr("app.providers.ollama_client.httpx.post", post)

    result = OllamaClient().generate_summary("system", "source")

    assert result == '{"overview":"Grounded summary."}'
    # 8192 tokens: the old 4096 window silently truncated long prompts.
    assert requests[0]["payload"]["options"]["num_ctx"] == 8192
    assert requests[0]["payload"]["options"]["num_predict"] == 1400
    assert requests[0]["payload"]["format"] == "json"


def test_study_json_generation_uses_json_mode_and_large_context(monkeypatch):
    requests = []

    def post(url, json, timeout):
        requests.append(json)
        return MockResponse({"message": {"content": '{"supported":true,"items":[]}'}, "done_reason": "stop"})

    monkeypatch.setattr("app.providers.ollama_client.httpx.post", post)

    assert OllamaClient().generate_json("system", "prompt") == '{"supported":true,"items":[]}'
    assert requests[0]["format"] == "json"
    assert requests[0]["options"]["num_ctx"] == 8192
    assert requests[0]["options"]["num_predict"] >= 3000


def test_summary_generation_surfaces_model_output_truncation(monkeypatch):
    monkeypatch.setattr(
        "app.providers.ollama_client.httpx.post",
        lambda url, json, timeout: MockResponse(
            {"message": {"content": '{"overview":"Incomplete'}, "done_reason": "length"}
        ),
    )

    with pytest.raises(ValueError, match="output token limit"):
        OllamaClient().generate_summary("system", "source")
