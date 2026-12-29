import { describe, expect, it } from "vitest";
import type { Block, Doc } from "../src/shared/types";
import { docSize, MAX_CHARS, newTopic, scopeDoc, status, type Topic } from "../src/storage/session";

const topic = (results: boolean[], flagged: number[] = []): Topic => ({
  ...newTopic("t", "T", { kind: "selection", block_ids: [] }),
  attempts: results.map((correct, question) => ({ question, correct, answer: "", feedback: "" })),
  flagged,
});

describe("status", () => {
  it("follows the last answers", () => {
    expect(status(topic([]))).toBe("not started");
    expect(status(topic([true]))).toBe("explored");
    expect(status(topic([true, false]))).toBe("needs practice");
    expect(status(topic([false, true]))).toBe("explored");
    expect(status(topic([false, true, true]))).toBe("understood");
  });

  it("ignores reported questions", () => {
    expect(status(topic([true, true, false], [2]))).toBe("understood");
  });
});

describe("scopeDoc", () => {
  const block = (id: string, section: string, size: number): Block => ({
    id, type: "paragraph", text: "x".repeat(size), sectionPath: ["T", section], anchor: "",
  });
  const doc = (blocks: Block[]): Doc => ({ url: "u", title: "t", blocks, contentHash: "h" });

  it("leaves normal pages alone", () => {
    const small = doc([block("b1", "A", 10)]);
    expect(scopeDoc(small, [])).toBe(small);
  });

  it("keeps the relevant section of a huge page, within budget", () => {
    const huge = doc([block("b1", "A", 200_000), block("b2", "B", 100_000), block("b3", "B", 100_000), block("b4", "B", 100_000)]);
    expect(scopeDoc(huge, ["b3"]).blocks.map((b) => b.id)).toEqual(["b2", "b3"]);
    expect(docSize(scopeDoc(huge, []))).toBeLessThanOrEqual(MAX_CHARS);
  });
});
