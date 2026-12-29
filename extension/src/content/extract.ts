// Turns a live page into an ordered list of blocks. Pure DOM code, so it can be tested in jsdom.
import type { Block, BlockType, Doc } from "../shared/types";
import { mathmlToTex } from "./mathml";

export const ID_ATTR = "data-ll-id";

const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "NAV", "ASIDE", "FOOTER", "FORM", "BUTTON",
  "SELECT", "INPUT", "TEXTAREA", "IFRAME",
]);
const SKIP_SELECTOR =
  "[hidden], [role=navigation], [role=banner], [role=contentinfo], .sidebar, .toc, .table-of-contents, " +
  ".headerlink, .hash-link, .comments, #comments, .breadcrumbs, .pagination, .ltx_page_footer";
const BLOCK_CHILDREN =
  "p, h1, h2, h3, h4, h5, h6, ul, ol, pre, table, figure, blockquote, div, section, article, dl";
const DISPLAY_MATH = ".katex-display, mjx-container[display=true], math[display=block], .MathJax_Display";
const MATH = ".katex, mjx-container, math, .MathJax, .MathJax_Display, script[type^='math/tex']";

const squash = (s: string) => s.replace(/[\u200b\ufeff]/g, "").replace(/\s+/g, " ").trim();

function isSkipped(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName) && !el.matches("script[type^='math/tex']")) return true;
  if (el.matches(SKIP_SELECTOR)) return true;
  if (el.tagName === "HEADER" && !el.querySelector("h1")) return true;
  const view = el.ownerDocument.defaultView;
  return view?.getComputedStyle(el).display === "none" && !el.matches("script[type^='math/tex']");
}

/** TeX (preferred) or MathML text for a math element. Empty when it can't be recovered. */
export function mathSource(el: Element): string {
  if (el.matches("script[type^='math/tex']")) return squash(el.textContent ?? "");
  const annotation = el.querySelector("annotation[encoding='application/x-tex']");
  if (annotation?.textContent) return squash(annotation.textContent);
  const math = el.matches("math") ? el : el.querySelector("math");
  const alt = math?.getAttribute("alttext") ?? el.getAttribute("alttext");
  if (alt) return squash(alt);
  if (!math) return "";
  // MediaWiki keeps the original TeX in a data attribute.
  const wiki = math.getAttribute("data-mw")?.match(/"extsrc":("(?:[^"\\]|\\.)*")/);
  try {
    if (wiki) return squash(JSON.parse(wiki[1]) as string);
  } catch {
    // Not valid JSON: fall back to the MathML itself.
  }
  return squash(mathmlToTex(math));
}

/** Visible text with math replaced by $...$. */
function textOf(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? "";
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  // Wikipedia hides the real MathML and draws it lazily, leaving empty containers behind.
  if (el.matches(".mwe-math-mathml-a11y")) return Array.from(el.childNodes, textOf).join("");
  if (el.matches("mjx-container") && el.querySelector("mjx-lazy")) return "";
  if (el.matches(MATH)) {
    // MathJax 2 leaves both a rendered span and a script holding the TeX; keep the script only.
    if (el.matches(".MathJax, .MathJax_Display")) return "";
    const src = mathSource(el);
    return src ? ` $${src}$ ` : " [unreadable equation] ";
  }
  if (isSkipped(el) || el.matches(".MathJax_Preview")) return "";
  if (el.tagName === "BR") return " ";
  return Array.from(el.childNodes, textOf).join("");
}

