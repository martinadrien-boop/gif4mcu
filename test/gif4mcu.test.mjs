// Run with: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decode, encode, resize, roundCorners, dropFrames, fitToScreen, toCHeader, DISPLAYS } from "../src/index.js";

const fx = (name) => new Uint8Array(readFileSync(new URL("./fixtures/" + name, import.meta.url)));
const expected = JSON.parse(readFileSync(new URL("./fixtures/expected.json", import.meta.url), "utf8"));

function sameVisiblePixels(actual, exp, label) {
  let diff = 0;
  for (let i = 0; i < exp.length; i += 4) {
    if (exp[i + 3] === 0) { assert.equal(actual[i + 3], 0, label + ": pixel " + i / 4 + " should be transparent"); continue; }
    diff = Math.max(diff, Math.abs(actual[i] - exp[i]), Math.abs(actual[i + 1] - exp[i + 1]), Math.abs(actual[i + 2] - exp[i + 2]));
  }
  assert.equal(diff, 0, label + ": pixels differ from Pillow by up to " + diff);
}

// A synthetic animation: a white square moving over a colour gradient.
function synthetic(w = 64, h = 48, n = 6) {
  const frames = [];
  for (let k = 0; k < n; k++) {
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, inSq = x >= k * 6 && x < k * 6 + 12 && y >= 10 && y < 22;
      rgba[o] = inSq ? 255 : (x * 4) & 255; rgba[o + 1] = inSq ? 255 : (y * 5) & 255; rgba[o + 2] = inSq ? 255 : 120; rgba[o + 3] = 255;
    }
    frames.push({ rgba, delay: 80 });
  }
  return { width: w, height: h, frames };
}

test("decodes an interlaced, multi-frame GIF exactly like Pillow", () => {
  const g = decode(fx("gradient.gif"));
  const e = expected.gradient;
  assert.equal(g.width, e.width); assert.equal(g.height, e.height);
  assert.equal(g.frames.length, e.frames.length);
  g.frames.forEach((f, i) => {
    assert.equal(f.delay, e.frames[i].delay, "delay of frame " + i);
    sameVisiblePixels(f.rgba, e.frames[i].rgba, "frame " + i);
  });
});

test("applies transparency and 'restore to background' disposal like web browsers", () => {
  const g = decode(fx("disposal.gif"));
  assert.equal(g.frames.length, 2);
  sameVisiblePixels(g.frames[0].rgba, expected.disposal.frames[0].rgba, "frame 0");
  // Browsers clear a disposed area to transparent (Pillow paints the background colour instead).
  const px = (x, y) => [...g.frames[1].rgba.subarray((y * 32 + x) * 4, (y * 32 + x) * 4 + 4)];
  assert.deepEqual(px(0, 0), [0, 0, 0, 0]);
  assert.deepEqual(px(5, 5), [0, 0, 0, 0]);
  assert.deepEqual(px(16, 16), [30, 30, 200, 255]);
});

test("rejects files that are not GIFs", () => {
  assert.throws(() => decode(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])), /Not a GIF/);
});

test("encode → decode round trip keeps size, frames, timing and colours", () => {
  const a = synthetic();
  const bytes = encode(a.frames, a.width, a.height, { colors: 256 });
  const b = decode(bytes);
  assert.equal(b.width, 64); assert.equal(b.height, 48); assert.equal(b.frames.length, 6);
  assert.equal(b.frames[3].delay, 80);
  let worst = 0;
  for (let i = 0; i < a.frames[2].rgba.length; i++) if (i % 4 !== 3) worst = Math.max(worst, Math.abs(a.frames[2].rgba[i] - b.frames[2].rgba[i]));
  assert.ok(worst <= 24, "colour error " + worst);
  // the white square is still pure white
  const o = (15 * 64 + 2 * 6 + 5) * 4;
  assert.deepEqual([...b.frames[2].rgba.subarray(o, o + 3)], [255, 255, 255]);
});

test("encoded files open in Pillow (checked by the fixture generator) and loop forever", () => {
  const a = synthetic();
  const bytes = encode(a.frames, a.width, a.height);
  const s = new TextDecoder().decode(bytes.subarray(0, 200));
  assert.ok(s.startsWith("GIF89a")); assert.ok(s.includes("NETSCAPE2.0"));
  assert.equal(bytes[bytes.length - 1], 0x3b);
});

