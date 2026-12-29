import { useState } from "react";
import type { Ref } from "../shared/types";
import { learnerNotes, type Session, type Topic } from "../storage/session";
import { Visualization } from "../viz/Visualization";
import { api } from "./api";
import { Quiz } from "./Quiz";
import { RichText } from "./RichText";
import { Segments } from "./Segments";

export interface TopicProps {
  session: Session;
  topic: Topic;
  update: (change: (topic: Topic) => Topic) => void;
  onShow: (ref: Ref) => void;
  /** Runs a slow action with a spinner and a retryable error. */
  run: (label: string, action: () => Promise<void>) => void;
  busy: boolean;
}

export function TopicView(props: TopicProps) {
  const { session, topic, update, onShow, run, busy } = props;
  const [question, setQuestion] = useState("");
  const explanation = topic.explanation;
  const [tab, setTab] = useState<"read" | "try" | "quiz" | "ask">("read");

  const explain = () =>
    run("Explaining…", async () => {
      const result = await api.explain(session.doc, topic.target, learnerNotes(session, topic));
      update((t) => ({ ...t, explanation: result }));
    });

  const ask = () => {
    const text = question.trim();
    if (!text) return;
    run("Thinking…", async () => {
      const history = [
        { role: "assistant" as const, text: (explanation?.segments ?? []).map((s) => s.text).join("\n").slice(0, 20000) },
        ...topic.chat.flatMap((c) => [
          { role: "user" as const, text: c.question },
          { role: "assistant" as const, text: c.answer.segments.map((s) => s.text).join("\n").slice(0, 20000) },
        ]),
      ].slice(-30);
      const answer = await api.followup(session.doc, topic.block_ids, history, text);
      update((t) => ({ ...t, chat: [...t.chat, { question: text, answer }] }));
      setQuestion("");
    });
  };

  const tabs = [
    { id: "read" as const, label: "Explanation" },
    ...(explanation?.visualization ? [{ id: "try" as const, label: "Visualize" }] : []),
    { id: "quiz" as const, label: "Test me" },
    { id: "ask" as const, label: "Ask" },
  ];

  return (
    <>
      <h1>{explanation?.title || topic.name}</h1>
      {topic.target.kind === "selection" && topic.target.text && (
        <details className="selected">
          <summary>What you selected</summary>
          <blockquote>{topic.target.text}</blockquote>
        </details>
      )}

      {!explanation && !busy && (topic.target.kind !== "image" || topic.target.image) && (
        <button className="primary wide-button" onClick={explain}>Explain this</button>
      )}
      {!explanation && !busy && topic.target.kind === "image" && !topic.target.image && (
        <p className="muted">Right-click the diagram on the page again to explain it.</p>
      )}

      {explanation && (
        <>
          {!busy && (topic.target.kind !== "image" || topic.target.image) && (
            <button className="link" onClick={explain}>↻ Explain again</button>
          )}
          <div className="tabs sub" role="tablist">
            {tabs.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>

          {/* All panels stay mounted, so half-typed answers and slider positions survive switching. */}
          <div hidden={tab !== "read"}>
            {explanation.summary && (
              <section className="card short">
                <h4>In short</h4>
                <p><RichText text={explanation.summary} /></p>
              </section>
            )}
            <p className="muted">The coloured line shows where each statement comes from:</p>
            <p className="legend">
              <span className="source">From the page</span>
              <span className="explanation">Simplified by AI</span>
              <span className="background">Extra, unverified</span>
            </p>
            <Segments segments={explanation.segments} onShow={onShow} />
            {explanation.calculations.length > 0 && (
              <section className="card">
                <h4>Worked numbers <span className="tag">computed by LearnLayer</span></h4>
                {explanation.calculations.map((c, i) => (
                  <p key={i}>
                    <RichText text={c.label} />: <code>{c.expression}</code> = <strong>{Number(c.result.toPrecision(10))}</strong>
                  </p>
                ))}
              </section>
            )}
            {explanation.uncertainties.map((u, i) => <p key={i} className="warn">{u}</p>)}
            <button className="primary wide-button" onClick={() => setTab(explanation.visualization ? "try" : "quiz")}>
              {explanation.visualization ? "Next: see it visually →" : "Next: check your understanding →"}
            </button>
          </div>

          {explanation.visualization && (
            <div hidden={tab !== "try"}>
              <Visualization
                key={topic.id}
                spec={explanation.visualization}
                onShowBlock={(id) => {
                  const block = session.doc.blocks.find((b) => b.id === id);
                  if (block) onShow({ block_id: id, quote: block.text.slice(0, 200) });
                }}
              />
              <button className="primary wide-button" onClick={() => setTab("quiz")}>Next: check your understanding →</button>
            </div>
          )}

          <div hidden={tab !== "quiz"}>
            {!topic.questions.length && <p className="muted">A few questions to see whether it has clicked.</p>}
            <Quiz {...props} />
          </div>

          <div hidden={tab !== "ask"}>
            {!topic.chat.length && <p className="muted">Still unclear? Ask about anything on this topic.</p>}
            {topic.chat.map((c, i) => (
              <div className="card" key={i}>
                <p className="asked">{c.question}</p>
                <Segments segments={c.answer.segments} onShow={onShow} />
                {c.answer.uncertainties.map((u, j) => <p key={j} className="warn">{u}</p>)}
              </div>
            ))}
            <form className="row" onSubmit={(e) => (e.preventDefault(), ask())}>
              <input type="text" value={question} maxLength={4000} placeholder="Ask a follow-up question" onChange={(e) => setQuestion(e.target.value)} />
              <button disabled={busy || !question.trim()}>Ask</button>
            </form>
          </div>
        </>
      )}
    </>
  );
}
