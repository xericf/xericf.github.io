// Feeling how close the hole is: rushing dust, a straining camera, a closing red rim, a heartbeat, and a ring
// that shuts around the craft at the last moment when letting go still saves it.
//
// Two numbers drive everything. "deep" is where the craft is. "left" is how many more seconds the dive can go on
// before letting go no longer helps. A full dive covers r = 1.35 to 1.04 in half a second, about twice the time it
// takes a person to react, so every warning is timed by "left" and only its background level comes from "deep".
import { fly, R_LOST } from './game.js';
import { program } from './renderer.js';
import { HEAD } from './shaders.js';
import { clamp, dot, mix, smooth } from './vec.js';

const DUST = 150; // streaks at most
const RING_FROM = 0.92; // the ring appears with this much time left...
const RING_SHUT = 0.34; // ...and is shut here: a quick reaction plus a frame or two of delay
const WORD_FROM = 0.58; // the words need longer, they have to be read
const WORDS = 4; // how often in a visit the words are shown
const BEATS = [1, 1.9]; // heartbeats a second, calm to frantic. Keep it below 2: the rim pulses with it
const DRAIN = 0.62, DARK = 0.74, RETURN = 0.7; // falling in: picture drained by, dark until, seconds to fade back in

// ---- the craft's rise and fall, measured from the real rules so that tuning game.js carries over ----------------
const law = (() => {
  const probe = (r, dt, dive) => { const c = { n: [1, 0, 0], h: [0, 1, 0], r, vr: 0 }; fly(c, dt, dive, 0); return c.vr; };
  const table = (dive) => Float32Array.from({ length: 21 }, (_, i) => probe(1 + i * 0.1, 50, dive));
  const down = table(true), up = table(false);
  const lag = -0.01 / Math.log(1 - probe(2, 0.01, true) / down[10]); // how sluggishly the speed follows
  return { down, up, lag };
})();
const STEP = 1 / 60, FOLLOW = 1 - Math.exp(-STEP / law.lag);
const wanted = (table, r) => { const x = clamp((r - 1) * 10, 0, 19.999), i = x | 0; return table[i] + (table[i + 1] - table[i]) * (x - i); };

/** The lowest point the craft would reach if the player let go now. */
function lowest(r, vr) {
  for (let i = 0; i < 40 && vr < 0 && r > 0.9; i++) { vr += (wanted(law.up, r) - vr) * FOLLOW; if (vr < 0) r += vr * STEP; }
  return r;
}
/** Seconds the dive can go on before letting go no longer saves the craft: 0 when lost, 9 when nowhere near. */
function timeLeft(r, vr) {
  if (r > 2.9) return 9;
  let spare = lowest(r, vr) - R_LOST;
  for (let t = 0; t < 1.6; t += STEP) {
    if (spare <= 0) return t;
    vr += (wanted(law.down, r) - vr) * FOLLOW;
    r += vr * STEP;
    const next = lowest(r, vr) - R_LOST;
    if (next <= 0) return t + (STEP * spare) / (spare - next);
    spare = next;
  }
  return 9;
}

const toward = (x, to, dt, time) => x + (to - x) * (1 - Math.exp(-dt / time));

