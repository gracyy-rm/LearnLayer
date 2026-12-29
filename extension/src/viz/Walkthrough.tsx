// An animated diagram of parts passing things to each other. The AI supplies data only, never code.
import type { Visualization as Spec } from "../shared/types";
import { useFrames } from "./Visualization";

type Walk = Extract<Spec, { type: "walkthrough" }>;

const W = 360, TOP = 44, ROW = 46;

export function Walkthrough({ spec, onShowBlock }: { spec: Walk; onShowBlock?: (blockId: string) => void }) {
  const { frame, controls, jump } = useFrames(spec.steps.length, spec.title, 3500);
  const step = spec.steps[frame];
  const column = W / spec.parts.length;
  const x = (id: string) => (spec.parts.findIndex((p) => p.id === id) + 0.5) * column;
  const height = TOP + spec.steps.length * ROW + 8;
  return (
    <div>
      {spec.analogy && <p className="idea"><strong>Think of it like this:</strong> {spec.analogy}</p>}

      <h4>Watch it happen</h4>
      <p className="muted">Press Play, or tap a line in the picture.</p>
      <svg className="stage" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={spec.title}>
        {spec.parts.map((p) => (
          <g key={p.id}>
            <line className="lifeline" x1={x(p.id)} x2={x(p.id)} y1={30} y2={height} />
            <rect className={p.id === step.source || p.id === step.target ? "part on" : "part"}
              x={x(p.id) - Math.min(column - 8, 110) / 2} y={2} width={Math.min(column - 8, 110)} height={28} rx={8} />
            <text x={x(p.id)} y={21}>{p.label}</text>
          </g>
        ))}
        {spec.steps.map((s, i) => {
          const y = TOP + i * ROW + 26;
          const from = x(s.source), to = x(s.target);
          const self = s.source === s.target;
          const way = to > from ? 1 : -1;
          const state = i === frame ? "now" : i < frame ? "done" : "later";
          // Keep labels of edge columns inside the picture.
          const half = Math.min(s.message.length * 3.3 + 12, W / 2);
          const middle = Math.min(W - half, Math.max(half, self ? from : (from + to) / 2));
          return (
            <g key={i} className={`move ${state}`} onClick={() => jump(i)}>
              <rect className="hit" x={0} y={y - 30} width={W} height={ROW} />
              {self ? (
                <circle cx={from} cy={y} r={7} />
              ) : (
                <>
                  <line x1={from} y1={y} x2={to - way * 8} y2={y} />
                  <polygon points={`${to},${y} ${to - way * 10},${y - 5} ${to - way * 10},${y + 5}`} />
                  {state === "now" && (
                    <circle key={frame} className="packet" cx={from} cy={y} r={5}>
                      <animate attributeName="cx" from={from} to={to} dur="1.2s" repeatCount="indefinite" />
                    </circle>
                  )}
                </>
              )}
              <text x={middle} y={y - 10}>{i + 1}. {state === "later" ? "?" : s.message}</text>
            </g>
          );
        })}
      </svg>
      {controls}

      <section className="now-card" aria-live="polite">
        <h4><span className="number">{frame + 1}</span> {step.title}</h4>
        <p>{step.what}</p>
        {step.why && <p><strong>Why:</strong> {step.why}</p>}
        {step.block_id && onShowBlock && (
          <button className="link" onClick={() => onShowBlock(step.block_id!)}>Show on page ↗</button>
        )}
      </section>

      {frame === spec.steps.length - 1 && spec.takeaway && <p className="idea"><strong>Remember:</strong> {spec.takeaway}</p>}
      <p className="muted">Drawn by AI. Check it against the page.</p>
    </div>
  );
}
