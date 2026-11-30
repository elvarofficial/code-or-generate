// 16 s for the third quote post ("one button flips 25 game assets"): frame-exact on a virtual clock, 30 fps, with a
// cursor. The first frame already has the flip wave running across all 25 (the click happens just before the
// recording), then the flip back, the mesh view on every model, the flip inside the mesh view, a fly-in to the
// alchemist with its Code version scanning into Tripo API, and the card closing back out to all 25.
// Run: node record_flip.js [url]   (default: local server on dist/)  -> clips/flip-and-alchemist.mp4 (no sound)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { serve } from "./lib/serve.js";

const FPS = 30, W = 1920, H = 1080, END = 16.0;
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const OUT = "clips/frames-flip";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const local = process.argv[2] ? null : await serve(path.resolve("dist"));
const url = process.argv[2] || `${local.url}/?hq`;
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

const box = async (sel) => {
  const b = await page.locator(sel).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tripoBtn = await box('.switch button[data-route="tripo"]');
const codeBtn = await box('.switch button[data-route="code"]');
const meshBtn = await box("#mesh");
const rest = { x: W * 0.88, y: H * 0.9 }; // empty floor right of the barrel: no hover label pops up

// lights up, every late model scanned in
await page.mouse.move(rest.x, rest.y);
for (let i = 0; i < 60; i++) {
  await page.clock.runFor(100);
  await page.waitForTimeout(15);
}
const alchemistPt = await page.evaluate(({ W, H }) => {
  const { slots, camera, THREE } = window.__dbg;
  const s = slots.find((x) => x.id === "21-alchemist");
  const v = new THREE.Vector3(s.x, s.y + 0.5, s.z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
}, { W, H });

// the first flip starts a quarter second before frame 0, so the wave is already running when the clip opens
await page.mouse.move(codeBtn.x, codeBtn.y);
await page.mouse.click(codeBtn.x, codeBtn.y);
for (const ms of [33, 33, 34, 33, 33, 34, 33]) await page.clock.runFor(ms);

await page.addStyleTag({ content: "#cur{position:fixed;left:0;top:0;width:28px;height:28px;z-index:99;pointer-events:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))}" });
await page.evaluate(() => {
  const d = document.createElement("div");
  d.id = "cur";
  d.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M3 2l7.5 19 2.6-7.9L21 10.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(d);
});

// [time, target, click?]: reach the target over the 0.9 s before its time, click on arrival
const moves = [
  [0.0, codeBtn, false],
  [2.3, tripoBtn, true],     // the wave back into Tripo API
  [4.6, meshBtn, true],      // every model turns into its triangles
  [5.8, codeBtn, true],      // the flip inside the mesh view
  [7.6, meshBtn, true],      // solid again, on Code
  [8.6, alchemistPt, true],  // fly in to the alchemist, the others sink, the card opens
  [10.4, tripoBtn, true],    // the alchemist scans from Code into Tripo API
  [12.6, rest, false],
];
const keys = [[12.8, "Escape"]]; // the card closes, the camera pulls back out, the other 24 rise
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let pos = moves[0][1];
const done = new Set();

for (let f = 0; f < END * FPS; f++) {
  const t = f / FPS;
  for (let i = 1; i < moves.length; i++) {
    const [ti, p] = moves[i], [, p0] = moves[i - 1];
    if (t >= ti - 0.9 && t <= ti) {
      const k = ease((t - (ti - 0.9)) / 0.9);
      pos = { x: p0.x + (p.x - p0.x) * k, y: p0.y + (p.y - p0.y) * k };
    }
    if (t > ti) pos = p;
  }
  await page.mouse.move(pos.x, pos.y);
  await page.evaluate(({ x, y }) => (document.getElementById("cur").style.transform = `translate(${x - 4}px, ${y - 2}px)`), pos);
  for (let i = 1; i < moves.length; i++) {
    const [ti, p, click] = moves[i];
    if (click && t >= ti && !done.has(`m${i}`)) {
      done.add(`m${i}`);
      await page.mouse.click(p.x, p.y);
    }
  }
  for (const [ti, key] of keys) {
    if (t >= ti && !done.has(`k${ti}`)) {
      done.add(`k${ti}`);
      await page.keyboard.press(key);
    }
  }
  await page.clock.runFor(Math.round(((f + 1) * 1000) / FPS) - Math.round((f * 1000) / FPS));
  await page.screenshot({ path: `${OUT}/${String(f).padStart(4, "0")}.jpg`, type: "jpeg", quality: 92 });
}
await browser.close();
local?.close();
execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${OUT}/%04d.jpg`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart", "clips/flip-and-alchemist.mp4"]);
console.log("clips/flip-and-alchemist.mp4");
