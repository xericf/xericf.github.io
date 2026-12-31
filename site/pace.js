// Keeps the picture smooth: draws fewer pixels when frames come late. Late frames can also come from a battery saver
// or a slow processor, and fewer pixels don't help there. So it first takes a short look at a smaller picture, and
// only gives up sharpness if that really made the frames faster.
export const LEVELS = [1, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.28];
const LAST = LEVELS.length - 1;
const GOOD = 1 / 52; // seconds a frame may take

export class Pace {
  constructor(level = null) {
    this.fixed = level !== null;
    this.level = level ?? 0;
    this.fps = 0;
    this.n = this.sum = this.good = this.bad = this.cap = this.skip = this.sinceLook = 0;
    this.slow = GOOD; // longer than this is too slow; relaxed while something else holds the frames back
    this.look = null;
    this.again = 20; // seconds before looking again whether it is still held back
  }
  get quality() { return LEVELS[this.level]; }

  frame(dt) {
    if (dt > 2) { this.n = this.sum = 0; return; } // the tab was away
    if (this.skip > 0) { this.skip--; return; } // frames already under way were still drawn at the old size
    this.sum += dt;
    if (++this.n < (this.look ? 12 : 30) && this.sum < 0.7) return; // a very slow machine must not wait for 30 frames
    const avg = this.sum / this.n, { look } = this;
    this.sinceLook += this.sum;
    this.fps = 1 / avg;
    this.n = this.sum = 0;
    if (this.fixed) return;
    if (look) {
      this.look = null;
      this.sinceLook = 0;
      if (avg > look.avg * 0.85) { // no faster: stay sharp and accept this pace for a while
        this.to(look.level);
        this.slow = Math.max(avg, look.avg) * 1.15;
      } else {
        const fits = LEVELS.findIndex((q) => q * q <= (LEVELS[look.level] ** 2 * this.slow) / look.avg);
        this.to(fits < 0 ? LAST : Math.max(fits, look.level + 1));
      }
      return;
    }
    if (this.slow > GOOD && (avg < 1 / 55 || this.sinceLook > this.again)) {
      if (avg >= 1 / 55) this.again *= 2; // look again, but less and less often
      this.slow = GOOD;
    }
    if (avg > this.slow) {
      if (++this.bad > 1 && this.level < LAST) { // twice in a row: one hiccup is not a slow machine
        if (this.good < 6 && this.good > 0) this.cap = this.level + 1; // the last step up was too much
        this.look = { avg, level: this.level };
        this.to(Math.min(LAST, this.level + 3));
        this.bad = this.good = 0;
      }
    } else {
      this.bad = 0;
      if (++this.good > 24 && this.level > this.cap) { this.to(this.level - 1); this.good = 1; }
    }
  }
  to(level) {
    if (level !== this.level) this.skip = 3;
    this.level = level;
  }
}
