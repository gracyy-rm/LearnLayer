// Mirrors backend/app/schemas/models.py. Keep the two in step.

export type BlockType = "heading" | "paragraph" | "list" | "equation" | "figure" | "table" | "code";

export interface Block {
  id: string;
  type: BlockType;
  text: string;
  sectionPath: string[];
  anchor: string;
  meta?: { level?: number; caption?: string; imageUrl?: string; unreadable?: boolean };
}

export interface Doc {
  url: string;
  title: string;
  author?: string;
  blocks: Block[];
  contentHash: string;
}

export interface Ref {
  block_id: string;
  quote: string;
}

export interface Segment {
  section: "what" | "why" | "how" | "connections" | "example" | "limitations" | "answer";
  kind: "source" | "explanation" | "background";
  claim_type: "result" | "hypothesis" | "interpretation" | "future_work" | "none";
  text: string;
  refs: Ref[];
}

export type Visualization =
  | {
      type: "walkthrough";
      from_page: boolean;
      title: string;
      analogy: string;
      parts: { id: string; label: string }[];
      steps: { title: string; source: string; target: string; message: string; what: string; why: string; block_id: string | null }[];
      takeaway: string;
    }
  | {
      type: "formula";
      from_page: boolean;
      title: string;
      meaning?: string;
      result_label: string;
      expression: string;
      variables: { name: string; label: string; meaning?: string; min: number; max: number; step: number; default: number }[];
    }
  | { type: "convolution"; from_page: boolean; input: number; kernel: number; stride: number; padding: number }
  | { type: "gradient_descent"; from_page: boolean; preset: "quadratic" | "double_well" | "ravine"; learning_rate: number; start: number }
  | { type: "attention"; from_page: boolean; tokens: string[]; temperature: number; causal: boolean };

export interface Calculation {
  label: string;
  expression: string;
  result: number;
}

export interface Explanation {
  title: string;
  summary?: string;
  segments: Segment[];
  visualization: Visualization | null;
  calculations: Calculation[];
  uncertainties: string[];
}

export interface Answer {
  segments: Segment[];
  uncertainties: string[];
}

export interface Concept {
  id: string;
  name: string;
  summary: string;
  prerequisites: string[];
  block_ids: string[];
}

export interface Question {
  type: "multiple_choice" | "numerical" | "short_answer" | "code";
  prompt: string;
  choices: string[];
  correct_index: number | null;
  numeric_answer: number | null;
  reference_answer: string;
  explanation: string;
  refs: Ref[];
}

export interface Grade {
  verdict: "correct" | "partial" | "incorrect";
  feedback: string;
}

export interface Target {
  kind: "selection" | "block" | "concept" | "image";
  text?: string;
  block_ids: string[];
  image?: { media_type: "image/jpeg" | "image/png"; data: string };
}

/** A request queued by the service worker for the panel to pick up. */
export interface Pending {
  tabId: number;
  kind: "focus" | "selection" | "image";
  text?: string;
  srcUrl?: string;
  screenshot?: string;
  rect?: { x: number; y: number; width: number; height: number; dpr: number };
  error?: string;
  at: number;
}

export type ContentRequest =
  | { type: "ping" }
  | { type: "extract" }
  | { type: "selection" }
  | { type: "locateImage"; srcUrl: string }
  | { type: "highlight"; url: string; blockId: string; anchor: string };
