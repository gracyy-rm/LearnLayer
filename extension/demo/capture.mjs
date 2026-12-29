// Drives the built extension on the sample article and saves the screens used by the demo video.
// AI answers come from the real backend on port 8000 and are cached in answers.json, so reruns reuse them.
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const out = path.join(here, "shots");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const cacheFile = path.join(here, "answers.json");
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, "utf8")) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const site = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(readFileSync(path.join(here, "article.html")));
}).listen(8123);

/** Serves AI answers from the cache; asks the real backend (patiently) for new ones. */
async function answer(route) {
  const request = route.request();
  const name = new URL(request.url()).pathname;
  if (name === "/health" || request.method() !== "POST") return route.continue();
  const body = JSON.parse(request.postData());
  const key = `${name} ${JSON.stringify([body.target, body.question, body.topic, body.answer])}`;
  if (!cache[key]) {
    for (let attempt = 1; ; attempt++) {
      const response = await route.fetch({ timeout: 170_000 });
      if (response.ok()) {
        cache[key] = await response.json();
        writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
        console.log("got", name);
        break;
      }
      const detail = (await response.json().catch(() => ({}))).detail;
      console.log("retry", name, response.status(), detail);
      if (attempt >= 4) return route.fulfill({ response });
      await sleep(30_000);
    }
  }
  await route.fulfill({ json: cache[key], headers: { "access-control-allow-origin": "*" } });
}