function findRoot(doc: Document): Element {
  const weight = (el: Element) =>
    Array.from(el.querySelectorAll("p, li, pre"))
      .filter((p) => !p.closest("nav, aside, footer"))
      .reduce((n, p) => n + (p.textContent?.length ?? 0), 0);
  const candidates = Array.from(
    doc.querySelectorAll(".ltx_document, article, main, [role=main], .markdown-body, #content, .content"),
  );
  let best: Element = doc.body;
  let bestWeight = 0;
  for (const el of candidates) {
    const w = weight(el);
    // Candidates come in document order, so on a near tie the more specific (later) one wins.
    if (w > bestWeight * 0.95 && w > 0) {
      best = el;
      bestWeight = Math.max(bestWeight, w);
    }
  }
  return bestWeight >= weight(doc.body) * 0.5 ? best : doc.body;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

export function extract(doc: Document, url: string): Doc {
  doc.querySelectorAll(`[${ID_ATTR}]`).forEach((el) => el.removeAttribute(ID_ATTR));
  const blocks: Block[] = [];
  const sections: { level: number; title: string }[] = [];

  function add(el: Element, type: BlockType, text: string, meta?: Block["meta"]) {
    if (!text) return;
    // A paragraph that is nothing but one formula is a display equation.
    const lone = type === "paragraph" && text.match(/^\$([^$]+)\$\s*[.,;]?$/);
    if (lone) [type, text] = ["equation", lone[1].trim()];
    const id = `b${blocks.length + 1}`;
    el.setAttribute(ID_ATTR, id);
    blocks.push({ id, type, text, sectionPath: sections.map((s) => s.title), anchor: text.slice(0, 80), meta });
  }

  function addEquation(el: Element) {
    // LaTeXML splits one equation across several <math> elements in a table.
    const maths = Array.from(el.querySelectorAll("math[alttext]"));
    const src = maths.length > 1 ? maths.map(mathSource).join(" ") : mathSource(el);
    add(el, "equation", src || "[unreadable equation]", src ? undefined : { unreadable: true });
  }

  function addFigure(el: Element) {
    const img = el.matches("img") ? (el as HTMLImageElement) : el.querySelector("img");
    const caption = squash(textOf(el.querySelector("figcaption, .ltx_caption") ?? doc.createTextNode("")));
    const label = caption || squash(img?.getAttribute("alt") ?? "");
    if (!img && !label) return;
    add(el, "figure", label || "[figure without caption]", { caption: label, imageUrl: img?.src });
  }

  function walk(el: Element) {
    if (isSkipped(el)) return;
    if (el.matches(".ltx_equation, .ltx_equationgroup, .ltx_eqn_table") || el.matches(DISPLAY_MATH)) {
      return addEquation(el);
    }
    if (el.matches("script[type^='math/tex']")) {
      if (el.getAttribute("type")?.includes("mode=display")) addEquation(el);
      return;
    }
    const tag = el.tagName;
    if (/^H[1-6]$/.test(tag)) {
      const title = squash(textOf(el));
      if (!title) return;
      const level = Number(tag[1]);
      while (sections.length && sections[sections.length - 1].level >= level) sections.pop();
      sections.push({ level, title });
      return add(el, "heading", title, { level });
    }
    if (tag === "PRE") return add(el, "code", (el.textContent ?? "").replace(/\s+$/, ""));
    if (tag === "FIGURE") return addFigure(el);
    if (tag === "IMG") {
      const width = Number(el.getAttribute("width")) || (el as HTMLImageElement).naturalWidth;
      if (width >= 150) addFigure(el);
      return;
    }
    if (tag === "TABLE") {
      const rows = Array.from(el.querySelectorAll("tr"), (tr) =>
        Array.from(tr.children, (c) => squash(textOf(c))).join(" | "),
      );
      return add(el, "table", rows.join("\n").trim());
    }
    if ((tag === "UL" || tag === "OL") && !el.querySelector("pre, table, figure")) {
      const items = Array.from(el.children, (li) => squash(textOf(li))).filter(Boolean);
      return add(el, "list", items.map((t) => `- ${t}`).join("\n"));
    }

    const hasBlockChild = el.querySelector(`${BLOCK_CHILDREN}, ${DISPLAY_MATH}, .ltx_equation, img`);
    const hasOwnText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && squash(n.textContent ?? ""));
    if (tag === "P" && !el.querySelector(DISPLAY_MATH)) {
      add(el, "paragraph", squash(textOf(el)));
      return;
    }
    if (!hasBlockChild && (hasOwnText || tag === "BLOCKQUOTE" || tag === "DT" || tag === "DD")) {
      return add(el, "paragraph", squash(textOf(el)));
    }

    // A mix of loose text and block children: keep both, in order.
    let loose = "";
    const flush = () => {
      if (squash(loose)) add(el, "paragraph", squash(loose));
      loose = "";
    };
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType === 3) loose += child.textContent;
      else if (child.nodeType === 1) {
        const c = child as Element;
        const isBlock =
          c.matches(`${BLOCK_CHILDREN}, ${DISPLAY_MATH}, .ltx_equation, img, header, main, dt, dd`) ||
          c.matches("script[type*='mode=display']") ||
          c.querySelector(BLOCK_CHILDREN);
        if (isBlock) {
          flush();
          walk(c);
        } else loose += textOf(c);
      }
    }
    flush();
  }

  walk(findRoot(doc));

  const title = squash(doc.querySelector("h1")?.textContent ?? "").replace(/[¶#]$/, "") || doc.title || url;
  const author = doc.querySelector("meta[name=author], meta[name=citation_author]")?.getAttribute("content");
  return {
    url,
    title,
    author: author ?? undefined,
    blocks,
    contentHash: hash(blocks.map((b) => b.text).join("\n")),
  };
}
