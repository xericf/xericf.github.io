import { dilation, shadowAngle } from './physics.js';
import { Game, R_MAX, angularSpeed } from './game.js';
import { Renderer } from './renderer.js';
import { ORBS } from './shaders.js';
import { Ribbon, TOTAL } from './name.js';
import { Sound } from './audio.js';
import { Craft } from './craft.js';
import { Danger } from './danger.js';
import { Fall } from './fall.js';
import { Pickups } from './pickups.js';
import { Tilt, tiltButton } from './tilt.js';
import { Pace } from './pace.js';
import { add, clamp, cross, dot, len, mix, norm, scale, smooth, turn } from './vec.js';

const $ = (id) => document.getElementById(id);
const options = new URLSearchParams(location.search);
const view = $('view');
const sound = new Sound();
const game = new Game();
const touch = matchMedia('(pointer: coarse)').matches;
let best = 0;
try { best = Number(localStorage.getItem('best')) || 0; } catch {}

let renderer;
try {
  renderer = new Renderer(view, { lowPower: options.has('lowpower') });
} catch (error) {
  $('broken').style.display = 'grid';
  document.querySelectorAll('.layer, #mute').forEach((e) => { e.style.display = 'none'; });
  throw error;
}
// phones take the graphics away from a page in the background; without this the browser never gives them back
view.addEventListener('webglcontextlost', (e) => e.preventDefault());
view.addEventListener('webglcontextrestored', () => location.reload());

// ---- where the camera is -------------------------------------------------------------------
const Z = [0, 0, 1];
const START_R = 5;
const AGAIN = 1.65; // the name goes in this much faster when playing again
const north = (n) => norm(add(Z, n, -dot(Z, n)));

let mode = 'title'; // title, throw, play
let since = 0; // seconds in this mode
let clock = 0;
const name = new Ribbon();
name.comeOut(-0.35, 0.25); // angles are relative to titleAz, where the camera is
let asked = false; // a press that came while the name was still on its way out
let wave = 9; // seconds since the last letter went in
let titleAz = 0.6;
let flare = 0;
let sway = [0, 0];
let from = null; // the pose the camera is easing away from
let away = 0; // seconds it has been easing
let swallowed = 0;
let runs = 0;
let come = 0; // how far the camera has come from the title's view to its place behind the craft
const COME = 1.16; // seconds that takes, or as long as is left when the name is hurried in

function titlePose() {
  // while the name goes in, rise a little and lean closer to see it wind round the back
  const tall = innerHeight > innerWidth; // on a phone held upright, stay back so the whole orbit fits
  const q = mode === 'throw' ? smooth(since / 2.4) : 0;
  const el = 0.17 + sway[1] * 0.12 + Math.sin(clock * 0.13) * 0.025 + 0.16 * q;
  const az = titleAz + sway[0] * 0.3 - 0.3 * q;
  return { n: [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], twist: 0, r: tall ? 15.6 : 13.5 - 2.6 * q, look: (tall && runs ? -0.155 : 0.045) * (1 - q), fov: 0.86, roll: -0.10 * q };
}

/** The title's view, reached gently from wherever the last run ended. */
function homePose() {
  const pose = titlePose(), t = smooth(away / 3);
  if (t >= 1) from = null;
  return from ? between(from, pose, t) : pose;
}

/**
 * The camera follows from behind and above the tail and tips with the craft: a dive swings the hole up ahead, a climb
 * opens the sky. The craft keeps its place on the screen. High up the view stays low enough to see the hole, and
 * near the horizon, where darkness closes in from all sides, it looks up at the sky that is left.
 */
