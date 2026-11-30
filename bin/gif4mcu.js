#!/usr/bin/env node
// gif4mcu command line: fit a GIF to a screen and export it for firmware.
import { readFileSync, writeFileSync } from "node:fs";
import { basename, extname } from "node:path";
import { fitToScreen, toCHeader, DISPLAYS } from "../src/index.js";

const HELP = `gif4mcu — fit animated GIFs onto small microcontroller screens

Usage:
  gif4mcu <input.gif> --size 240x240 [options]
  gif4mcu <input.gif> --display gc9a01 [options]

Options:
  --size WxH          target size in pixels (exact)
  --display ID        use a preset instead of --size (see --list)
  --fit MODE          cover (crop, default) | contain (letterbox) | fill (stretch)
  --radius N|round    round the corners (round = circle for round screens)
  --max-kb N          stay under N kilobytes (lowers colours, then frame rate)
  --max-frames N      keep at most N frames (same total duration)
  --colors N          maximum colours per frame (2-256, default 256)
  --bg #RRGGBB        background for letterbox, corners and transparency (default #000000)
  -o FILE             output .gif (default: <input>-<W>x<H>.gif)
  --header [NAME]     also write a C header (.h) for Arduino / ESP-IDF
  --list              list display presets
  -h, --help          show this help
`;

const args = process.argv.slice(2);
const opt = {}; const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "-h" || a === "--help") opt.help = true;
  else if (a === "--list") opt.list = true;
  else if (a === "--header") { opt.header = true; if (args[i + 1] && !args[i + 1].startsWith("-")) opt.headerName = args[++i]; }
  else if (a === "-o") opt.out = args[++i];
  else if (a.startsWith("--")) opt[a.slice(2)] = args[++i];
  else files.push(a);
}
if (opt.list) { for (const d of DISPLAYS) console.log(d.id.padEnd(18) + (d.width + "x" + d.height).padEnd(10) + d.name); process.exit(0); }
if (opt.help || !files.length) { console.log(HELP); process.exit(opt.help ? 0 : 1); }

let width, height, round = false;
if (opt.display) {
  const d = DISPLAYS.find((x) => x.id === opt.display);
  if (!d) { console.error("Unknown display: " + opt.display + " (see --list)"); process.exit(1); }
  width = d.width; height = d.height; round = !!d.round;
}
if (opt.size) {
  const m = /^(\d+)x(\d+)$/i.exec(opt.size);
  if (!m) { console.error("--size must look like 240x240"); process.exit(1); }
  width = +m[1]; height = +m[2];
}
if (!width) { console.error("Give --size WxH or --display ID"); process.exit(1); }
const hex = (s) => { const m = /^#?([0-9a-f]{6})$/i.exec(s || "000000"); if (!m) { console.error("--bg must look like #000000"); process.exit(1); } const v = parseInt(m[1], 16); return [v >> 16, (v >> 8) & 255, v & 255]; };
const radius = opt.radius === "round" || (round && opt.radius === undefined) ? Math.min(width, height) / 2 : Number(opt.radius || 0);

const input = files[0];
const t0 = Date.now();
const r = await fitToScreen(new Uint8Array(readFileSync(input)), {
  width, height, radius, fit: opt.fit || "cover", background: hex(opt.bg),
  maxBytes: opt["max-kb"] ? Number(opt["max-kb"]) * 1024 : undefined,
  maxFrames: opt["max-frames"] ? Number(opt["max-frames"]) : undefined,
  colors: opt.colors ? Number(opt.colors) : undefined,
});
const stem = basename(input, extname(input));
const out = opt.out || stem + "-" + width + "x" + height + ".gif";
writeFileSync(out, r.bytes);
console.log(out + ": " + width + "x" + height + ", " + r.frames + " frames, " + r.colors + " colours, " + (r.bytes.length / 1024).toFixed(1) + " KB (" + (Date.now() - t0) + " ms)");
if (!r.fits) console.warn("Warning: still above --max-kb. Try a smaller size, --max-frames or --colors.");
if (opt.header) {
  const name = opt.headerName || basename(out, ".gif").replace(/[^A-Za-z0-9_]/g, "_") + "_gif";
  const hfile = name + ".h";
  writeFileSync(hfile, toCHeader(r.bytes, name, { width, height, comment: basename(input) }));
  console.log(hfile + ": const uint8_t " + name + "[], size_t " + name + "_len");
}
