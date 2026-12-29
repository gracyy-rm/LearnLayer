import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Visualization } from "../src/viz/Visualization";

describe("visualizations built from content", () => {
  it("renders a formula with its result and graph", () => {
    const html = renderToStaticMarkup(
      createElement(Visualization, {
        spec: {
          type: "formula", from_page: true, title: "Output size", meaning: "How wide the result is.", result_label: "Size", expression: "n - k + 1",
          variables: [
            { name: "n", label: "Input", min: 3, max: 10, step: 1, default: 6 },
            { name: "k", label: "Kernel", min: 1, max: 3, step: 1, default: 3 },
          ],
        },
      }),
    );
    expect(html).toContain("Output size");
    expect(html).toContain("<strong>4</strong>");
    expect(html).toContain("<polyline");
    expect(html).toContain("6 - 3 + 1");
    expect(html).toContain("goes up");
  });

  it("renders a walkthrough with its first step explained", () => {
    const html = renderToStaticMarkup(
      createElement(Visualization, {
        spec: {
          type: "walkthrough", from_page: true, title: "Handshake", analogy: "Like a phone call.", takeaway: "Both confirm.",
          parts: [{ id: "c", label: "Client" }, { id: "s", label: "Server" }],
          steps: [
            { title: "Ask", source: "c", target: "s", message: "SYN", what: "Client asks.", why: "To begin.", block_id: null },
            { title: "Reply", source: "s", target: "c", message: "SYN-ACK", what: "Server replies.", why: "", block_id: null },
          ],
        },
      }),
    );
    expect(html).toContain("Like a phone call.");
    expect(html).toContain("To begin.");
    expect(html).not.toContain("SYN-ACK");
  });
});
