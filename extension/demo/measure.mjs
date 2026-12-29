// Measures the voice recordings: length, where speech starts and ends, loudness and background noise.
import { chromium } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const name of readdirSync(dir).filter((f) => f.endsWith(".m4a"))) {
  const data = readFileSync(path.join(dir, name)).toString("base64");
  const r = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes.buffer);
    const x = audio.getChannelData(0), n = 960; // 20 ms windows
    const rms = [];
    let peak = 0;
    for (let i = 0; i + n <= x.length; i += n) {
      let e = 0;
      for (let j = i; j < i + n; j++) { e += x[j] * x[j]; peak = Math.max(peak, Math.abs(x[j])); }
      rms.push(Math.sqrt(e / n));
    }
    const sorted = [...rms].sort((a, b) => a - b);
    const q = (p) => sorted[Math.floor(p * (sorted.length - 1))];
    const gate = Math.max(q(0.95) * 0.08, q(0.1) * 3);
    const first = rms.findIndex((v) => v > gate), last = rms.findLastIndex((v) => v > gate);
    const db = (v) => +(20 * Math.log10(v + 1e-9)).toFixed(1);
    let pause = 0, longest = 0;
    for (let i = first; i <= last; i++) { pause = rms[i] > gate ? 0 : pause + 1; longest = Math.max(longest, pause); }
    return { length: +audio.duration.toFixed(2), from: +(first * 0.02).toFixed(2), to: +((last + 1) * 0.02).toFixed(2),
      speech: +((last - first + 1) * 0.02).toFixed(2), longestPause: +(longest * 0.02).toFixed(2),
      loud: db(q(0.8)), noise: db(q(0.05)), peak: db(peak), channels: audio.numberOfChannels };
  }, data);
  console.log(name.padEnd(24), JSON.stringify(r));
}
await browser.close();
