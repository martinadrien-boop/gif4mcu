// gif4mcu — fit animated GIFs onto small microcontroller screens.
// Pure JavaScript, zero dependencies. Runs in browsers, Node.js 18+, Deno, Bun and edge runtimes.
// MIT License.

/**
 * @typedef {{ rgba: Uint8ClampedArray, delay: number }} Frame   delay in milliseconds
 * @typedef {{ width: number, height: number, frames: Frame[] }} Animation
 * @typedef {[number, number, number]} RGB
 */

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

function lzwDecode(minSize, data, n) {
  const out = new Uint8Array(n);
  const clear = 1 << minSize, eoi = clear + 1;
  const prefix = new Int16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = minSize + 1, mask = (1 << size) - 1, avail = clear + 2, old = -1, first = 0;
  let bits = 0, datum = 0, op = 0, ip = 0, top = 0;
  while (op < n) {
    if (top === 0) {
      while (bits < size) { if (ip >= data.length) return out; datum |= data[ip++] << bits; bits += 8; }
      let code = datum & mask; datum >>= size; bits -= size;
      if (code === clear) { size = minSize + 1; mask = (1 << size) - 1; avail = clear + 2; old = -1; continue; }
      if (code === eoi) break;
      if (old === -1) { out[op++] = suffix[code]; old = code; first = code; continue; }
      const inCode = code;
      if (code >= avail) { stack[top++] = first; code = old; }
      while (code > clear) { stack[top++] = suffix[code]; code = prefix[code]; }
      first = suffix[code];
      stack[top++] = first;
      if (avail < 4096) {
        prefix[avail] = old; suffix[avail] = first; avail++;
        if ((avail & mask) === 0 && avail < 4096) { size++; mask += avail; }
      }
      old = inCode;
    }
    top--; out[op++] = stack[top];
  }
  return out;
}

// Walks the GIF blocks and calls onImage for each image descriptor.
function walk(u8, onImage, wantData) {
  let p = 6;
  const rd16 = () => { const v = u8[p] | (u8[p + 1] << 8); p += 2; return v; };
  const W = rd16(), H = rd16(), f = u8[p++]; p += 2;
  let gct = null;
  if (f & 0x80) { const n = 1 << ((f & 7) + 1); gct = u8.subarray(p, p + n * 3); p += n * 3; }
  let gce = { disp: 0, trans: -1, delay: 10 };
  while (p < u8.length) {
    const b = u8[p++];
    if (b === 0x3B) break;
    if (b === 0x21) {
      const lab = u8[p++];
      if (lab === 0xF9 && u8[p] === 4) {
        const pf = u8[p + 1], d = u8[p + 2] | (u8[p + 3] << 8), ti = u8[p + 4];
        gce = { disp: (pf >> 2) & 7, trans: (pf & 1) ? ti : -1, delay: d };
        p += 5;
      }
      let s; while (p < u8.length && (s = u8[p++])) p += s;
      continue;
    }
    if (b === 0x2C) {
      const x = rd16(), y = rd16(), w = rd16(), h = rd16(), lf = u8[p++];
      let ct = gct;
      if (lf & 0x80) { const n = 1 << ((lf & 7) + 1); ct = u8.subarray(p, p + n * 3); p += n * 3; }
      const mcs = u8[p++];
      const start = p; let tot = 0, s;
      while (p < u8.length && (s = u8[p++])) { tot += s; p += s; }
      let data = null;
      if (wantData) {
        data = new Uint8Array(tot); let q = start, o = 0;
        while ((s = u8[q++])) { data.set(u8.subarray(q, q + s), o); o += s; q += s; }
      }
      if (onImage({ x, y, w, h, ct, inter: !!(lf & 0x40), mcs, data, gce }) === false) break;
      gce = { disp: 0, trans: -1, delay: 10 };
      continue;
    }
    break;
  }
  return { W, H };
}

/**
 * Decodes a GIF (GIF87a or GIF89a) into full RGBA frames, applying disposal and transparency.
 * Very long animations are thinned out so that at most `maxPixels` pixels are kept in memory.
 * @param {Uint8Array | ArrayBuffer} input
 * @param {{ maxPixels?: number }} [options]
 * @returns {Animation & { sourceFrames: number }}
 */