const RISE = 0.47; // how far above the tail it sits in level flight, as an angle
const FOLLOW = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 0.6; // how much of a dive or climb it tips along with
const SIT = 0.13; // the craft's place under the middle of the view, as an angle
const FOV = 1.4;
let nod = 0; // the angle of the craft's path, followed a moment late
const NOSE = [-0.6, 0.25]; // steepest slope the camera follows, down and up
const DRAWN = [-0.32, 0.12]; // steepest slope the craft itself is drawn at, so it is always seen from behind and a little above
let nose = 0; // the slope it is drawn at now, eased
let swing = 0; // in a turn the craft turns first and the view swings round after it: how far it is behind, as an angle
const softMax = (a, b, k) => { const d = clamp(0.5 + (a - b) / (2 * k), 0, 1); return mix(b, a, d) + k * d * (1 - d); };
function chase(c) {
  const edge = shadowAngle(Math.max(1.12, c.r + 0.25)); // from straight down to the edge of the darkness
  const away = 0.5 + 0.16 * (c.r - 1);
  const want = Math.PI / 2 - RISE + SIT + FOLLOW * nod;
  const low = -softMax(-want, -(edge + FOV / 2 - 0.05), 0.12); // the smaller of the two
  const look = Math.min(1.85, softMax(low, 0.8 * edge + 0.18, 0.12));
  const down = Math.min(1.42, look - SIT); // from straight down to the craft, as the camera sees it
  const back = away * Math.sin(down), drop = away * Math.cos(down);
  const r = Math.max(1.12, c.r + drop * Math.sqrt(1 - 1 / Math.max(1.1, c.r)));
  const t = -back / Math.max(c.r, 1.3);
  const ahead = turn(c.h, cross(c.h, c.n), -swing);
  const n = turn(c.n, ahead, t);
  const h = turn(ahead, scale(c.n, -1), t);
  const e = north(n);
  return { n, twist: Math.atan2(dot(h, cross(e, n)), dot(h, e)), r, look, fov: FOV, roll: lean, back, drop };
}

function between(a, b, t) {
  let d = b.twist - a.twist;
  d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
  return {
    n: norm(add(scale(a.n, 1 - t), b.n, t)), twist: a.twist + d * t, r: mix(a.r, b.r, t),
    look: mix(a.look, b.look, t), fov: mix(a.fov, b.fov, t), roll: mix(a.roll, b.roll, t),
  };
}

function camera(p) {
  const e = north(p.n);
  const h = p.h || turn(e, cross(e, p.n), p.twist);
  const fwd = add(scale(p.n, -Math.cos(p.look)), h, Math.sin(p.look));
  const up0 = add(scale(p.n, Math.sin(p.look)), h, Math.cos(p.look));
  const right0 = cross(fwd, up0);
  return { r: p.r, n: p.n, h, fwd, up: turn(up0, right0, p.roll), right: turn(right0, scale(up0, -1), p.roll), fov: p.fov, blue: p.blue || dilation(p.r), eyes: p.eyes || 1 };
}

// ---- the lights to collect -------------------------------------------------------------------
const orbs = { count: 0, at: new Float32Array(ORBS * 4), tint: new Float32Array(ORBS * 4) };

function placeOrbs() {
  orbs.count = 0;
  if (mode !== 'play') return;
  game.trails.forEach((trail, which) => {
    for (const [index, o] of trail.orbs.entries()) {
      if (o.taken > 0.3 || orbs.count >= ORBS) continue;
      // fade lights once they are behind the craft, or they swell up in front of the camera
      const ahead = dot(add(o.n, game.craft.n, -1), game.craft.h) * game.craft.r;
      const look = parts.pickups.orb(o, index, which, clamp(1 + ahead / 0.28, 0, 1), live);
      if (!look) continue;
      orbs.at.set([...scale(o.n, o.r), look.size], orbs.count * 4);
      orbs.tint.set(look.rgb, orbs.count * 4);
      orbs.count++;
    }
  });
}

// ---- input -----------------------------------------------------------------------------------
const keys = new Set();
let dive = false;
let hurry = 1; // a second press while the name goes in again speeds it up
let byKeys = false;
let steer = 0;
let lean = 0;
let grab = null; // the finger that steers
const fingers = new Set(); // on the glass now: the dive lasts until the last one lifts

const SLIDE = 20; // while tilting steers, a finger holding the dive adds to it only after sliding this many pixels

