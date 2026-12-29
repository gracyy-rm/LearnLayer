// Injected on demand into the page the user is reading.
import type { ContentRequest } from "../shared/types";
import { extract, ID_ATTR } from "./extract";

declare global {
  interface Window {
    __learnlayer?: boolean;
  }
}

function selectedBlockIds(): string[] {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return [];
  const range = selection.getRangeAt(0);
  return Array.from(document.querySelectorAll(`[${ID_ATTR}]`))
    .filter((el) => range.intersectsNode(el))
    .map((el) => el.getAttribute(ID_ATTR)!);
}

function highlight(url: string, blockId: string, anchor: string): boolean {
  if (location.href.split("#")[0] !== url.split("#")[0]) return false;
  const matches = (el: Element) => normalise(el.textContent ?? "").includes(normalise(anchor).slice(0, 30));
  let el = document.querySelector(`[${ID_ATTR}="${CSS.escape(blockId)}"]`);
  if (!el) {
    // The page was reloaded: tag it again and find the block by its opening text.
    const doc = extract(document, location.href);
    const block = doc.blocks.find((b) => b.anchor === anchor);
    el = block ? document.querySelector(`[${ID_ATTR}="${block.id}"]`) : null;
    el ??= Array.from(document.querySelectorAll(`[${ID_ATTR}]`)).find(matches) ?? null;
  }
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.animate(
    [
      { backgroundColor: "rgba(255, 196, 0, 0.55)", outline: "3px solid #f5a400" },
      { backgroundColor: "rgba(255, 196, 0, 0.55)", outline: "3px solid #f5a400", offset: 0.7 },
      { backgroundColor: "transparent", outline: "3px solid transparent" },
    ],
    { duration: 3000 },
  );
  return true;
}

const normalise = (s: string) => s.replace(/[\s$]+/g, "").toLowerCase();

async function locateImage(srcUrl: string) {
  const img = Array.from(document.images).find((i) => i.src === srcUrl || i.currentSrc === srcUrl);
  if (!img) return null;
  img.scrollIntoView({ block: "center", behavior: "instant" });
  await new Promise((resolve) => setTimeout(resolve, 250));
  const r = img.getBoundingClientRect();
  const x = Math.max(0, r.left);
  const y = Math.max(0, r.top);
  return {
    x,
    y,
    width: Math.min(window.innerWidth, r.right) - x,
    height: Math.min(window.innerHeight, r.bottom) - y,
    dpr: window.devicePixelRatio,
  };
}

if (!window.__learnlayer) {
  window.__learnlayer = true;
  chrome.runtime.onMessage.addListener((msg: ContentRequest, _sender, reply) => {
    switch (msg.type) {
      case "ping":
        reply(true);
        break;
      case "extract": {
        // Read the selection first: extraction only adds attributes, so it survives.
        const doc = extract(document, location.href);
        reply({ doc, selected: selectedBlockIds() });
        break;
      }
      case "selection":
        reply(selectedBlockIds());
        break;
      case "highlight":
        reply(highlight(msg.url, msg.blockId, msg.anchor));
        break;
      case "locateImage":
        locateImage(msg.srcUrl).then(reply);
        return true;
    }
    return false;
  });
}