export function decode(input, options = {}) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  const head = String.fromCharCode(...u8.subarray(0, 6));
  if (head !== "GIF87a" && head !== "GIF89a") throw new Error("Not a GIF file");
  let count = 0;
  const { W, H } = walk(u8, () => { count++; }, false);
  if (!W || !H || !count) throw new Error("Empty GIF");
  const step = Math.max(1, Math.ceil(count * W * H / (options.maxPixels || 24e6)));
  const canvas = new Uint8ClampedArray(W * H * 4);
  const frames = [];
  let i = 0, pending = 0;
  walk(u8, (im) => {
    const g = im.gce;
    const prev = g.disp === 3 ? canvas.slice(0) : null;
    const idx = lzwDecode(im.mcs, im.data, im.w * im.h);
    const rows = [];
    if (im.inter) for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let r = s; r < im.h; r += d) rows.push(r);
    for (let r = 0; r < im.h; r++) {
      const yy = im.y + (im.inter ? rows[r] : r);
      if (yy >= H) continue;
      for (let c = 0; c < im.w; c++) {
        const k = idx[r * im.w + c], xx = im.x + c;
        if (k === g.trans || xx >= W || !im.ct || k * 3 + 2 >= im.ct.length) continue;
        const o = (yy * W + xx) * 4;
        canvas[o] = im.ct[k * 3]; canvas[o + 1] = im.ct[k * 3 + 1]; canvas[o + 2] = im.ct[k * 3 + 2]; canvas[o + 3] = 255;
      }
    }
    pending += (g.delay < 2 ? 10 : g.delay) * 10;
    if (i % step === 0) { frames.push({ rgba: canvas.slice(0), delay: pending }); pending = 0; }
    else if (frames.length) { frames[frames.length - 1].delay += pending; pending = 0; }
    i++;
    if (g.disp === 2) {
      for (let r = im.y; r < Math.min(H, im.y + im.h); r++) canvas.fill(0, (r * W + im.x) * 4, (r * W + Math.min(W, im.x + im.w)) * 4);
    } else if (g.disp === 3 && prev) canvas.set(prev);
  }, true);
  return { width: W, height: H, frames, sourceFrames: count };
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

