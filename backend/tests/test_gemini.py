"""Runs the real google-genai SDK against a fake server: no network, no key."""
import json

import httpx
import pytest
from google import genai
from google.genai import types

from app.ai.gemini import GeminiProvider, gemini_schema
from app.ai.provider import ProviderError, Request
from app.schemas import models as m

DOC = m.Doc(url="u", title="T", blocks=[m.Block(id="b1", type="paragraph", text="Some page text.")])


def provider(reply: dict, seen: dict | None = None, code: int = 200) -> GeminiProvider:
    def handler(request: httpx.Request) -> httpx.Response:
        if seen is not None:
            seen.update(json.loads(request.content))
        return httpx.Response(code, json=reply)

    options = types.HttpOptions(
        httpx_client=httpx.Client(transport=httpx.MockTransport(handler)),
        retry_options=types.HttpRetryOptions(attempts=1),
    )
    return GeminiProvider("gemini-helium", genai.Client(api_key="test", http_options=options))


def interaction(text: str, status: str = "completed") -> dict:
    return {
        "id": "i", "status": status, "model": "gemini-helium", "object": "interaction",
        "steps": [{"type": "model_output", "content": [{"type": "text", "text": text}]}],
        "usage": {"total_input_tokens": 1, "total_output_tokens": 1, "total_tokens": 2},
    }


def test_request_and_parsed_answer():
    seen: dict = {}
    image = m.Image(media_type="image/png", data="aGk=")
    reply = interaction('{"verdict":"correct","feedback":"ok"}')
    result = provider(reply, seen).generate(Request(m.Grade, "grade this", "low", DOC, image))
    assert result.verdict == "correct"
    assert seen["store"] is False
    assert seen["generation_config"]["thinking_level"] == "low"
    assert "LearnLayer" in seen["system_instruction"]
    [turn] = seen["input"]
    assert [p["type"] for p in turn["content"]] == ["text", "image", "text"]
    assert seen["response_format"]["mime_type"] == "application/json"


@pytest.mark.parametrize("model", [m.ExplanationDraft, m.Concepts, m.QuizDraft, m.Grade, m.Answer])
def test_schema_uses_only_what_gemini_enforces(model):
    text = json.dumps(gemini_schema(model))
    assert "$ref" not in text and "$defs" not in text and '"const"' not in text


def test_schema_keeps_the_visualization_choices_distinct():
    options = gemini_schema(m.ExplanationDraft)["properties"]["visualization"]["anyOf"]
    kinds = [o["properties"]["type"]["enum"] for o in options if o["type"] == "object"]
    assert kinds == [["walkthrough"], ["formula"]]


@pytest.mark.parametrize("reply, code", [
    (interaction("", "incomplete"), "truncated"),
    (interaction("", "failed"), "bad_output"),
    (interaction("not json"), "bad_output"),
])
def test_unusable_answers(reply, code):
    with pytest.raises(ProviderError) as err:
        provider(reply).generate(Request(m.Grade, "t", "low"))
    assert err.value.code == code


@pytest.mark.parametrize("status, code", [(401, "auth"), (404, "model"), (429, "rate_limit"), (400, "api"), (503, "busy")])
def test_http_errors(status, code):
    reply = {"error": {"code": "x", "message": "nope"}}
    with pytest.raises(ProviderError) as err:
        provider(reply, code=status).generate(Request(m.Grade, "t", "low"))
    assert err.value.code == code


def test_missing_key(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(ProviderError) as err:
        GeminiProvider("gemini-helium").generate(Request(m.Grade, "t", "low"))
    assert err.value.code == "no_credentials"


def test_busy_model_falls_back_to_the_next(monkeypatch):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        model = json.loads(request.content)["model"]
        calls.append(model)
        if model == "gemini-helium":
            return httpx.Response(503, json={"error": {"code": "service_unavailable", "message": "busy"}})
        return httpx.Response(200, json=interaction('{"verdict":"correct","feedback":"ok"}'))

    options = types.HttpOptions(
        httpx_client=httpx.Client(transport=httpx.MockTransport(handler)),
        retry_options=types.HttpRetryOptions(attempts=1),
    )
    result = GeminiProvider("gemini-helium", genai.Client(api_key="test", http_options=options)).generate(
        Request(m.Grade, "t", "low"))
    assert result.verdict == "correct"
    assert calls == ["gemini-helium", "gemini-3.5-flash-lite"]  # one try each, no silent retries


def test_overload_is_reported_over_a_used_up_fallback():
    def handler(request: httpx.Request) -> httpx.Response:
        status = 429 if json.loads(request.content)["model"] == "gemini-helium" else 503
        return httpx.Response(status, json={"error": {"code": "x", "message": "no"}})

    options = types.HttpOptions(
        httpx_client=httpx.Client(transport=httpx.MockTransport(handler)),
        retry_options=types.HttpRetryOptions(attempts=1),
    )
    with pytest.raises(ProviderError) as caught:
        GeminiProvider("gemini-3.5-flash-lite", genai.Client(api_key="test", http_options=options)).generate(
            Request(m.Grade, "t", "low"))
    assert caught.value.code == "busy"


def test_a_faulty_diagram_does_not_lose_the_explanation():
    reply = '{"title":"t","summary":"s","segments":[],"calculations":[],"uncertainties":[],"visualization":{"type":"walkthrough"}}'
    result = provider(interaction(reply)).generate(Request(m.ExplanationDraft, "t", "low"))
    assert result.summary == "s" and result.visualization is None
