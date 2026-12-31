// The lights to collect, and what happens when one is taken: it is pulled into the craft, sparks and a ring
// stream back past it, the points pop up beside it and a note climbs the scale. Finishing a trail is the climax.
import { angularSpeed, pickRadius } from './game.js';
import { dilation } from './physics.js';
import { program } from './renderer.js';
import { HEAD } from './shaders.js';
import { clamp, cross, dot, mix, norm, smooth } from './vec.js';

// ---- how it looks: the numbers to tune ---------------------------------------------------------
const ICE = [0.24, 1.0, 1.7]; // a light far out
const PALE = [1.05, 1.3, 1.25]; // half-way down
const GOLD = [2.0, 1.22, 0.4]; // close to the edge, worth the most
const EMBER = [0.42, 0.13, 0.05]; // one that got away
const HOT = [2.4, 0.95, 0.28]; // a close call
const INK = [[143, 227, 255], [255, 246, 224], [255, 200, 104]]; // the same three steps for the points
const BRIGHT = { next: 1.7, rest: 0.42, fall: 0.93, wave: 0.55 }; // the next light, the one after it, how each further one dims, the wave
const WAVE = { every: 1.25, apart: 0.7 }; // seconds between waves, how much later (radians) each light gets it
const PULL = 0.11; // seconds for a taken light to reach the craft
const SPARKS = [14, 24]; // first and last light of a trail
const PULSE = 0.15; // how fast live.pulse dies away: down to a tenth after 0.35 s

const MOST = 384; // sparks alive at once
const FLOATS = 16; // per spark
const RINGS = 6;
const STEPS = 120; // pieces in a ring
const TAU = Math.PI * 2;
const rnd = (a, b) => a + (b - a) * Math.random();

// Everything lives in the craft's own frame (x right, y up, z along its path), so it stays with the craft
// however the camera moves, and only new sparks ever have to be sent to the GPU.
const PLACE = `
uniform mat3 uTurn;    // the craft's frame, seen from the camera
uniform vec3 uCraft;   // where the craft is
uniform vec2 uTan, uHalf;  // half the view, as an angle and in pixels
uniform float uNow, uPx;   // the time; pixels per unit of width
vec2 pixel(vec3 p) { return p.xy / (uTan * p.z) * uHalf; }
vec4 onScreen(vec2 px) { return vec4(px / uHalf, 0, 1); }
`;

const SPARK_V = `${HEAD}
layout(location = 0) in vec4 aFrom;  // where it starts, when
layout(location = 1) in vec4 aPush;  // sideways burst, speed along the path, seconds it lives
layout(location = 2) in vec4 aTint;  // colour, width
layout(location = 3) in vec4 aWay;   // swirl, pull towards the craft (negative: arrive as it dies), drag, tail in seconds
${PLACE}
out vec2 vAt; out float vLong; out vec3 vTint;
vec3 place(float t) {
  float k = t / aPush.w, pull = aWay.y < 0.0 ? 1.0 - k * k : exp(-aWay.y * t);
  vec2 s = aFrom.xy * pull + aPush.xy * (1.0 - exp(-aWay.z * t)) / aWay.z;
  float a = aWay.x * t, c = cos(a), d = sin(a);
  return uCraft + uTurn * vec3(c * s.x - d * s.y, d * s.x + c * s.y, aFrom.z * pull + aPush.z * t * t / (t + 0.09)); // bursts first, then streams away
}
void main() {
  gl_Position = vec4(2, 2, 2, 1); vAt = vec2(0); vLong = 0.0; vTint = vec3(0);
  float t = uNow - aFrom.w, k = t / aPush.w;
  if (!(t >= 0.0 && k < 1.0)) return; // also true for an empty slot, where k is not a number
  vec3 a = place(t), b = place(max(t - aWay.w, 0.0));
  if (min(a.z, b.z) < 0.1) return;
  vec2 pa = pixel(a), pb = pixel(b), along = pa - pb;
  float len = length(along);
  along = len > 0.01 ? along / len : vec2(0, 1);
  float want = aTint.w * uPx * clamp(0.85 / a.z, 0.5, 1.15) * (1.0 - 0.6 * k), wide = max(want, 1.4);
  len = min(len, wide * 7.0); // no long needles from the ones passing close by
  pb = pa - along * len;
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float side = (c.x * 2.0 - 1.0) * wide;
  vAt = vec2(side, mix(-wide, len + wide, c.y)) / wide;
  vLong = len / wide;
  // fade out before reaching the camera, or one spark could fill the view
  vTint = aTint.rgb * (1.0 - k * k) * smoothstep(0.15, 0.6, a.z) * min(1.0, want / wide);
  gl_Position = onScreen(mix(pb - along * wide, pa + along * wide, c.y) + vec2(-along.y, along.x) * side);
}`;
const SPARK_F = `${HEAD}
in vec2 vAt; in float vLong; in vec3 vTint; out vec4 o;
void main() {
  // a sliver of light, thin at both ends, a little brighter towards the front
  vec2 p = vec2(vAt.x * 1.25, (vAt.y - vLong * 0.5) / (vLong * 0.5 + 1.0));
  float s = max(0.0, exp(-4.5 * dot(p, p)) - 0.012) * (1.0 + 0.5 * p.y), hot = s * s;
  o = vec4(vTint * s + dot(vTint, vec3(0.3)) * hot * hot, 0); // a white-hot heart in a coloured glow
}`;

