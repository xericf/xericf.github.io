// How the name moves. It is one long ribbon standing on its orbit. When it is thrown in, the front end tips over
// first and every following piece takes the same path a moment later. Pieces lower down orbit faster, so the ribbon
// winds round behind the hole and is drawn out into a line, thinner the longer it gets. Coming out runs the other way.
import { FIRST, LAST, PLACE } from './letters.js';
import { clamp, smooth } from './vec.js';

export const NAME_R = 5.5;
export const SIZE = 1.22; // height of a letter in horizon radii
export const FALL = 2.8; // seconds one piece takes from the orbit to the horizon
export const DELAY = 1.25; // seconds between the front end and the back end setting off
export const TOTAL = FALL + DELAY;
const TURNS = 2.3; // times round the hole on the way in
const ORBIT = 0.27; // radians a second
const PIECES = 260;
export const TEXELS = 512;

// the shared path: distance, and angle gained, against the fraction of the fall
const STEPS = 400;
const pathR = new Float32Array(STEPS + 1);
const pathA = new Float32Array(STEPS + 1);
for (let i = 0; i <= STEPS; i++) pathR[i] = 0.97 + (NAME_R - 0.97) * (1 - (i / STEPS) ** 2.3) ** 1.12;
for (let i = 1; i <= STEPS; i++) pathA[i] = pathA[i - 1] + (NAME_R / Math.max(1.2, pathR[i])) ** 1.5 - 1 + 0.5 * smooth(i / STEPS / 0.35); // starts from rest, or the ribbon would kink
for (let i = 0; i <= STEPS; i++) pathA[i] *= (TURNS * 2 * Math.PI) / pathA[STEPS];
const along = (table, k) => {
  const x = clamp(k, 0, 1) * STEPS, i = Math.min(STEPS - 1, Math.floor(x));
  return table[i] + (table[i + 1] - table[i]) * (x - i);
};

export class Ribbon {
  constructor() {
    this.flow = 'gone'; // gone, out, ring, in
    this.t = 0;
    this.wait = 0;
    this.speed = 1;
    this.angle = 0; // where the middle of the name is on its orbit
    this.data = new Float32Array(TEXELS * 4); // distance, place along the strip, size, twist
    this.start = 0;
    this.end = 0;
    this.box = [0, 0, 0, 0]; // nearest, farthest, lowest and highest it reaches, so rays can skip empty space
    this.piece = { a: new Float32Array(PIECES), r: new Float32Array(PIECES), k: new Float32Array(PIECES) };
  }

  /** Come out of the hole so that the name ends up at `angle`. */
  comeOut(angle, wait = 0) {
    this.flow = 'out';
    this.t = TOTAL;
    this.wait = wait;
    this.speed = 1;
    this.angle = angle - ORBIT * TOTAL;
  }

  goIn(speed = 1) {
    this.flow = 'in';
    this.t = 0;
    this.speed = speed;
  }

  /** Seconds since (or until) the piece at m left its orbit. */
  lag(m) {
    const f = (m - FIRST) / (LAST - FIRST);
    return this.t - DELAY * (this.flow === 'out' ? f : 1 - f);
  }

  /** Letters now inside the horizon. */
  get inside() {
    return this.flow === 'gone' ? PLACE.length : this.flow === 'ring' ? 0 : PLACE.filter((m) => this.lag(m) >= FALL * 0.985).length;
  }

  /** The front end's distance and angle, for sound and camera. */
  get front() {
    const k = this.flow === 'ring' ? 0 : clamp(this.lag(this.flow === 'out' ? FIRST : LAST) / FALL, 0, 1);
    return { r: along(pathR, k), a: this.angle + along(pathA, k), k, left: clamp((TOTAL - this.t) / DELAY, 0, 1) };
  }

  step(dt) {
    if (this.flow === 'gone') return;
    this.angle += dt * ORBIT * (this.flow === 'out' ? this.speed : 1); // hurried out, it must still arrive facing us
    if (this.wait > 0) { this.wait -= dt; return; }
    if (this.flow === 'in') { this.t += dt * this.speed; if (this.t >= TOTAL) this.flow = 'gone'; }
    if (this.flow === 'out') { this.t -= dt * this.speed; if (this.t <= 0) { this.t = 0; this.flow = 'ring'; } }
  }

  /** Work out the ribbon's shape as a table over angle, which is what the shader reads. `az` turns it all. */
  shape(az, clock) {
    this.start = this.end = 0;
    if (this.flow === 'gone' || this.wait > 0) return;
    const { a, r, k } = this.piece;
    const way = this.flow === 'out' ? -1 : 1;
    let n = 0, first = -1;
    for (let i = 0; i < PIECES; i++) {
      const m = FIRST + ((LAST - FIRST) * i) / (PIECES - 1);
      k[i] = this.flow === 'ring' ? 0 : clamp(this.lag(m) / FALL, 0, 1);
      r[i] = along(pathR, k[i]);
      a[i] = az + this.angle + (m * SIZE) / NAME_R + way * along(pathA, k[i]);
      if (r[i] > 1.004) { if (first < 0) first = i; n = i; }
    }
    if (first < 0 || n - first < 2) return;
    this.start = a[first];
    this.end = a[n];
    const { data } = this;
    const dm = (LAST - FIRST) / (PIECES - 1);
    const box = (this.box = [1e3, 0, 1e3, -1e3]);
    let i = first;
    for (let j = 0; j < TEXELS; j++) {
      const want = this.start + ((this.end - this.start) * j) / (TEXELS - 1);
      while (i < n - 1 && a[i + 1] < want) i++;
      const f = clamp((want - a[i]) / Math.max(1e-6, a[i + 1] - a[i]), 0, 1);
      const R = r[i] + (r[i + 1] - r[i]) * f, K = k[i] + (k[i + 1] - k[i]) * f;
      const long = Math.hypot((a[i + 1] - a[i]) * R, r[i + 1] - r[i]) / dm / SIZE; // times its resting length
      const m = FIRST + dm * (i + f);
      data[j * 4] = R;
      data[j * 4 + 1] = m;
      const squeeze = Math.min(1, Math.max(0.1, (R - 0.9) / (0.72 * NAME_R)) ** 1.15); // tides squeeze it from the sides as well
      data[j * 4 + 2] = SIZE * Math.max(0.045, Math.max(1, long) ** -0.7 * squeeze);
      // drawn out, it runs to a point at both ends instead of being cut off square
      data[j * 4 + 2] *= 1 - 0.8 * smooth(K * 2.5) * (1 - smooth(Math.min(m - FIRST, LAST - m) / 0.55));
      const w = data[j * 4 + 2];
      const twist = way * 2.6 * K ** 3 + 0.05 * Math.sin(clock * 0.9 + m * 0.7);
      data[j * 4 + 3] = twist;
      const c = Math.abs(Math.cos(twist)), s = Math.abs(Math.sin(twist));
      const thick = w * (0.19 * c + 0.6 * s), tall = w * (0.6 * c + 0.19 * s);
      box[0] = Math.min(box[0], R - thick);
      box[1] = Math.max(box[1], R + thick);
      box[2] = Math.min(box[2], 0.66 * w - tall);
      box[3] = Math.max(box[3], 0.66 * w + tall);
    }
  }
}
