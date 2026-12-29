import pytest
from fastapi.testclient import TestClient

from app.ai.provider import AnthropicProvider, FakeProvider, ProviderError, Request
from app.grounding import checks
from app.main import app, get_provider
from app.schemas import models as m

DOC = m.Doc(url="https://x.test", title="T", blocks=[
    m.Block(id="b1", type="paragraph", text="The model\u2019s loss   fell by 3% after training."),
])
HEADERS = {"origin": "chrome-extension://abc", "x-learnlayer": "1"}


def seg(kind, refs, claim="result"):
    return m.Segment(section="what", kind=kind, claim_type=claim, text="t", refs=refs)


def test_quote_matching_ignores_spacing_and_curly_quotes():
    [good] = checks.ground_segments([seg("source", [m.Ref(block_id="b1", quote="model's loss fell")])], DOC)
    assert good.kind == "source" and len(good.refs) == 1


@pytest.mark.parametrize("ref", [
    m.Ref(block_id="b1", quote="the loss rose sharply"),
    m.Ref(block_id="b9", quote="model's loss fell"),
    m.Ref(block_id="b1", quote="3%"),  # too short to prove anything
])
def test_unverified_source_is_downgraded(ref):
    [out] = checks.ground_segments([seg("source", [ref])], DOC)
    assert (out.kind, out.claim_type, out.refs) == ("explanation", "none", [])


def test_background_never_keeps_refs():
    [out] = checks.ground_segments([seg("background", [m.Ref(block_id="b1", quote="model's loss fell")])], DOC)
    assert out.refs == []


def test_evaluate():
    assert checks.evaluate("floor((6 + 2*0 - 3) / 1) + 1") == 4
    assert checks.evaluate("-log(1/e)") == pytest.approx(1)


@pytest.mark.parametrize("bad", ["__import__('os')", "a + 1", "9**9**9", "1/0", "sqrt(-1)", "'x'*3", "(1).real"])
def test_evaluate_rejects(bad):
    with pytest.raises(ValueError):
        checks.evaluate(bad)


def test_visualization_limits():
    ok = m.ConvolutionViz(type="convolution", from_page=True, input=5, kernel=3, stride=1, padding=0)
    assert checks.valid_visualization(ok) == ok
    assert checks.valid_visualization(ok.model_copy(update={"input": 3, "kernel": 5})) is None
    assert checks.valid_visualization(ok.model_copy(update={"stride": 0})) is None


def test_concepts_put_prerequisites_first_and_survive_cycles():
    def c(i, pre):
        return m.Concept(id=i, name=i, summary="", prerequisites=pre, block_ids=["b1", "nope"])

    out = checks.check_concepts(m.Concepts(concepts=[c("a", ["b"]), c("b", ["zz"])]), DOC).concepts
    assert [x.id for x in out] == ["b", "a"]
    assert out[0].block_ids == ["b1"] and out[0].prerequisites == []
    assert len(checks.check_concepts(m.Concepts(concepts=[c("a", ["b"]), c("b", ["a"])]), DOC).concepts) == 2


def test_quiz_drops_unsupported_answer_keys():
    base = dict(prompt="p", choices=["x", "y"], correct_index=0, expression=None,
                reference_answer="x", explanation="e", refs=[])
    drafts = [
        m.QuestionDraft(type="multiple_choice", **base),  # no source
        m.QuestionDraft(type="numerical", **{**base, "expression": "2+2"}),
        m.QuestionDraft(type="numerical", **{**base, "expression": "bad("}),
        m.QuestionDraft(type="multiple_choice", **{**base, "correct_index": 5,
                        "refs": [m.Ref(block_id="b1", quote="model's loss fell")]}),
    ]
    [only] = checks.check_quiz(m.QuizDraft(questions=drafts), DOC).questions
    assert only.numeric_answer == 4 and only.choices == []


@pytest.fixture
def client():
    app.dependency_overrides[get_provider] = FakeProvider
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_websites_are_refused(client):
    body = {"doc": DOC.model_dump()}
    assert client.post("/concepts", json=body).status_code == 403
    assert client.post("/concepts", json=body, headers={**HEADERS, "origin": "https://evil.test"}).status_code == 403
    assert client.post("/concepts", json=body, headers={"origin": HEADERS["origin"]}).status_code == 403


