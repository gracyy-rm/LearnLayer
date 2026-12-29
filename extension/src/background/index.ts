// Service worker: menus, opening the side panel, and handing requests to it.
import type { Pending } from "../shared/types";

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "explain-selection", title: "Explain with LearnLayer", contexts: ["selection"] });
    chrome.contextMenus.create({ id: "explain-image", title: "Explain this diagram with LearnLayer", contexts: ["image"] });
  });
});

async function inject(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
}

const queue = (pending: Pending) => chrome.storage.session.set({ pending });

chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  const tabId = tab.id;
  // sidePanel.open must be called before any await, while this still counts as a user gesture.
  chrome.sidePanel.open({ tabId });
  inject(tabId)
    .then(() => queue({ tabId, kind: "focus", at: Date.now() }))
    .catch(() => queue({ tabId, kind: "focus", error: "This page can't be read by extensions.", at: Date.now() }));
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id === undefined) return;
  const tabId = tab.id;
  chrome.sidePanel.open({ tabId });
  try {
    await inject(tabId);
    if (info.menuItemId === "explain-selection") {
      await queue({ tabId, kind: "selection", text: info.selectionText ?? "", at: Date.now() });
    } else {
      // Wait for the side panel to finish resizing the page before measuring the image.
      await new Promise((resolve) => setTimeout(resolve, 400));
      const rect = await chrome.tabs.sendMessage(tabId, { type: "locateImage", srcUrl: info.srcUrl });
      if (!rect || rect.width < 1 || rect.height < 1) throw new Error("Couldn't find that image on the page.");
      const screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 90 });
      await queue({ tabId, kind: "image", srcUrl: info.srcUrl, rect, screenshot, at: Date.now() });
    }
  } catch (e) {
    await queue({ tabId, kind: "focus", error: e instanceof Error ? e.message : String(e), at: Date.now() });
  }
});