const RING_V = `${HEAD}
uniform vec4 uRing[${RINGS * 2}];  // start time, life, widest, drift along the path; colour, width
${PLACE}
out float vAcross; out vec3 vTint;
void main() {
  vec4 r = uRing[gl_InstanceID * 2], look = uRing[gl_InstanceID * 2 + 1];
  gl_Position = vec4(2, 2, 2, 1); vAcross = 0.0; vTint = vec3(0);
  float t = uNow - r.x, k = t / r.y;
  if (!(t >= 0.0 && k < 1.0)) return; // also true for an empty slot, where k is not a number
  float left = 1.0 - k, size = r.z * (0.12 + 0.88 * (1.0 - left * left * left));
  float a = float(gl_VertexID >> 1) / ${STEPS}.0 * ${TAU.toFixed(6)};
  float z = 0.05 + r.w * t;
  vec3 p = uCraft + uTurn * vec3(size * cos(a), size * sin(a), z), q = uCraft + uTurn * vec3(size * cos(a + 0.05), size * sin(a + 0.05), z);
  if (p.z < 0.06) return;
  vec2 way = pixel(q) - pixel(p);
  float want = look.w * uPx * (0.35 + 0.65 * left), wide = max(want, 1.5);
  vAcross = float(gl_VertexID & 1) * 2.0 - 1.0;
  // brighter in places, and turning, so it looks like light and not like a drawn circle
  float glint = 0.6 + 0.4 * sin(a * 2.0 + r.x * 7.0 - t * 10.0);
  glint *= glint * 1.4;
  vTint = look.rgb * left * left * glint * smoothstep(0.12, 0.4, p.z) * min(1.0, want / wide);
  gl_Position = onScreen(pixel(p) + normalize(vec2(-way.y, way.x) + 1e-5) * vAcross * wide);
}`;
const RING_F = `${HEAD}
in float vAcross; in vec3 vTint; out vec4 o;
void main() { o = vec4(vTint * max(0.0, exp(-4.5 * vAcross * vAcross) - 0.012), 0); }`;

/** 0 far out to 1 near the edge: how golden a light is, which follows what it is worth. */
const riches = (r) => clamp((dilation(Math.max(r, 1.01)) - 1.12) / 1.25, 0, 1);
const steps3 = (a, b, c, t, k) => (t < 0.5 ? mix(a[k], b[k], t * 2) : mix(b[k], c[k], t * 2 - 1));

export class Pickups {
  constructor(renderer, sound) {
    this.gl = renderer.gl;
    this.chimes = new Chimes(sound);
    this.now = 0;
    this.until = 0; // when the last spark or ring is gone
    this.warm = false;
    this.next = null; // the light to take next
    this.nextSince = 0;
    this.nextIndex = 0;
    this.pulse = 0;
    this.goal = 0;
    this.look = { size: 0, rgb: [0, 0, 0] }; // reused, orb() runs for every light in every frame
    this.view = [1, 1];
    this.makeSparks();
    this.makePopups();
  }