// ---- shaders ------------------------------------------------------------------------------------------------
// Dust the craft rushes through. Every streak lies along the stream it moves on, which bends towards the hole.
const DUST_V = `${HEAD}
uniform vec3 uFlow, uDown;       // camera's frame: the way we fly, and the way to the hole
uniform vec2 uTan;
uniform float uPx, uTravel, uLong, uBend, uLight, uShare;
out vec3 vTint; out vec2 vAt;
const float AHEAD = 4.2, BEHIND = 0.7;
vec3 hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yxz + 33.33); return fract((q.xxy + q.yzz) * q.zyx); }
void main() {
  float id = float(gl_InstanceID);
  float go = hash(vec2(id, 3.7)).x + uTravel, turn = floor(go);
  vec3 rnd = hash(vec2(id + 0.5, mod(turn, 64.0) * 1.7 + 11.0)); // a new place on every trip
  float along = float(gl_VertexID >> 1) / 5.0;
  vec3 down = normalize(uDown - uFlow * dot(uDown, uFlow)), across = cross(uFlow, down);
  float ang = rnd.x * 6.2832, wide = mix(0.16, 1.5, sqrt(rnd.y));
  float s = mix(AHEAD, -BEHIND, go - turn) + along * uLong;
  float fallen = uBend * ((AHEAD - s) * (AHEAD - s) - 12.0);
  vec3 P = uFlow * s + across * cos(ang) * wide + down * (sin(ang) * wide + fallen);
  vec3 T = uFlow - down * 2.0 * uBend * (AHEAD - s);
  float z = max(P.z, 0.0), far = length(P);
  float thin = 0.0011 * (0.6 + 0.8 * rnd.z), wideAs = max(thin, 0.75 * uPx * z);
  P += normalize(cross(P, T)) * wideAs * 1.6 * (gl_VertexID % 2 == 0 ? 1.0 : -1.0);
  gl_Position = vec4(P.xy / uTan, P.z - 0.1, P.z); // cut off closer than 0.05; nothing ever hides the dust
  float show = smoothstep(0.0, 0.2, go - turn) * smoothstep(0.16, 0.8, far) * smoothstep(rnd.z - 0.08, rnd.z + 0.04, uShare) * thin / wideAs;
  // what comes at us is a little bluer, what falls behind a little redder
  vTint = mix(vec3(1.25, 0.62, 0.30), vec3(1.0, 0.95, 0.94), smoothstep(-0.2, 1.0, dot(P / far, uFlow))) * uLight * show;
  vAt = vec2(gl_VertexID % 2 == 0 ? 1.0 : -1.0, along);
}`;
const DUST_F = `${HEAD}
in vec3 vTint; in vec2 vAt; out vec4 o;
void main() { o = vec4(vTint * exp(-3.0 * vAt.x * vAt.x) * smoothstep(1.0, 0.25, vAt.y) * smoothstep(0.0, 0.12, vAt.y), 0); }`;

// The sign to let go: four arcs shutting around the craft (0-3), then arrows that stream upwards (4-6).
const RING_V = `${HEAD}
uniform vec3 uAt; uniform vec2 uTan, uUp; // the craft in the camera's frame; the way out on screen
uniform float uPx, uRadius, uTurn, uArrows, uRise, uSize;
uniform vec3 uTint;
out vec3 vTint; out float vSide;
vec2 path(float t) {
  if (gl_InstanceID < 4) { float a = uTurn + (float(gl_InstanceID) + 0.5 + t * 0.34) * 1.5708; return uRadius * vec2(cos(a), sin(a)); }
  float k = fract(uRise + float(gl_InstanceID - 4) / 3.0), w = 0.75 - 0.2 * k;
  vec2 p = vec2(t * w, 2.2 + 2.1 * k - abs(t) * w * 0.75) * uSize;
  return uUp * p.y + vec2(uUp.y, -uUp.x) * p.x;
}
void main() {
  float t = float(gl_VertexID >> 1) / 8.0 - 1.0; // 17 points: the middle one is the arrow's tip
  vec2 p = path(t), d = normalize(path(min(1.0, t + 0.06)) - path(max(-1.0, t - 0.06)));
  float side = gl_VertexID % 2 == 0 ? 1.0 : -1.0, half_ = max(uSize * 0.055, 1.1 * uPx * uAt.z);
  p += vec2(-d.y, d.x) * side * half_ * 2.0;
  gl_Position = vec4((uAt.xy + p) / uTan / uAt.z, 0, 1);
  vSide = side;
  float show = 1.0;
  if (gl_InstanceID > 3) { float k = fract(uRise + float(gl_InstanceID - 4) / 3.0); show = uArrows * smoothstep(0.0, 0.25, k) * smoothstep(1.0, 0.55, k); }
  vTint = uTint * show;
}`;
const RING_F = `${HEAD}
in vec3 vTint; in float vSide; out vec4 o;
void main() { o = vec4(vTint * (exp(-9.0 * vSide * vSide) + 0.12 * (1.0 - vSide * vSide)), 0); }`;

