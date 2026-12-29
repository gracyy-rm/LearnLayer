// Pure calculations behind the visualizations. No AI output is ever used as a computed value.

export type Grid = number[][];

/** floor((n + 2p - k) / s) + 1, or null when the kernel doesn't fit the padded input. */
export function outputSize(n: number, k: number, s: number, p: number): number | null {
  if (k > n + 2 * p) return null;
  return Math.floor((n + 2 * p - k) / s) + 1;
}

export function pad(input: Grid, p: number): Grid {
  const n = input.length + 2 * p;
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => input[r - p]?.[c - p] ?? 0));
}

export interface ConvStep {
  row: number;
  col: number;
  top: number;
  left: number;
  terms: [number, number][];
  sum: number;
}

/** Cross-correlation (no kernel flip), which is what deep learning libraries call convolution. */
export function convolve(input: Grid, kernel: Grid, stride: number, padding: number) {
  const padded = pad(input, padding);
  const size = outputSize(input.length, kernel.length, stride, padding);
  const steps: ConvStep[] = [];
  if (size === null) return { padded, size: 0, steps };
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const top = row * stride;
      const left = col * stride;
      const terms = kernel.flatMap((line, i) =>
        line.map((w, j): [number, number] => [padded[top + i][left + j], w]),
      );
      steps.push({ row, col, top, left, terms, sum: terms.reduce((a, [x, w]) => a + x * w, 0) });
    }
  }
  return { padded, size, steps };
}

export type Preset = "quadratic" | "double_well" | "ravine";

export const PRESETS: Record<Preset, { label: string; dims: 1 | 2; f: (x: number[]) => number; grad: (x: number[]) => number[] }> = {
  quadratic: { label: "x²", dims: 1, f: ([x]) => x * x, grad: ([x]) => [2 * x] },
  double_well: {
    label: "x⁴ − 3x² + x",
    dims: 1,
    f: ([x]) => x ** 4 - 3 * x * x + x,
    grad: ([x]) => [4 * x ** 3 - 6 * x + 1],
  },
  ravine: { label: "x² + 10y²", dims: 2, f: ([x, y]) => x * x + 10 * y * y, grad: ([x, y]) => [2 * x, 20 * y] },
};

export function descend(preset: Preset, learningRate: number, start: number, maxSteps = 30) {
  const { f, grad, dims } = PRESETS[preset];
  let x = dims === 1 ? [start] : [start, 1];
  const path = [{ x, loss: f(x) }];
  let diverged = false;
  for (let i = 0; i < maxSteps && !diverged; i++) {
    const g = grad(x);
    x = x.map((v, d) => v - learningRate * g[d]);
    path.push({ x, loss: f(x) });
    diverged = x.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e3);
  }
  return { path, diverged };
}

export function softmax(values: number[], temperature = 1): number[] {
  const scaled = values.map((v) => v / temperature);
  const max = Math.max(...scaled);
  const exps = scaled.map((v) => Math.exp(v - max));
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / total);
}

/** A made-up 4-number vector per token, stable across runs. Not from any trained model. */
export function toyEmbedding(token: string): number[] {
  let h = 2166136261;
  for (const ch of token.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return Array.from({ length: 4 }, () => {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    return Math.round(((h >>> 16) / 65535) * 40 - 20) / 10;
  });
}

/** Scaled dot-product attention with Q = K = the embeddings. */
export function attention(vectors: number[][], temperature: number, causal: boolean) {
  const scale = Math.sqrt(vectors[0].length);
  const scores = vectors.map((q) => vectors.map((k) => q.reduce((a, v, i) => a + v * k[i], 0) / scale));
  const weights = scores.map((row, i) => {
    const visible = softmax(causal ? row.slice(0, i + 1) : row, temperature);
    return row.map((_, j) => visible[j] ?? 0);
  });
  return { scores, weights };
}
