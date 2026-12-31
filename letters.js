// ERIC FU as one long strip: drawn as strokes, then turned into a distance field the shader can trace.
// Everything is measured in letter widths along the strip.
export const NAME = ['E', 'R', 'I', 'C', 'F', 'U'];
export const PLACE = [-2.55, -1.56, -0.82, -0.04, 1.32, 2.33]; // middle of each letter, with a gap for the space
export const FIRST = -3.15; // where the strip starts and ends
export const LAST = 2.95;
const PX = 90; // pixels per letter width
const TALL = 1.24;
const REACH = 24; // pixels of distance kept on each side of an outline
export const STRIP = { w: Math.round((LAST - FIRST) * PX), h: Math.round(TALL * PX), tall: TALL, reach: REACH / PX };

const strokes = {
  E: (c) => { c.moveTo(0.78, 0.14); c.lineTo(0.26, 0.14); c.lineTo(0.26, 0.86); c.lineTo(0.78, 0.86); c.moveTo(0.26, 0.5); c.lineTo(0.7, 0.5); },
  R: (c) => { c.moveTo(0.26, 0.94); c.lineTo(0.26, 0.14); c.lineTo(0.55, 0.14); c.arc(0.55, 0.345, 0.205, -Math.PI / 2, Math.PI / 2); c.lineTo(0.26, 0.55); c.moveTo(0.52, 0.55); c.lineTo(0.76, 0.94); },
  I: (c) => { c.moveTo(0.5, 0.06); c.lineTo(0.5, 0.94); },
  C: (c) => { c.arc(0.53, 0.5, 0.36, -0.9, 0.9, true); },
  F: (c) => { c.moveTo(0.78, 0.14); c.lineTo(0.28, 0.14); c.lineTo(0.28, 0.94); c.moveTo(0.28, 0.5); c.lineTo(0.7, 0.5); },
  U: (c) => { c.moveTo(0.22, 0.06); c.lineTo(0.22, 0.59); c.arc(0.5, 0.59, 0.28, Math.PI, 0, true); c.lineTo(0.78, 0.06); },
};

/** One byte per pixel: distance to the outline, 128 on the edge, higher inside. First row is the bottom. */
export function nameStrip() {
  const { w, h } = STRIP;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  c.lineWidth = 0.17;
  NAME.forEach((letter, i) => {
    c.setTransform(PX, 0, 0, PX, (PLACE[i] - 0.5 - FIRST) * PX, h / 2 - PX / 2);
    c.beginPath();
    strokes[letter](c);
    c.stroke();
  });
  const px = c.getImageData(0, 0, w, h).data;
  const ink = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : px[(y * w + x) * 4 + 3] / 255);
  // every pixel on an outline tells its neighbours how far away it is
  const best = new Float32Array(w * h).fill(REACH * REACH);
  const bias = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = ink(x, y);
    const edge = (a > 0 && a < 1) || (a === 1 && (!ink(x + 1, y) || !ink(x - 1, y) || !ink(x, y + 1) || !ink(x, y - 1)));
    if (!edge) continue;
    for (let v = Math.max(0, y - REACH); v < Math.min(h, y + REACH); v++) for (let u = Math.max(0, x - REACH); u < Math.min(w, x + REACH); u++) {
      const d = (u - x) ** 2 + (v - y) ** 2, i = v * w + u;
      if (d < best[i]) { best[i] = d; bias[i] = a - 0.5; }
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const d = best[i] === 0 ? bias[i] : (ink(x, y) > 0.5 ? 1 : -1) * Math.sqrt(best[i]) + bias[i];
    out[(h - 1 - y) * w + x] = Math.max(0, Math.min(255, Math.round(128 + (127 * d) / REACH)));
  }
  return out;
}
