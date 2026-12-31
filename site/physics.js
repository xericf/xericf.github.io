// Light paths around a non-rotating (Schwarzschild) black hole. Unit of length: the horizon radius.
//
// Every light ray stays in one flat plane through the hole, and its path there only depends on
// the camera's distance r and the angle `a` between the ray and the direction of the hole.
// So each frame we trace a few hundred rays once, and every pixel looks its own path up.
// Path equation, with u = 1/distance and p = angle travelled around the hole: u'' = -u + 1.5 u^2

export const PHI_MAX = 3 * Math.PI;
const DEEP = 4;

/** Angle from the hole's centre to the edge of its shadow, for a hovering camera at radius r. */
export function shadowAngle(r) {
  const s = Math.min(1, (1.5 * Math.sqrt(3) * Math.sqrt(1 - 1 / r)) / r);
  return r >= 1.5 ? Math.asin(s) : Math.PI - Math.asin(s);
}

/** How many seconds pass far away for one second of a clock hovering at radius r. */
export const dilation = (r) => 1 / Math.sqrt(1 - 1 / r);

export class LightTable {
  constructor(rays = 512, steps = 320) {
    this.rays = rays;
    this.steps = steps;
    this.u = new Float32Array(rays * steps); // one row per ray: 1/distance along its path
    this.end = new Float32Array(rays); // angle at which the ray leaves to infinity, or -1 if swallowed
    this.phi = new Float32Array(steps);
    for (let j = 0; j < steps; j++) this.phi[j] = PHI_MAX * (j / (steps - 1)) ** 2;
  }

  /** Rows are packed quadratically towards the shadow edge, where the picture changes fastest. */
  angleOfRow(i) {
    const half = (this.rays - 1) / 2;
    const s = (i - half) / half;
    return s < 0 ? this.edge * (1 - s * s) : this.edge + (Math.PI - this.edge) * s * s;
  }

  rowOfAngle(a) {
    const half = (this.rays - 1) / 2;
    const s = a < this.edge ? -Math.sqrt(1 - a / this.edge) : Math.sqrt((a - this.edge) / (Math.PI - this.edge));
    const row = half + s * half;
    return a < this.edge ? Math.min(row, this.rays / 2 - 1) : Math.max(row, this.rays / 2);
  }

  update(r) {
    this.r = r;
    this.edge = shadowAngle(r);
    const { rays, steps, phi, u: table, end } = this;
    const u0 = 1 / r;
    const k = u0 * Math.sqrt(1 - u0);
    for (let i = 0; i < rays; i++) {
      const a = Math.min(Math.PI - 1e-4, Math.max(1e-4, this.angleOfRow(i)));
      let u = u0;
      let v = k / Math.tan(a);
      let acc = -u + 1.5 * u * u;
      let o = i * steps;
      table[o++] = u;
      end[i] = -1;
      let j = 1;
      for (; j < steps; j++) {
        const h = (phi[j] - phi[j - 1]) * 0.5;
        const before = u;
        for (let n = 0; n < 2; n++) {
          u += h * (v + 0.5 * h * acc);
          const next = -u + 1.5 * u * u;
          v += 0.5 * h * (acc + next);
          acc = next;
        }
        if (u >= DEEP) break; // well past the horizon; going on a little keeps the table smooth at it
        if (u <= 0) {
          end[i] = phi[j - 1] + ((phi[j] - phi[j - 1]) * before) / (before - u);
          break;
        }
        table[o++] = u;
      }
      if (j < steps) {
        const swallowed = u >= DEEP;
        const slope = Math.min(v, -1e-3);
        for (; j < steps; j++) table[o++] = swallowed ? DEEP : Math.max(-1, slope * (phi[j] - end[i]));
      } else if (i >= rays / 2) end[i] = PHI_MAX;
    }
  }

  /** 1/distance of the ray at angle a, after travelling p around the hole. */
  lookup(a, p) {
    const row = this.rowOfAngle(a);
    const col = Math.sqrt(p / PHI_MAX) * (this.steps - 1);
    const i = Math.min(this.rays - 2, Math.floor(row));
    const j = Math.min(this.steps - 2, Math.floor(col));
    const at = (y, x) => this.u[y * this.steps + x];
    const mix = (x, y, t) => x + (y - x) * t;
    return mix(mix(at(i, j), at(i, j + 1), col - j), mix(at(i + 1, j), at(i + 1, j + 1), col - j), row - i);
  }

  endOf(a) {
    const row = this.rowOfAngle(a);
    const i = Math.min(this.rays - 2, Math.floor(row));
    return this.end[i] + (this.end[i + 1] - this.end[i]) * (row - i);
  }
}
