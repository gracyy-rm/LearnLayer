// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extract } from "../src/content/extract";

// Hand-written pages that imitate the markup of common documentation and paper sites.
function load(name: string) {
  const html = readFileSync(`../fixtures/${name}.html`, "utf8");
  const doc = new DOMParser().parseFromString(html, "text/html");
  // DOMParser documents have no window; styles are covered by the browser test.
  return extract(doc, `https://example.test/${name}`);
}
const summary = (name: string) => load(name).blocks.map((b) => `${b.type}: ${b.text}`);

describe("extract", () => {
  it("keeps order and structure on a Sphinx-style docs page", () => {
    expect(summary("sphinx-docs")).toEqual([
      "heading: Convolution layers",
      "paragraph: A convolution slides a kernel of size $k$ over the input.",
      "heading: Output size",
      "equation: n_{out} = \\lfloor (n + 2p - k) / s \\rfloor + 1",
      "list: - n is the input size\n- s is the stride",
      "code: import torch\nlayer = torch.nn.Conv2d(1, 1, 3)",
      "table: Name | Default\nstride | 1",
    ]);
  });

  it("tracks section paths and leaves out navigation", () => {
    const doc = load("sphinx-docs");
    expect(doc.title).toBe("Convolution layers");
    expect(doc.blocks[3].sectionPath).toEqual(["Convolution layers", "Output size"]);
    expect(JSON.stringify(doc.blocks)).not.toMatch(/Site menu|Copyright/);
  });

  it("reads LaTeXML math and figures from a paper page", () => {
    const doc = load("arxiv-like");
    expect(doc.blocks.map((b) => b.type)).toEqual(["heading", "heading", "paragraph", "equation", "figure", "paragraph"]);
    expect(doc.blocks[3].text).toBe("L = - \\sum_{i} y_{i} \\log p_{i}");
    expect(doc.blocks[4].meta?.caption).toContain("Encoder and decoder");
    expect(doc.author).toBe("A. Author");
  });

  it("reads MathJax and loose text in blog markup", () => {
    expect(summary("blog-mathjax")).toEqual([
      "heading: Gradient descent",
      "paragraph: We update $w$ against the gradient.",
      "equation: w_{t+1} = w_t - \\eta \\nabla L",
      "paragraph: Loose text in a div.",
      "paragraph: A paragraph after it.",
      "equation: [unreadable equation]",
    ]);
  });

  it("rebuilds TeX from bare MathML and reads Wikipedia's hidden math", () => {
    const html = `<body><article>
      <mjx-container display="true"><mjx-assistive-mml><math><mi>y</mi><mo>=</mo><mfrac><msup><mi>x</mi><mn>2</mn></msup><msqrt><msub><mi>d</mi><mi>k</mi></msub></msqrt></mfrac></math></mjx-assistive-mml></mjx-container>
      <p>Rate <span class="mwe-math-mathml-a11y" style="display:none"><math data-mw='{"body":{"extsrc":"\\\\eta_{+}"}}'><mi>η</mi></math></span><mjx-container><mjx-lazy></mjx-lazy></mjx-container> matters.</p><dl><dd><span class="katex"><math><semantics><mi>a</mi><annotation encoding="application/x-tex">a=b</annotation></semantics></math></span>.</dd></dl>
    </article></body>`;
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(extract(doc, "u").blocks.map((b) => b.text)).toEqual([
      "y=\\frac{{x}^{2}}{\\sqrt{{d}_{k}}}",
      "Rate $\\eta_{+}$ matters.",
      "a=b",
    ]);
    expect(extract(doc, "u").blocks[2].type).toBe("equation");
  });

  it("returns no blocks for an empty page", () => {
    const doc = new DOMParser().parseFromString("<body><div></div></body>", "text/html");
    expect(extract(doc, "https://example.test/").blocks).toEqual([]);
  });
});
