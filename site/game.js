// The rules, with no drawing in them, so bots can play it in Node.
// The craft skims over the hole. Holding dives, letting go climbs. Clocks far away run faster the
// deeper it is, and the run ends when home's time is used up or the craft crosses the horizon.
import { dilation } from './physics.js';
import { add, clamp, cross, dot, norm, scale, turn } from './vec.js';

export const R_MAX = 5;
export const R_LOST = 1.004;
export const SKIM = 1.2;
const HOME_START = 30;
const HOME_MAX = 40;
const PER_TRAIL = 9;

export const angularSpeed = (r) => 1.9 / (r + 0.6);
export const pickRadius = (r) => 0.17 + 0.075 * (r - 1);

/** Move a craft {n: direction from the hole, h: heading, r, vr} forward. */
export function fly(c, dt, dive, steer) {
  const wanted = dive ? -(0.9 * (c.r - 1) + 0.3) : (0.8 * (c.r - 1) + 0.18) * clamp((R_MAX - c.r) * 1.5, -1, 1);
  c.vr += (wanted - c.vr) * (1 - Math.exp(-dt / 0.2));
  c.r += c.vr * dt;
  c.h = norm(turn(c.h, cross(c.h, c.n), steer * 1.7 * dt));
  const step = angularSpeed(Math.max(c.r, 1)) * dt;
  const n = turn(c.n, c.h, step);
  c.h = turn(c.h, scale(c.n, -1), step);
  c.n = norm(n);
  c.h = norm(add(c.h, c.n, -dot(c.h, c.n)));
}

export class Game {
  constructor(random = Math.random) {
    this.random = random;
    this.trails = [];
    this.events = [];
  }

  start(n, h, r) {
    this.craft = { n, h, r, vr: 0 };
    this.time = 0;
    this.home = 0;
    this.left = HOME_START;
    this.score = 0;
    this.streak = 1;
    this.deepest = r;
    this.low = r;
    this.paid = false; // this close call has been rewarded
    this.made = 0;
    this.trails = [];
    this.over = null;
    this.restartGuide();
  }

  get dilation() {
    return dilation(Math.max(this.craft.r, 1.0005));
  }

  /** A guide craft flies ahead under the same rules, so every trail it leaves can be followed exactly. */
  restartGuide() {
    this.guide = { ...this.craft, vr: 0 };
    this.lead = 1.1;
    this.trails = [];
    for (let i = 0; i < 2; i++) this.addTrail();
  }

  addTrail() {
    const g = this.guide;
    const rnd = (a, b) => a + (b - a) * this.random();
    const k = this.made++;
    const bend = rnd(-0.5, 0.5) * Math.min(1, 0.35 + k * 0.12);
    for (let t = 0; t < this.lead; t += 1 / 60) fly(g, 1 / 60, false, bend);
    this.lead = 0.75;
    const bottom = 1 + Math.max(0.13, 1.25 * 0.86 ** k) * rnd(0.9, 1.2);
    const orbs = [];
    const curve = rnd(-0.35, 0.35) * Math.min(1, k * 0.2);
    let diving = true;
    for (let t = 0, next = 0; orbs.length < PER_TRAIL && t < 6; t += 1 / 60) {
      if (t >= next) {
        orbs.push({ n: g.n, r: g.r, taken: 0, seen: 0 });
        next += 0.27;
      }
      // let go early enough that the craft's drift bottoms out at the chosen depth
      if (g.r + g.vr * 0.13 < bottom) diving = false;
      fly(g, 1 / 60, diving, curve);
    }
    this.trails.push({ orbs, got: 0, worth: Math.max(0.42, 1.15 * 0.94 ** k) });
  }

  step(dt, dive, steer) {
    if (this.over) return;
    const c = this.craft;
    fly(c, dt, dive, steer);
    this.time += dt;
    this.deepest = Math.min(this.deepest, c.r);
    // a close call: down to the edge and back out again
    this.low = Math.min(this.low, c.r);
    if (this.low < SKIM && !this.paid && c.vr > 0 && c.r > this.low + 0.05) {
      this.paid = true;
      const points = Math.round(25 * dilation(this.low)) * this.streak;
      this.score += points;
      this.events.push({ type: 'skim', low: this.low, points });
    }
    if (c.r > 1.5) { this.low = c.r; this.paid = false; }
    if (c.r <= R_LOST) return this.end('fell');
    const f = this.dilation;
    this.home += f * dt;
    this.left -= f * dt;
    if (this.left <= 0) return this.end('late');

    for (const trail of this.trails) {
      for (const o of trail.orbs) {
        o.seen += dt;
        if (o.taken) { o.taken += dt; continue; }
        const side = Math.acos(clamp(dot(c.n, o.n), -1, 1)) * c.r;
        if (Math.hypot(side, c.r - o.r) > pickRadius(c.r)) {
          if (!o.missed && dot(o.n, c.h) * c.r < -0.35 && dot(o.n, c.n) > 0) { o.missed = true; this.events.push({ type: 'miss', orb: o }); }
          continue;
        }
        o.taken = dt;
        trail.got++;
        const points = Math.round(10 * f * this.streak);
        this.score += points;
        this.left = Math.min(HOME_MAX, this.left + trail.worth);
        this.events.push({ type: 'pick', index: trail.got, points, orb: o });
      }
    }

    const trail = this.trails[0];
    const last = trail.orbs[trail.orbs.length - 1];
    const passed = last.taken > 0.4 || (!last.taken && dot(last.n, c.h) < -0.04 && dot(last.n, c.n) > -0.3);
    const lost = trail.orbs[0].seen > 14;
    if (passed || lost) {
      if (trail.got === trail.orbs.length) {
        this.streak = Math.min(9, this.streak + 1);
        this.events.push({ type: 'perfect', streak: this.streak });
      } else if (trail.got < trail.orbs.length / 2) this.streak = 1;
      this.trails.shift();
      if (trail.got < 2) { this.made = Math.max(0, this.made - 2); this.restartGuide(); } // a missed trail is not progress
      else this.addTrail();
    }
  }

  end(why) {
    this.over = why;
    this.events.push({ type: 'over', why });
  }
}
