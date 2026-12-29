// A formula from the content, with sliders. The AI supplies data only, never code.
import { useState } from "react";
import type { Visualization as Spec } from "../shared/types";
import { evaluate } from "./expression";
import { Slider } from "./Visualization";

type Of<T extends Spec["type"]> = Extract<Spec, { type: T }>;

const show = (v: number) => (!Number.isFinite(v) ? "undefined" : Number(v.toPrecision(6)).toString());

const substitute = (expression: string, values: Record<string, number>) =>
  expression.replace(/[A-Za-z_]\w*/g, (name) => (Object.prototype.hasOwnProperty.call(values, name) ? show(values[name]) : name));

/** Says in words what the graph shows. */
function trend(ys: number[], input: string, output: string): string {
  const steps = ys.slice(1).map((y, i) => y - ys[i]);
  const up = steps.some((d) => d > 1e-9), down = steps.some((d) => d < -1e-9);
  if (up && down) return `As ${input} increases, ${output} goes both up and down.`;
  if (!up && !down) return `Changing ${input} does not change ${output} here.`;
  return `As ${input} increases, ${output} ${up ? "goes up" : "goes down"}.`;
}

export function Formula({ spec }: { spec: Of<"formula"> }) {
  const [values, setValues] = useState(() => Object.fromEntries(spec.variables.map((v) => [v.name, v.default])));
  const [axis, setAxis] = useState(spec.variables[0].name);
  const compute = (with_: Record<string, number>) => {
    try {
      return evaluate(spec.expression, with_);
    } catch {
      return NaN;
    }
  };
  const result = compute(values);
  const across = spec.variables.find((v) => v.name === axis)!;

  const W = 320, H = 170;
  const count = Math.min(101, Math.floor((across.max - across.min) / across.step) + 1);
  const xs = Array.from({ length: count }, (_, i) => across.min + (i * (across.max - across.min)) / Math.max(1, count - 1));
  const points = xs.map((x) => ({ x, y: compute({ ...values, [axis]: x }) })).filter((p) => Number.isFinite(p.y));
  const low = Math.min(...points.map((p) => p.y)), high = Math.max(...points.map((p) => p.y));
  const px = (x: number) => 8 + ((x - across.min) / (across.max - across.min)) * (W - 16);
  const py = (y: number) => (high === low ? H / 2 : H - 8 - ((y - low) / (high - low)) * (H - 16));

  return (
    <div>
      {spec.meaning && <p className="idea">{spec.meaning}</p>}
      <p className="muted">Drag a slider and watch the result change.</p>
      {spec.variables.map((v) => (
        <div key={v.name}>
          <Slider label={v.label} value={values[v.name]} min={v.min} max={v.max} step={v.step}
            onChange={(x) => setValues({ ...values, [v.name]: x })} />
          {v.meaning && <p className="muted hint">{v.meaning}</p>}
        </div>
      ))}
      <p className="result">
        {spec.result_label}: <strong>{show(result)}</strong>
      </p>
      <p className="muted">
        With your numbers: <code>{substitute(spec.expression, values)}</code> = <code>{show(result)}</code>
      </p>
      {points.length > 1 && (
        <>
          <label className="slider">
            <span>Graph against</span>
            <select value={axis} onChange={(e) => setAxis(e.target.value)}>
              {spec.variables.map((v) => <option key={v.name} value={v.name}>{v.label}</option>)}
            </select>
          </label>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${spec.result_label} against ${across.label}`}>
            <polyline className="trail" points={points.map((p) => `${px(p.x)},${py(p.y)}`).join(" ")} />
            {Number.isFinite(result) && <circle className="dot" cx={px(values[axis])} cy={py(result)} r={5} />}
          </svg>
          <p className="idea">{trend(points.map((p) => p.y), across.label, spec.result_label)}</p>
          <p className="muted">
            {across.label} from {show(across.min)} to {show(across.max)}; result from {show(low)} to {show(high)}.
          </p>
        </>
      )}
      <p className="muted">Formula transcribed by AI. Check it against the page.</p>
    </div>
  );
}
