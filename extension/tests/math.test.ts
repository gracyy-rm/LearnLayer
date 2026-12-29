import { describe, expect, it } from "vitest";
import { evaluate } from "../src/viz/expression";
import { attention, convolve, descend, outputSize, softmax, toyEmbedding } from "../src/viz/math";

describe("convolution", () => {
  it("computes output sizes", () => {
    expect(outputSize(6, 3, 1, 0)).toBe(4);
    expect(outputSize(6, 3, 2, 1)).toBe(3);
    expect(outputSize(224, 7, 2, 3)).toBe(112);
    expect(outputSize(3, 5, 1, 0)).toBeNull(); // kernel larger than input
    expect(outputSize(3, 5, 1, 1)).toBe(1);
  });

  it("matches a hand-computed case", () => {
    const input = [[1, 2, 3], [4, 5, 6], [7, 8, 9]];
    const { steps, size } = convolve(input, [[1, 0], [0, -1]], 1, 0);
    expect(size).toBe(2);
    expect(steps.map((s) => s.sum)).toEqual([-4, -4, -4, -4]);
  });

  it("pads with zeros", () => {
    const { steps } = convolve([[5]], [[1, 1, 1], [1, 1, 1], [1, 1, 1]], 1, 1);
    expect(steps.map((s) => s.sum)).toEqual([5]);
  });
});

describe("gradient descent", () => {
  it("follows the closed form on x²", () => {
    const { path } = descend("quadratic", 0.1, 2, 5);
    expect(path[5].x[0]).toBeCloseTo(2 * 0.8 ** 5);
  });

  it("reports divergence", () => {
    expect(descend("quadratic", 1.5, 2).diverged).toBe(true);
    expect(descend("ravine", 0.2, 2).diverged).toBe(true);
    expect(descend("ravine", 0.05, 2).diverged).toBe(false);
  });
});

describe("attention", () => {
  it("softmax sums to one and survives large scores", () => {
    expect(softmax([1000, 1000])).toEqual([0.5, 0.5]);
    expect(softmax([1, 2, 3]).reduce((a, b) => a + b)).toBeCloseTo(1);
  });

  it("masks future tokens", () => {
    const vectors = ["a", "b", "c"].map(toyEmbedding);
    const { weights } = attention(vectors, 1, true);
    expect(weights[0]).toEqual([1, 0, 0]);
    expect(weights[1][2]).toBe(0);
    weights.forEach((row) => expect(row.reduce((a, b) => a + b)).toBeCloseTo(1));
  });
});

describe("formula expressions", () => {
  it("follows the same rules as the backend", () => {
    expect(evaluate("floor((n + 2*p - k) / s) + 1", { n: 6, p: 1, k: 3, s: 2 })).toBe(3);
    expect(evaluate("-2**2")).toBe(-4);
    expect(evaluate("2**3**2")).toBe(512);
    expect(evaluate("2**-1")).toBe(0.5);
    expect(evaluate("-7 // 2")).toBe(-4);
    expect(evaluate("-7 % 3")).toBe(2);
    expect(evaluate("max(1, sqrt(x), 2)", { x: 16 })).toBe(4);
  });

  it("rejects anything else", () => {
    for (const bad of ["alert(1)", "x.y", "constructor", "1 +", "(1", "a"]) expect(() => evaluate(bad)).toThrow();
  });
});
