"""Google Gemini, through the Interactions API."""
import json
import logging
import os
import time

from google import genai
from google.genai import types
from pydantic import BaseModel, ValidationError

from app.ai import prompts
from app.ai.provider import ProviderError, Request

log = logging.getLogger("learnlayer")

MAX_OUTPUT_TOKENS = 32_000  # thinking counts against this too
FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-helium"]  # free models tried when the chosen one is busy
ATTEMPT_SECONDS = 45  # give up on one model after this long
TOTAL_SECONDS = 100  # don't start another model after this long
BUSY = ("rate_limit", "busy", "timeout", "model", "bad_output", "truncated")  # failures another model may not share
NO_KEY = "No Gemini API key. Put GEMINI_API_KEY in backend/.env (free at aistudio.google.com/apikey), then restart the backend."


def gemini_schema(model: type[BaseModel]) -> dict:
    """Pydantic's JSON schema, rewritten into the subset Gemini enforces.

    References are inlined, and "const" (which Gemini ignores) becomes a one-item "enum".
    """
    schema = model.model_json_schema()
    definitions = schema.pop("$defs", {})

    def convert(node):
        if isinstance(node, list):
            return [convert(item) for item in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return convert(definitions[node["$ref"].rsplit("/", 1)[-1]])
        out = {}
        for key, value in node.items():
            if key == "const":
                out["enum"] = [value]
            elif key == "discriminator":
                continue
            elif key == "properties":  # property names are not schema keywords
                out[key] = {name: convert(sub) for name, sub in value.items()}
            else:
                out[key] = convert(value)
        return out

    return convert(schema)


class GeminiProvider:
    name = "gemini"

    def __init__(self, model: str, client: genai.Client | None = None):
        self.model = model
        self._client = client

    @property
    def client(self) -> genai.Client:
        if self._client is None:
            key = os.getenv("GEMINI_API_KEY")
            if not key:
                raise ProviderError("no_credentials", NO_KEY, 503)
            # No silent retries with backoff: we move to another model instead, so the wait stays short.
            options = types.HttpOptions(timeout=ATTEMPT_SECONDS * 1000, retry_options=types.HttpRetryOptions(attempts=1))
            self._client = genai.Client(api_key=key, http_options=options)
        return self._client

    def generate(self, request: Request) -> BaseModel:
        parts: list[dict] = []
        if request.doc is not None:
            parts.append({"type": "text", "text": prompts.render_doc(request.doc)})
        if request.image is not None:
            parts.append({"type": "image", "mime_type": request.image.media_type, "data": request.image.data})
        parts.append({"type": "text", "text": request.task})

        client = self.client
        deadline = time.monotonic() + TOTAL_SECONDS
        models = [self.model, *(x for x in FALLBACK_MODELS if x != self.model)]
        busy: ProviderError | None = None
        for index, model in enumerate(models):
            try:
                return self._ask(client, model, parts, request)
            except ProviderError as error:
                if error.code == "busy":
                    busy = error
                if error.code not in BUSY or index == len(models) - 1 or time.monotonic() > deadline:
                    # "Overloaded, retry soon" is more useful than the last fallback's used-up quota.
                    raise (busy if busy and error.code in BUSY else error)
                log.info("%s is unavailable (%s); trying %s", model, error.code, models[index + 1])
        raise AssertionError("unreachable")

    def _ask(self, client: genai.Client, model: str, parts: list[dict], request: Request) -> BaseModel:
        started = time.monotonic()
        try:
            response = client.interactions.create(
                model=model,
                system_instruction=prompts.SYSTEM,
                input=parts,
                store=False,  # don't keep page content on Google's side as a stored interaction
                generation_config={"thinking_level": request.effort, "max_output_tokens": MAX_OUTPUT_TOKENS},
                response_format={"type": "text", "mime_type": "application/json", "schema": gemini_schema(request.output)},
            )
        except Exception as exc:  # the SDK's error classes live in a private module
            raise _translate(exc) from exc

        usage = response.usage
        if usage is not None:
            log.info(
                "tokens model=%s seconds=%.0f input=%s cached=%s output=%s thought=%s", model, time.monotonic() - started,
                usage.total_input_tokens,
                usage.total_cached_tokens, usage.total_output_tokens, usage.total_thought_tokens,
            )
        if response.status == "incomplete":
            raise ProviderError("truncated", "The answer was too long and got cut off. Try a smaller selection.")
        if response.status != "completed" or not response.output_text:
            raise ProviderError("bad_output", "Gemini returned no answer (it may have been blocked). Retry or select something else.")
        try:
            return _parse(request.output, response.output_text)
        except ValidationError as exc:
            log.warning("Gemini output did not match the schema: %s", exc.errors()[:3])
            raise ProviderError("bad_output", "Gemini returned an incomplete answer. Retry.") from exc


def _parse(output: type[BaseModel], text: str) -> BaseModel:
    """Validates the answer. A faulty diagram is dropped rather than losing the explanation with it."""
    try:
        return output.model_validate_json(text)
    except ValidationError as error:
        if "visualization" not in output.model_fields:
            raise
        try:
            data = json.loads(text)
            return output.model_validate({**data, "visualization": None})
        except (ValueError, TypeError):
            raise error


def _translate(exc: Exception) -> ProviderError:
    status = getattr(exc, "status_code", None) or getattr(exc, "code", None)
    text = str(exc)
    log.warning("Gemini request failed: %s", text[:500])
    if status in (401, 403) or "api key" in text.lower() or "API_KEY" in text:
        return ProviderError("auth", "Gemini rejected the API key. Check GEMINI_API_KEY in backend/.env and restart.")
    if status == 429:
        return ProviderError(
            "rate_limit", "Gemini's free limit is used up for now. Wait a minute, or until tomorrow for the daily limit.", 429
        )
    if status in (500, 502, 503, 504):
        return ProviderError(
            "busy", "Google's free Gemini models are overloaded right now. This is on Google's side: retry in a few minutes.", 503
        )
    if "Timeout" in type(exc).__name__:
        return ProviderError("timeout", "Gemini took too long to answer. Retry, or select a shorter passage.", 504)
    if status == 404:
        return ProviderError("model", "Gemini doesn't offer this model to your key. Change LEARNLAYER_MODEL in backend/.env.")
    if isinstance(status, int):
        return ProviderError("api", f"Gemini error {status}: {text[:300]}")
    if "Connection" in type(exc).__name__:
        return ProviderError("connection", "Couldn't reach Gemini. Check your internet connection.")
    return ProviderError("api", f"Gemini request failed: {text[:300]}")
