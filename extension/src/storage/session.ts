// Session model, progress rules and IndexedDB persistence.
import type { Answer, Concept, Doc, Explanation, Question, Target } from "../shared/types";

export interface Topic {
  id: string;
  name: string;
  block_ids: string[];
  concept?: Concept;
  target: Target;
  explanation?: Explanation;
  chat: { question: string; answer: Answer }[];
  questions: Question[];
  /** Index into questions, outcome and time. */
  attempts: { question: number; correct: boolean; answer: string; feedback: string }[];
  flagged: number[];
}

export interface Session {
  id: string;
  doc: Doc;
  topics: Topic[];
  hasConcepts: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Status = "not started" | "explored" | "needs practice" | "understood";

const counted = (t: Topic) => t.attempts.filter((a) => !t.flagged.includes(a.question));

/** Last answer wrong: needs practice. Last two right: understood. */
export function status(topic: Topic): Status {
  const answers = counted(topic);
  if (answers.length && !answers[answers.length - 1].correct) return "needs practice";
  if (answers.length >= 2 && answers[answers.length - 2].correct) return "understood";
  return topic.explanation || answers.length ? "explored" : "not started";
}

export function score(session: Session) {
  const all = session.topics.flatMap(counted);
  return { correct: all.filter((a) => a.correct).length, total: all.length };
}

/** What the tutor should know about how this learner is doing. */
export function learnerNotes(session: Session, topic?: Topic): string {
  const struggling = session.topics.filter((t) => status(t) === "needs practice").map((t) => t.name);
  const missed = topic
    ? counted(topic).filter((a) => !a.correct).slice(-3).map((a) => `Missed: "${topic.questions[a.question]?.prompt}" answering "${a.answer}".`)
    : [];
  const lines = [...(struggling.length ? [`Struggling with: ${struggling.join(", ")}.`] : []), ...missed];
  return lines.join("\n").slice(0, 4000);
}

export function newTopic(id: string, name: string, target: Target, concept?: Concept): Topic {
  return { id, name, target, concept, block_ids: target.block_ids, chat: [], questions: [], attempts: [], flagged: [] };
}

/** Largest page sent to the AI in one request: roughly 60,000 tokens. */
export const MAX_CHARS = 240_000;

export const docSize = (doc: Doc) => doc.blocks.reduce((n, b) => n + b.text.length, 0);

/** For very large pages, keeps only the sections around the given blocks. */
export function scopeDoc(doc: Doc, blockIds: string[]): Doc {
  if (docSize(doc) <= MAX_CHARS) return doc;
  const section = (path: string[]) => path.slice(0, 2).join("/");
  const wanted = new Set(doc.blocks.filter((b) => blockIds.includes(b.id)).map((b) => section(b.sectionPath)));
  // The requested blocks come first, then their neighbours until the budget is full.
  const rank = (b: Doc["blocks"][number]) => (blockIds.includes(b.id) ? 0 : wanted.has(section(b.sectionPath)) ? 1 : 2);
  let used = 0;
  const keep = new Set<string>();
  for (const b of [...doc.blocks].sort((a, b) => rank(a) - rank(b))) {
    if (rank(b) === 2 && wanted.size) break;
    if (used + b.text.length > MAX_CHARS) continue;
    used += b.text.length;
    keep.add(b.id);
  }
  return { ...doc, blocks: doc.blocks.filter((b) => keep.has(b.id)) };
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("learnlayer", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("sessions", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("sessions", mode);
    const request = action(tx.objectStore("sessions"));
    tx.oncomplete = () => (db.close(), resolve(request.result as T));
    tx.onerror = () => (db.close(), reject(tx.error));
  });
}

/** Placeholder answers from demo mode must not survive into real use. Returns the same object if there are none. */
export function withoutDemoContent(session: Session): Session {
  const isDemo = (t: Topic) => !!t.explanation?.uncertainties.some((u) => u.startsWith("Demo mode:"));
  if (!session.topics.some(isDemo)) return session;
  const topics = session.topics
    .filter((t) => !isDemo(t) || !t.concept || !/^(First|Second) idea$/.test(t.name))
    .map((t) => (isDemo(t) ? { ...t, explanation: undefined, chat: [], questions: [], attempts: [], flagged: [] } : t));
  return { ...session, topics, hasConcepts: session.hasConcepts && topics.some((t) => t.concept) };
}

export const store = {
  save: (session: Session) => run<void>("readwrite", (s) => s.put(session)),
  get: (id: string) => run<Session | undefined>("readonly", (s) => s.get(id)),
  remove: (id: string) => run<void>("readwrite", (s) => s.delete(id)),
  list: async () =>
    (await run<Session[]>("readonly", (s) => s.getAll())).sort((a, b) => b.updatedAt - a.updatedAt),
};
