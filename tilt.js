// Steering by tilting the phone. Only the direction of gravity is used: no compass, no drift.
//
// Browser facts this file is shaped by (checked December 2026):
// - Motion needs HTTPS (localhost counts). In an iframe it also needs allow="accelerometer; gyroscope".
// - iOS Safari sends nothing until DeviceOrientationEvent.requestPermission() is granted. Its dialog only
//   opens straight from a tap that ends (touchend, click). A finger's pointerdown does not count, nor,
//   from reading WebKit's source, does the end of a long hold or slide: the call then fails and a later tap can retry.
// - Safari keeps the answer, yes or no, in memory until it is restarted. Asking again returns it with no dialog.
// - Chrome has requestPermission too, and allows motion by default, so having the function does not mean iOS.
// - Events come at up to 60 a second. Chrome skips those that change by less than 0.1 degrees.
// - A computer with no motion sensor sends one event with nothing in it, or none at all.
import { clamp, smooth } from './vec.js';

const DEAD = 1.5; // degrees of tilt that do nothing
const FULL = 20; // degrees for full steer
const GENTLE = 0.35; // 0 is a straight line, higher is softer around the middle
const LAG = 0.07; // seconds of smoothing
const REST_LAG = 10; // seconds for the resting pose to follow a changed grip...
const REST_FULL = 4, REST_NONE = 9; // ...fully below this many degrees, not at all above this many
const SETTLE_LAG = 0.25; // the same before a run starts and after the screen turns, when nobody is steering yet
const LOOK_LAG = 2.5; // and on the title screen
const LOOK_FULL = 22; // degrees to look as far round as the mouse can
const SILENT = 0.5; // seconds without events before letting go of the steering
const GIVE_UP = 1.5; // seconds to wait for a first event before deciding there is no sensor
const RAD = Math.PI / 180;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const set = (v, x, y, z) => {
  const l = Math.hypot(x, y, z) || 1;
  v[0] = x / l; v[1] = y / l; v[2] = z / l;
  return v;
};
const ease = (v, to, t) => set(v, v[0] + (to[0] - v[0]) * t, v[1] + (to[1] - v[1]) * t, v[2] + (to[2] - v[2]) * t);

/**
 * Which way is down, in the screen's own axes: x right, y up, z out towards the face.
 * beta and gamma each jump when a phone is held upright, but the direction they describe never does.
 * angle is how far the picture has been turned to suit the way the phone is held.
 */
export function gravity(beta, gamma, angle = 0, out = [0, 0, 0]) {
  const b = beta * RAD, c = gamma * RAD, a = angle * RAD;
  const x = Math.cos(b) * Math.sin(c), y = -Math.sin(b);
  return set(out, x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), -Math.cos(b) * Math.cos(c));
}

/**
 * The way gravity slides across the screen as the phone rolls right out of its resting pose.
 * Rolling right makes the screen's right side the lower one, whether that is done by turning the phone like a
 * steering wheel (held upright) or by tipping it sideways (held flat), so this is simply "right" in most grips.
 * Lying on your side the right side already points up or down, so there it follows the turn of the wheel instead.
 */
export function rollAxis(rest, out = [0, 0, 0]) {
  const [x, y, z] = rest;
  const side = smooth((Math.abs(x) - 0.6) / 0.3);
  return set(out, (1 - x * x) * (1 - side) - y * side, -x * y * (1 - side) + x * side, -x * z * (1 - side));
}

/** Degrees rolled right (above 0) or left since the resting pose. Smooth for any pose, and only ever grows as you roll. */
export function rolled(down, rest, axis = rollAxis(rest)) {
  // Tilted back at 45 degrees, turning the wheel moves gravity less than tipping does. This splits the difference,
  // so full steer takes 17 to 24 degrees whichever of the two comes naturally in that grip.
  const flat = rest[2] * rest[2];
  return (Math.asin(clamp(dot(down, axis), -1, 1)) / RAD) * (1 + 0.8 * flat * (1 - flat));
}