  makeSparks() {
    const { gl } = this;
    this.data = new Float32Array(MOST * FLOATS);
    this.head = 0; // where the next spark goes
    this.fresh = 0; // how many before it have not been sent yet
    this.rings = new Float32Array(RINGS * 8);
    this.ringHead = 0;
    this.turn = new Float32Array(9);
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    this.passes = [{ ...program(gl, RING_V, RING_F), vao: gl.createVertexArray(), corners: STEPS * 2 + 2, count: RINGS }, { ...program(gl, SPARK_V, SPARK_F), vao: this.vao, corners: 4, count: MOST }];
  }

  // ---- the lights ------------------------------------------------------------------------------
  /** near: 1 ahead of the craft, falling to 0 once behind it. */
  orb(o, index, which, near, live) {
    if (near <= 0 || o.taken > PULL) return null; // what is not seen should not cost the scene shader anything
    const { look, now } = this;
    const c = live.cam;
    const away = c ? Math.hypot(o.n[0] * o.r - c.n[0] * c.r, o.n[1] * o.r - c.n[1] * c.r, o.n[2] * o.r - c.n[2] * c.r) : 2;
    const ahead = index + which * 9 - this.nextIndex; // how many lights further on than the next one
    const next = o === this.next ? smooth((now - this.nextSince) / 0.18) : 0;
    // the wave starts at the far end of the trail and runs to the player
    const wave = (0.5 + 0.5 * Math.sin((now * TAU) / WAVE.every + (index + which * 9) * WAVE.apart)) ** 5;
    const breath = live.still ? 0.3 * wave : wave;
    let k = mix((BRIGHT.rest + BRIGHT.wave * breath) * BRIGHT.fall ** Math.max(0, ahead), BRIGHT.next + 0.25 * breath, next);
    k *= smooth(o.seen * 2);
    // far ones a little bigger and near ones smaller than life, so the path reads but none fills the view
    look.size = (0.02 + 0.004 * (o.r - 1)) * clamp(Math.sqrt(away), 0.6, 2) * (1 + 0.15 * breath + 0.4 * next);
    const lost = o.taken ? 0 : smooth((1 - near) * 2.2); // slipping behind untaken
    const taken = o.taken ? Math.max(0, 1 - o.taken / (PULL * 0.6)) : 1; // from here a spark carries it to the craft
    look.size *= (1 - 0.4 * lost) * taken;
    const rich = riches(o.r);
    for (let i = 0; i < 3; i++) look.rgb[i] = mix(steps3(ICE, PALE, GOLD, rich, i) * k, EMBER[i], lost) * near;
    return look;
  }

  // ---- what happens ------------------------------------------------------------------------------
  event(e, live) {
    const streak = live.game.streak;
    if (e.type === 'pick') {
      const at = this.fromCraft(e.orb, live.game.craft, live.climb);
      this.pick(e, at, live);
      this.chimes.pick(e.index, streak, clamp(at[0] / pickRadius(live.game.craft.r), -1, 1) * 0.7);
      if (live.touch) navigator.vibrate?.(8);
    } else if (e.type === 'perfect') {
      this.perfect(e, live);
      this.chimes.perfect();
      if (live.touch) navigator.vibrate?.([12, 30, 18]);
    } else if (e.type === 'skim') {
      this.skim(e, live);
      this.chimes.skim(streak);
    } else if (e.type === 'miss') this.miss(e, live);
    else if (e.type === 'over') this.clear();
  }

  /** Where a light is, in the craft's frame. */
  fromCraft(o, c, climb) {
    const right = dot(o.n, cross(c.h, c.n)) * c.r, ahead = dot(o.n, c.h) * c.r;
    const above = (o.r - c.r) / Math.sqrt(1 - 1 / Math.max(1.05, c.r)); // rulers are stretched down here
    const k = 1 / Math.hypot(1, climb); // climb: the slope the craft is drawn at
    return [right, (above - climb * ahead) * k, (ahead + climb * above) * k];
  }

