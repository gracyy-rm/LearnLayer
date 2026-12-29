import { useState } from "react";
import type { Question } from "../shared/types";
import { learnerNotes } from "../storage/session";
import { api } from "./api";
import { RichText } from "./RichText";
import { SourceRef } from "./Segments";
import type { TopicProps } from "./TopicView";

/** Accepts answers like "4", "0.25" or "1/4". */
export function numericMatch(answer: string, expected: number): boolean {
  const match = answer.trim().match(/^(-?\d*\.?\d+(?:e-?\d+)?)(?:\s*\/\s*(\d*\.?\d+))?$/i);
  if (!match) return false;
  const value = Number(match[1]) / Number(match[2] ?? 1);
  return Math.abs(value - expected) <= Math.max(1e-6, Math.abs(expected) * 0.01);
}

function Item(props: TopicProps & { question: Question; index: number }) {
  const { question: q, index, topic, update, onShow, run, busy } = props;
  const [draft, setDraft] = useState("");
  const attempt = topic.attempts.find((a) => a.question === index);
  const flagged = topic.flagged.includes(index);

  const record = (answer: string, correct: boolean, feedback: string) =>
    update((t) => ({ ...t, attempts: [...t.attempts, { question: index, answer, correct, feedback }] }));

  const submit = (answer: string) => {
    if (q.type === "multiple_choice") record(answer, Number(answer) === q.correct_index, "");
    else if (q.type === "numerical") record(answer, numericMatch(answer, q.numeric_answer!), "");
    else
      run("Checking your answer…", async () => {
        const grade = await api.grade(q.prompt, q.reference_answer, answer);
        record(answer, grade.verdict === "correct", grade.feedback);
      });
  };

  return (
    <div className="card question">
      <p><strong>{index + 1}.</strong> <RichText text={q.prompt} /></p>
      {q.type === "multiple_choice" ? (
        q.choices.map((choice, i) => (
          <button
            key={i}
            className={`choice ${attempt && i === q.correct_index ? "right" : ""} ${attempt && Number(attempt.answer) === i && !attempt.correct ? "wrong" : ""}`}
            disabled={!!attempt}
            onClick={() => submit(String(i))}
          >
            <RichText text={choice} />
          </button>
        ))
      ) : (
        <form className="row" onSubmit={(e) => (e.preventDefault(), draft.trim() && submit(draft.trim()))}>
          {q.type === "numerical" ? (
            <input type="text" inputMode="decimal" value={attempt?.answer ?? draft} disabled={!!attempt} placeholder="A number" onChange={(e) => setDraft(e.target.value)} />
          ) : (
            <textarea rows={3} maxLength={8000} value={attempt?.answer ?? draft} disabled={!!attempt} placeholder="Your answer" onChange={(e) => setDraft(e.target.value)} />
          )}
          {!attempt && <button disabled={busy || !draft.trim()}>Check</button>}
        </form>
      )}

      {attempt && (
        <div className="feedback">
          <p className={attempt.correct ? "good" : "bad"}>{attempt.correct ? "Correct" : "Not quite"}</p>
          {attempt.feedback && <p><RichText text={attempt.feedback} /></p>}
          {q.type === "numerical" && <p>Answer: <strong>{Number(q.numeric_answer!.toPrecision(10))}</strong></p>}
          {(q.type === "short_answer" || q.type === "code") && <p>Reference answer: <RichText text={q.reference_answer} /></p>}
          <p><RichText text={q.explanation} /></p>
          {q.refs.map((r, i) => <SourceRef key={i} source={r} onShow={onShow} />)}
          <button className="link" disabled={flagged} onClick={() => update((t) => ({ ...t, flagged: [...t.flagged, index] }))}>
            {flagged ? "Reported: not counted in your score" : "Report this question"}
          </button>
        </div>
      )}
    </div>
  );
}

export function Quiz(props: TopicProps) {
  const { session, topic, update, run, busy } = props;
  const last = topic.attempts[topic.attempts.length - 1];
  const struggling = last && !last.correct && !topic.flagged.includes(last.question);
  const unanswered = topic.questions.some((_, i) => !topic.attempts.some((a) => a.question === i));
  const name = topic.explanation?.title || topic.name;

  const generate = (count: number, notes: string, label: string) =>
    run(label, async () => {
      const { questions } = await api.quiz(session.doc, name, topic.block_ids, count, notes);
      update((t) => ({ ...t, questions: [...t.questions, ...questions] }));
    });

  const simpler = () =>
    run("Finding the missing piece…", async () => {
      const notes = learnerNotes(session, topic);
      const explanation = await api.explain(
        session.doc,
        { kind: "concept", text: `The prerequisite idea behind "${name}" that this learner is missing. Use a simpler example.`, block_ids: topic.block_ids },
        notes,
      );
      const { questions } = await api.quiz(session.doc, explanation.title, topic.block_ids, 1, notes);
      update((t) => ({
        ...t,
        chat: [...t.chat, { question: `Let's step back: ${explanation.title}`, answer: explanation }],
        questions: [...t.questions, ...questions],
      }));
    });

  return (
    <>
      {topic.questions.map((q, i) => <Item key={`${topic.id}-${i}`} {...props} question={q} index={i} />)}
      {struggling && (
        <>
          <button className="primary" disabled={busy} onClick={simpler}>Explain what I'm missing</button>
          <p className="muted">The simpler explanation appears under the Ask tab, with one new question here.</p>
        </>
      )}
      {!unanswered && (
        <button className="primary" disabled={busy} onClick={() => generate(4, learnerNotes(session, topic), "Writing questions…")}>
          {topic.questions.length ? "More questions" : "Quiz me"}
        </button>
      )}
    </>
  );
}
