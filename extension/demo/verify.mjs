// Plays the whole video and checks that the picture keeps up with the clock,
// using the progress line along the bottom edge as the picture's own timestamp.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
const file = readFileSync("../demo/LearnLayer-final.mp4");
const server = createServer((req, res) => {
  if (req.url === "/v.mp4") { res.writeHead(200, { "content-type": "video/mp4" }); return res.end(file); }
  res.writeHead(200, { "content-type": "text/html" }); res.end("<video muted></video>");
}).listen(8125, "127.0.0.1");
const browser = await chromium.launch({ channel: "chrome", args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
await page.goto("http://127.0.0.1:8125/");
console.log(await page.evaluate(async () => {
  const v = document.querySelector("video");
  v.src = URL.createObjectURL(await (await fetch("v.mp4")).blob());
  await new Promise((r) => v.addEventListener("loadeddata", r, { once: true }));
  const canvas = new OffscreenCanvas(480, 1), ctx = canvas.getContext("2d", { willReadFrequently: true });
  const samples = [];
  let previous = 0, biggestGap = 0, frames = 0;
  const onFrame = (_, meta) => {
    frames++;
    if (meta.mediaTime - previous > biggestGap) { biggestGap = meta.mediaTime - previous; window.gapAt = meta.mediaTime; }
    previous = meta.mediaTime;
    ctx.drawImage(v, 0, 1077, 1920, 1, 0, 0, 480, 1);
    const d = ctx.getImageData(0, 0, 480, 1).data;
    let n = 0; while (n < 480 && d[n * 4 + 2] > 200 && d[n * 4] > 95 && d[n * 4] < 175) n++;
    samples.push([meta.mediaTime, (n / 480) * v.duration]);
    v.requestVideoFrameCallback(onFrame);
  };
  v.requestVideoFrameCallback(onFrame);
  v.playbackRate = 1;
  await v.play();
  await new Promise((r) => (v.onended = r));
  // Wipes and the dark ends hide the line, so only count samples where it is visible.
  const behind = samples.filter(([t, shown]) => shown > 1 && t - shown > 1.5);
  const spans = [];
  for (const [t, shown] of behind) {
    const last = spans.at(-1);
    if (last && t - last.to < 1) last.to = t; else spans.push({ from: t, to: t, lag: t - shown });
  }
  return { duration: v.duration, frames, biggestGap, gapAt: window.gapAt, behind: spans.map((s) => [s.from.toFixed(1), s.to.toFixed(1), s.lag.toFixed(1)]) };
}));
await browser.close(); server.close();
