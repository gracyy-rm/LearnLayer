// Redoes only the sound (voice + music) on the already encoded picture: `node demo/mix.mjs <folder of recordings>`.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import path from "node:path";
import { scenes } from "./timeline.mjs";
import { buildVoice } from "./voice.mjs";

const here = import.meta.dirname;
let t = 0;
const rows = scenes.map((s) => ({ ...s, from: t, to: (t += s.seconds) }));
const server = createServer((_, res) => res.end("<!doctype html>")).listen(8124, "127.0.0.1");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
await page.goto("http://127.0.0.1:8124/");
const track = path.join(here, "shots/voice");
await buildVoice(page, rows, t, process.argv[2], track);
execFileSync("python", [path.join(here, "mux.py"), path.join(here, "shots/picture.json"), `${track}.json`,
  path.resolve(here, "../../demo/LearnLayer-final.mp4")], { stdio: "inherit" });
await browser.close();
server.close();
