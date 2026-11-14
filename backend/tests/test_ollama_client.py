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
    assert requests[0]["payload"]["options"]["num_ctx"] == 4096
    assert requests[0]["payload"]["options"]["num_predict"] == 700
    assert requests[0]["payload"]["format"] == "json"


def test_summary_generation_surfaces_model_output_truncation(monkeypatch):
    monkeypatch.setattr(
        "app.providers.ollama_client.httpx.post",
        lambda url, json, timeout: MockResponse(
            {"message": {"content": '{"overview":"Incomplete'}, "done_reason": "length"}
        ),
    )

    with pytest.raises(ValueError, match="output token limit"):
        OllamaClient().generate_summary("system", "source")