// The last full-screen pass. With every number below at 0 it is the plain one from shaders.js.
const FINISH = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex, uBloom; uniform float uFade, uSeed;
uniform float uSmear, uTide, uClose, uRim, uWarm, uFall;
uniform vec2 uEye, uPull; // on screen, -1 to 1: the point we fly at, and the way to the hole
void main() {
  vec2 p = vUv, smear = vec2(0);
  float shut = 1.0;
  if (uSmear > 0.0 || uFall > 0.0) {
    // gravity pulls harder on what is nearer to the hole, so that side of the picture is drawn out
    float low = 0.5 + 0.5 * clamp(dot(p, uPull), -1.0, 1.0);
    p -= uPull * uTide * low * low;
    if (uFall > 0.0) { // falling in: long and thin, while the last of the sky shuts overhead
      vec2 side = vec2(-uPull.y, uPull.x);
      p += side * dot(p, side) * uTide * 1.9 * low;
      float open = 2.3 * (1.0 - uFall), d = length((vUv + uPull * 0.35 * uFall) * vec2(1.0, 0.85));
      shut = 1.0 - smoothstep(open * 0.45 - 0.05, open + 0.001, d);
    }
    vec2 from = p - uEye;
    smear = from * uSmear * smoothstep(0.10, 1.5, dot(from, from)) * 0.5; // none in the middle
  }
  vec2 uv = p * 0.5 + 0.5;
  vec3 c = texture(uTex, uv).rgb;
  if (dot(smear, smear) > 4e-6) {
    // four more looks along the way we fly; red lags behind blue, so edges split into colours as they rush by
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    // bright light is squeezed before mixing and let out after, or single looks at it would sparkle
    vec3 all = vec3(0.6, 1.0, 1.4), sum = c / (1.0 + max(c.r, max(c.g, c.b))) * all;
    for (int i = 0; i < 4; i++) {
      float t = (float(i) + 0.4 + grain) * 0.25;
      vec3 w = vec3(0.6 + 0.8 * t, 1.0, 1.4 - 0.8 * t);
      vec3 s = textureLod(uTex, uv - smear * t, 0.0).rgb;
      sum += s / (1.0 + max(s.r, max(s.g, s.b))) * w;
      all += w;
    }
    c = sum / all;
    c /= max(0.02, 1.0 - max(c.r, max(c.g, c.b)));
  }
  c += texture(uBloom, uv).rgb * 0.55;
  float edge = dot(vUv, vUv) * 0.5; // 0 in the middle, 0.5 at the sides, 1 in the corners
  c *= 0.85 * (1.0 - 0.22 * edge) * uFade;
  if (uClose != 0.0) {
    vec2 q = vUv * vUv;
    float frame = sqrt(dot(q, q) * 0.5); // squarer than the plain vignette, so the sides close in too, not only the corners
    float band = smoothstep(mix(0.85, 0.24, clamp(uClose, 0.0, 1.0)), 1.12, frame);
    c *= 1.0 - band * uClose * 0.85;
    float hot = band * band;
    c += (uRim * hot * (vec3(0.20, 0.014, 0.003) + vec3(0.34, 0.075, 0.012) * hot * hot) + uWarm * band * vec3(0.55, 0.25, 0.08)) * uFade;
  }
  c *= shut;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(c, 1);
}`;

const STYLE = `
.letgo { position: fixed; left: 0; right: 0; bottom: 98px; text-align: center; pointer-events: none; font-size: clamp(26px, 4vw, 34px); line-height: 1.1; font-weight: 650;
  letter-spacing: -.01em; color: #ffd2ad; text-shadow: 0 0 18px #ff5a1f, 0 0 12px #000, 0 1px 3px #000; opacity: 0; transform: translateY(8px); transition: opacity .15s, transform .15s; }
.letgo.now { opacity: 1; transform: none; transition-duration: .07s; }
/* just under the ring, clear of the thumb and of 'Perfect' */
@media (pointer: coarse) and (orientation: portrait) { .letgo { bottom: min(27%, calc(50% - 152px)); } }
.letgo-now #hint { opacity: 0; transition-duration: .07s; }`;

export class Danger {
  constructor(renderer, sound) {
    this.renderer = renderer;
    this.sound = sound;
    this.finish = FINISH;
    const { gl } = renderer;
    this.dust = program(gl, DUST_V, DUST_F);
    this.ring = program(gl, RING_V, RING_F);
    this.flowSeen = new Float32Array(3); // the way we fly and the way to the hole, in the camera's frame
    this.downSeen = new Float32Array(3);
    this.eye = [0, 0];
    this.pull = [0, -1];
    this.travel = 0;
    this.layers = null; // the sound, made when the first run starts
    this.heard = false;
    this.nextSound = 0;
    this.wordsShown = 0;
    this.falling = -1; // seconds since crossing the horizon; it outlives the run, to fade the picture back in
    this.reset();

    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    this.word = document.createElement('div');
    this.word.className = 'letgo';
    this.word.setAttribute('aria-hidden', 'true');
    this.word.textContent = 'Let go!';
    document.body.append(this.word);
    this.wordOn = this.cleared = false;
  }

  reset() {
    this.left = 9;
    this.deep = 0; // 0 high up to 1 at the edge, in even steps of closeness
    this.danger = 0;
    this.alarm = 0; // like danger, but only from the time left
    this.free = 1; // seconds since letting go
    this.lost = 0; // rises once letting go no longer helps
    this.close = 0; // how far the rim has closed in; a spring, so it snaps open with a soft overshoot
    this.closeSpeed = 0;
    this.warm = 0;
    this.relief = 0;
    this.speed = 0;
    this.onward = 1; // the parts of the way we fly that go round the hole and away from it
    this.upward = 0;
    this.scare = 0; // the worst of the last moments, to know how big the relief is
    this.slowVr = 0;
    this.surge = 0; // sudden pull down (-1) or up (1)
    this.fast = 0;
    this.beat = 0;
    this.pulse = 0;
    this.ringShow = 0;
    this.ringSize = 1;
    this.arrows = 0;
    this.rise = 0;
    this.cued = false;
    this.lastBuzz = -1;
  }

  event(e, live) {
    if (e.type === 'skim') this.warm = 1;
    if (e.type !== 'over') return;
    if (e.why === 'fell') this.falling = 0;
    if (live.touch && this.lastBuzz > 0) navigator.vibrate?.(0);
  }

  update(dt, live) {
    const playing = live.mode === 'play';
    if (live.mode !== this.mode) {
      if (live.mode === 'throw') this.reset();
      this.mode = live.mode;
    }
    // a quick second go must not start in the dark, so then the picture comes back faster
    if (this.falling >= 0) { this.falling += live.mode === 'throw' ? dt * 3 : dt; if (this.falling > DARK + RETURN) this.falling = -1; }

    let close = 0;
    if (playing) {
      const { r, vr } = live.craft;
      const { dive } = live;
      this.left = timeLeft(r, vr);
      // even steps in the distance's logarithm: every halving of the gap to the horizon feels like the same step
      this.deep = clamp(1 - Math.log(Math.max(r - 1, 0.01) / 0.06) / 4.2, 0, 1);
      const gone = lowest(r, vr) <= R_LOST;
      this.lost = gone ? Math.min(1, this.lost + dt * 9) : 0;
      const hurry = gone ? 1 : dive ? smooth(1 - this.left / 1.05) : 0;
      this.alarm = toward(this.alarm, hurry, dt, hurry > this.alarm ? 0.03 : 0.16);
      // Let go and rising is the way out, even while still deep. It takes a moment to count, so that someone
      // tapping quickly near the edge gets a steady red rim and not a flashing one.
      this.free = dive ? 0 : this.free + dt;
      const out = smooth((this.free - 0.12) / 0.2), escape = out * clamp(vr * 5, 0, 1);
      const near = 0.8 * smooth((this.deep - 0.3) / 0.75) * (1 - 0.5 * escape);
      const danger = Math.max(near, hurry);
      this.danger = toward(this.danger, danger, dt, danger > this.danger ? 0.04 : mix(0.5, 0.035, out));

      // shaken by sudden changes of speed, measured against how fast one can go at this height
      this.slowVr = toward(this.slowVr, vr, dt, 0.3);
      this.surge = toward(this.surge, clamp((vr - this.slowVr) / (0.22 + 0.75 * (r - 1)), -1, 1), dt, 0.06);
      this.fast = toward(this.fast, clamp(-vr / (0.3 + 0.9 * (r - 1)), -0.6, 1), dt, 0.12);
      this.scare = Math.max(this.danger, this.scare - dt * 0.8);
      this.relief = toward(this.relief, vr > 0 && !dive ? this.scare * clamp(vr * 5, 0, 1) : 0, dt, vr > 0 ? 0.08 : 0.3);
      close = Math.max(0.95 * this.danger, 0.4 * this.deep * this.deep * (1 - 0.5 * escape));
      this.updateRing(dt, live);
      this.updateFlow(dt, live);
    } else {
      this.danger = toward(this.danger, 0, dt, 0.12);
      this.alarm = this.lost = this.surge = this.relief = 0;
      this.ringShow = this.arrows = 0;
      this.deep = toward(this.deep, 0, dt, 0.15);
    }
    live.danger = this.danger;

    // closes without delay in a dive, opens like a spring let go
    if (playing && live.dive) { this.close = toward(this.close, close, dt, close > this.close ? 0.035 : 0.3); this.closeSpeed = 0; }
    else if (playing) {
      for (let i = 0; i < 2; i++) { this.closeSpeed += ((close - this.close) * 190 - this.closeSpeed * 9) * dt * 0.5; this.close += this.closeSpeed * dt * 0.5; }
      this.close = Math.max(this.close, -0.12);
    } else { this.close = toward(this.close, 0, dt, 0.18); if (Math.abs(this.close) < 0.002) this.close = 0; }
    this.warm = this.warm > 0.01 ? this.warm * Math.exp(-dt / 0.45) : 0;

    // one heartbeat for the eye, the ear and the hand
    const before = this.beat;
    this.beat = (this.beat + dt * mix(BEATS[0], BEATS[1], this.danger)) % 1;
    const thump = this.beat < before;
    this.pulse = Math.exp(-5 * this.beat) * (1 - Math.exp(-26 * this.beat)) * 1.5;
    if (thump && playing && this.danger > 0.22) this.buzz(live, 8 + 26 * this.danger);
    this.updateWord(playing && live.dive && this.left < WORD_FROM && live.craft.vr < -0.25 && !this.lost); // not for a mere tap
    this.updateSound(playing, thump, live);
  }

  updateRing(dt, live) {
    const diving = live.dive && !this.lost && this.left < RING_FROM;
    if (diving) {
      const shut = clamp((RING_FROM - this.left) / (RING_FROM - RING_SHUT), 0, 1);
      this.ringSize = mix(3.5, 1.35, shut);
      this.ringShow = toward(this.ringShow, 0.12 + 0.88 * shut, dt, 0.03);
      if (shut === 1 && !this.cued) {
        this.cued = true;
        this.rise = 0;
        this.sound.warn();
        this.buzz(live, 45, true);
      }
    } else {
      // let go: the ring springs open and is gone. Lost: it just goes out
      this.ringSize += dt * (this.lost ? 0 : 9);
      this.ringShow = toward(this.ringShow, 0, dt, 0.07);
      if (!live.dive) this.cued = false;
    }
    this.arrows = toward(this.arrows, this.cued && diving ? 1 : 0, dt, this.cued && diving ? 0.02 : 0.12);
    this.rise = (this.rise + dt * 2.6) % 1;
  }

  /** How fast the dust streams past, and which way. */
  updateFlow(dt, live) {
    const { craft } = live;
    // the craft's own clock runs slow down here, so by it everything goes past faster
    const speed = (1.9 / (craft.r + 0.6)) * craft.r * Math.sqrt(live.dilation), fall = craft.vr * 0.8;
    this.speed = Math.hypot(speed, fall);
    this.travel = (this.travel + (dt * this.speed * (live.still ? 0.5 : 1)) / 4.9) % 64;
    this.onward = speed / this.speed;
    this.upward = fall / this.speed;
  }

  updateWord(needed) {
    if (needed !== this.wordOn && !(needed && this.wordsShown >= WORDS)) {
      this.wordOn = needed;
      if (needed) this.wordsShown++;
      this.word.classList.toggle('now', needed);
    }
    // the hint stands in nearly the same place; it also stays away through a fall, or it would flash up under the result
    const clear = this.wordOn || this.lost > 0 || this.falling >= 0;
    if (clear !== this.cleared) document.body.classList.toggle('letgo-now', (this.cleared = clear));
  }

  buzz(live, ms, always = false) {
    if (!live.touch || !navigator.vibrate || navigator.userActivation?.hasBeenActive === false) return;
    if (!always && live.clock - this.lastBuzz < 0.33) return;
    this.lastBuzz = live.clock;
    navigator.vibrate(Math.round(ms));
  }

  // ---- camera -----------------------------------------------------------------------------------------------
  pose(pose, live) {
    if (this.falling >= 0 && this.falling < DRAIN + 0.05 && this.held && live.mode === 'title') {
      // stay at the horizon until the picture has gone dark, and only then go back to the title
      const k = live.still ? 0 : smooth(this.falling / DRAIN);
      return { ...this.held, fov: this.held.fov + 0.3 * k, look: this.held.look + 0.16 * k };
    }
    if (live.mode !== 'play') { this.held = null; return pose; }
    if (live.still) return (this.held = { ...pose, fov: pose.fov + 0.04 * this.deep * this.deep });
    // tides strain the craft: slow sines that never line up, so it sways and shudders but never jitters
    const t = live.clock * 6.2832, strain = smooth((this.danger - 0.25) / 0.75);
    const shudder = Math.sin(t * 2.9) * 0.5 + Math.sin(t * 4.3 + 1) * 0.35 * (0.6 + 0.4 * Math.sin(t * 0.7)) + Math.sin(t * 1.3 + 2) * 0.5;
    const swing = Math.sin(t * 2.3 + 4) * 0.5 + Math.sin(t * 3.7) * 0.35 + Math.sin(t * 0.9 + 1) * 0.5;
    return (this.held = {
      ...pose,
      // the view widens with speed and depth, and springs back with the rim
      fov: pose.fov + 0.15 * Math.max(this.close, -0.1) * (0.55 + 0.45 * Math.max(0, this.fast)) + 0.05 * Math.max(0, this.fast) + 0.05 * Math.abs(this.surge),
      // the craft drops away first and the camera follows; when the engines catch it leaps up in the view
      look: pose.look - 0.075 * this.surge + 0.0065 * strain * shudder,
      roll: pose.roll + 0.013 * strain * swing,
      r: Math.max(1.1, pose.r),
    });
  }

  // ---- drawing ----------------------------------------------------------------------------------------------
  draw(frame, live) {
    if (live.mode !== 'play') return;
    const { gl, tan, cam } = frame, { flowSeen, downSeen } = this;
    const see = (axis, i) => { downSeen[i] = -dot(cam.n, axis); flowSeen[i] = this.onward * dot(cam.h, axis) - this.upward * downSeen[i]; };
    see(cam.right, 0);
    see(cam.up, 1);
    see(cam.fwd, 2);
    // the same two directions as points on the screen, for the last pass
    const l = Math.hypot(downSeen[0], downSeen[1]) || 1, ahead = Math.max(flowSeen[2], 0.3);
    this.pull[0] = downSeen[0] / l;
    this.pull[1] = downSeen[1] / l;
    this.eye[0] = clamp(flowSeen[0] / ahead / tan[0], -0.7, 0.7);
    this.eye[1] = clamp(flowSeen[1] / ahead / tan[1], -0.7, 0.7);
    const px = (2 * tan[1]) / frame.h; // one pixel at distance 1
    const haste = clamp(this.speed / 3, 0, 1.2), share = clamp(0.12 + 0.95 * this.deep, 0, 1);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(this.renderer.empty);

    let { p, at } = this.dust;
    gl.useProgram(p);
    gl.uniform3fv(at.uFlow, flowSeen);
    gl.uniform3fv(at.uDown, downSeen);
    gl.uniform2f(at.uTan, tan[0], tan[1]);
    gl.uniform1f(at.uPx, px);
    gl.uniform1f(at.uTravel, this.travel);
    gl.uniform1f(at.uLong, 0.10 + 0.34 * haste * (0.35 + this.deep));
    gl.uniform1f(at.uBend, 0.006 + 0.045 * this.deep * this.deep);
    gl.uniform1f(at.uLight, (live.still ? 0.5 : 1) * (0.10 + 1.1 * this.deep ** 1.5 + 0.5 * this.alarm));
    gl.uniform1f(at.uShare, share);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 12, Math.ceil(DUST * (live.still ? 0.4 : 1)));

    const craft = live.craftPose;
    if (craft && craft.pos[2] > 0.05 && this.ringShow > 0.01) {
      ({ p, at } = this.ring);
      gl.useProgram(p);
      gl.uniform3fv(at.uAt, craft.pos);
      gl.uniform2f(at.uTan, tan[0], tan[1]);
      gl.uniform2f(at.uUp, -this.pull[0], -this.pull[1]);
      gl.uniform1f(at.uPx, px);
      gl.uniform1f(at.uSize, craft.size);
      gl.uniform1f(at.uRadius, craft.size * this.ringSize);
      gl.uniform1f(at.uTurn, 0.25 * (this.ringSize - 1.35));
      gl.uniform1f(at.uArrows, this.arrows);
      gl.uniform1f(at.uRise, this.rise);
      const k = this.ringShow * this.ringShow, hot = this.arrows;
      gl.uniform3f(at.uTint, k * mix(1.3, 2.6, hot), k * mix(0.85, 1.05, hot), k * mix(0.45, 0.42, hot));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 34, this.arrows > 0.01 ? 7 : 4);
    }
    gl.disable(gl.BLEND);
  }

  uniforms(gl, at, live) {
    const calm = live.still ? 0.35 : 1;
    let fall = 0.22 * this.lost, fade = -1;
    if (this.falling >= 0) {
      const t = this.falling;
      fall = t < DARK ? mix(0.22, 1, clamp(t / DRAIN, 0, 1) ** 0.8) : 0;
      fade = t < DARK ? 1 : smooth((t - DARK) / RETURN);
    }
    if (fade >= 0) gl.uniform1f(at.uFade, fade);
    const close = Math.abs(this.close) < 0.004 ? 0 : this.close;
    // below 0.06 of this the smear is under a pixel, so skip its texture reads altogether
    const smear = Math.max(0, close - 0.06) * 0.085 * calm + (live.still ? 0 : fall * 0.08);
    gl.uniform1f(at.uSmear, smear);
    gl.uniform1f(at.uTide, live.still ? 0 : Math.max(0, close - 0.06) * 0.055 + fall * fall * 0.85);
    gl.uniform1f(at.uFall, fall);
    gl.uniform1f(at.uClose, close !== 0 ? close : this.warm > 0 ? 0.001 : 0);
    gl.uniform1f(at.uRim, smooth((this.danger - 0.15) / 0.85) * (0.85 + 0.3 * this.pulse * calm));
    gl.uniform1f(at.uWarm, 0.55 * this.warm);
    gl.uniform2f(at.uEye, this.eye[0], this.eye[1]);
    gl.uniform2f(at.uPull, this.pull[0], this.pull[1]);
  }

  // ---- sound: every layer is made once and then only turned up and down ------------------------------------------
  buildSound(ctx) {
    const gain = (value, to) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
    const tone = (type, freq, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; o.connect(to); o.start(); return o; };
    const filter = (type, freq, q, to) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(to); return f; };
    const bus = gain(0, this.sound.out);
    // rumble: two low notes a hair apart beat against each other; the third is for speakers too small for them
    const rumble = gain(0, bus);
    const low = [tone('sine', 41, rumble), tone('sine', 42, rumble)];
    const small = tone('triangle', 82, gain(0.5, rumble));
    // wind: noise through a window that slides open
    const wind = gain(0, bus), window_ = filter('bandpass', 260, 0.7, wind);
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), data = noise.getChannelData(0);
    for (let i = 0, last = 0; i < data.length; i++) { last = 0.82 * last + 0.18 * (Math.random() * 2 - 1); data[i] = last * 2.2; }
    const gas = ctx.createBufferSource();
    gas.buffer = noise;
    gas.loop = true;
    gas.connect(window_);
    gas.start();
    // the hull: a rough low note through two narrow openings, which groan as they shift
    const hull = gain(0, bus);
    const creaks = [filter('bandpass', 340, 9, hull), filter('bandpass', 610, 12, hull)];
    const grind = [tone('sawtooth', 58, creaks[0]), tone('sawtooth', 58.7, creaks[1])];
    grind[0].connect(creaks[1]);
    const heart = gain(0, bus), thud = tone('sine', 52, heart), knock = tone('triangle', 104, gain(0.4, heart)), tap = tone('triangle', 416, gain(0.4, heart)); // the tap is for small speakers
    // engines: they swell as the craft pulls out
    const engine = gain(0, bus), mouth = filter('lowpass', 240, 1, engine);
    const engines = [tone('sawtooth', 65.4, mouth), tone('sawtooth', 98.4, mouth)];
    this.layers = { bus, rumble, low, small, wind, window: window_, hull, creaks, grind, heart, thud, knock, tap, engine, mouth, engines };
  }

  updateSound(playing, thump, live) {
    const { ctx } = this.sound;
    if (!ctx) return;
    if (!this.layers) { if (!playing) return; this.buildSound(ctx); }
    const L = this.layers, now = ctx.currentTime;
    const to = (param, value, time) => param.setTargetAtTime(value, now, time);
    if (playing !== this.heard) { this.heard = playing; to(L.bus.gain, playing ? 1 : 0, playing ? 0.15 : 0.22); }
    if (!playing) return;
    const { danger, deep, alarm, relief } = this;
    if (thump && danger > 0.12) {
      // lub-dub: only the loudness and pitch of the one note move
      const loud = 0.28 * smooth((danger - 0.1) / 0.6);
      [[0, 1, 62], [0.17, 0.6, 54]].forEach(([wait, k, f]) => {
        L.heart.gain.setTargetAtTime(loud * k, now + wait, 0.008);
        L.heart.gain.setTargetAtTime(0, now + wait + 0.05, 0.045);
        for (const [note, times] of [[L.thud, 1], [L.knock, 2], [L.tap, 8]]) {
          note.frequency.setTargetAtTime(f * times, now + wait, 0.004);
          note.frequency.setTargetAtTime(43 * times, now + wait + 0.03, 0.05);
        }
      });
    }
    if (now < this.nextSound) return; // 25 times a second is plenty, the ramps smooth it
    this.nextSound = now + 0.04;
    const t = live.clock, speed = clamp(this.speed / 3.2, 0, 1.3);
    to(L.rumble.gain, 0.02 * deep + 0.14 * deep ** 3, 0.06);
    to(L.low[1].frequency, 41 + mix(0.5, 3.1, danger), 0.1); // the beating quickens
    to(L.small.frequency, 82 + 10 * danger, 0.1);
    to(L.wind.gain, 0.02 + 0.26 * deep ** 1.7 * speed + 0.14 * alarm + 0.16 * relief, 0.05);
    to(L.window.frequency, 240 + 900 * deep ** 2 * speed + 1300 * alarm + 700 * relief + 60 * Math.sin(t * 1.7), 0.06);
    const strain = smooth((deep - 0.6) / 0.3); // from about r = 1.3
    const bend = 1 + 0.16 * clamp(-live.craft.vr / 0.6, -1, 1.2) + 0.05 * Math.sin(t * 2.1) + 0.03 * Math.sin(t * 5.3);
    to(L.hull.gain, strain * (0.12 + 0.12 * danger) * (0.7 + 0.3 * Math.sin(t * 7.1) * Math.sin(t * 3.3)), 0.04);
    to(L.grind[0].frequency, 58 * bend, 0.05);
    to(L.grind[1].frequency, 58.7 * bend * 1.004, 0.05);
    to(L.creaks[0].frequency, 340 * bend * bend, 0.05);
    to(L.creaks[1].frequency, 610 * bend * bend * bend, 0.05);
    to(L.engine.gain, 0.16 * relief, 0.05);
    to(L.mouth.frequency, 200 + 900 * relief, 0.08);
    to(L.engines[0].frequency, 65.4 * (1 + 0.35 * relief), 0.12);
    to(L.engines[1].frequency, 98.4 * (1 + 0.35 * relief), 0.12);
  }
}
