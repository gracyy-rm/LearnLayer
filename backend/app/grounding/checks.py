"""Checks that run on everything the AI returns, before the user sees it."""
import ast
import math
import operator
import re
import unicodedata

from app.schemas import models as m

_QUOTES = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u200b": "", "\ufeff": ""})


def normalise(text: str) -> str:
    return re.sub(r"\s+", "", unicodedata.normalize("NFC", text).translate(_QUOTES))


def verified_refs(refs: list[m.Ref], doc: m.Doc) -> list[m.Ref]:
    """Keep only references whose quote really appears in the block they point at."""
    blocks = {b.id: normalise(b.text) for b in doc.blocks}
    good = []
    for ref in refs:
        quote = normalise(ref.quote)
        if len(quote) >= 6 and quote in blocks.get(ref.block_id, ""):
            good.append(ref)
    return good


def ground_segments(segments: list[m.Segment], doc: m.Doc) -> list[m.Segment]:
    result = []
    for seg in segments:
        refs = [] if seg.kind == "background" else verified_refs(seg.refs, doc)
        kind, claim = seg.kind, seg.claim_type
        if kind == "source" and not refs:
            kind, claim = "explanation", "none"
        result.append(seg.model_copy(update={"kind": kind, "claim_type": claim, "refs": refs}))
    return result


# --- Arithmetic -----------------------------------------------------------

_BIN = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}
_FUNCS = {
    "sqrt": math.sqrt, "log": math.log, "log2": math.log2, "log10": math.log10, "exp": math.exp,
    "floor": math.floor, "ceil": math.ceil, "abs": abs, "min": min, "max": max, "round": round,
    "sin": math.sin, "cos": math.cos, "tanh": math.tanh,
}
_NAMES = {"pi": math.pi, "e": math.e}


def evaluate(expression: str, variables: dict[str, float] | None = None) -> float:
    """Evaluate plain arithmetic without eval(). Raises ValueError for anything else."""
    if len(expression) > 200:
        raise ValueError("expression too long")

    def walk(node: ast.AST) -> float:
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in _BIN:
            left, right = walk(node.left), walk(node.right)
            if isinstance(node.op, ast.Pow) and abs(right) > 100:
                raise ValueError("exponent too large")
            return _BIN[type(node.op)](left, right)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            value = walk(node.operand)
            return -value if isinstance(node.op, ast.USub) else value
        if isinstance(node, ast.Name) and node.id in (variables or {}):
            return float(variables[node.id])
        if isinstance(node, ast.Name) and node.id in _NAMES:
            return _NAMES[node.id]
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in _FUNCS and not node.keywords:
            args = [walk(a) for a in node.args]
            if node.func.id == "round" and len(args) == 2:
                args[1] = int(args[1])
            return _FUNCS[node.func.id](*args)
        raise ValueError("unsupported expression")

    try:
        value = walk(ast.parse(expression, mode="eval").body)
    except ValueError:
        raise
    except Exception as exc:
        raise ValueError(str(exc)) from exc
    if not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError("not a finite number")
    return float(value)


# --- Visualizations -------------------------------------------------------


def _usable_formula(viz: m.FormulaViz) -> bool:
    names = [v.name for v in viz.variables]
    if not 1 <= len(names) <= 5 or len(set(names)) != len(names):
        return False
    if any(not n.isidentifier() or n in _FUNCS or n in _NAMES for n in names):
        return False
    if any(not (v.min < v.max and v.min <= v.default <= v.max and v.step > 0) for v in viz.variables):
        return False
    try:
        evaluate(viz.expression, {v.name: v.default for v in viz.variables})
    except ValueError:
        return False
    return True


def valid_visualization(viz: m.Visualization | None) -> m.Visualization | None:
    """Drop visualizations whose parameters the components don't support."""
    if isinstance(viz, m.WalkthroughViz):
        ids = {p.id for p in viz.parts}
        ok = (
            2 <= len(viz.parts) <= 4 and len(ids) == len(viz.parts) and 2 <= len(viz.steps) <= 8
            and all(s.source in ids and s.target in ids and s.title.strip() for s in viz.steps)
        )
    elif isinstance(viz, m.FormulaViz):
        ok = _usable_formula(viz)
    elif isinstance(viz, m.ConvolutionViz):
        ok = (
            3 <= viz.input <= 12 and 1 <= viz.kernel <= 7 and 1 <= viz.stride <= 4
            and 0 <= viz.padding <= 3 and viz.kernel <= viz.input + 2 * viz.padding
        )
    elif isinstance(viz, m.GradientViz):
        ok = 0.001 <= viz.learning_rate <= 1.5 and -3 <= viz.start <= 3
    elif isinstance(viz, m.AttentionViz):
        ok = 2 <= len(viz.tokens) <= 8 and all(0 < len(t) <= 20 for t in viz.tokens) and 0.1 <= viz.temperature <= 5
    else:
        ok = False
    return viz if ok else None


# --- Whole responses ------------------------------------------------------


def check_explanation(draft: m.ExplanationDraft, doc: m.Doc) -> m.Explanation:
    calculations = []
    for calc in draft.calculations:
        try:
            calculations.append(m.Calculation(**calc.model_dump(), result=evaluate(calc.expression)))
        except ValueError:
            continue
    viz = valid_visualization(draft.visualization)
    if isinstance(viz, m.WalkthroughViz):
        known = {b.id for b in doc.blocks}
        steps = [s if s.block_id in known else s.model_copy(update={"block_id": None}) for s in viz.steps]
        viz = viz.model_copy(update={"steps": steps})
    return m.Explanation(
        title=draft.title,
        summary=draft.summary,
        segments=ground_segments(draft.segments, doc),
        visualization=viz,
        calculations=calculations,
        uncertainties=draft.uncertainties,
    )


def check_concepts(draft: m.Concepts, doc: m.Doc) -> m.Concepts:
    """Remove unknown ids and order concepts so prerequisites come first."""
    block_ids = {b.id for b in doc.blocks}
    by_id: dict[str, m.Concept] = {}
    for c in draft.concepts:
        by_id.setdefault(c.id, c)
    for cid, c in by_id.items():
        by_id[cid] = c.model_copy(update={
            "prerequisites": [p for p in c.prerequisites if p in by_id and p != cid],
            "block_ids": [b for b in c.block_ids if b in block_ids],
        })

    ordered: list[m.Concept] = []
    done: set[str] = set()
    remaining = list(by_id.values())
    while remaining:
        # Take the first concept that is ready; on a cycle, just take the first.
        nxt = next((c for c in remaining if done.issuperset(c.prerequisites)), remaining[0])
        remaining.remove(nxt)
        ordered.append(nxt)
        done.add(nxt.id)
    return m.Concepts(concepts=ordered)


def check_quiz(draft: m.QuizDraft, doc: m.Doc) -> m.Quiz:
    """Keep only questions whose answer key is backed by the page or by computation."""
    questions = []
    for q in draft.questions:
        refs = verified_refs(q.refs, doc)
        numeric = None
        if q.type == "numerical":
            try:
                numeric = evaluate(q.expression or "")
            except ValueError:
                continue
        elif q.type == "multiple_choice":
            if len(q.choices) < 2 or q.correct_index is None or not 0 <= q.correct_index < len(q.choices):
                continue
        if not refs and numeric is None:
            continue
        data = q.model_dump(exclude={"expression", "refs"})
        if q.type != "multiple_choice":
            data.update(choices=[], correct_index=None)
        questions.append(m.Question(**data, numeric_answer=numeric, refs=refs))
    return m.Quiz(questions=questions)