/** Degrees to steering, -1 to 1. */
export function shape(degrees) {
  const k = clamp((Math.abs(degrees) - DEAD) / (FULL - DEAD), 0, 1);
  return k && Math.sign(degrees) * k * (1 - GENTLE + GENTLE * k); // k first, so the middle is a plain 0 and never -0
}

const screenAngle = () => screen.orientation?.angle ?? window.orientation ?? 0; // both use the same sense
const read = () => { try { return localStorage.getItem('tilt'); } catch { return null; } };
const write = (value) => { try { localStorage.setItem('tilt', value); } catch {} };

export class Tilt {
  constructor() {
    // Only where a finger is the main pointer: a laptop can have a motion sensor too.
    this.supported = 'DeviceOrientationEvent' in window && window.isSecureContext && matchMedia('(pointer: coarse)').matches;
    this.state = this.supported ? 'waiting' : 'none';
    this.steer = null;
    this.look = null;
    this.needsAsk = false; // a dialog has to be answered first
    this.offered = false; // true once a switch for it is worth showing
    this.asking = null; // the promise while the dialog may be open
    this.onchange = null;
    this.saved = read();
    this.raw = [0, 0, 0]; // beta, gamma and the screen's angle, as last heard
    this.down = [0, -1, 0]; // smoothed
    this.now = [0, -1, 0];
    this.rest = [0, -1, 0];
    this.axis = [1, 0, 0];
    this.eyes = [0, 0];
    this.heard = false; // since listening began
    this.known = false; // ever
    this.fresh = true; // take the next pose as the resting one
    this.settle = 0;
    this.quiet = 0; // seconds of frames, and the clock time, since the last event
    this.at = 0;
    if (this.supported) this.#find();
  }

  get on() { return this.state === 'on'; }

  /** True while tilting is how this person steers, also when the sensor goes quiet for a moment (a phone held very still does that). */
  get ready() { return this.on || (this.state === 'waiting' && this.known); }

  /** It was on last time, but this visit needs a tap before the browser will say yes again. */
  get askAgain() { return this.needsAsk && this.saved === 'on' && this.state === 'off'; }

  async #find() {
    if (this.saved === 'off') this.#become('off', true);
    const ask = DeviceOrientationEvent.requestPermission;
    if (typeof ask !== 'function') { if (this.saved !== 'off') this.#listen(); return; }
    // Find out where we stand without opening a dialog. Chrome answers the first question. Safari refuses it,
    // but answers the second from memory, and outside a tap it says "you must ask" instead of opening its dialog.
    let answer;
    try { answer = (await navigator.permissions.query({ name: 'accelerometer' })).state; } catch {
      try { answer = await DeviceOrientationEvent.requestPermission(); } catch { answer = 'prompt'; }
    }
    if (this.asking || this.on) return; // the person was quicker
    this.needsAsk = answer !== 'granted'; // even after a no: say that it is blocked when they next try, not before
    if (this.saved === 'off') return;
    if (this.needsAsk) this.#become('off', true);
    else this.#listen();
  }

  /** Call this straight from a touchend or click. Resolves to true when motion is allowed. */
  enable() {
    if (!this.supported) return Promise.resolve(false);
    // The browser must see this call inside the tap, so nothing may be awaited before it.
    this.asking ??= this.#ask(DeviceOrientationEvent.requestPermission ? DeviceOrientationEvent.requestPermission() : 'granted');
    return this.asking;
  }

