import type { Ref, Segment } from "../shared/types";
import { RichText } from "./RichText";

const HEADINGS: Record<Segment["section"], string> = {
  what: "What is it?",
  why: "Why does it matter?",
  how: "How does it work?",
  connections: "How does it connect to the rest?",
  example: "Can I see an example?",
  limitations: "When does it not apply?",
  answer: "",
};
const KINDS = { source: "From the page", explanation: "Simplified by AI", background: "Extra, unverified" };

export function SourceRef({ source, onShow }: { source: Ref; onShow: (ref: Ref) => void }) {
  return (
    <button className="ref" onClick={() => onShow(source)} title="Show on the page">
      <span className="quote">“<RichText text={source.quote} />”</span>
      <span className="jump">Show on page ↗</span>
    </button>
  );
}

export function Segments({ segments, onShow }: { segments: Segment[]; onShow: (ref: Ref) => void }) {
  // One card per question, numbered so the reading order is obvious.
  const groups: Segment[][] = [];
  for (const s of segments) {
    const last = groups[groups.length - 1];
    if (last && last[0].section === s.section) last.push(s);
    else groups.push([s]);
  }
  return (
    <>
      {groups.map((group, i) => (
        <section key={i} className="card question-card">
          {HEADINGS[group[0].section] && (
            <h4><span className="number">{i + 1}</span> {HEADINGS[group[0].section]}</h4>
          )}
          {group.map((s, j) => (
            <div key={j} className={`segment ${s.kind}`}>
              <span className="tag">
                {KINDS[s.kind]}
                {s.claim_type !== "none" && ` · ${s.claim_type.replace("_", " ")}`}
              </span>
              <p><RichText text={s.text} /></p>
              {s.refs.map((r, k) => <SourceRef key={k} source={r} onShow={onShow} />)}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}