function press() {
  sound.wake();
  if (mode === 'title' && since > (game.over ? 0.9 : 0.1)) { asked = true; $('prompt').style.visibility = 'hidden'; }
  else if (mode === 'throw') { dive = true; if (runs) hurry = Math.max(hurry, Math.min(3.2, throwLeft() / 0.8)); } // never so fast that the camera's turn looks like a cut
  else if (mode === 'play') dive = true;
}
const take = (e) => { grab = { x: e.clientX, id: e.pointerId, slid: !parts.tilt.ready }; steer = 0; };
view.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  view.setPointerCapture(e.pointerId);
  byKeys = false;
  if (e.pointerType !== 'mouse') {
    if (e.isPrimary) { fingers.clear(); grab = null; } // in case a lift was never reported
    fingers.add(e.pointerId);
    take(e); // the newest finger steers, so one thumb can hold and the other slide
  }
  press();
});
view.addEventListener('pointermove', (e) => {
  const x = (e.clientX / innerWidth) * 2 - 1, y = (e.clientY / innerHeight) * 2 - 1;
  if (e.pointerType === 'mouse') { steer = Math.sign(x) * clamp((Math.abs(x) - 0.05) * 1.7, 0, 1); aim = [x, y]; }
  else if (fingers.has(e.pointerId)) {
    if (!grab) take(e);
    if (grab.id !== e.pointerId) return;
    const dx = e.clientX - grab.x;
    if (!grab.slid && Math.abs(dx) > SLIDE) { grab.slid = true; grab.x += Math.sign(dx) * SLIDE; }
    if (grab.slid) steer = clamp((e.clientX - grab.x) / Math.min(120, innerWidth * 0.2), -1, 1);
  }
});
const release = (e) => {
  if (e.pointerType !== 'mouse') {
    fingers.delete(e.pointerId);
    if (grab?.id === e.pointerId) { grab = null; steer = 0; }
    if (fingers.size) return;
  }
  dive = false;
};
view.addEventListener('pointerup', release);
view.addEventListener('pointercancel', release);
view.addEventListener('contextmenu', (e) => e.preventDefault());
let aim = [0, 0];
const DIVE = ['Space', 'ArrowDown', 'KeyS'], STEER = ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD'];
addEventListener('keydown', (e) => {
  document.body.classList.toggle('tabbed', e.code === 'Tab'); // a ring for someone moving by Tab, never during a flight
  if (e.metaKey || e.ctrlKey || e.altKey) return; // a browser shortcut; a Mac never says that its letter was let go
  if (e.target.closest?.('button') && (e.code === 'Space' || e.code === 'Enter')) return;
  if (e.code === 'KeyM' && !e.repeat) $('mute').click();
  if (STEER.includes(e.code)) steer = 0; // from here the keyboard steers, not wherever the mouse was left
  if (STEER.includes(e.code) || DIVE.includes(e.code)) byKeys = true;
  if (DIVE.includes(e.code) || (e.code === 'Enter' && mode === 'title')) { e.preventDefault(); if (!e.repeat) press(); }
  keys.add(e.code);
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (DIVE.includes(e.code)) dive = false; });
addEventListener('blur', () => { keys.clear(); fingers.clear(); if (grab) { grab = null; steer = 0; } dive = false; });
$('mute').addEventListener('click', (e) => { sound.toggle(); $('mute').setAttribute('aria-pressed', sound.muted); if (e.detail) $('mute').blur(); });
$('mute').setAttribute('aria-pressed', sound.muted);
document.addEventListener('visibilitychange', () => { if (sound.ctx) document.hidden ? sound.ctx.suspend() : sound.wake(); });
// a finger only unlocks sound once it lifts, so the end of a press tries again
for (const type of ['pointerup', 'touchend', 'click']) addEventListener(type, () => { if (sound.ctx) sound.wake(); }, { capture: true, passive: true });

// ---- moving between title and play -------------------------------------------------------------
/** Seconds until the flight starts, if nobody hurries it. */
const throwLeft = () => Math.max(0, (TOTAL + 0.35) / name.speed - since);

function begin() {
  mode = 'throw';
  asked = false;
  hurry = 1;
  come = 0;
  $('said').textContent = '';
  name.goIn(runs ? AGAIN : 1);
  since = 0;
  swallowed = 0;
  const pose = titlePose();
  game.start(pose.n, north(pose.n), START_R);
  nod = nose = 0;
  parts.tilt.calibrate();
  $('title').classList.remove('on');
}

