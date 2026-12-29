import { useEffect, useMemo, useState } from "react";
import type { Visualization as Spec } from "../shared/types";
import { Formula } from "./Formula";
import { Walkthrough } from "./Walkthrough";
import { attention, convolve, descend, outputSize, PRESETS, toyEmbedding, type Grid, type Preset } from "./math";

type Of<T extends Spec["type"]> = Extract<Spec, { type: T }>;

const show = (v: number) => (Math.abs(v) >= 1000 ? v.toExponential(1) : Number(v.toFixed(3)).toString());

export function Slider(props: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 1}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      <output>{Number(props.value.toPrecision(6))}</output>
    </label>
  );
}

/** Play, pause, step and reset over a sequence of `length` frames. */
export function useFrames(length: number, key: string, delay = 500) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    setFrame(0);
    setPlaying(false);
  }, [key]);
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setFrame((f) => Math.min(f + 1, length - 1)), delay);
    return () => clearInterval(timer);
  }, [playing, length, delay]);
  useEffect(() => {
    if (frame >= length - 1) setPlaying(false);
  }, [frame, length]);

  const controls = (
    <div className="row">
      <button onClick={() => { if (frame >= length - 1) setFrame(0); setPlaying(!playing); }}>
        {playing ? "Pause" : "Play"}
      </button>
      <button onClick={() => setFrame(Math.max(0, frame - 1))} disabled={frame === 0}>Back</button>
      <button onClick={() => setFrame(Math.min(length - 1, frame + 1))} disabled={frame >= length - 1}>Step</button>
      <button onClick={() => { setFrame(0); setPlaying(false); }}>Reset</button>
      <span className="muted">{length ? Math.min(frame, length - 1) + 1 : 0} / {length}</span>
    </div>
  );
  const jump = (to: number) => {
    setPlaying(false);
    setFrame(to);
  };
  return { frame: Math.min(frame, Math.max(0, length - 1)), controls, jump };
}

const KERNELS = {
  "vertical edge": (k: number) => grid(k, (_, c) => Math.sign(c - (k - 1) / 2)),
  "horizontal edge": (k: number) => grid(k, (r) => Math.sign(r - (k - 1) / 2)),
  sum: (k: number) => grid(k, () => 1),
  identity: (k: number) => grid(k, (r, c) => (r === Math.floor(k / 2) && c === Math.floor(k / 2) ? 1 : 0)),
};
const grid = (n: number, value: (r: number, c: number) => number): Grid =>
  Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => value(r, c)));
const sample = (n: number) => grid(n, (r, c) => (c >= n / 2 ? 9 : (r + c) % 3));