  pick(e, at, live) {
    const { r } = live.game.craft;
    const calm = live.still ? 0.45 : 1;
    const s = 0.85 + 0.2 * (r - 1); // the craft is drawn bigger further out, so this is too
    const speed = angularSpeed(r) * r * calm;
    const far = (e.index - 1) / 8; // how far along the trail
    const rich = riches(e.orb.r);
    const tint = [0, 1, 2].map((i) => steps3(ICE, PALE, GOLD, rich, i));
    const swirl = (at[0] < 0 ? -1 : 1) * calm * (7 + 3 * far);
    // the light itself, falling into the craft, and the craft lighting up as it lands
    this.add({ from: at, life: PULL, tint, glow: 2.6, width: 17, pull: -1, tail: 0.05 });
    this.add({ delay: PULL * 0.8, life: 0.24, tint, glow: 0.8 + 0.5 * far, width: 30 + 12 * far });
    const count = Math.round(mix(...SPARKS, far) * (live.still ? 0.6 : 1));
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rnd(-0.2, 0.2), push = rnd(0.5, 1.1) * (0.9 + 0.6 * far) * s * calm;
      this.add({
        from: at, delay: rnd(0, 0.05), life: rnd(0.38, 0.7), push: [Math.cos(a) * push, Math.sin(a) * push, -speed * rnd(0.4, 1.2)],
        tint, pale: rnd(0, 0.25), glow: rnd(0.9, 1.9) * (0.85 + 0.5 * far), width: rnd(1.8, 2.8) ** 2, swirl: swirl * rnd(0.7, 1.2), pull: 8, drag: 6, tail: rnd(0.03, 0.05),
      });
    }
    this.addRing({ delay: 0.04, life: 0.38 + 0.12 * far, size: (0.2 + 0.2 * far) * s, drift: -0.35 * speed, tint, glow: 1 + 0.9 * far, width: 3.2 });
    if (e.index > 8) this.addRing({ delay: 0.12, life: 0.5, size: 0.52 * s, drift: -0.35 * speed, tint, glow: 1.3, width: 2.6 });
    this.goal = Math.max(this.goal, 0.55 + 0.45 * far);
    this.sayPoints(e, rich, far, live);
  }

  perfect(e, live) {
    const { r } = live.game.craft;
    const calm = live.still ? 0.4 : 1;
    const s = 0.85 + 0.2 * (r - 1), speed = angularSpeed(r) * r * calm;
    const both = [ICE, GOLD];
    // two strands of light wind round the craft and slide off behind it
    const turns = live.still ? 14 : 38;
    for (let i = 0; i < turns; i++) for (let strand = 0; strand < 2; strand++) {
      const a = strand * Math.PI + i * 0.29, wide = 0.15 * s;
      this.add({
        from: [Math.cos(a) * wide, Math.sin(a) * wide, 0.3 * s], delay: i * 0.0105, life: 0.75, push: [Math.cos(a) * 0.12 * s, Math.sin(a) * 0.12 * s, -s * (live.still ? 0.6 : 0.95)],
        tint: both[strand], pale: 0.25, glow: 1.9, width: 8, swirl: 5.5 * calm, drag: 1.5, tail: 0.035,
      });
    }
    for (let i = 0; i < (live.still ? 10 : 26); i++) {
      const a = rnd(0, TAU), push = rnd(0.8, 2) * s * calm;
      this.add({ delay: 0.03, life: rnd(0.5, 0.95), push: [Math.cos(a) * push, Math.sin(a) * push, -speed * rnd(0.3, 0.9)], tint: both[i % 2], pale: 0.4, glow: rnd(1.4, 2.6), width: rnd(1.9, 2.9) ** 2, swirl: 3 * calm, drag: 4, tail: 0.05 });
    }
    this.add({ life: 0.35, tint: PALE, glow: 1, width: 48 });
    this.addRing({ life: 0.65, size: 0.5 * s, drift: -0.2 * speed, tint: ICE, glow: 2.2, width: 4 });
    this.addRing({ delay: 0.11, life: 0.8, size: 0.78 * s, drift: -0.2 * speed, tint: GOLD, glow: 1.9, width: 3.4 });
    this.goal = 1;
    this.sayBig(`Perfect ×${e.streak}`, '#fff3d6', live);
  }

  skim(e, live) {
    const { r } = live.game.craft;
    const calm = live.still ? 0.4 : 1;
    const s = 0.85 + 0.2 * (r - 1), speed = angularSpeed(r) * r * calm;
    for (let i = 0; i < (live.still ? 14 : 34); i++) {
      // embers shaken off the belly, trailing down towards the hole it got away from
      const a = -Math.PI / 2 + rnd(-1.5, 1.5), push = rnd(0.4, 1.7) * s * calm;
      this.add({ from: [rnd(-0.08, 0.08) * s, -0.02, rnd(-0.05, 0.12) * s], delay: rnd(0, 0.12), life: rnd(0.5, 0.95), push: [Math.cos(a) * push, Math.sin(a) * push, -speed * rnd(0.3, 1.1)], tint: HOT, pale: rnd(0, 0.3), glow: rnd(1, 2.2), width: rnd(1.9, 2.9) ** 2, swirl: rnd(-3, 3) * calm, drag: 3, tail: 0.06 });
    }
    this.add({ life: 0.35, tint: HOT, glow: 0.8, width: 48 });
    this.addRing({ life: 0.6, size: 0.55 * s, drift: -0.3 * speed, tint: HOT, glow: 1.7, width: 4 });
    this.goal = Math.max(this.goal, 0.9);
    this.sayBig(`Close call +${e.points.toLocaleString()}`, '#ffb36b', live, innerHeight > 500 ? 28 : 0); // lower, because the craft is climbing and growing
  }

  miss(e, live) {
    const at = this.fromCraft(e.orb, live.game.craft, live.climb);
    // it is really further back, but there it would be right in front of the camera, so it goes beside the craft
    at[0] = clamp(at[0], -0.5, 0.5);
    at[1] = clamp(at[1], -0.15, 0);
    at[2] = -0.1;
    for (let i = 0; i < 4; i++) this.add({ from: at, life: rnd(0.3, 0.5), push: [rnd(-0.3, 0.3), rnd(-0.3, 0.3), -0.3], tint: EMBER, glow: 1.1, width: rnd(3, 5), drag: 4, tail: 0.03 });
  }

  add({ from = [0, 0, 0], delay = 0, life, push = [0, 0, 0], tint, pale = 0, glow = 1, width, swirl = 0, pull = 0, drag = 1, tail = 0 }) {
    const { data } = this;
    let i = this.head * FLOATS;
    const born = this.now + delay;
    data[i++] = from[0]; data[i++] = from[1]; data[i++] = from[2]; data[i++] = born;
    data[i++] = push[0]; data[i++] = push[1]; data[i++] = push[2]; data[i++] = life;
    for (let c = 0; c < 3; c++) data[i++] = mix(tint[c], 1.3, pale) * glow;
    data[i++] = width;
    data[i++] = swirl; data[i++] = pull; data[i++] = drag; data[i++] = tail;
    this.head = (this.head + 1) % MOST;
    this.fresh = Math.min(MOST, this.fresh + 1);
    this.until = Math.max(this.until, born + life);
  }

  addRing({ delay = 0, life, size, drift, tint, glow, width }) {
    const born = this.now + delay;
    this.rings.set([born, life, size, drift, tint[0] * glow, tint[1] * glow, tint[2] * glow, width], this.ringHead * 8);
    this.ringHead = (this.ringHead + 1) % RINGS;
    this.until = Math.max(this.until, born + life);
  }

  /** At the end of a run. The clock starts again too: the GPU would lose its small fractions after hours. */
  clear() {
    this.now = this.until = this.nextSince = this.head = this.ringHead = 0;
    this.lastBig = this.lastPick = -9;
    this.sum = 0;
    this.data.fill(0);
    this.rings.fill(0);
    this.fresh = MOST;
    this.goal = this.pulse = 0;
    for (const p of this.popups) p.move?.cancel();
  }

  // ---- every frame -------------------------------------------------------------------------------
  update(dt, live) {
    if (live.mode !== 'play') { live.pulse = 0; return; }
    this.now += dt;
    const { h } = live.game.craft;
    let next = null, index = 0;
    search: for (const trail of live.game.trails) for (const o of trail.orbs) {
      if (!o.taken && !o.missed && dot(o.n, h) > -0.02) { next = o; break search; }
      index++;
    }
    if (next !== this.next) { this.next = next; this.nextSince = this.now; }
    this.nextIndex = index;
    if (this.goal) {
      this.pulse += (this.goal - this.pulse) * (1 - Math.exp(-dt / 0.015));
      if (this.pulse > this.goal * 0.9) this.goal = 0;
    } else this.pulse *= Math.exp(-dt / PULSE);
    live.pulse = this.pulse;
  }

  draw({ gl, tan, w, h, cam }, live) {
    this.view[0] = tan[0]; this.view[1] = tan[1];
    const pose = live.craftPose;
    const busy = pose && this.now < this.until;
    if (!busy && this.warm) return;
    this.warm = true; // the first draw, with nothing to show, makes the driver build the shaders before they are needed
    if (busy) this.frameOf(pose, cam);
    if (this.fresh) this.send();

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const px = (h / 1080) * Math.sqrt(0.7 / tan[1]); // a tall window sees more, so the craft and its sparks are smaller there
    for (const { p, at, vao, corners, count } of this.passes) {
      gl.useProgram(p);
      gl.uniformMatrix3fv(at.uTurn, false, this.turn);
      gl.uniform3fv(at.uCraft, busy ? pose.pos : [0, 0, 1]);
      gl.uniform2f(at.uTan, tan[0], tan[1]);
      gl.uniform2f(at.uHalf, w / 2, h / 2);
      gl.uniform1f(at.uNow, this.now);
      gl.uniform1f(at.uPx, px);
      gl.bindVertexArray(vao);
      if (at.uRing) gl.uniform4fv(at.uRing, this.rings);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, count);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  /** The craft's frame without its bank: along its path, and as upright as the hole's pull allows. */
  frameOf(pose, cam) {
    const z = pose.z, n = [dot(cam.n, cam.right), dot(cam.n, cam.up), dot(cam.n, cam.fwd)];
    const x = norm(cross(n, z)); // the camera's frame is left-handed, so this points right
    this.turn.set(x, 0);
    this.turn.set(cross(z, x), 3);
    this.turn.set(z, 6);
  }

  /** Send only the sparks added since the last frame; they may wrap round the end of the buffer. */
  send() {
    const { gl, data } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const start = this.head - this.fresh;
    if (start < 0) gl.bufferSubData(gl.ARRAY_BUFFER, (start + MOST) * FLOATS * 4, data, (start + MOST) * FLOATS, -start * FLOATS);
    const first = Math.max(0, start);
    if (this.head > first) gl.bufferSubData(gl.ARRAY_BUFFER, first * FLOATS * 4, data, first * FLOATS, (this.head - first) * FLOATS);
    this.fresh = 0;
  }

  // ---- the words ---------------------------------------------------------------------------------
  makePopups() {
    const style = document.createElement('style');
    style.textContent = `
      #pops { position: fixed; inset: 0; overflow: hidden; pointer-events: none; font-variant-numeric: tabular-nums; }
      #pops span { position: absolute; opacity: 0; white-space: nowrap; line-height: 1; font-weight: 650; letter-spacing: -.01em; text-shadow: 0 0 10px #000c, 0 1px 3px #000; }`;
    document.head.append(style);
    const box = document.createElement('div');
    box.id = 'pops';
    box.setAttribute('aria-hidden', 'true');
    this.popups = Array.from({ length: 8 }, () => ({ el: box.appendChild(document.createElement('span')), move: null }));
    document.body.append(box);
    this.popup = 0;
    this.lastBig = -9;
    this.lastPick = -9; // and the last light, whose points are still being added up
    this.sum = 0;
  }

  /** x, y: from -1 to 1 across the view. dx, dy: pixels from there. anchor: how much of its own width to move left. */
  say(text, { x, y, dx, dy, anchor, size, color, seconds, rise }, live) {
    const p = this.popups[this.popup];
    this.popup = (this.popup + 1) % this.popups.length;
    p.move?.cancel();
    const { style } = p.el;
    p.el.textContent = text;
    style.left = `${((x + 1) * 50).toFixed(2)}%`;
    style.top = `${((1 - y) * 50).toFixed(2)}%`;
    style.fontSize = `${size}px`;
    style.color = color;
    const at = (up, k) => `translate(${dx}px, ${dy - up}px) translate(${-anchor * 100}%, -50%) scale(${k})`;
    const frames = live.still
      ? [{ opacity: 0, transform: at(0, 1) }, { opacity: 1, transform: at(0, 1), offset: 0.12 }, { opacity: 1, transform: at(0, 1), offset: 0.6 }, { opacity: 0, transform: at(0, 1) }]
      : [{ opacity: 0, transform: at(0, 0.6) }, { opacity: 1, transform: at(rise * 0.2, 1.16), offset: 0.1 }, { opacity: 1, transform: at(rise * 0.4, 1), offset: 0.24 }, { opacity: 1, transform: at(rise * 0.65, 1), offset: 0.5 }, { opacity: 0, transform: at(rise, 0.96) }];
    p.move = p.el.animate(frames, { duration: seconds * 1000, easing: 'linear' });
  }

  /** Where the craft is in the view, and half its wingspan in pixels. */
  craftOnScreen(live) {
    const { pos, size } = live.craftPose;
    return { x: pos[0] / pos[2] / this.view[0], y: pos[1] / pos[2] / this.view[1], half: ((size * 0.85) / pos[2] / this.view[1]) * innerHeight * 0.5 };
  }

  sayPoints(e, rich, far, live) {
    if (!live.craftPose) return;
    const { x, y, half } = this.craftOnScreen(live);
    const o = this.next, c = live.game.craft;
    // one number that grows through the trail; a second one would land on top of it. It stands on the side the trail is not bending towards
    if (e.index === 1 || this.now - this.lastPick > 1) { this.sum = 0; this.side = o && dot(o.n, cross(c.h, c.n)) * c.r > 0.12 ? -1 : 1; }
    this.lastPick = this.now;
    this.sum += e.points;
    const { side } = this;
    this.lastPoints?.cancel();
    const color = `rgb(${[0, 1, 2].map((i) => Math.round(steps3(...INK, rich, i))).join()})`;
    this.say(`+${this.sum.toLocaleString()}`, { x, y, dx: side * (half + 12), dy: 0, anchor: side > 0 ? 0 : 1, size: Math.round(19 + 9 * far), color, seconds: 0.75, rise: 26 }, live);
    this.lastPoints = this.popups[(this.popup + this.popups.length - 1) % this.popups.length].move;
  }

  sayBig(text, color, live, lower = 0) {
    if (!live.craftPose) return;
    const { x, y, half } = this.craftOnScreen(live);
    // under the craft, clear of the trail; a second one that comes at the same moment goes a line lower
    const low = this.now - this.lastBig < 1.1 ? 34 : 0;
    this.lastBig = this.now;
    this.say(text, { x, y, dx: 0, dy: half * 0.7 + 42 + low + lower, anchor: 0.5, size: innerWidth < 600 ? 27 : 32, color, seconds: 1.35, rise: 16 }, live);
  }
}

