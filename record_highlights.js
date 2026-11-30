// Third quote post, re-cut 30.11: the six showpieces back to back on the live page in ?reel mode, close up from the
// first frame. Each one arrives as its Code version and the scan turns it into the Tripo API version; the camera
// flies from one to the next. Frame-exact on a virtual clock, 30 fps.
// Run: node record_highlights.js [url]   (default: local server on dist/)  -> clips/highlights.mp4 (no sound)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { serve } from "./lib/serve.js";

const FPS = 30, W = 1920, H = 1080;
// golem first, then the five statues; 2.8 s each, the scan 0.8 s in (0.5 s on the first, which is already in place)
const ORDER = ["06-golem", "21-alchemist", "23-knight", "25-dragonhoard", "24-goblin", "22-blacksmith"];
const SEG = 2.8, FLIP_FIRST = 0.5, FLIP = 0.8, END = ORDER.length * SEG;
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const OUT = "clips/frames-highlights";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const local = process.argv[2] ? null : await serve(path.resolve("dist"));
const url = (process.argv[2] || `${local.url}/`) + "?reel&route=code&hq";
const browser = await chromium.launch({ args: ["--use-angle=d3d11", "--force_high_performance_gpu", "--ignore-gpu-blocklist", "--enable-webgl"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.clock.install({ time: 0 });
await page.goto(url);
for (let i = 0; i < 600; i++) {
  await page.clock.runFor(100);
  await page.waitForTimeout(60);
  if (await page.evaluate(() => document.getElementById("loader")?.classList.contains("done") && window.__dbg?.state.tripoReady)) break;
}
// the page clock moves only by runFor from here (see record_golem.js)
await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1);

const idx = await page.evaluate((ids) => ids.map((id) => window.__dbg.slots.findIndex((s) => s.id === id)), ORDER);
// the first showpiece is in place before frame 0: camera settled, three-quarter left
await page.evaluate((k) => window.__reel.focus(k), idx[0]);
for (let i = 0; i < 30; i++) await page.clock.runFor(100);
await page.evaluate((k) => {
  const s = window.__dbg.slots[k];
  s.facing = -1.25;
  s.spinOff = 0;
}, idx[0]);

const fired = new Set();
for (let f = 0; f < Math.round(END * FPS); f++) {
  const t = f / FPS;
  const seg = Math.min(ORDER.length - 1, Math.floor(t / SEG));
  const local_t = t - seg * SEG;
  // a new showpiece: it arrives as Code (no scan) while the camera flies over to it
  if (seg > 0 && !fired.has(`in${seg}`)) {
    fired.add(`in${seg}`);
    await page.evaluate((k) => (window.__reel.focus(k), window.__reel.route("code", false)), idx[seg]);
  }
  // the scan into Tripo API
  if (local_t >= (seg === 0 ? FLIP_FIRST : FLIP) && !fired.has(`flip${seg}`)) {
    fired.add(`flip${seg}`);
    await page.evaluate(() => window.__reel.route("tripo"));
  }
  await page.clock.runFor(Math.round(((f + 1) * 1000) / FPS) - Math.round((f * 1000) / FPS));
  await page.screenshot({ path: `${OUT}/${String(f).padStart(4, "0")}.jpg`, type: "jpeg", quality: 92 });
}
await browser.close();
local?.close();
execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${OUT}/%04d.jpg`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart", "clips/highlights.mp4"]);
console.log("clips/highlights.mp4");
