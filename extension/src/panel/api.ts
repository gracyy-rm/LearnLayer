import type { Answer, Concept, Doc, Explanation, Grade, Question, Target } from "../shared/types";

import { scopeDoc } from "../storage/session";

const BASE = "http://127.0.0.1:8000";

/** Longer than the backend's own limit, so its clearer error message normally arrives first. */
const TIMEOUT_MS = 180_000;
const active = new Set<AbortController>();

/** Stops every request the user is waiting for. */
export function cancelRequests() {
  active.forEach((c) => c.abort(new Error("Cancelled.")));
}

async function post<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  const controller = new AbortController();
  // Health checks run in the background and must survive the Cancel button.
  if (path !== "/health") active.add(controller);
  const timer = setTimeout(() => controller.abort(new Error("No answer after 3 minutes. Retry in a moment.")), TIMEOUT_MS);
  try {
    response = await fetch(BASE + path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-learnlayer": "1" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    if (controller.signal.aborted) throw controller.signal.reason;
    throw new Error("The LearnLayer backend isn't running. Double-click start-backend.bat in the LearnLayer folder, then retry.");
  } finally {
    clearTimeout(timer);
    active.delete(controller);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : `Request failed (${response.status}).`;
    throw new Error(detail);
  }
  return data as T;
}

export const api = {
  health: () => post<{ provider: string; model: string }>("/health", {}),
  concepts: (doc: Doc) => post<{ concepts: Concept[] }>("/concepts", { doc }),
  explain: (doc: Doc, target: Target, learner_notes = "") => post<Explanation>("/explain", { doc: scopeDoc(doc, target.block_ids), target, learner_notes }),
  followup: (doc: Doc, block_ids: string[], history: { role: "user" | "assistant"; text: string }[], question: string) =>
    post<Answer>("/followup", { doc: scopeDoc(doc, block_ids), history, question }),
  quiz: (doc: Doc, topic: string, block_ids: string[], count: number, learner_notes = "") =>
    post<{ questions: Question[] }>("/quiz", { doc: scopeDoc(doc, block_ids), topic, block_ids, count, learner_notes }),
  grade: (question: string, reference_answer: string, answer: string) =>
    post<Grade>("/grade", { question, reference_answer, answer }),
};
