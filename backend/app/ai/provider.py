"""The only place that talks to an AI service. Add another provider by implementing generate()."""
import logging
from dataclasses import dataclass
from typing import Protocol, TypeVar

import anthropic
from pydantic import BaseModel, ValidationError

from app.ai import prompts
from app.schemas import models as m

log = logging.getLogger("learnlayer")
T = TypeVar("T", bound=BaseModel)


class ProviderError(Exception):
    def __init__(self, code: str, message: str, status: int = 502):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


@dataclass
class Request:
    output: type[BaseModel]
    task: str
    effort: str
    doc: m.Doc | None = None
    image: m.Image | None = None


class Provider(Protocol):
    name: str
    model: str

    def generate(self, request: Request) -> BaseModel: ...


class AnthropicProvider:
    name = "anthropic"

    def __init__(self, model: str):
        self.model = model
        self.client = anthropic.Anthropic()

    def generate(self, request: Request) -> BaseModel:
        content: list[dict] = []
        if request.doc is not None:
            content.append({
                "type": "text",
                "text": prompts.render_doc(request.doc),
                "cache_control": {"type": "ephemeral", "ttl": "1h"},
            })
        if request.image is not None:
            content.append({
                "type": "image",
                "source": {"type": "base64", "media_type": request.image.media_type, "data": request.image.data},
            })
        content.append({"type": "text", "text": request.task})

        try:
            response = self.client.beta.messages.parse(
                model=self.model,
                max_tokens=16000,
                system=prompts.SYSTEM,
                messages=[{"role": "user", "content": content}],
                output_format=request.output,
                output_config={"effort": request.effort},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except anthropic.AuthenticationError as exc:
            raise ProviderError("auth", "The AI service rejected your credentials. Sign in again or check the key.") from exc
        except anthropic.RateLimitError as exc:
            raise ProviderError("rate_limit", "Rate limited by the AI service. Wait a moment and retry.", 429) from exc
        except anthropic.APIStatusError as exc:
            raise ProviderError("api", f"AI service error {exc.status_code}: {exc.message}") from exc
        except anthropic.APIConnectionError as exc:
            raise ProviderError("connection", "Couldn't reach the AI service. Check your internet connection.") from exc
        except ValidationError as exc:
            raise ProviderError("bad_output", "The AI returned an incomplete answer. Retry.") from exc
        except (TypeError, anthropic.AnthropicError) as exc:
            if "authentication" in str(exc).lower() or "credential" in str(exc).lower():
                raise ProviderError(
                    "no_credentials",
                    "No AI credentials found. Run `ant auth login` or set ANTHROPIC_API_KEY in backend/.env, then restart.",
                    503,
                ) from exc
            raise

        usage = response.usage
        log.info(
            "tokens model=%s input=%s cache_write=%s cache_read=%s output=%s",
            response.model, usage.input_tokens, usage.cache_creation_input_tokens,
            usage.cache_read_input_tokens, usage.output_tokens,
        )
        if response.stop_reason == "refusal":
            raise ProviderError("refusal", "The AI declined to answer this request.")
        if response.stop_reason == "max_tokens":
            raise ProviderError("truncated", "The answer was too long and got cut off. Try a smaller selection.")
        if response.stop_reason != "end_turn" or response.parsed_output is None:
            raise ProviderError("bad_output", "The AI returned an unusable answer. Retry.")
        return response.parsed_output


class FakeProvider:
    """Canned answers built from the page, for tests and for trying the UI without credentials."""

    name = "fake"
    model = "demo (no AI)"

    def generate(self, request: Request) -> BaseModel:
        blocks = [b for b in (request.doc.blocks if request.doc else []) if b.type == "paragraph"]
        first = blocks[0] if blocks else None
        refs = [m.Ref(block_id=first.id, quote=first.text[:60])] if first else []
        note = "Demo mode: this text is a placeholder, not an AI explanation."

        def segment(kind: str, section: str, text: str, seg_refs: list[m.Ref]) -> m.Segment:
            return m.Segment(section=section, kind=kind, claim_type="none", text=text, refs=seg_refs)

        segments = [
            segment("source", "what", "The page says this.", refs),
            segment("explanation", "how", f"{note} A kernel of size $k$ slides over the input.", []),
            segment("background", "limitations", "A background remark would appear here.", []),
        ]
        out = request.output
        if out is m.ExplanationDraft:
            first = blocks[0].id if blocks else None
            steps = [
                m.Step(title=f"Demo step {i + 1}", source=a, target=b_, message=f"message {i + 1}", what=note, why="Demo reason.",
                       block_id=first)
                for i, (a, b_) in enumerate([("a", "b"), ("b", "a"), ("a", "a")])
            ]
            parts = [m.Part(id="a", label="Part A"), m.Part(id="b", label="Part B")]
            return m.ExplanationDraft(
                title=(request.doc.title if request.doc else "Demo"),
                summary=note,
                segments=segments,
                visualization=m.WalkthroughViz(type="walkthrough", from_page=True, title="Demo walkthrough", analogy="Demo analogy.",
                                              parts=parts, steps=steps, takeaway="Demo takeaway."),
                calculations=[m.CalculationDraft(label="Output size", expression="(5 - 3) // 1 + 1")],
                uncertainties=[note],
            )
        if out is m.Answer:
            return m.Answer(segments=[segment("explanation", "answer", note, [])], uncertainties=[])
        if out is m.Concepts:
            return m.Concepts(concepts=[
                m.Concept(id="c2", name="Second idea", summary="Builds on the first.", prerequisites=["c1"], block_ids=[]),
                m.Concept(id="c1", name="First idea", summary="Start here.", prerequisites=[],
                          block_ids=[first.id] if first else []),
            ])
        if out is m.QuizDraft:
            return m.QuizDraft(questions=[
                m.QuestionDraft(type="multiple_choice", prompt="Demo: pick the second choice.",
                                choices=["First", "Second", "Third"], correct_index=1, expression=None,
                                reference_answer="Second", explanation="The demo key says so.", refs=refs),
                m.QuestionDraft(type="numerical", prompt="Input 5, kernel 3, stride 1: output size?", choices=[],
                                correct_index=None, expression="(5-3)//1+1", reference_answer="3",
                                explanation="(5 - 3) / 1 + 1 = 3.", refs=refs),
            ])
        if out is m.Grade:
            return m.Grade(verdict="partial", feedback="Demo mode can't judge free text.")
        raise ProviderError("unsupported", f"Demo mode has no answer for {out.__name__}.")
