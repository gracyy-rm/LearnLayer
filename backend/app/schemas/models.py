"""Request and response shapes. Mirrors extension/src/shared/types.ts.

Models named *Draft are what the AI returns. Code checks them and builds the public model.
"""
from typing import Literal, Union

from pydantic import BaseModel, Field


class BlockMeta(BaseModel):
    level: int | None = None
    caption: str | None = None
    imageUrl: str | None = None
    unreadable: bool | None = None


class Block(BaseModel):
    id: str
    type: Literal["heading", "paragraph", "list", "equation", "figure", "table", "code"]
    text: str
    sectionPath: list[str] = []
    anchor: str = ""
    meta: BlockMeta | None = None


class Doc(BaseModel):
    url: str
    title: str
    author: str | None = None
    blocks: list[Block]
    contentHash: str = ""


class Image(BaseModel):
    media_type: Literal["image/jpeg", "image/png"]
    data: str = Field(max_length=7_000_000)


class Target(BaseModel):
    kind: Literal["selection", "block", "concept", "image"]
    text: str | None = None
    block_ids: list[str] = []
    image: Image | None = None


# --- Explanations ---------------------------------------------------------


class Ref(BaseModel):
    block_id: str
    quote: str


class Segment(BaseModel):
    section: Literal["what", "why", "how", "connections", "example", "limitations", "answer"]
    kind: Literal["source", "explanation", "background"]
    claim_type: Literal["result", "hypothesis", "interpretation", "future_work", "none"]
    text: str
    refs: list[Ref]


class ConvolutionViz(BaseModel):
    type: Literal["convolution"]
    from_page: bool
    input: int
    kernel: int
    stride: int
    padding: int


class GradientViz(BaseModel):
    type: Literal["gradient_descent"]
    from_page: bool
    preset: Literal["quadratic", "double_well", "ravine"]
    learning_rate: float
    start: float


class AttentionViz(BaseModel):
    type: Literal["attention"]
    from_page: bool
    tokens: list[str]
    temperature: float
    causal: bool


class Part(BaseModel):
    id: str
    label: str


class Step(BaseModel):
    title: str
    source: str
    target: str
    message: str
    what: str
    why: str
    block_id: str | None


class WalkthroughViz(BaseModel):
    """An animated diagram: who is involved, what passes between them, and why."""
    type: Literal["walkthrough"]
    from_page: bool
    title: str
    analogy: str
    parts: list[Part]
    steps: list[Step]
    takeaway: str


class Variable(BaseModel):
    name: str
    label: str
    meaning: str
    min: float
    max: float
    step: float
    default: float


class FormulaViz(BaseModel):
    """A formula from the content with a slider for each quantity."""
    type: Literal["formula"]
    from_page: bool
    title: str
    meaning: str
    result_label: str
    expression: str
    variables: list[Variable]


Visualization = Union[WalkthroughViz, FormulaViz, ConvolutionViz, GradientViz, AttentionViz]


class CalculationDraft(BaseModel):
    label: str
    expression: str


class Calculation(CalculationDraft):
    result: float


class ExplanationDraft(BaseModel):
    title: str
    summary: str
    segments: list[Segment]
    visualization: Union[WalkthroughViz, FormulaViz] | None  # two kinds, so the model has less to choose from
    calculations: list[CalculationDraft]
    uncertainties: list[str]


class Explanation(BaseModel):
    title: str
    summary: str
    segments: list[Segment]
    visualization: Visualization | None
    calculations: list[Calculation]
    uncertainties: list[str]


class Answer(BaseModel):
    segments: list[Segment]
    uncertainties: list[str]


# --- Concepts -------------------------------------------------------------


class Concept(BaseModel):
    id: str
    name: str
    summary: str
    prerequisites: list[str]
    block_ids: list[str]


class Concepts(BaseModel):
    concepts: list[Concept]


# --- Quizzes --------------------------------------------------------------


class QuestionDraft(BaseModel):
    type: Literal["multiple_choice", "numerical", "short_answer", "code"]
    prompt: str
    choices: list[str]
    correct_index: int | None
    expression: str | None
    reference_answer: str
    explanation: str
    refs: list[Ref]


class QuizDraft(BaseModel):
    questions: list[QuestionDraft]


class Question(BaseModel):
    type: Literal["multiple_choice", "numerical", "short_answer", "code"]
    prompt: str
    choices: list[str]
    correct_index: int | None
    numeric_answer: float | None
    reference_answer: str
    explanation: str
    refs: list[Ref]


class Quiz(BaseModel):
    questions: list[Question]


class Grade(BaseModel):
    verdict: Literal["correct", "partial", "incorrect"]
    feedback: str


# --- Requests -------------------------------------------------------------


class ConceptsRequest(BaseModel):
    doc: Doc


class ExplainRequest(BaseModel):
    doc: Doc
    target: Target
    learner_notes: str = Field("", max_length=4000)


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=20_000)


class FollowupRequest(BaseModel):
    doc: Doc
    history: list[Turn] = Field(default_factory=list, max_length=40)
    question: str = Field(min_length=1, max_length=4000)


class QuizRequest(BaseModel):
    doc: Doc
    topic: str = Field(max_length=2000)
    block_ids: list[str] = []
    count: int = Field(4, ge=1, le=5)
    learner_notes: str = Field("", max_length=4000)


class GradeRequest(BaseModel):
    question: str = Field(max_length=4000)
    reference_answer: str = Field(max_length=4000)
    answer: str = Field(min_length=1, max_length=8000)
