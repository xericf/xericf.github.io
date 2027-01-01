// Falling in. The view turns up to the sky and watches it close to a pinhole.
//
// That is what is really seen by someone whose engines hold them back while they sink: just above the horizon, light
// only gets in through a narrow cone straight overhead, and everything there is, the whole sky and the glowing gas,
// is squeezed into it, bluer, brighter and running faster. Nothing here is a mask: the camera is lowered to where the
// light paths of physics.js leave a circle of the wanted size. (Dropped without engines you would see no pinhole.
// Your own speed spreads the sky out again, and at the horizon it still fills 87% of all directions.)
import { shadowAngle, dilation } from './physics.js';
import { clamp, mix, scale, smooth, turn } from './vec.js';

const SHUT = 2.25; // seconds until the sky is a point
const GONE = 2.6; // the point has gone out
const BACK = 2.8; // the title starts to come back
const RETURN = 0.7; // seconds that takes
const TIP = 1.05; // seconds the view takes to turn straight up
const POINT = 0.007; // angle from the middle to the edge of the sky when it is called a point
const RUSH = 0.3; // seconds left once the player wants to go on

/** The height at which a hovering eye sees the sky as a circle this wide, measured from straight up to its edge. */
export function heightFor(angle) {
  const s = Math.sin(angle) ** 2 / 6.75;
  let r = 1;
  for (let i = 0; i < 40; i++) r = 1 / (1 - s * r * r);
  return r;
}

export class Fall {
  constructor() { this.t = -1; this.speed = 1; }

  /** Still in there, before the title comes back. */
  get looking() { return this.t >= 0 && this.t < BACK; }

  start(pose, h, craft, still) {
    Object.assign(this, { t: 0, speed: 1, from: pose, h, craft, still, wide: Math.PI - shadowAngle(pose.r) });
  }

  /** hurry: the player already wants to go again. Returns true at the moment the title should come back. */
  update(dt, hurry) {
    if (this.t < 0) return false;
    const was = this.looking;
    if (hurry) this.speed = was ? Math.max(this.speed, (BACK - this.t) / RUSH) : 3;
    this.t += dt * this.speed;
    const back = was && !this.looking;
    if (back) { this.t = BACK; this.speed = 1; }
    if (this.t > BACK + RETURN) this.t = -1;
    return back;
  }

  /** From the centre of the sky's circle to its edge. */
  get circle() { return Math.max(POINT, this.wide * (1 - clamp(this.t / SHUT, 0, 1)) ** 1.5); }

  pose() {
    const { from, t, still } = this;
    const tip = still ? (t < 0.3 ? 0 : 1) : smooth(t / TIP); // with less motion asked for, the view changes while it is dark
    const r = heightFor(this.circle), on = still ? 0 : 0.75 * (1 - Math.exp(-t / 0.8)); // it drifts on round the hole, slower and slower
    const rate = dilation(r), first = dilation(from.r);
    return {
      n: turn(from.n, this.h, on), h: turn(this.h, scale(from.n, -1), on), twist: 0, r,
      look: mix(from.look, Math.PI, tip), fov: mix(from.fov, 1.35, tip), roll: from.roll,
      // eyes adapt: at its true brightness all of it would be one white blot
      blue: first * (rate / first) ** 0.3, eyes: mix(1, 0.035, smooth(t / 0.8)),
    };
  }

  /** How fast clocks far away run, as seen from here. */
  get rate() { return dilation(heightFor(this.circle)); }

  /** The craft as the camera sees it: it stays where it was while the view turns up, and so leaves at the bottom. */
  craftPose(look) {
    const a = look - this.from.look, c = Math.cos(a), s = Math.sin(a);
    if (this.still || a > 1.05) return null;
    const tip = ([x, y, z]) => [x, y * c - z * s, z * c + y * s];
    const { craft } = this;
    return { ...craft, pos: tip(craft.pos), x: tip(craft.x), y: tip(craft.y), z: tip(craft.z), sun: tip(craft.sun), burn: 1.3 };
  }

  /** All the light there is, squeezed into a point: the last of it blazes. */
  get blaze() { return this.looking ? 1 + 9 * smooth((this.t - 1.55) / 0.6) : 1; }

  /** How bright the picture is: dark once the point has gone out, until the title is back. */
  get light() {
    const { t } = this;
    if (t < 0) return 1;
    if (t >= BACK) return smooth((t - BACK) / RETURN);
    return (1 - smooth((t - SHUT) / (GONE - SHUT))) * (this.still ? smooth(Math.abs(t - 0.3) / 0.3) : 1);
  }
}