const profile = mkdtempSync(path.join(tmpdir(), "learnlayer-demo-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chrome",
  headless: true,
  viewport: { width: 420, height: 860 },
  deviceScaleFactor: 2,
  colorScheme: "light",
  args: ["--enable-unsafe-extension-debugging"],
  ignoreDefaultArgs: ["--disable-extensions"],
});
context.setDefaultTimeout(400_000);
const shots = {};
try {
  const cdp = await context.browser().newBrowserCDPSession();
  await cdp.send("Extensions.loadUnpacked", { path: path.resolve(here, "../dist-e2e") });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const id = new URL(worker.url()).host;
  await context.route("http://127.0.0.1:8000/**", answer);

  const source = await context.newPage();
  await source.setViewportSize({ width: 1380, height: 860 });
  await source.goto("http://localhost:8123/article.html");
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: "http://localhost/*" }))[0].id);
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/panel.html?tabId=${tabId}`);
  await panel.getByRole("button", { name: "I understand" }).click();
  await panel.getByText("Connected").waitFor();

  /** Saves a screen, with the positions of the things the video points at. Refuses to film any error. */
  const shot = async (page, name, targets = {}) => {
    if (await page.locator(".error, .warn").count())
      throw new Error(`error or warning on screen at ${name}: ${await page.locator(".error, .warn").first().textContent()}`);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
    const box = {};
    for (const [key, locator] of Object.entries(targets)) {
      const b = await locator.first().boundingBox();
      if (b) box[key] = [b.x, b.y, b.width, b.height];
    }
    shots[name] = { box };
  };
  const top = (locator, gap = 130) => locator.evaluate((e, gap) => (e.scrollIntoView({ block: "start" }), scrollBy(0, -gap)), gap);
  const home = () => panel.evaluate(() => scrollTo(0, 0));

  await shot(source, "article", {
    handshake: source.locator("h2 + p").first(), sequence: source.locator("h2 + p + p").first(), formula: source.locator("#formula"),
  });
  const study = panel.getByRole("button", { name: "Study this page" });
  await shot(panel, "home", { study });
  await study.click();
  const find = panel.getByRole("button", { name: "Find the key concepts" });
  await find.waitFor();
  await shot(panel, "start", { find });
  await find.click();
  const concepts = panel.locator("button.concept");
  await concepts.first().waitFor();
  const handshake = concepts.filter({ hasText: /handshake/i }).first();
  await shot(panel, "concepts", { first: concepts.nth(0), second: handshake, third: concepts.nth(2) });

  await handshake.click();
  await panel.getByRole("button", { name: "Explain this" }).click();
  const cards = panel.locator(".question-card");
  await cards.first().waitFor();
  await home();
  const vizTab = panel.getByRole("tab", { name: "Visualize" });
  await shot(panel, "explain1", { short: panel.locator(".short"), tabs: panel.locator(".tabs.sub") });
  await top(cards.first(), 190);
  await shot(panel, "explain2", { legend: panel.locator(".legend"), what: cards.first() });
  const ref = panel.locator("button.ref").first();
  await shot(panel, "quote", { ref, what: cards.first() });
  await ref.click();
  await sleep(700);
  await shot(source, "highlight");

  await home();
  await shot(panel, "tab-viz", { tab: vizTab });
  await vizTab.click();
  await panel.locator(".stage").waitFor();
  const next = panel.getByRole("button", { name: "Step", exact: true });
  const targets = { analogy: panel.locator(".idea"), stage: panel.locator(".stage"), card: panel.locator(".now-card"), next };
  await shot(panel, "viz-intro", targets);
  const steps = Number((await panel.locator(".row .muted").last().textContent()).split("/")[1]);
  await top(panel.getByRole("heading", { name: "Watch it happen" }), 110);
  for (let s = 0; s < steps; s++) {
    for (let f = 0; f < 8; f++) {
      await shot(panel, `walk${s}-${f}`, targets);
      await sleep(90);
    }
    if (s < steps - 1) await next.click();
  }

  await home();
  await panel.getByRole("tab", { name: "Test me" }).click();
  await panel.getByRole("button", { name: "Quiz me" }).click();
  await panel.locator(".question").first().waitFor();
  const quiz = Object.entries(cache).find(([k]) => k.startsWith("/quiz"))[1].questions;
  const index = quiz.findIndex((q) => q.type === "multiple_choice");
  const card = panel.locator(".question").nth(index);
  const right = card.locator("button.choice").nth(quiz[index].correct_index);
  await top(card);
  await shot(panel, "quiz1", { card, right });
  await right.click();
  await card.locator(".feedback").waitFor();
  await top(card);
  await shot(panel, "quiz2", { right, feedback: card.locator(".feedback") });

  await home();
  await panel.getByRole("tab", { name: "Ask" }).click();
  const input = panel.getByPlaceholder("Ask a follow-up question");
  const askButton = panel.getByRole("button", { name: "Ask", exact: true });
  const question = "Why are two messages not enough?";
  for (let i = 0; i <= 16; i++) {
    await input.fill(question.slice(0, Math.round((question.length * i) / 16)));
    await shot(panel, `type-${i}`, { input, send: askButton });
  }
  await askButton.click();
  await panel.locator(".asked").waitFor();
  await top(panel.locator(".asked"));
  await shot(panel, "ask2", { answer: panel.locator(".asked").locator("..") });

  await home();
  await panel.getByRole("tab", { name: "Progress" }).click();
  await panel.getByRole("heading", { name: "Session summary" }).waitFor();
  const groups = panel.locator("main > .card");
  await shot(panel, "progress", { score: panel.getByText(/Quiz score/), done: groups.nth(0), next: groups.last() });

  // Select a paragraph and use the right-click command (queued the same way the context menu does it).
  const side = await context.newPage();
  await side.goto(`chrome-extension://${id}/panel.html`);
  await source.bringToFront();
  await source.evaluate(() => {
    scrollTo(0, 0);
    const range = document.createRange();
    range.selectNodeContents(document.querySelector("#formula"));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await shot(source, "selected", { formula: source.locator("#formula") });
  const text = await source.locator("#formula").textContent();
  await worker.evaluate(
    ([tabId, text]) => chrome.storage.session.set({ pending: { tabId, kind: "selection", text, at: Date.now() } }),
    [tabId, text],
  );
  await side.locator(".question-card").first().waitFor();
  await side.evaluate(() => scrollTo(0, 0));
  const sideTab = side.getByRole("tab", { name: "Visualize" });
  await shot(side, "sel-explain", { short: side.locator(".short"), tab: sideTab });
  await sideTab.click();
  const sliders = side.locator("input[type=range]");
  await sliders.first().waitFor();
  await top(side.locator("p.idea").first(), 120);
  const slider = sliders.last();
  const [min, max, step] = await slider.evaluate((e) => [Number(e.min), Number(e.max), Number(e.step)]);
  for (let i = 0; i <= 30; i++) {
    const value = min + Math.round(((max - min) * (0.12 + 0.75 * (i / 30))) / step) * step;
    await slider.fill(String(Number(value.toFixed(6))));
    await shot(side, `slide-${i}`, { slider, result: side.locator(".result") });
  }
  writeFileSync(path.join(out, "shots.json"), JSON.stringify(shots));
  console.log("captured", Object.keys(shots).length, "screens");
} finally {
  await context.close();
  site.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
