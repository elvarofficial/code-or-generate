// 15 s close-up of the golem on the live page, for the second quote post: frame-exact on a virtual clock, 30 fps,
// with a cursor. The first frame is already close on the golem with its card open (the fly-in happens before the
// recording starts): Tripo API walking, scan into Code, the mesh view on both routes, back to Tripo API.
// Run: node record_golem.js [url]   (default: local server on dist/)  -> clips/golem-close.mp4 (no sound)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright";
import { serve } from "./lib/serve.js";

const FPS = 30, W = 1920, H = 1080, END = 15.0;
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const OUT = "clips/frames-golem";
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
// stop the page clock: from here it moves only by runFor, one frame at a time. install() alone lets it keep running
// with real time, so every slow screenshot used to play the walk, the spin and the scan faster than the live page.
await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1);
// let the lights come up and every late model scan in before the first frame
const start = { x: W * 0.62, y: H * 0.82 };
await page.mouse.move(start.x, start.y);
for (let i = 0; i < 60; i++) {
  await page.clock.runFor(100);
  await page.waitForTimeout(15);
}

// fly in before the first frame: click the golem, let the camera settle, the others sink and the card open
const golemPt = await page.evaluate(({ W, H }) => {
  const { slots, camera, THREE } = window.__dbg;
  const s = slots.find((x) => x.id === "06-golem");
  const v = new THREE.Vector3(s.x, s.y + 0.55, s.z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
}, { W, H });
await page.mouse.click(golemPt.x, golemPt.y);
// the cursor waits on the floor left of the golem, clear of the model and the card
const rest = { x: W * 0.4, y: H * 0.86 };
await page.mouse.move(rest.x, rest.y);
for (let i = 0; i < 30; i++) {
  await page.clock.runFor(100);
  await page.waitForTimeout(15);
}
// start the facing sweep at three-quarter left (-0.9 rad): 15 s at 0.12 rad/s end at three-quarter right (+0.9)
await page.evaluate(() => {
  const s = window.__dbg.slots.find((x) => x.id === "06-golem");
  s.facing = -1.25;
  s.spinOff = 0;
});

await page.addStyleTag({ content: "#cur{position:fixed;left:0;top:0;width:28px;height:28px;z-index:99;pointer-events:none;filter:drop-shadow(0 2px 4px rgba(0,0,0,.5))}" });
await page.evaluate(() => {
  const d = document.createElement("div");
  d.id = "cur";
  d.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M3 2l7.5 19 2.6-7.9L21 10.6z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(d);
});

const box = async (sel) => {
  const b = await page.locator(sel).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
const tripoBtn = await box('.switch button[data-route="tripo"]');
const codeBtn = await box('.switch button[data-route="code"]');
const meshBtn = await box("#mesh");

// [time, target, click?]: reach the target over the 0.9 s before its time, click on arrival
const moves = [
  [0.0, rest, false],       // Tripo API walking toward the camera
  [3.5, codeBtn, true],     // scan from Tripo API into Code
  [6.5, meshBtn, true],     // Code in mesh view
  [8.5, tripoBtn, true],    // scan into Tripo API, still in mesh view
  [10.5, meshBtn, true],    // solid again
  [12.6, rest, false],
];
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
let pos = moves[0][1];
const clicked = new Set();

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
  // the real pointer follows the drawn one, so the camera's pointer sway moves smoothly instead of jumping on a click
  await page.mouse.move(pos.x, pos.y);
  await page.evaluate(({ x, y }) => (document.getElementById("cur").style.transform = `translate(${x - 4}px, ${y - 2}px)`), pos);
  for (let i = 1; i < moves.length; i++) {
    const [ti, p, click] = moves[i];
    if (click && t >= ti && !clicked.has(i)) {
      clicked.add(i);
      await page.mouse.click(p.x, p.y);
    }
  }
  await page.clock.runFor(Math.round(((f + 1) * 1000) / FPS) - Math.round((f * 1000) / FPS)); // whole ms, 33/33/34: exactly 1 s per 30 frames
  await page.screenshot({ path: `${OUT}/${String(f).padStart(4, "0")}.jpg`, type: "jpeg", quality: 92 });
}
await browser.close();
local?.close();
execFileSync(FFMPEG, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", `${OUT}/%04d.jpg`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "16", "-movflags", "+faststart", "clips/golem-close.mp4"]);
console.log("clips/golem-close.mp4");
