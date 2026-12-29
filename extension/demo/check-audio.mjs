// Decodes the finished video's sound and reports when speech is heard, to compare with the planned scene times.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { scenes } from "./timeline.mjs";

const b64 = readFileSync(new URL("../../demo/LearnLayer-final.mp4", import.meta.url)).toString("base64");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
let t = 0;
const spans = scenes.map((s) => ({ id: s.id, from: t, to: (t += s.seconds) }));
console.log(await page.evaluate(async ({ b64, spans }) => {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer);
  const x = a.getChannelData(0);
  const lines = spans.map(({ id, from, to }) => {
    let first = null, last = 0, sum = 0, count = 0;
    for (let i = Math.round(from * 48000); i + 960 <= Math.min(x.length, to * 48000); i += 960) {
      let e = 0; for (let j = i; j < i + 960; j++) e += x[j] * x[j];
      const rms = Math.sqrt(e / 960);
      if (rms > 0.01) { first ??= i / 48000 - from; last = i / 48000 - from; sum += e; count += 960; }
    }
    return `${id.padEnd(9)} scene ${(to - from).toFixed(1)}s  speech ${first?.toFixed(2)} to ${last.toFixed(2)}  level ${(10 * Math.log10(sum / count)).toFixed(1)} dB`;
  });
  return `sound ${a.duration.toFixed(2)}s\n${lines.join("\n")}`;
}, { b64, spans }));
await browser.close();
