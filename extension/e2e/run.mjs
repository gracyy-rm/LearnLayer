// End-to-end check: the built extension in a real browser, with the demo (no-AI) backend.
// Uses installed Google Chrome with a throwaway profile. Set E2E_CHANNEL=chromium to use Playwright's browser.
import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const extension = path.join(root, "extension/dist-e2e");
const shots = path.join(root, "extension/test-results");
mkdirSync(shots, { recursive: true });

const pages = createServer((req, res) => {
  const name = req.url.slice(1).split("?")[0];
  try {
    if (!/^[\w-]+\.html$/.test(name)) throw new Error("not a fixture");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(readFileSync(path.join(root, "fixtures", name)));
  } catch {
    res.writeHead(404).end();
  }
}).listen(8123);

const python = path.join(root, "backend/.venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const backend = spawn(python, ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"], {
  cwd: path.join(root, "backend"),
  env: { ...process.env, LEARNLAYER_PROVIDER: "fake", LEARNLAYER_EXTENSION_ID: "" },
  stdio: ["ignore", "ignore", "inherit"],
});

const profile = mkdtempSync(path.join(tmpdir(), "learnlayer-e2e-"));
let context;
try {
  for (let i = 0; ; i++) {
    try {
      await fetch("http://127.0.0.1:8000/");
      break;
    } catch (e) {
      if (i > 50) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  context = await chromium.launchPersistentContext(profile, {
    channel: process.env.E2E_CHANNEL ?? "chrome",
    headless: true,
    viewport: { width: 420, height: 900 },
    // Installed Chrome and Edge ignore --load-extension, so load it over the debugging pipe instead.
    args: ["--enable-unsafe-extension-debugging"],
    ignoreDefaultArgs: ["--disable-extensions"],
  });
  const cdp = await context.browser().newBrowserCDPSession();
  await cdp.send("Extensions.loadUnpacked", { path: extension });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker", { timeout: 15_000 }));
  const id = new URL(worker.url()).host;
  const errors = [];
  context.on("page", (p) => p.on("pageerror", (e) => errors.push(e.message)));

  const source = await context.newPage();
  await source.goto("http://localhost:8123/sphinx-docs.html");
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: "http://localhost/*" }))[0].id);

  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/panel.html?tabId=${tabId}`);
  await panel.getByRole("button", { name: "I understand" }).click();
  await panel.getByText("Demo mode: answers").waitFor();

  // Whole page: outline, concepts, lesson.
  await panel.screenshot({ path: path.join(shots, "home.png") });
  await panel.getByRole("button", { name: "Study this page" }).click();
  await panel.getByRole("heading", { name: "Convolution layers" }).waitFor();
  await panel.getByText("(7 blocks)").waitFor();
  await panel.getByRole("button", { name: "Find the key concepts" }).click();
  await panel.getByRole("button", { name: /^1 First idea/ }).click();
  await panel.getByRole("button", { name: "Explain this" }).click();
  await panel.locator(".segment.source").waitFor();
  await panel.locator(".segment.background").waitFor();
  await panel.screenshot({ path: path.join(shots, "explanation.png"), fullPage: true });
  await panel.getByRole("tab", { name: "Visualize" }).click();
  await panel.getByRole("button", { name: "Step", exact: true }).click();
  await panel.locator(".now-card").getByText("Demo step 2").waitFor();
  await panel.screenshot({ path: path.join(shots, "lesson.png"), fullPage: true });
  await panel.getByRole("tab", { name: "Explanation" }).click();

  await panel.screenshot({ path: path.join(shots, "explanation.png") });

  // Source link scrolls the original tab.
  await panel.locator("button.ref").first().click();
  await source.waitForFunction(() => document.getAnimations().length > 0);

  // Follow-up and quiz.
  await panel.getByRole("tab", { name: "Ask" }).click();
  await panel.getByPlaceholder("Ask a follow-up question").fill("Why?");
  await panel.getByRole("button", { name: "Ask" }).click();
  await panel.locator(".asked").waitFor();
  await panel.getByRole("tab", { name: "Test me" }).click();
  await panel.getByRole("button", { name: "Quiz me" }).click();
  await panel.getByRole("button", { name: "First", exact: true }).click();
  await panel.getByText("Not quite").waitFor();
  await panel.getByRole("button", { name: "Explain what I'm missing" }).waitFor();
  await panel.getByPlaceholder("A number").fill("3");
  await panel.getByRole("button", { name: "Check" }).click();
  await panel.locator(".good").waitFor();
  await panel.screenshot({ path: path.join(shots, "quiz.png"), fullPage: true });

  await panel.getByRole("tab", { name: "Progress" }).click();
  await panel.getByText("Quiz score: 1 of 2").waitFor();

  // The session survives a reload.
  await panel.goto(`chrome-extension://${id}/panel.html?tabId=${tabId}`);
  await panel.getByRole("button", { name: /^Convolution layers/ }).click();
  await panel.getByRole("tab", { name: "Progress" }).click();
  await panel.getByText("Quiz score: 1 of 2").waitFor();

  // All three visualizations render.
  await panel.getByRole("tab", { name: "Home" }).click();
  await panel.getByRole("button", { name: /Play with the visualizations/ }).click();
  await panel.getByRole("heading", { name: /Attention/ }).waitFor();
  await panel.screenshot({ path: path.join(shots, "visualizations.png"), fullPage: true });

  // Side panel mode: a right-click request queued by the service worker.
  const side = await context.newPage();
  await side.goto(`chrome-extension://${id}/panel.html`);
  await source.bringToFront();
  await source.evaluate(() => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("li"));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await worker.evaluate(
    (tabId) => chrome.storage.session.set({ pending: { tabId, kind: "selection", text: "n is the input size", at: Date.now() } }),
    tabId,
  );
  await side.locator(".segment.source").waitFor();
  await side.getByText("What you selected").click();
  await side.locator("blockquote").getByText("n is the input size").waitFor();

  assert.deepEqual(errors, []);
  console.log("e2e passed");
} finally {
  await context?.close();
  backend.kill();
  pages.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