let leaving = null; // the craft as it was when home ran out of time
function finishRun(why) {
  from = lastPose;
  away = 0;
  leaving = why === 'late' ? live.craftPose : null;
  if (why === 'fell') { const cam = camera(from); fall.start(from, cam.h, craftFor(cam), live.still); } // while it still counts as playing
  mode = 'title';
  since = 0;
  const n = from.n;
  titleAz = Math.atan2(n[1], n[0]);
  name.comeOut(-0.35, why === 'fell' ? 2.75 : 0.7);
  dive = false;
  if (why === 'fell') sound.fell(); else sound.late();
  const record = game.score > best;
  if (record) { best = game.score; try { localStorage.setItem('best', best); } catch {} }
  const r = $('result');
  r.hidden = false;
  r.innerHTML = `<span class="why">${why === 'fell' ? 'You crossed the horizon.' : 'Home ran out of time.'}</span><b>0</b>
    <span class="${record ? 'record' : ''}">${record ? 'New best' : `Best ${best.toLocaleString()}`}</span><span>You flew for ${game.time.toFixed(0)} s. At home, ${game.home.toFixed(0)} s went by.</span>`;
  $('said').textContent = `${why === 'fell' ? 'You crossed the horizon.' : 'Home ran out of time.'} Score ${game.score}. ${record ? 'New best.' : `Best ${best}.`}`;
  tally = { node: r.querySelector('b'), to: game.score, at: 0 };
  $('prompt').style.visibility = '';
  $('hud').classList.remove('on');
  if (why === 'late') $('title').classList.add('on'); // after a fall the words wait until the light is gone
  showPrompt();
}
const showPrompt = () => { $('prompt').textContent = `${touch ? 'Tap' : 'Click'} to throw my name in${game.over ? ' again' : ''}`; };
showPrompt();

let quiet = 0; // no hints before this time
let shownLast = 0;
let tally = null; // the final score counting up
let shownScore = 0;
let shown = {};
const set = (id, text) => { if (shown[id] !== text) { shown[id] = text; $(id).textContent = text; } };
/** Replay a CSS animation on an element. */
function kick(id, name_) {
  const e = $(id);
  e.classList.remove(name_);
  void e.offsetWidth;
  e.classList.add(name_);
}
function hud(dt) {
  // the score runs up to its new value instead of jumping
  shownScore = game.score < shownScore ? 0 : Math.min(game.score, shownScore + Math.max(1, (game.score - shownScore) * (1 - Math.exp(-dt * 14))));
  set('score', Math.round(shownScore).toLocaleString());
  const streak = game.streak > 1 ? `×${game.streak} streak` : '';
  if (streak && shown.streak !== streak) kick('streak', 'bump');
  set('streak', streak);
  set('rate', `×${game.dilation.toFixed(2)}`);
  set('ratenote', 'time speed at home');
  $('fill').style.transform = `scaleX(${clamp(game.left / 40, 0, 1)})`;
  $('home').classList.toggle('low', game.left < 8);
  const last = game.left < 8 ? Math.ceil(game.left) : 0;
  if (last && last < 6 && last < shownLast) { kick('home', 'beat'); sound.note(last < 4 ? 988 : 740, 0.1, 0.14, 'triangle'); } // only on the way down
  shownLast = last;
  set('homenote', last ? `${last} s left at home` : 'Time left at home');
  $('rate').style.transform = `scale(${(1 + 0.55 * live.depth).toFixed(3)})`;
  $('rate').style.color = `rgb(255, ${Math.round(236 - 90 * live.depth)}, ${Math.round(228 - 150 * live.depth)})`;
  let hint = '';
  if (runs <= 2 && clock > quiet) {
    if (game.time < 3.2) hint = byKeys ? 'Hold space to dive, let go to climb' : touch ? 'Hold to dive, let go to climb' : 'Hold the mouse to dive, let go to climb';
    else if (game.time < 6.5) hint = byKeys ? 'Steer into the lights with the ← and → keys' : parts.tilt.ready ? 'Tilt to steer into the lights' : touch ? 'Slide your finger to steer into the lights' : 'Move the mouse to steer into the lights';
    else if (game.time < 11) hint = 'Lights buy time at home. Deeper ones pay more, but time runs faster';
  }
  set('hint', hint);
}

// ---- keeping it smooth: drop the picture's resolution when frames come late ----------------------
const pace = new Pace(options.has('level') ? Number(options.get('level')) : null);
renderer.quality = pace.quality;

// ---- every frame -----------------------------------------------------------------------------------
let lastPose = titlePose();
let before = 0;
const parts = { craft: new Craft(renderer), pickups: new Pickups(renderer, sound), danger: new Danger(renderer, sound), tilt: new Tilt() };
const fall = new Fall();
const live = { mode, since, clock, dt: 0, game, craft: null, dilation: 1, depth: 0, danger: 0, falling: false, pulse: 0, dive: false, steer: 0, lean: 0, climb: 0, cam: null, craftPose: null, touch, still: matchMedia('(prefers-reduced-motion: reduce)').matches };
let outside = 0; // the disk's own clock: it really does whirl faster when you look out from deep down
let frozen = false; // tests step time themselves
let pilot = null; // tests can fly the craft

