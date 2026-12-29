"""LearnLayer backend. Runs on this machine only and keeps nothing between requests."""
import logging
import os
from functools import lru_cache
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse

from app.ai import prompts
from app.ai.gemini import GeminiProvider
from app.ai.provider import AnthropicProvider, FakeProvider, Provider, ProviderError
from app.ai.provider import Request as AIRequest
from app.grounding import checks
from app.schemas import models as m

MAX_DOC_CHARS = 240_000  # roughly 60,000 tokens


def load_env(path: Path = Path(__file__).resolve().parent.parent / ".env") -> None:
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        key, sep, value = line.partition("=")
        if sep and value.strip() and not key.lstrip().startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


load_env()
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")


@lru_cache
def get_provider() -> Provider:
    name = os.getenv("LEARNLAYER_PROVIDER", "gemini")
    if name == "fake":
        return FakeProvider()
    if name == "anthropic":
        return AnthropicProvider(os.getenv("LEARNLAYER_MODEL", "claude-opus-5-6"))
    if name == "gemini":
        return GeminiProvider(os.getenv("LEARNLAYER_MODEL", "gemini-3.5-flash-lite"))
    raise ProviderError("config", f"Unknown LEARNLAYER_PROVIDER '{name}'. Use gemini, anthropic or fake.", 503)


def require_extension(request: Request) -> None:
    """Refuse calls from websites. Browsers set Origin themselves, so a page can't fake it."""
    origin = request.headers.get("origin", "")
    allowed_id = os.getenv("LEARNLAYER_EXTENSION_ID")
    ok = origin == f"chrome-extension://{allowed_id}" if allowed_id else origin.startswith("chrome-extension://")
    if not ok or request.headers.get("x-learnlayer") != "1":
        raise HTTPException(403, "Only the LearnLayer extension may call this service.")


app = FastAPI(title="LearnLayer", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"chrome-extension://.*",
    allow_methods=["POST"],
    allow_headers=["content-type", "x-learnlayer"],
)


@app.exception_handler(ProviderError)
def provider_error(_: Request, exc: ProviderError) -> JSONResponse:
    return JSONResponse({"error": exc.code, "detail": exc.message}, status_code=exc.status)


def check_size(doc: m.Doc) -> None:
    if not doc.blocks:
        raise HTTPException(422, "No readable content was found on this page.")
    if sum(len(b.text) for b in doc.blocks) > MAX_DOC_CHARS:
        raise HTTPException(413, "This page is too large. Study it one section at a time.")


guard = [Depends(require_extension)]


@app.post("/health", dependencies=guard)
def health() -> dict:
    provider = get_provider()
    return {"ok": True, "provider": provider.name, "model": provider.model}


@app.post("/concepts", dependencies=guard, response_model=m.Concepts)
def concepts(body: m.ConceptsRequest, provider: Provider = Depends(get_provider)):
    check_size(body.doc)
    draft = provider.generate(AIRequest(m.Concepts, prompts.concepts_task(), "medium", body.doc))
    return checks.check_concepts(draft, body.doc)


@app.post("/explain", dependencies=guard, response_model=m.Explanation)
def explain(body: m.ExplainRequest, provider: Provider = Depends(get_provider)):
    if body.target.kind != "image":  # a diagram can be explained on a page with little text
        check_size(body.doc)
    task = prompts.explain_task(body.target, body.learner_notes)
    draft = provider.generate(AIRequest(m.ExplanationDraft, task, "medium", body.doc, body.target.image))
    return checks.check_explanation(draft, body.doc)


@app.post("/followup", dependencies=guard, response_model=m.Answer)
def followup(body: m.FollowupRequest, provider: Provider = Depends(get_provider)):
    check_size(body.doc)
    task = prompts.followup_task(body.history, body.question)
    answer = provider.generate(AIRequest(m.Answer, task, "low", body.doc))
    return m.Answer(segments=checks.ground_segments(answer.segments, body.doc), uncertainties=answer.uncertainties)


@app.post("/quiz", dependencies=guard, response_model=m.Quiz)
def quiz(body: m.QuizRequest, provider: Provider = Depends(get_provider)):
    check_size(body.doc)
    task = prompts.quiz_task(body.topic, body.block_ids, body.count, body.learner_notes)
    draft = provider.generate(AIRequest(m.QuizDraft, task, "medium", body.doc))
    result = checks.check_quiz(draft, body.doc)
    if not result.questions:
        raise ProviderError("bad_output", "No question passed the accuracy checks. Retry.")
    return result


@app.post("/grade", dependencies=guard, response_model=m.Grade)
def grade(body: m.GradeRequest, provider: Provider = Depends(get_provider)):
    task = prompts.grade_task(body.question, body.reference_answer, body.answer)
    return provider.generate(AIRequest(m.Grade, task, "low"))