// ---- the sounds ------------------------------------------------------------------------------------
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19]; // semitones, one for each light in a trail
const KEYS = [0, 2, 4, 5, 7, 9, 11, 12, 14]; // each streak plays a step higher
const ROOT = 293.66; // D, a fifth above the drone's G
const up = (freq, semitones) => freq * 2 ** (semitones / 12);

class Chimes {
  constructor(sound) { this.sound = sound; }

  /** One sound: its pieces share a place left to right, and are all unplugged when the last piece ends. */
  voice(pan = 0) {
    const { ctx, out } = this.sound;
    const nodes = [], t0 = ctx.currentTime + 0.005;
    const place = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
    if (place.pan) place.pan.value = pan;
    place.connect(out);
    nodes.push(place);
    let last = null, end = 0;
    const play = (source, chain, from, length) => {
      let to = source;
      for (const node of chain) { to.connect(node); to = node; }
      to.connect(place);
      nodes.push(source, ...chain);
      source.start(from);
      source.stop(from + length + 0.02);
      if (from + length > end) { end = from + length; last = source; }
    };
    const envelope = (from, gain, attack, length) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, from);
      g.gain.exponentialRampToValueAtTime(gain, from + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, from + length);
      return g;
    };
    return {
      /** A struck tone that settles upwards into its pitch. */
      tone(freq, gain, length, { delay = 0, attack = 0.004, from = 0.985, type = 'sine' } = {}) {
        const o = ctx.createOscillator(), t = t0 + delay;
        o.type = type;
        o.frequency.setValueAtTime(freq * from, t);
        o.frequency.exponentialRampToValueAtTime(freq, t + Math.min(0.045, length));
        play(o, [envelope(t, gain, attack, length)], t, length);
      },
      /** Breath: noise through a band that slides from one pitch to another. */
      air: (freq, to, gain, length, { delay = 0, attack = 0.01, q = 1 } = {}) => {
        const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), t = t0 + delay;
        s.buffer = this.noise();
        s.loop = true;
        s.loopStart = Math.random() * 0.4; // never quite the same twice
        f.type = 'bandpass';
        f.Q.value = q;
        f.frequency.setValueAtTime(freq, t);
        f.frequency.exponentialRampToValueAtTime(to, t + length);
        play(s, [f, envelope(t, gain, attack, length)], t, length);
      },
      done() { if (last) last.onended = () => nodes.forEach((n) => n.disconnect()); },
    };
  }

  noise() {
    if (this.hiss) return this.hiss;
    const { ctx } = this.sound;
    this.hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.hiss.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return this.hiss;
  }

  get quiet() { return !this.sound.ctx || this.sound.muted; }
  key(streak) { return up(ROOT, KEYS[clamp(streak, 1, KEYS.length) - 1]); }

  pick(index, streak, pan) {
    if (this.quiet) return;
    this.played = this.key(streak);
    const f = up(this.played, PENTATONIC[clamp(index, 1, 9) - 1]);
    const soft = (440 / f) ** 0.3; // the ear is keener higher up
    const v = this.voice(pan);
    v.tone(f, 0.13 * soft, 0.55);
    v.tone(f * 2.003, 0.035 * soft, 0.32); // a hair off, so it shimmers like glass
    v.tone(f * 3.93, 0.03 * soft, 0.09, { from: 1 }); // the mallet's tap
    v.air(5200, 8200, 0.035 + 0.003 * index, 0.12);
    v.done();
    const echo = this.voice(-pan * 0.8);
    echo.tone(f, 0.028 * soft, 0.4, { delay: 0.17, attack: 0.02 });
    echo.done();
  }

  perfect() {
    if (this.quiet) return;
    const f = (this.played || ROOT) * 2; // the chord of the trail that was just finished
    [0, 4, 7, 12, 16].forEach((s, i) => {
      const v = this.voice((i - 2) * 0.28);
      const note = up(f, s), soft = (440 / note) ** 0.3, delay = i * 0.038;
      v.tone(note, 0.085 * soft, 1.1, { delay });
      v.tone(note * 1.004, 0.04 * soft, 1.0, { delay, attack: 0.03 }); // beats slowly against the first
      v.tone(note * 3.93, 0.014 * soft, 0.1, { delay, from: 1 });
      v.done();
    });
    const shine = this.voice();
    shine.air(4200, 9000, 0.045, 0.7, { delay: 0.08, attack: 0.2, q: 1.5 });
    shine.done();
    [24, 28, 31].forEach((s, i) => {
      const v = this.voice(i % 2 ? 0.6 : -0.6);
      v.tone(up(f / 2, s), 0.02, 0.35, { delay: 0.26 + i * 0.09 });
      v.done();
    });
  }

  skim(streak) {
    if (this.quiet) return;
    const v = this.voice(-0.15);
    v.air(130, 1300, 0.5, 0.42, { attack: 0.26, q: 1.1 });
    v.tone(120, 0.16, 0.4, { attack: 0.2, from: 0.5 });
    v.done();
    const ping = this.voice(0.15), f = this.key(streak) * 4;
    ping.tone(f, 0.07, 0.7, { delay: 0.3 });
    ping.tone(f * 1.5, 0.035, 0.5, { delay: 0.36 });
    ping.tone(f * 2.76, 0.012, 0.15, { delay: 0.3, from: 1 });
    ping.done();
  }
}