function update(dt) {
  clock += dt;
  const pass = mode === 'throw' ? dt * hurry : dt;
  since += pass;
  away += dt;
  if (fall.update(dt, asked || mode !== 'title')) { away = 0.7; $('title').classList.add('on'); }
  flare *= Math.exp(-dt * 3);
  sway = [mix(sway[0], aim[0], 1 - Math.exp(-dt * 2)), mix(sway[1], aim[1], 1 - Math.exp(-dt * 2))];
  let want = steer;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) want = -1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) want = 1;
  let diving = dive;
  if (pilot && mode === 'play') [diving, want] = pilot(game);

  parts.tilt.update(dt, live);
  if (!keys.size && parts.tilt.steer !== null) want = clamp(parts.tilt.steer + (grab?.slid ? steer : 0), -1, 1); // a thumb that only drifts must not switch tilting off
  if (parts.tilt.look) aim = parts.tilt.look;

  name.step(pass);
  wave += dt;
  sound.slide(mode === 'throw' && name.flow === 'in' ? name.front : null);
  renderer.ripple = [2.6 + wave * 8, 5 * Math.exp(-wave * 2.6)];
  if (mode === 'title' && asked) {
    if (name.flow === 'ring') begin();
    else { name.speed = 3; name.wait = 0; }
  }
  if (mode === 'throw') {
    for (; swallowed < name.inside; swallowed++) { flare = Math.min(1.6, flare + 0.5); sound.swallow(swallowed); if (swallowed === 5) wave = 0; }
    // don't start behind a permission dialog, but don't wait for ever either
    if (since >= (TOTAL + 0.35) / name.speed && (!parts.tilt.asking || since > 15)) { mode = 'play'; since = 0; runs++; $('hud').classList.add('on'); }
  }
  if (mode === 'play') {
    lean = mix(lean, want * 0.42, 1 - Math.exp(-dt * 5));
    for (let left = dt; left > 0 && !game.over; left -= 1 / 120) game.step(Math.min(left, 1 / 120), diving, want);
    for (const e of game.events.splice(0)) {
      parts.pickups.event(e, live);
      parts.danger.event(e, live);
      if (e.type === 'perfect') flare = 0.5;
      if (e.type === 'perfect' || e.type === 'skim') quiet = clock + 1.4; // one text at a time
      if (e.type === 'pick') $('fill').animate([{ background: '#8fe3ff' }, {}], 260);
      if (e.type === 'over') finishRun(e.why);
    }
    if (mode === 'play') hud(dt);
  } else lean = mix(lean, 0, 1 - Math.exp(-dt * 5));

  if (tally && !fall.looking) {
    tally.at += dt;
    const t = clamp((tally.at - 0.5) / 0.9, 0, 1);
    tally.node.textContent = Math.round(tally.to * (1 - (1 - t) ** 3)).toLocaleString();
    if (t >= 1) tally = null;
  }

  const rate = fall.looking ? fall.rate : mode === 'play' ? game.dilation : 1; // how fast time runs far away
  const depth = mode === 'play' || fall.looking ? clamp((rate - 1.05) / 2.5, 0, 1) : 0;
  outside += dt * Math.min(rate, 14);
  Object.assign(live, { mode, since, clock, dt, craft: game.craft, dilation: rate, depth, falling: fall.looking, dive: diving, steer: want, lean });
  parts.pickups.update(dt, live);
  parts.danger.update(dt, live);
  sound.set(mode === 'play' || fall.looking, rate, depth, fall.looking ? fall.light : 1);

  let pose;
  if (fall.looking) pose = fall.pose();
  else if (mode === 'title') pose = homePose();
  else {
    const c = game.craft;
    nod = mix(nod, Math.atan(clamp(c.vr / (angularSpeed(c.r) * c.r), ...NOSE)), 1 - Math.exp(-dt * 5));
    nose = mix(nose, clamp(c.vr / 3.2, ...DRAWN), 1 - Math.exp(-dt * 9));
    const k = Math.exp(-dt / 0.18);
    swing = mode === 'play' ? swing * k + want * 1.7 * 0.18 * (1 - k) : 0; // 1.7: how fast fly() turns
    pose = chase(c);
    if (mode === 'throw') {
      const left = throwLeft() / hurry;
      if (left < COME) come += ((1 - come) * dt) / (left + dt);
      pose = between(homePose(), pose, smooth(come));
    }
  }
  pose = parts.danger.pose(pose, live);
  lastPose = pose;
  return pose;
}

