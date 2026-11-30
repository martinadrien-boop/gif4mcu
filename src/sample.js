// A small original animation used by the web tool's "Try a sample" button and the README.
// Plain script: works as an ES module import or inlined in a page.
export function sampleAnimation(w = 200, h = 150, n = 24) {
  const frames = [];
  for (let k = 0; k < n; k++) {
    const t = k / n, rgba = new Uint8ClampedArray(w * h * 4);
    const bx = w / 2 + Math.cos(t * Math.PI * 2) * w * 0.28, by = h / 2 + Math.sin(t * Math.PI * 4) * h * 0.22, br = Math.min(w, h) * 0.16;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const wave = Math.sin(x / 14 + t * Math.PI * 2) * 10 + Math.sin(y / 18 - t * Math.PI * 2) * 10;
      let r = 40 + y * 0.6 + wave, g = 30 + x * 0.35 + wave, b = 120 + (x + y) * 0.25;
      const d = Math.hypot(x - bx, y - by);
      if (d < br) { const s = 1 - (d / br) ** 2; r = 255; g = 170 + 70 * s; b = 60 + 120 * s; }
      else if (d < br + 2) { const a = (br + 2 - d) / 2; r = r * (1 - a) + 255 * a; g = g * (1 - a) + 170 * a; b = b * (1 - a) + 60 * a; }
      rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
    }
    frames.push({ rgba, delay: 60 });
  }
  return { width: w, height: h, frames };
}