function medianCut(samples, n) {
  let boxes = [Array.from({ length: samples.length / 3 }, (_, i) => i)];
  const range = (b, ch) => { let lo = 255, hi = 0; for (const i of b) { const v = samples[i * 3 + ch]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo; };
  while (boxes.length < n) {
    let best = -1, bestScore = -1, bestCh = 0;
    boxes.forEach((b, bi) => {
      if (b.length < 2) return;
      for (let ch = 0; ch < 3; ch++) { const r = range(b, ch) * Math.sqrt(b.length); if (r > bestScore) { bestScore = r; best = bi; bestCh = ch; } }
    });
    if (best < 0 || bestScore <= 0) break;
    const b = boxes[best].sort((a, c) => samples[a * 3 + bestCh] - samples[c * 3 + bestCh]);
    const mid = b.length >> 1;
    boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
  }
  return boxes.map((b) => {
    let r = 0, g = 0, bl = 0;
    for (const i of b) { r += samples[i * 3]; g += samples[i * 3 + 1]; bl += samples[i * 3 + 2]; }
    const k = b.length || 1;
    return [Math.round(r / k), Math.round(g / k), Math.round(bl / k)];
  });
}

function writer() {
  let buf = new Uint8Array(1 << 16), len = 0;
  const grow = (n) => {
    if (len + n <= buf.length) return;
    let s = buf.length * 2; while (s < len + n) s *= 2;
    const nb = new Uint8Array(s); nb.set(buf.subarray(0, len)); buf = nb;
  };
  return {
    byte(b) { grow(1); buf[len++] = b; },
    word(w) { grow(2); buf[len++] = w & 255; buf[len++] = (w >> 8) & 255; },
    bytes(a, n) { grow(n); buf.set(a.subarray(0, n), len); len += n; },
    str(s) { for (let i = 0; i < s.length; i++) this.byte(s.charCodeAt(i)); },
    out() { return buf.slice(0, len); },
  };
}

function lzwEncode(idx, minSize, wr) {
  wr.byte(minSize);
  const clear = 1 << minSize, eoi = clear + 1;
  let size = minSize + 1, next = eoi + 1, dict = new Map();
  let cur = 0, nbits = 0, bl = 0;
  const blk = new Uint8Array(255);
  const emit = (code) => {
    cur |= code << nbits; nbits += size;
    while (nbits >= 8) { blk[bl++] = cur & 255; cur >>>= 8; nbits -= 8; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
  };
  emit(clear);
  let prefix = idx[0];
  for (let i = 1; i < idx.length; i++) {
    const k = idx[i], key = prefix * 256 + k, v = dict.get(key);
    if (v !== undefined) { prefix = v; continue; }
    emit(prefix);
    if (next === 4096) { emit(clear); dict = new Map(); size = minSize + 1; next = eoi + 1; }
    else { if (next >= (1 << size)) size++; dict.set(key, next++); }
    prefix = k;
  }
  emit(prefix); emit(eoi);
  if (nbits > 0) { blk[bl++] = cur & 255; if (bl === 255) { wr.byte(255); wr.bytes(blk, 255); bl = 0; } }
  if (bl) { wr.byte(bl); wr.bytes(blk, bl); }
  wr.byte(0);
}

/**
 * Encodes frames into an animated GIF. Every frame gets its own palette (median cut),
 * so colours stay faithful even when the scene changes. Transparent pixels are flattened
 * onto `background` because small screens have no alpha.
 * @param {Frame[]} frames  frames already at width × height
 * @param {number} width
 * @param {number} height
 * @param {{ colors?: number, background?: RGB, loop?: boolean }} [options]
 * @returns {Uint8Array}
 */
export function encode(frames, width, height, options = {}) {
  const colors = Math.max(2, Math.min(256, options.colors || 128));
  const bg = options.background || [0, 0, 0];
  let bits = 1; while ((1 << bits) < colors) bits++;
  const size = 1 << bits;
  const wr = writer();
  wr.str("GIF89a"); wr.word(width); wr.word(height); wr.byte(0x70); wr.byte(0); wr.byte(0);
  if (frames.length > 1 && options.loop !== false) { wr.byte(0x21); wr.byte(0xFF); wr.byte(11); wr.str("NETSCAPE2.0"); wr.byte(3); wr.byte(1); wr.word(0); wr.byte(0); }
  const n = width * height, idx = new Uint8Array(n), cache = new Int16Array(32768);
  const every = Math.max(1, Math.floor(n / 12000));
  const flat = new Uint8Array(n * 3);
  for (const f of frames) {
    const px = f.rgba;
    for (let i = 0; i < n; i++) {
      const a = px[i * 4 + 3] / 255;
      flat[i * 3] = px[i * 4] * a + bg[0] * (1 - a);
      flat[i * 3 + 1] = px[i * 4 + 1] * a + bg[1] * (1 - a);
      flat[i * 3 + 2] = px[i * 4 + 2] * a + bg[2] * (1 - a);
    }
    const samples = [];
    for (let i = 0; i < n; i += every) samples.push(flat[i * 3], flat[i * 3 + 1], flat[i * 3 + 2]);
    const pal = medianCut(Uint8Array.from(samples), colors);
    cache.fill(-1);
    for (let i = 0; i < n; i++) {
      const r = flat[i * 3], g = flat[i * 3 + 1], b = flat[i * 3 + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let v = cache[key];
      if (v < 0) {
        let bd = 1e9; v = 0;
        for (let j = 0; j < pal.length; j++) {
          const dr = pal[j][0] - r, dg = pal[j][1] - g, db = pal[j][2] - b, d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
          if (d < bd) { bd = d; v = j; }
        }
        cache[key] = v;
      }
      idx[i] = v;
    }
    wr.byte(0x21); wr.byte(0xF9); wr.byte(4); wr.byte(0x04); wr.word(Math.max(2, Math.round(f.delay / 10))); wr.byte(0); wr.byte(0);
    wr.byte(0x2C); wr.word(0); wr.word(0); wr.word(width); wr.word(height); wr.byte(0x80 | (bits - 1));
    for (let j = 0; j < size; j++) { const c = pal[j] || [0, 0, 0]; wr.byte(c[0]); wr.byte(c[1]); wr.byte(c[2]); }
    lzwEncode(idx, Math.max(2, bits), wr);
  }
  wr.byte(0x3B);
  return wr.out();
}

// ---------------------------------------------------------------------------
// Resizing (pure JS, separable filter with proper down-sampling)
// ---------------------------------------------------------------------------

// Weights mapping `src` samples onto `dst` samples over the span [start, start + len).
function weights(srcSize, dstSize, start, len) {
  const scale = dstSize / len, support = Math.max(1, 1 / scale);
  const out = [];
  for (let d = 0; d < dstSize; d++) {
    const center = start + (d + 0.5) / scale - 0.5;
    const lo = Math.max(0, Math.floor(center - support)), hi = Math.min(srcSize - 1, Math.ceil(center + support));
    const idx = [], w = []; let sum = 0;
    for (let s = lo; s <= hi; s++) {
      const x = Math.abs(s - center) / support, v = Math.max(0, 1 - x);
      if (v > 0) { idx.push(s); w.push(v); sum += v; }
    }
    if (!sum) { idx.push(Math.min(srcSize - 1, Math.max(0, Math.round(center)))); w.push(1); sum = 1; }
    out.push({ idx, w: w.map((v) => v / sum) });
  }
  return out;
}

function resampleFrame(rgba, sw, sh, crop, dw, dh, bg) {
  // Flatten onto the background first (screens have no alpha).
  const flat = new Float32Array(sw * sh * 3);
  for (let i = 0; i < sw * sh; i++) {
    const a = rgba[i * 4 + 3] / 255;
    flat[i * 3] = rgba[i * 4] * a + bg[0] * (1 - a);
    flat[i * 3 + 1] = rgba[i * 4 + 1] * a + bg[1] * (1 - a);
    flat[i * 3 + 2] = rgba[i * 4 + 2] * a + bg[2] * (1 - a);
  }
  const wx = weights(sw, dw, crop.x, crop.w), wy = weights(sh, dh, crop.y, crop.h);
  const tmp = new Float32Array(dw * sh * 3);
  for (let y = 0; y < sh; y++) for (let x = 0; x < dw; x++) {
    const { idx, w } = wx[x]; let r = 0, g = 0, b = 0;
    for (let k = 0; k < idx.length; k++) { const o = (y * sw + idx[k]) * 3; r += flat[o] * w[k]; g += flat[o + 1] * w[k]; b += flat[o + 2] * w[k]; }
    const o = (y * dw + x) * 3; tmp[o] = r; tmp[o + 1] = g; tmp[o + 2] = b;
  }
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const { idx, w } = wy[y];
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0;
      for (let k = 0; k < idx.length; k++) { const o = (idx[k] * dw + x) * 3; r += tmp[o] * w[k]; g += tmp[o + 1] * w[k]; b += tmp[o + 2] * w[k]; }
      const o = (y * dw + x) * 4; out[o] = r; out[o + 1] = g; out[o + 2] = b; out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * Resizes an animation to exactly width × height.
 * fit: "cover" crops to fill the screen (default), "contain" letterboxes on `background`, "fill" stretches.
 * @param {Animation} anim
 * @param {{ width: number, height: number, fit?: "cover"|"contain"|"fill", background?: RGB, crop?: {x:number,y:number,w:number,h:number} }} options
 * @returns {Animation}
 */
export function resize(anim, options) {
  const { width: dw, height: dh } = options;
  if (!(dw > 0 && dh > 0)) throw new Error("width and height are required");
  const bg = options.background || [0, 0, 0];
  const fit = options.fit || "cover";
  const sw = anim.width, sh = anim.height;
  let crop = options.crop || { x: 0, y: 0, w: sw, h: sh };
  let ox = 0, oy = 0, iw = dw, ih = dh;
  if (!options.crop && fit === "cover") {
    const s = Math.max(dw / sw, dh / sh), cw = dw / s, ch = dh / s;
    crop = { x: (sw - cw) / 2, y: (sh - ch) / 2, w: cw, h: ch };
  } else if (fit === "contain") {
    const s = Math.min(dw / crop.w, dh / crop.h);
    iw = Math.max(1, Math.round(crop.w * s)); ih = Math.max(1, Math.round(crop.h * s));
    ox = Math.floor((dw - iw) / 2); oy = Math.floor((dh - ih) / 2);
  }
  const frames = anim.frames.map((f) => {
    const inner = resampleFrame(f.rgba, sw, sh, crop, iw, ih, bg);
    if (iw === dw && ih === dh) return { rgba: inner, delay: f.delay };
    const out = new Uint8ClampedArray(dw * dh * 4);
    for (let i = 0; i < dw * dh; i++) { out[i * 4] = bg[0]; out[i * 4 + 1] = bg[1]; out[i * 4 + 2] = bg[2]; out[i * 4 + 3] = 255; }
    for (let y = 0; y < ih; y++) out.set(inner.subarray(y * iw * 4, (y + 1) * iw * 4), ((oy + y) * dw + ox) * 4);
    return { rgba: out, delay: f.delay };
  });
  return { width: dw, height: dh, frames };
}

/**
 * Rounds the corners of every frame with an anti-aliased edge blended into `background`.
 * Useful for rounded displays and for GIFs shown inside a card.
 * @param {Animation} anim
 * @param {number} radius  in pixels; use Math.min(width, height) / 2 for a circular screen
 * @param {RGB} [background]
 * @returns {Animation}
 */
export function roundCorners(anim, radius, background = [0, 0, 0]) {
  const { width: w, height: h } = anim;
  const r = Math.min(radius, w / 2, h / 2);
  if (r <= 0) return anim;
  const cover = new Float32Array(w * h).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const cx = x + 0.5 < r ? r : x + 0.5 > w - r ? w - r : null;
    const cy = y + 0.5 < r ? r : y + 0.5 > h - r ? h - r : null;
    if (cx === null || cy === null) continue;
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    cover[y * w + x] = Math.max(0, Math.min(1, r - d + 0.5));
  }
  const frames = anim.frames.map((f) => {
    const out = new Uint8ClampedArray(f.rgba);
    for (let i = 0; i < w * h; i++) {
      const c = cover[i]; if (c >= 1) continue;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = out[i * 4 + k] * c + background[k] * (1 - c);
      out[i * 4 + 3] = 255;
    }
    return { rgba: out, delay: f.delay };
  });
  return { width: w, height: h, frames };
}

/**
 * Keeps one frame out of `k`, adding the skipped delays so the animation keeps its speed.
 * @param {Frame[]} frames
 * @param {number} k
 */
export function dropFrames(frames, k) {
  if (k <= 1) return frames;
  const out = [];
  frames.forEach((f, i) => { if (i % k === 0) out.push({ rgba: f.rgba, delay: f.delay }); else out[out.length - 1].delay += f.delay; });
  return out;
}

const yieldToUI = () => new Promise((r) => setTimeout(r, 0));

/**
 * The one-call helper: decode → resize to the screen → round corners → re-encode,
 * lowering colours and frame rate step by step until the file fits in `maxBytes`.
 * The output always has exactly the requested size.
 * @param {Uint8Array | ArrayBuffer | Animation} input  GIF bytes or a decoded animation
 * @param {{ width: number, height: number, fit?: "cover"|"contain"|"fill", radius?: number, background?: RGB,
 *           maxBytes?: number, maxFrames?: number, colors?: number, onProgress?: (step: string) => void }} options
 * @returns {Promise<{ bytes: Uint8Array, width: number, height: number, frames: number, colors: number, frameStep: number, fits: boolean }>}
 */
export async function fitToScreen(input, options) {
  const bg = options.background || [0, 0, 0];
  const progress = options.onProgress || (() => {});
  let anim = input && input.frames ? input : decode(input);
  if (options.maxFrames && anim.frames.length > options.maxFrames) {
    anim = { ...anim, frames: dropFrames(anim.frames, Math.ceil(anim.frames.length / options.maxFrames)) };
  }
  progress("resize"); await yieldToUI();
  let sized = resize(anim, { width: options.width, height: options.height, fit: options.fit, background: bg });
  if (options.radius) sized = roundCorners(sized, options.radius, bg);
  const top = Math.min(256, options.colors || 256);
  const ladder = [[top, 1], [Math.min(top, 128), 1], [Math.min(top, 64), 1], [Math.min(top, 64), 2], [Math.min(top, 32), 2], [Math.min(top, 32), 3], [16, 4], [8, 6]];
  let last = null;
  for (const [colors, step] of ladder) {
    progress("encode " + colors + " colours, 1/" + step + " frames"); await yieldToUI();
    const frames = dropFrames(sized.frames, step);
    const bytes = encode(frames, sized.width, sized.height, { colors, background: bg });
    last = { bytes, width: sized.width, height: sized.height, frames: frames.length, colors, frameStep: step, fits: !options.maxBytes || bytes.length <= options.maxBytes };
    if (last.fits) return last;
  }
  return last;
}

// ---------------------------------------------------------------------------
// Export for firmware
// ---------------------------------------------------------------------------

/**
 * Turns bytes into a C/C++ header that compiles on Arduino, ESP-IDF and PlatformIO.
 * The array is `const` (and PROGMEM on AVR), ready for AnimatedGIF's `gif.open(name, name_len, ...)`.
 * @param {Uint8Array} bytes
 * @param {string} [name]  C identifier, e.g. "cat_gif"
 * @param {{ width?: number, height?: number, comment?: string }} [info]
 * @returns {string}
 */
export function toCHeader(bytes, name = "image_gif", info = {}) {
  const id = String(name).replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1") || "image_gif";
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    lines.push("  " + Array.from(bytes.subarray(i, i + 16), (b) => "0x" + b.toString(16).padStart(2, "0")).join(", ") + ",");
  }
  const guard = id.toUpperCase() + "_H";
  const meta = [
    "// Generated by gif4mcu" + (info.comment ? " — " + info.comment : ""),
    "// " + bytes.length + " bytes" + (info.width ? ", " + info.width + " x " + info.height + " px" : ""),
  ];
  return [
    ...meta,
    "#ifndef " + guard,
    "#define " + guard,
    "#include <stdint.h>",
    "#include <stddef.h>",
    "#if defined(__AVR__)",
    "#include <avr/pgmspace.h>",
    "#elif !defined(PROGMEM)",
    "#define PROGMEM",
    "#endif",
    "",
    (info.width ? "#define " + id.toUpperCase() + "_WIDTH " + info.width + "\n#define " + id.toUpperCase() + "_HEIGHT " + info.height + "\n" : "") +
    "const uint8_t " + id + "[] PROGMEM = {",
    ...lines,
    "};",
    "const size_t " + id + "_len = " + bytes.length + ";",
    "",
    "#endif",
    "",
  ].join("\n");
}

/** Common microcontroller displays, for quick presets. */
export const DISPLAYS = [
  { id: "gc9a01", name: "GC9A01 1.28\" round", width: 240, height: 240, round: true },
  { id: "st7789-240", name: "ST7789 1.3\" / 1.54\"", width: 240, height: 240 },
  { id: "ili9341", name: "ILI9341 2.4\" / 2.8\"", width: 320, height: 240 },
  { id: "st7789-tdisplay", name: "TTGO T-Display 1.14\"", width: 240, height: 135 },
  { id: "t-display-s3", name: "LilyGO T-Display S3 1.9\"", width: 320, height: 170 },
  { id: "st7789-172", name: "ST7789 1.47\"", width: 172, height: 320 },
  { id: "ssd1351", name: "SSD1351 1.5\" OLED", width: 128, height: 128 },
  { id: "ili9488", name: "ILI9488 3.5\"", width: 480, height: 320 },
  { id: "amoled-466", name: "AMOLED 1.43\" round", width: 466, height: 466, round: true },
  { id: "rgb-800", name: "RGB panel 4.3\" / 5\"", width: 800, height: 480 },
];