function craftFor(cam) {
  if (fall.looking) return fall.craftPose(lastPose.look);
  if (mode === 'title') {
    // home ran out of time: it burns ahead into the distance
    if (!leaving || since > 1.1) return null;
    return { ...leaving, pos: [leaving.pos[0], leaving.pos[1] + 0.25 * since * since, leaving.pos[2] + 5 * since * since], burn: 1.3 };
  }
  // it comes in from under the camera while the last of the name goes down
  const near = mode === 'throw' ? 1 - ((1 - come) * COME) / 0.9 : 1;
  if (near <= 0) return null;
  const far = (1 - Math.min(1, near)) ** 2;
  const c = game.craft, p = chase(c);
  const inCam = (v) => [dot(v, cam.right), dot(v, cam.up), dot(v, cam.fwd)];
  const pos = inCam(add(scale(cam.h, p.back), cam.n, -p.drop));
  pos[0] -= 0.3 * far; pos[1] -= 1.4 * far; pos[2] *= 1 - 0.65 * far;
  // point the nose along the path it is really flying
  const climb = (live.climb = softMax(nose, Math.tan(0.3 - Math.atan2(p.drop, p.back)), 0.08)); // deep down, where the view is flat, it never turns edge on
  const h = turn(cam.h, cross(cam.h, cam.n), swing);
  const z = norm(add(h, cam.n, climb));
  const flat = cross(z, norm(add(cam.n, h, -climb)));
  const y0 = cross(flat, z);
  const x = turn(flat, scale(y0, -1), lean * 1.6), y = turn(y0, flat, lean * 1.6);
  return { pos, x: inCam(x), y: inCam(y), z: inCam(z), size: 0.085 + 0.02 * (c.r - 1), sun: inCam(scale(cam.n, -1)), burn: c.vr < -0.05 ? 0.5 : 1.3, sky: 0.2 * c.r ** -1 + 0.6 * clamp((game.dilation - 1.1) / 1.5, 0, 1) };
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = (now - before) / 1000;
  before = now;
  if (!(dt > 0) || frozen) return;
  pace.frame(dt);
  renderer.quality = pace.quality;
  show(update(Math.min(dt, 0.05)));
}
function show(pose) {
  const cam = (live.cam = camera(pose));
  name.shape(titleAz, clock);
  if (fall.looking) name.start = name.end = 0; // it may already be on its way out, for the title
  placeOrbs();
  const craft = (live.craftPose = craftFor(cam));
  renderer.draw({
    cam, time: outside, orbs, name, flare, fade: fall.light * fall.blaze,
    before: craft ? [(f) => parts.craft.prepare(f, craft, live)] : [],
    layers: [(f) => parts.danger.draw(f, live), (f) => craft && parts.craft.draw(f, craft, live), (f) => parts.pickups.draw(f, live)],
    finish: { shader: parts.danger.finish, uniforms: (gl, at) => parts.danger.uniforms(gl, at, live) },
  });
}
requestAnimationFrame((t) => { before = t; requestAnimationFrame(frame); });

if (options.has('test')) window.app = { parts, fall, live, sound, use: (name, part) => { parts[name] = part; }, game, renderer, pace, begin, update, show, setPilot: (p) => { pilot = p; }, run: (s) => { frozen = true; let p = lastPose; for (let i = 0; i < s * 60; i++) p = update(1 / 60); show(p); }, name, get mode() { return mode; }, get steer() { return steer; }, dilation, len, R_MAX };

// ---- steering by tilting the phone
$('title').append(tiltButton(parts.tilt));
// iPhones forget the yes between visits, and only a finished tap may ask again (pointerdown does not count).
for (const type of ['touchend', 'click']) addEventListener(type, () => { if (parts.tilt.askAgain) parts.tilt.enable(); });
window.started = true; // the page checks this and says so when nothing could start
