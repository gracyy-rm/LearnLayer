// Contact sheets of the finished video, one frame every few seconds, for checking it.
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
const every = Number(process.argv[2] ?? 3);
const file = readFileSync("../demo/LearnLayer-final.mp4");
mkdirSync("demo/shots", { recursive: true });
const server = createServer((req, res) => {
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(file); }
  res.writeHead(200, { "content-type": "text/html" }); res.end('<body style="margin:0"><canvas width=1920 height=2160></canvas>');
}).listen(8125, "127.0.0.1");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1920, height: 2160 } });
await page.goto("http://127.0.0.1:8125/");
const duration = await page.evaluate(async () => {
  const v = (window.v = document.createElement("video")); v.muted = true;
  v.src = URL.createObjectURL(await (await fetch("v.mp4")).blob());
  await new Promise((r) => v.addEventListener("loadeddata", r, { once: true }));
  return v.duration;
});
for (let sheet = 0; sheet * 16 * every < duration; sheet++) {
  await page.evaluate(async ([start, every]) => {
    const ctx = document.querySelector("canvas").getContext("2d");
    ctx.fillStyle = "#f0f"; ctx.fillRect(0, 0, 1920, 2160);
    for (let i = 0; i < 16; i++) {
      const t = start + i * every;
      if (t >= v.duration) break;
      const shown = new Promise((r) => v.requestVideoFrameCallback(r)); v.currentTime = t + 0.01; await shown; await new Promise((r) => setTimeout(r, 150));
      const x = (i % 2) * 962, y = Math.floor(i / 2) * 270;
      ctx.drawImage(v, x, y, 480, 270); ctx.fillStyle = "#fff"; ctx.fillRect(x, y, 46, 18); ctx.fillStyle = "#000"; ctx.font = "14px sans-serif"; ctx.fillText(t + "s", x + 4, y + 14);
    }
  }, [sheet * 16 * every, every]);
  await page.screenshot({ path: `demo/shots/sheet${sheet}.png`, clip: { x: 0, y: 0, width: 1442, height: 2160 } });
}
console.log(duration);
await browser.close(); server.close();
