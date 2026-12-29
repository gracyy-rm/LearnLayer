import type { Ref } from "../shared/types";
import { score, status, type Session, type Status } from "../storage/session";
import { RichText } from "./RichText";
import { SourceRef } from "./Segments";

const ORDER: Status[] = ["needs practice", "explored", "understood", "not started"];

export function Summary({ session, openTopic, onShow }: { session: Session; openTopic: (id: string) => void; onShow: (ref: Ref) => void }) {
  const { correct, total } = score(session);
  const done = new Set(session.topics.filter((t) => status(t) !== "not started").map((t) => t.id));
  const next = session.topics
    .filter((t) => !done.has(t.id) && (t.concept?.prerequisites ?? []).every((p) => done.has(p)))
    .slice(0, 3);
  // Takeaways are the first source-backed statement of each explored topic.
  const takeaways = session.topics.flatMap((t) => {
    const s = t.explanation?.segments.find((x) => x.kind === "source");
    return s ? [{ name: t.name, segment: s }] : [];
  });

  return (
    <>
      <h2>Session summary</h2>
      <p>{total ? `Quiz score: ${correct} of ${total}` : "No questions answered yet."}</p>
      {ORDER.map((state) => {
        const topics = session.topics.filter((t) => status(t) === state);
        if (!topics.length) return null;
        return (
          <div className="card" key={state}>
            <h4 className={`status ${state.replace(" ", "-")}`}>{state}</h4>
            {topics.map((t) => <button className="item" key={t.id} onClick={() => openTopic(t.id)}>{t.name}</button>)}
          </div>
        );
      })}
      {takeaways.length > 0 && (
        <div className="card">
          <h4>Takeaways</h4>
          {takeaways.map(({ name, segment }, i) => (
            <div key={i}>
              <p><strong>{name}:</strong> <RichText text={segment.text} /></p>
              {segment.refs.slice(0, 1).map((r, j) => <SourceRef key={j} source={r} onShow={onShow} />)}
            </div>
          ))}
        </div>
      )}
      {next.length > 0 && (
        <div className="card">
          <h4>Suggested next</h4>
          {next.map((t) => <button className="item" key={t.id} onClick={() => openTopic(t.id)}>{t.name}</button>)}
        </div>
      )}
    </>
  );
}