  async #ask(question) {
    let answer;
    try { answer = await question; } catch { answer = 'prompt'; }
    this.asking = null;
    if (answer === 'granted') {
      this.needsAsk = false;
      this.#save('on');
      if (!this.on) this.#listen();
      return true;
    }
    if (answer === 'denied') {
      this.#save('off'); // a no is a no: don't ask uninvited next time
      this.#become('denied', true);
    } else this.needsAsk = true; // that tap did not count, so a later one can try again
    return false;
  }

  disable() {
    if (!this.supported) return;
    this.#save('off');
    removeEventListener('deviceorientation', this);
    document.removeEventListener('visibilitychange', this);
    this.#letGo();
    this.#become('off', true);
  }

  /** The way the phone is held now is straight ahead. */
  calibrate() {
    this.fresh = !this.heard;
    if (this.heard) this.#restAt(this.now);
  }

  #save(value) { this.saved = value; write(value); }

  #become(state, offered = this.offered) {
    if (state === this.state && offered === this.offered) return;
    this.state = state;
    this.offered = offered;
    this.onchange?.();
  }

  #listen() {
    this.heard = false;
    this.fresh = true;
    this.quiet = 0;
    addEventListener('deviceorientation', this);
    document.addEventListener('visibilitychange', this);
    this.#become('waiting', this.offered || this.saved === 'on');
  }

  #letGo() {
    this.steer = null;
    this.eyes[0] = this.eyes[1] = 0; // whoever still holds this pair should see it back in the middle
    this.look = null;
  }

  #restAt(pose) {
    set(this.rest, ...pose);
    rollAxis(this.rest, this.axis);
  }

  handleEvent(e) {
    if (e.type === 'visibilitychange') { // the phone may be held quite differently by the time they come back
      if (document.hidden) { this.heard = false; this.fresh = true; this.quiet = 0; this.#letGo(); if (this.on) this.#become('waiting'); }
      return;
    }
    if (e.beta === null || e.gamma === null) { if (!this.heard) this.#become('none', false); return; }
    this.raw[0] = e.beta;
    this.raw[1] = e.gamma;
    this.quiet = 0;
    this.at = performance.now();
    const first = !this.heard;
    this.heard = this.known = true;
    if (first) {
      this.raw[2] = screenAngle();
      gravity(this.raw[0], this.raw[1], this.raw[2], this.now);
      set(this.down, ...this.now);
      if (this.fresh) this.calibrate();
    }
    if (!this.on) this.#become('on', true);
  }

  update(dt, live) {
    if (this.state !== 'on') {
      if (this.state === 'waiting' && !this.known && (this.quiet += dt) > GIVE_UP) this.#become('none', false); // a late event still turns it on
      return;
    }
    // Both clocks must agree that it went quiet: one long frame is not silence, and neither is a test racing through time.
    this.quiet += dt;
    if (this.quiet > SILENT && performance.now() - this.at > SILENT * 1000) {
      this.heard = false;
      this.fresh = false; // the same grip, so keep the resting pose
      this.quiet = 0;
      this.#letGo();
      this.#become('waiting');
      return;
    }

    const angle = screenAngle();
    const turned = angle !== this.raw[2];
    this.raw[2] = angle;
    gravity(this.raw[0], this.raw[1], this.raw[2], this.now);
    if (turned) { // the picture has flipped to landscape or back: start level, then settle on how it is really held
      set(this.down, ...this.now);
      this.#restAt([0, -Math.hypot(this.now[0], this.now[1]), this.now[2]]);
      this.settle = 0.7;
    }
    ease(this.down, this.now, 1 - Math.exp(-dt / LAG));

    const title = live.mode === 'title';
    const before = Math.abs(rolled(this.down, this.rest, this.axis));
    // Nobody steers while the name falls in, so the run starts from however the phone is held by the end of that.
    const settling = this.settle > 0 || live.mode === 'throw';
    this.settle -= dt;
    const follow = settling ? 1 / SETTLE_LAG : title ? 1 / LOOK_LAG : clamp((REST_NONE - before) / (REST_NONE - REST_FULL), 0, 1) / REST_LAG;
    if (follow > 0) {
      ease(this.rest, this.down, 1 - Math.exp(-dt * follow));
      rollAxis(this.rest, this.axis);
    }
    const roll = rolled(this.down, this.rest, this.axis);
    this.steer = shape(roll);

    // Looking around moves the whole view, so it stays off for people who asked for less motion.
    if (live.still) return;
    this.look = this.eyes;
    if (live.mode === 'play') { this.eyes[0] = this.eyes[1] = 0; return; }
    const [x, y, z] = this.rest, [ax, ay, az] = this.axis, d = this.down;
    const upright = d[0] * (y * az - z * ay) + d[1] * (z * ax - x * az) + d[2] * (x * ay - y * ax);
    this.eyes[0] = clamp(roll / LOOK_FULL, -1, 1);
    this.eyes[1] = clamp(-Math.asin(clamp(upright, -1, 1)) / RAD / LOOK_FULL, -1, 1); // laying it flatter looks down from higher up
  }
}

const STYLE = `
  .tilt-switch { pointer-events: auto; touch-action: manipulation; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; display: inline-flex; align-items: center; justify-content: center; gap: 9px; min-height: 48px; max-width: 100%; margin: 4px 0 -8px; padding: 8px 14px; border: 0; border-radius: 24px; background: none; color: #b3aba0; font: inherit; font-size: 15px; text-shadow: inherit; cursor: pointer; }
  .tilt-switch[hidden] { display: none; }
  .tilt-switch:focus-visible { outline: 2px solid #8fe3ff; }
  .tilt-switch svg { flex: none; transition: transform .35s cubic-bezier(.3, 1.4, .5, 1); }
  .tilt-switch i { flex: none; position: relative; width: 34px; height: 20px; border-radius: 10px; background: #15171c; box-shadow: 0 0 0 1.5px #b3aba0 inset, 0 0 10px #0009; transition: background .2s, box-shadow .2s; }
  .tilt-switch i::after { content: ''; position: absolute; left: 4px; top: 4px; width: 12px; height: 12px; border-radius: 50%; background: #b3aba0; transition: transform .2s, background .2s; }
  .tilt-switch[aria-pressed="true"] { color: #d8d1c7; }
  .tilt-switch[aria-pressed="true"] svg { transform: rotate(24deg); }
  .tilt-switch[aria-pressed="true"] i { background: #1d5468; box-shadow: 0 0 0 1.5px #6fb9d1 inset, 0 0 10px #0009; }
  .tilt-switch[aria-pressed="true"] i::after { transform: translateX(14px); background: #d9f5ff; }
  .tilt-switch.blocked svg, .tilt-switch.blocked i { display: none; }
  /* the title layer only fades out, so without this an unseen button would swallow taps during a run */
  .layer:not(.on) .tilt-switch { visibility: hidden; pointer-events: none; transition: visibility 0s .45s; }
  @media (max-width: 359px) { .tilt-switch { font-size: 13px; padding: 8px 0; } }
  /* a phone on its side has no height to spare, so there it sits in the corner */
  @media (prefers-reduced-motion: reduce) { .tilt-switch svg, .tilt-switch i, .tilt-switch i::after { transition: none; } }
`;

/** A switch for the title screen. It shows itself only where tilting is possible. */
export function tiltButton(tilt) {
  if (!document.getElementById('tilt-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'tilt-style', textContent: STYLE }));
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tilt-switch';
  button.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.500"/><path d="M11 17.800h2"/></svg><span></span><i aria-hidden="true"></i>`;
  const label = button.querySelector('span');
  const show = () => {
    const blocked = tilt.state === 'denied';
    button.hidden = !tilt.offered;
    button.classList.toggle('blocked', blocked);
    button.setAttribute('aria-pressed', tilt.on || tilt.state === 'waiting');
    label.textContent = blocked ? 'Motion is blocked. Reopen the browser to change it' : 'Steer by tilting';
  };
  // Tapping it, or pressing space on it, must not throw the name in.
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click']) button.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
  for (const type of ['keydown', 'keyup']) button.addEventListener(type, (e) => { if (e.code === 'Space' || e.code === 'Enter') e.stopPropagation(); });
  button.addEventListener('click', (e) => {
    if (tilt.on || tilt.state === 'waiting') tilt.disable();
    else tilt.enable(); // when blocked this asks again: the setting may have been changed since
    if (e.detail) button.blur(); // after a tap, space belongs to the game again; keyboard users keep their place
  });
  tilt.onchange = show;
  show();
  return button;
}