def test_every_operation_with_the_demo_provider(client):
    doc = DOC.model_dump()
    post = lambda path, body: client.post(path, json=body, headers=HEADERS)
    explained = post("/explain", {"doc": doc, "target": {"kind": "selection", "block_ids": ["b1"]}}).json()
    assert explained["segments"][0]["kind"] == "source"
    assert explained["calculations"][0]["result"] == 3
    assert [c["id"] for c in post("/concepts", {"doc": doc}).json()["concepts"]] == ["c1", "c2"]
    assert post("/followup", {"doc": doc, "question": "why?"}).status_code == 200
    assert len(post("/quiz", {"doc": doc, "topic": "loss"}).json()["questions"]) == 2
    assert post("/grade", {"question": "q", "reference_answer": "r", "answer": "a"}).json()["verdict"] == "partial"


def test_empty_and_oversized_pages(client):
    empty = {"doc": {**DOC.model_dump(), "blocks": []}}
    assert client.post("/concepts", json=empty, headers=HEADERS).status_code == 422
    big = DOC.model_dump()
    big["blocks"][0]["text"] = "x" * 250_000
    assert client.post("/concepts", json={"doc": big}, headers=HEADERS).status_code == 413


def test_real_provider_request_shape(monkeypatch):
    """Run the SDK against a stubbed transport: no network, no cost."""
    import json

    import anthropic
    import httpx2

    seen = {}

    def handler(request):
        seen.update(body=json.loads(request.content), beta=request.headers.get("anthropic-beta"))
        return httpx2.Response(200, json={
            "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6",
            "content": [{"type": "text", "text": '{"verdict":"correct","feedback":"ok"}'}],
            "stop_reason": seen.get("stop", "end_turn"), "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1},
        })

    provider = AnthropicProvider.__new__(AnthropicProvider)
    provider.model = "claude-opus-5-6"
    provider.client = anthropic.Anthropic(
        api_key="test", http_client=anthropic.DefaultHttpxClient(transport=httpx2.MockTransport(handler)))

    result = provider.generate(Request(m.Grade, "grade this", "low", DOC))
    assert result.verdict == "correct"
    body = seen["body"]
    assert body["fallbacks"] == "default" and "server-side-fallback" in seen["beta"]
    assert body["output_config"]["effort"] == "low" and body["output_config"]["format"]["type"] == "json_schema"
    assert body["messages"][0]["content"][0]["cache_control"]["ttl"] == "1h"
    assert "thinking" not in body

    # The explanation schema (with its union) must convert without errors.
    anthropic.transform_schema(m.ExplanationDraft)
    anthropic.transform_schema(m.QuizDraft)

    seen["stop"] = "refusal"
    with pytest.raises(ProviderError) as err:
        provider.generate(Request(m.Grade, "grade this", "low"))
    assert err.value.code == "refusal"


def test_topic_visualizations_are_checked():
    var = m.Variable(name="n", label="Input", meaning="m", min=1, max=10, step=1, default=6)
    formula = m.FormulaViz(type="formula", from_page=True, title="t", meaning="m", result_label="out", expression="n - 2", variables=[var])
    assert checks.valid_visualization(formula) == formula
    for bad in ({"expression": "n + m"}, {"expression": "__import__('os')"}, {"variables": [var.model_copy(update={"default": 99})]}):
        assert checks.valid_visualization(formula.model_copy(update=bad)) is None
    step = m.Step(title="a", source="x", target="y", message="m", what="w", why="y", block_id="nope")
    parts = [m.Part(id="x", label="X"), m.Part(id="y", label="Y")]
    walk = m.WalkthroughViz(type="walkthrough", from_page=True, title="t", analogy="a", takeaway="k", parts=parts, steps=[step, step])
    assert checks.valid_visualization(walk.model_copy(update={"parts": parts[:1]})) is None
    assert checks.valid_visualization(walk.model_copy(update={"steps": [step]})) is None
    draft = m.ExplanationDraft(title="t", summary="s", segments=[], calculations=[], uncertainties=[], visualization=walk)
    assert checks.check_explanation(draft, DOC).visualization.steps[0].block_id is None
