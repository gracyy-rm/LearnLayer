// Panel-side helpers for talking to the source tab.
import type { ContentRequest, Doc, Pending, Target } from "../shared/types";

const send = <T>(tabId: number, msg: ContentRequest): Promise<T> => chrome.tabs.sendMessage(tabId, msg);

const NO_ACCESS = "LearnLayer can't read this tab yet. Click the LearnLayer toolbar icon while the tab is open.";

export async function ensureContent(tabId: number): Promise<void> {
  try {
    await send(tabId, { type: "ping" });
  } catch {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
    } catch {
      throw new Error(NO_ACCESS);
    }
  }
}

export async function readPage(tabId: number): Promise<{ doc: Doc; selected: string[] }> {
  await ensureContent(tabId);
  return send(tabId, { type: "extract" });
}

export async function showSource(tabId: number, url: string, blockId: string, anchor: string): Promise<boolean> {
  try {
    await ensureContent(tabId);
    const found = await send<boolean>(tabId, { type: "highlight", url, blockId, anchor });
    if (found) await chrome.tabs.update(tabId, { active: true });
    return found;
  } catch {
    return false;
  }
}

/** Matches the selection to blocks, falling back to text search when the page can't tell us. */
export function selectionTarget(doc: Doc, selected: string[], text: string): Target {
  let ids = selected;
  if (!ids.length && text) {
    const flat = (s: string) => s.replace(/\s+/g, "").toLowerCase();
    const needle = flat(text).slice(0, 60);
    const hit = doc.blocks.find((b) => flat(b.text).includes(needle));
    if (hit) ids = [hit.id];
  }
  return { kind: "selection", text: text.slice(0, 4000), block_ids: ids.slice(0, 20) };
}

async function cropScreenshot(dataUrl: string, rect: NonNullable<Pending["rect"]>): Promise<string> {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const width = Math.round(rect.width * rect.dpr);
  const height = Math.round(rect.height * rect.dpr);
  const scale = Math.min(1, 1568 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas
    .getContext("2d")!
    .drawImage(bitmap, rect.x * rect.dpr, rect.y * rect.dpr, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
}

export async function imageTarget(doc: Doc, pending: Pending): Promise<Target> {
  const block = doc.blocks.find((b) => b.meta?.imageUrl === pending.srcUrl);
  const data = await cropScreenshot(pending.screenshot!, pending.rect!);
  return {
    kind: "image",
    text: block?.meta?.caption,
    block_ids: block ? [block.id] : [],
    image: { media_type: "image/jpeg", data },
  };
}
