// Renders the demo video (1080p MP4 with the recorded voice) and writes the matching voice-over script and subtitles.
// `node demo/render.mjs <folder of recordings>`; `stills` only saves check frames, `docs` only rewrites the script.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { scenes } from "./timeline.mjs";
import { buildVoice } from "./voice.mjs";

const here = import.meta.dirname;
const out = path.resolve(here, "../../demo");
mkdirSync(out, { recursive: true });
const video = path.join(out, "LearnLayer-final.mp4");
const TYPES = { ".html": "text/html", ".mjs": "text/javascript", ".json": "application/json", ".png": "image/png", ".mp4": "video/mp4" };

const clock = (s, ms = false) => {
  const base = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  return ms ? `00:${base},000` : base;
};
let t = 0;
const rows = scenes.map((s) => ({ ...s, from: t, to: (t += s.seconds) }));
writeFileSync(path.join(out, "SCRIPT.md"), `# LearnLayer demo: voice-over script

Video length ${clock(t)}. Read each line when its time starts. Leave a short breath at the end of each one.
Speak calmly, about ${Math.round((rows.reduce((n, r) => n + r.say.split(" ").length, 0) / t) * 60)} words a minute.

${rows.map((r) => `### ${clock(r.from)} to ${clock(r.to)} · ${r.title}\n${r.head ?? r.caption ? `_On screen: ${r.head ?? r.caption}_\n` : ""}\n${r.say}\n`).join("\n")}`);
writeFileSync(path.join(out, "subtitles.srt"),
  rows.map((r, i) => `${i + 1}\n${clock(r.from + r.lead, true)} --> ${clock(r.to - 0.1, true)}\n${r.say}\n`).join("\n"));
for (const r of rows) if (r.say.split(" ").length / r.seconds > 2.7) console.log("TOO LONG to read:", r.id);

if (process.argv[2] === "docs") process.exit(); // only rewrite the script and subtitles

const server = createServer((req, res) => {
  if (req.method === "POST") {
    const parts = [];
    req.on("data", (d) => parts.push(d)).on("end", () => (writeFileSync(path.join(here, "shots/picture.bin"), Buffer.concat(parts)), res.end()));
    return;
  }
  const name = decodeURIComponent(req.url.slice(1).split("?")[0]);
  const file = name === "video.mp4" ? video : path.join(here, path.normalize(name));
  if (!existsSync(file) || (file !== video && !file.startsWith(here))) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(8124, "127.0.0.1");

const browser = await chromium.launch({ channel: "chrome", args: ["--disable-background-timer-throttling"] });
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on("pageerror", (e) => console.log("page error", e.message));
  await page.goto("http://127.0.0.1:8124/stage.html");
  await page.waitForFunction(() => window.ready);
  if (process.argv[2] === "stills") {
    mkdirSync(path.join(here, "shots/stills"), { recursive: true });
    for (const r of rows) {
      for (const [i, f] of [0.45, 0.9].entries()) {
        await page.evaluate((s) => window.draw(s), r.from + r.seconds * f);
        await page.screenshot({ path: path.join(here, `shots/stills/${r.id}-${i}.png`) });
      }
    }
    await page.setContent(`<base href="http://127.0.0.1:8124/shots/stills/"><body style="margin:0;display:grid;grid-template-columns:repeat(4,480px);gap:4px;background:#f0f">${rows
      .flatMap((r) => [0, 1].map((i) => `<img width=480 src="${r.id}-${i}.png">`)).join("")}`, { waitUntil: "networkidle" });
    await page.screenshot({ path: path.join(here, "shots/stills.png"), fullPage: true });
  } else {
    const picture = path.join(here, "shots/picture.json");
    writeFileSync(picture, JSON.stringify(await page.evaluate(() => window.record())));
    const track = path.join(here, "shots/voice");
    await buildVoice(page, rows, t, process.argv[2], track);
    execFileSync("python", [path.join(here, "mux.py"), picture, `${track}.json`, video], { stdio: "inherit" });
    console.log("saved", video);
  }
} finally {
  await browser.close();
  server.close();
}