function GridView({ label, values, cell }: { label: string; values: (number | null)[][]; cell: (r: number, c: number) => string }) {
  return (
    <figure className="grid">
      <figcaption>{label}</figcaption>
      <table>
        <tbody>
          {values.map((line, r) => (
            <tr key={r}>
              {line.map((v, c) => <td key={c} className={cell(r, c)}>{v ?? ""}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

function Convolution({ spec }: { spec: Of<"convolution"> }) {
  const [n, setN] = useState(spec.input);
  const [k, setK] = useState(spec.kernel);
  const [s, setS] = useState(spec.stride);
  const [p, setP] = useState(spec.padding);
  const [preset, setPreset] = useState<keyof typeof KERNELS>("vertical edge");
  const [kernel, setKernel] = useState<Grid>(() => KERNELS["vertical edge"](spec.kernel));
  const choose = (name: keyof typeof KERNELS, size: number) => {
    setPreset(name);
    setK(size);
    setKernel(KERNELS[name](size));
  };

  const input = useMemo(() => sample(n), [n]);
  const { padded, size, steps } = useMemo(() => convolve(input, kernel, s, p), [input, kernel, s, p]);
  const { frame, controls } = useFrames(steps.length, `${n},${k},${s},${p},${JSON.stringify(kernel)}`);
  const step = steps[frame];
  const inWindow = (r: number, c: number) => step && r >= step.top && r < step.top + k && c >= step.left && c < step.left + k;
  const isPadding = (r: number, c: number) => r < p || c < p || r >= n + p || c >= n + p;
  const output = grid(size, () => 0).map((line, r) => line.map((_, c) => (r * size + c <= frame ? steps[r * size + c].sum : null)));

  return (
    <div>
      <Slider label="Input size n" value={n} min={3} max={12} onChange={setN} />
      <Slider label="Kernel size k" value={k} min={1} max={7} onChange={(v) => choose(preset, v)} />
      <Slider label="Stride s" value={s} min={1} max={4} onChange={setS} />
      <Slider label="Padding p" value={p} min={0} max={3} onChange={setP} />
      <label className="slider">
        <span>Kernel values</span>
        <select value={preset} onChange={(e) => choose(e.target.value as keyof typeof KERNELS, k)}>
          {Object.keys(KERNELS).map((name) => <option key={name}>{name}</option>)}
        </select>
      </label>
      <p className="formula">
        Output size = ⌊(n + 2p − k) / s⌋ + 1 = ⌊({n} + {2 * p} − {k}) / {s}⌋ + 1 ={" "}
        <strong>{outputSize(n, k, s, p) ?? "undefined: the kernel is larger than the padded input"}</strong>
      </p>
      <div className="grids">
        <GridView label="Input (with padding)" values={padded}
          cell={(r, c) => [inWindow(r, c) ? "active" : "", isPadding(r, c) ? "pad" : ""].join(" ")} />
        <figure className="grid">
          <figcaption>Kernel (click to edit)</figcaption>
          <table>
            <tbody>
              {kernel.map((line, r) => (
                <tr key={r}>
                  {line.map((v, c) => (
                    <td key={c}>
                      <button className="cell" title="Cycle -1, 0, 1"
                        onClick={() => setKernel(kernel.map((l, i) => l.map((w, j) => (i === r && j === c ? (w >= 1 ? -1 : w + 1) : w))))}>
                        {v}
                      </button>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </figure>
        <GridView label="Feature map" values={output} cell={(r, c) => (step && step.row === r && step.col === c ? "active" : "")} />
      </div>
      {step && (
        <>
          {controls}
          <p className="formula">
            {step.terms.length <= 9 ? step.terms.map(([x, w]) => `${x}×${w < 0 ? `(${w})` : w}`).join(" + ") + " = " : "Sum of products = "}
            <strong>{step.sum}</strong>
          </p>
        </>
      )}
      <p className="muted">Input values are an example. Like deep learning libraries, this does not flip the kernel.</p>
    </div>
  );
}

function GradientDescent({ spec }: { spec: Of<"gradient_descent"> }) {
  const [preset, setPreset] = useState<Preset>(spec.preset);
  const [rate, setRate] = useState(spec.learning_rate);
  const [start, setStart] = useState(spec.start);
  const { path, diverged } = useMemo(() => descend(preset, rate, start), [preset, rate, start]);
  const { frame, controls } = useFrames(path.length, `${preset},${rate},${start}`);
  const fn = PRESETS[preset];
  const visited = path.slice(0, frame + 1);
  const now = path[frame];

  const W = 320, H = 200;
  let chart;
  if (fn.dims === 1) {
    const xs = Array.from({ length: 121 }, (_, i) => -3 + i / 20);
    const ys = xs.map((x) => fn.f([x]));
    const min = Math.min(...ys), max = preset === "double_well" ? 20 : Math.max(...ys);
    const px = (x: number) => ((x + 3) / 6) * W;
    const py = (y: number) => H - 10 - ((y - min) / (max - min)) * (H - 20);
    chart = (
      <>
        <polyline className="curve" points={xs.map((x, i) => `${px(x)},${py(ys[i])}`).join(" ")} />
        <polyline className="trail" points={visited.map((s) => `${px(s.x[0])},${py(s.loss)}`).join(" ")} />
        <circle className="dot" cx={px(now.x[0])} cy={py(now.loss)} r={5} />
      </>
    );
  } else {
    const px = (x: number) => W / 2 + x * 45;
    const py = (y: number) => H / 2 - y * 45;
    chart = (
      <>
        {[0.5, 2, 5, 10, 20, 35].map((level) => (
          <ellipse key={level} className="curve" cx={W / 2} cy={H / 2} rx={Math.sqrt(level) * 45} ry={Math.sqrt(level / 10) * 45} />
        ))}
        <polyline className="trail" points={visited.map((s) => `${px(s.x[0])},${py(s.x[1])}`).join(" ")} />
        <circle className="dot" cx={px(now.x[0])} cy={py(now.x[1])} r={5} />
      </>
    );
  }

  return (
    <div>
      <label className="slider">
        <span>Function</span>
        <select value={preset} onChange={(e) => setPreset(e.target.value as Preset)}>
          {Object.entries(PRESETS).map(([key, p]) => <option key={key} value={key}>{p.label}</option>)}
        </select>
      </label>
      <Slider label="Learning rate" value={rate} min={0.001} max={1.5} step={0.001} onChange={setRate} />
      <Slider label="Start x" value={start} min={-3} max={3} step={0.1} onChange={setStart} />
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Gradient descent on ${fn.label}`}>{chart}</svg>
      {controls}
      <p className="formula">
        step {frame}: {now.x.map((v, i) => `${"xy"[i]} = ${show(v)}`).join(", ")}, loss = <strong>{show(now.loss)}</strong>
      </p>
      {diverged && <p className="warn">Diverged: each step overshoots by more than the last. Try a smaller learning rate.</p>}
    </div>
  );
}

function Attention({ spec }: { spec: Of<"attention"> }) {
  const [text, setText] = useState(spec.tokens.join(" "));
  const [temperature, setTemperature] = useState(spec.temperature);
  const [causal, setCausal] = useState(spec.causal);
  const [query, setQuery] = useState(0);
  const tokens = text.split(/\s+/).filter(Boolean).slice(0, 8);
  const vectors = tokens.map(toyEmbedding);
  const result = tokens.length ? attention(vectors, temperature, causal) : null;
  const q = Math.min(query, tokens.length - 1);

  return (
    <div>
      <label className="slider">
        <span>Tokens (up to 8)</span>
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <Slider label="Temperature" value={temperature} min={0.1} max={5} step={0.1} onChange={setTemperature} />
      <label className="row"><input type="checkbox" checked={causal} onChange={(e) => setCausal(e.target.checked)} /> Causal mask (no looking ahead)</label>
      {result && (
        <>
          <p className="muted">Click a row to see how that token attends to the others.</p>
          <table className="heatmap">
            <thead><tr><th />{tokens.map((t, i) => <th key={i}>{t}</th>)}</tr></thead>
            <tbody>
              {tokens.map((t, i) => (
                <tr key={i} className={i === q ? "selected" : ""} onClick={() => setQuery(i)}>
                  <th>{t}</th>
                  {result.weights[i].map((w, j) => (
                    <td key={j} style={{ background: `rgba(79, 70, 229, ${w})`, color: w > 0.5 ? "#fff" : "inherit" }}>{w.toFixed(2)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="heatmap">
            <thead><tr><th>“{tokens[q]}” →</th><th>q·k / √d</th><th>weight</th></tr></thead>
            <tbody>
              {tokens.map((t, j) => (
                <tr key={j}>
                  <th>{t}</th>
                  <td>{causal && j > q ? "masked" : result.scores[q][j].toFixed(2)}</td>
                  <td>{result.weights[q][j].toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <p className="muted"><strong>Illustrative.</strong> Each token gets a made-up vector, so these weights say nothing about real word meaning. The calculation is the real one.</p>
    </div>
  );
}

export const DEFAULTS: Spec[] = [
  { type: "convolution", from_page: false, input: 6, kernel: 3, stride: 1, padding: 0 },
  { type: "gradient_descent", from_page: false, preset: "quadratic", learning_rate: 0.1, start: 2 },
  { type: "attention", from_page: false, tokens: ["the", "cat", "sat", "down"], temperature: 1, causal: false },
];

export const TITLES: Record<Spec["type"], string> = {
  walkthrough: "How it works",
  formula: "Try the formula",
  convolution: "Convolution",
  gradient_descent: "Gradient descent",
  attention: "Attention",
};

export function Visualization({ spec, onShowBlock }: { spec: Spec; onShowBlock?: (blockId: string) => void }) {
  return (
    <section className="card viz">
      <h3>
        {"title" in spec ? spec.title : TITLES[spec.type]} <span className="tag">{spec.from_page ? "based on the page" : "example values"}</span>
      </h3>
      {spec.type === "walkthrough" && <Walkthrough spec={spec} onShowBlock={onShowBlock} />}
      {spec.type === "formula" && <Formula spec={spec} />}
      {!(spec.type in TITLES) && <p className="muted">This diagram was made by an older version. Press ↻ Explain again for a new one.</p>}
      {spec.type === "convolution" && <Convolution spec={spec} />}
      {spec.type === "gradient_descent" && <GradientDescent spec={spec} />}
      {spec.type === "attention" && <Attention spec={spec} />}
    </section>
  );
}
