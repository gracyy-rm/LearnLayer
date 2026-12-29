// The YouTube thumbnail (1280x720), built around a real screenshot of the extension.
import { chromium } from "@playwright/test";
import { readFileSync, statSync } from "node:fs";

const shot = "data:image/png;base64," + readFileSync(new URL("shots/walk2-5.png", import.meta.url)).toString("base64");
const out = "../demo/thumbnail.png";
const html = `<!doctype html><style>
  body { margin:0; width:1280px; height:720px; overflow:hidden; position:relative; font-family:"Segoe UI",system-ui,sans-serif; color:#fff;
    background:radial-gradient(900px 700px at 88% 40%, #5b4cf0 0%, transparent 65%), linear-gradient(135deg,#0b0c24,#1a1750); }
  div { position:absolute; box-sizing:border-box; white-space:nowrap; }
  .brand { left:64px; top:54px; display:flex; align-items:center; gap:18px; font-size:40px; font-weight:700; }
  .logo { position:static; width:66px; height:66px; border-radius:16px; background:#6366f1; display:grid; place-items:center; font-size:40px; font-weight:800; }
  h1 { position:absolute; left:60px; top:158px; margin:0; font-size:104px; line-height:1.04; letter-spacing:-3px; font-weight:900; text-shadow:0 8px 30px rgba(0,0,0,.45); }
  h1 b { color:#ffd43b; font-weight:900; }
  .pill { left:64px; top:570px; background:#fff; color:#1a1750; font-size:40px; font-weight:800; padding:14px 30px; border-radius:50px; }
  .card { left:742px; top:136px; width:482px; height:420px; border-radius:28px; background:#fafaf8; transform:rotate(3deg);
    box-shadow:0 30px 70px rgba(0,0,0,.55); border:6px solid #fff; overflow:hidden; }
  .crop { left:0; width:482px; overflow:hidden; }
  .crop img { position:absolute; width:${840 * 0.66}px; }
  .head { left:0; top:0; width:100%; height:86px; background:#4f46e5; color:#fff; font-size:34px; font-weight:800; padding:20px 30px; }
  .tag { left:778px; top:524px; background:#ffd43b; color:#111; font-size:38px; font-weight:900; padding:12px 28px; border-radius:16px; transform:rotate(-4deg); box-shadow:0 12px 30px rgba(0,0,0,.4); }
</style>
<div class="brand"><div class="logo">L</div>LearnLayer</div>
<h1>STUCK ON<br>TECH DOCS?<br><b>SEE IT.</b></h1>
<div class="pill">AI Chrome Extension</div>
<div class="card">
  <div class="head">Three-way handshake</div>
  <div class="crop" style="top:102px;height:292px"><img src="${shot}" style="width:${840 * 0.72}px;left:-67px;top:${-745 * 0.72}px"></div>
</div>
<div class="tag">Watch it happen ▶</div>`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.setContent(html, { waitUntil: "load" });
await page.screenshot({ path: out });
// A small copy, to see how it reads in a list of videos.
await page.setViewportSize({ width: 320, height: 180 });
await page.setContent(`<body style="margin:0"><img width=320 src="data:image/png;base64,${readFileSync(out).toString("base64")}">`, { waitUntil: "load" });
await page.screenshot({ path: "demo/shots/thumbnail-small.png" });
await browser.close();
console.log(Math.round(statSync(out).size / 1024), "KB");
