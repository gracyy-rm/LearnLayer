// Rebuilds TeX from MathML, for pages (MathJax 3) that don't keep the original TeX.
// Covers the structures whose meaning is lost if the text is simply concatenated.

const group = (el: Element | undefined) => (el ? mathmlToTex(el) : "");

export function mathmlToTex(el: Element): string {
  const kids = Array.from(el.children);
  const all = () => kids.map(mathmlToTex).join("");
  const [a, b, c] = kids;
  switch (el.localName) {
    case "mi":
    case "mn":
    case "mo": {
      const text = (el.textContent ?? "").replace(/[\u2061-\u2064]/g, "").trim();
      // Multi-letter identifiers are names such as softmax or out.
      return el.localName === "mi" && /^[A-Za-z]{2,}$/.test(text) ? `\\mathrm{${text}}` : text.replace(/[{}]/g, "\\$&");
    }
    case "mtext":
      return `\\text{${el.textContent ?? ""}}`;
    case "msup":
      return `{${group(a)}}^{${group(b)}}`;
    case "msub":
      return `{${group(a)}}_{${group(b)}}`;
    case "msubsup":
      return `{${group(a)}}_{${group(b)}}^{${group(c)}}`;
    case "munder":
      return `{${group(a)}}_{${group(b)}}`;
    case "munderover":
      return `{${group(a)}}_{${group(b)}}^{${group(c)}}`;
    case "mover":
      return `\\overset{${group(b)}}{${group(a)}}`;
    case "mfrac":
      return `\\frac{${group(a)}}{${group(b)}}`;
    case "msqrt":
      return `\\sqrt{${all()}}`;
    case "mroot":
      return `\\sqrt[${group(b)}]{${group(a)}}`;
    case "mtable":
      return `\\begin{matrix}${kids.map(mathmlToTex).join(" \\\\ ")}\\end{matrix}`;
    case "mtr":
      return kids.map(mathmlToTex).join(" & ");
    case "annotation":
    case "annotation-xml":
      return "";
    default:
      return all();
  }
}
