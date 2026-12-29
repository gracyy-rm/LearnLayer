import katex from "katex";

/** Renders plain text with $math$ and `code`. Never inserts HTML from the page or the AI. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(\$\$[^$]+\$\$|\$[^$\n]+\$|`[^`\n]+`)/);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
        const display = part.startsWith("$$");
        const tex = part.slice(display ? 2 : 1, display ? -2 : -1);
        // KaTeX escapes its input, and with trust off it can't emit links or scripts.
        const html = katex.renderToString(tex, { displayMode: display, throwOnError: false, trust: false });
        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </>
  );
}