test("resize 'cover' fills the screen exactly and crops the centre", () => {
  const a = synthetic(100, 50, 1);
  const r = resize(a, { width: 40, height: 40, fit: "cover" });
  assert.equal(r.width, 40); assert.equal(r.height, 40); assert.equal(r.frames[0].rgba.length, 40 * 40 * 4);
  // centre crop of a 100×50 source is x 25..75: left edge red ≈ 25*4
  assert.ok(Math.abs(r.frames[0].rgba[(20 * 40) * 4] - 102) < 12);
});

test("resize 'contain' letterboxes on the background colour", () => {
  const a = synthetic(100, 50, 1);
  const r = resize(a, { width: 40, height: 40, fit: "contain", background: [10, 20, 30] });
  assert.deepEqual([...r.frames[0].rgba.subarray(0, 4)], [10, 20, 30, 255]);
  const mid = (20 * 40 + 20) * 4;
  assert.notDeepEqual([...r.frames[0].rgba.subarray(mid, mid + 3)], [10, 20, 30]);
});

test("down-sampling averages instead of skipping pixels (no aliasing)", () => {
  // 1-pixel black/white stripes become mid grey, not a random pattern
  const w = 64, rgba = new Uint8ClampedArray(w * w * 4);
  for (let i = 0; i < w * w; i++) { const v = (i % w) % 2 ? 255 : 0; rgba.set([v, v, v, 255], i * 4); }
  const r = resize({ width: w, height: w, frames: [{ rgba, delay: 100 }] }, { width: 16, height: 16, fit: "fill" });
  for (let i = 0; i < 16 * 16; i++) assert.ok(Math.abs(r.frames[0].rgba[i * 4] - 128) < 20);
});

test("roundCorners blends the corners into the background with a smooth edge", () => {
  const a = synthetic(40, 40, 1);
  const r = roundCorners(resize(a, { width: 40, height: 40 }), 12, [0, 0, 0]);
  const px = (x, y) => [...r.frames[0].rgba.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 3)];
  assert.deepEqual(px(0, 0), [0, 0, 0]);
  assert.deepEqual(px(39, 39), [0, 0, 0]);
  assert.notDeepEqual(px(20, 20), [0, 0, 0]);
  // a partially covered edge pixel exists (anti-aliasing)
  let partial = false;
  for (let x = 0; x < 12; x++) { const v = px(x, 3)[2]; if (v > 0 && v < 120) partial = true; }
  assert.ok(partial);
});

test("dropFrames keeps the total duration", () => {
  const f = synthetic(8, 8, 7).frames;
  const d = dropFrames(f, 3);
  assert.equal(d.length, 3);
  assert.equal(d.reduce((s, x) => s + x.delay, 0), 7 * 80);
});

test("fitToScreen hits the exact size and stays under the byte budget", async () => {
  const src = encode(synthetic(200, 150, 12).frames, 200, 150, { colors: 256 });
  const r = await fitToScreen(src, { width: 120, height: 120, radius: 16, maxBytes: 9000 });
  assert.equal(r.width, 120); assert.equal(r.height, 120);
  assert.ok(r.fits, "should fit, got " + r.bytes.length);
  assert.ok(r.bytes.length <= 9000);
  const back = decode(r.bytes);
  assert.equal(back.width, 120);
  assert.equal(back.frames.reduce((s, f) => s + f.delay, 0), 12 * 80, "same total duration");
});

test("fitToScreen reports when even the smallest version is too big", async () => {
  const src = encode(synthetic(200, 150, 4).frames, 200, 150);
  const r = await fitToScreen(src, { width: 200, height: 150, maxBytes: 50 });
  assert.equal(r.fits, false);
});

test("toCHeader produces a valid C array with the exact bytes", () => {
  const bytes = encode(synthetic(16, 16, 2).frames, 16, 16, { colors: 16 });
  const h = toCHeader(bytes, "my-cat.gif", { width: 16, height: 16 });
  assert.match(h, /const uint8_t my_cat_gif\[\] PROGMEM = \{/);
  assert.match(h, new RegExp("const size_t my_cat_gif_len = " + bytes.length + ";"));
  assert.match(h, /#define MY_CAT_GIF_WIDTH 16/);
  const parsed = [...h.matchAll(/0x([0-9a-f]{2})/g)].map((m) => parseInt(m[1], 16));
  assert.deepEqual(parsed, [...bytes]);
  assert.match(toCHeader(bytes, "3d"), /const uint8_t _3d\[\]/);
});

test("display presets have sane sizes", () => {
  for (const d of DISPLAYS) assert.ok(d.width > 0 && d.height > 0 && d.name);
});
