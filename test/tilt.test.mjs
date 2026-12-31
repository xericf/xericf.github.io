// Checks the maths of steering by tilting, with phones posed as real rotations. Run: node tilt.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

const D = Math.PI / 180;
const times = (A, B) => [0, 1, 2].map((i) => [0, 1, 2].map((j) => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
const all = (...m) => m.reduce(times);
const about = {
  x: (d) => { const c = Math.cos(d * D), s = Math.sin(d * D); return [[1, 0, 0], [0, c, -s], [0, s, c]]; },
  y: (d) => { const c = Math.cos(d * D), s = Math.sin(d * D); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; },
  z: (d) => { const c = Math.cos(d * D), s = Math.sin(d * D); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; },
};

// The world: x to the player's right, y ahead of them, z up. The matrix holds the screen's axes, and a pitch of
// 0 is flat on a table, 90 upright, 180 overhead while lying on your back. Three ways to roll right:
const WAYS = {
  wheel: (pose, d) => times(pose, about.z(-d)), // turned like a steering wheel
  tip: (pose, d) => times(pose, about.y(pose[2][2] < 0 ? -d : d)), // right edge lowered: towards the face when it is overhead
  bank: (pose, d) => times(about.y(d), pose), // like an aeroplane flying ahead
};
const hold = (pitch, compass = 0) => times(about.z(compass), about.x(pitch));
const roll = (way, pitch, d, compass = 0) => (way === 'bank' ? all(about.z(compass), about.y(d), about.x(pitch)) : WAYS[way](hold(pitch, compass), d));

/** What the phone reports: the same steps Safari takes, then rounded to a tenth of a degree like every browser. */
function report(screenPose, angle) {
  const R = times(screenPose, about.z(angle)).flat(); // the picture is turned by this much inside the phone
  let beta, gamma;
  if (R[8] > 0) { beta = Math.asin(R[7]); gamma = Math.atan2(-R[6], R[8]); }
  else { beta = -Math.asin(R[7]); beta += beta >= 0 ? -Math.PI : Math.PI; gamma = Math.atan2(R[6], -R[8]); }
  return [Math.round((beta / D) * 10) / 10, Math.round((gamma / D) * 10) / 10];
}

// ---- just enough browser for the class ------------------------------------------------------------------
let time = 0, listeners = {}, store = {}, angle = 0, coarse = true;
const listen = { addEventListener: (type, l) => { (listeners[type] ??= new Set()).add(l); }, removeEventListener: (type, l) => listeners[type]?.delete(l) };
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('window', globalThis);
define('isSecureContext', true);
define('matchMedia', () => ({ matches: coarse }));
define('DeviceOrientationEvent', class {});
define('screen', { orientation: { get angle() { return angle; } } });
define('document', { hidden: false, ...listen });
define('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } });
define('performance', { now: () => time * 1000 });
define('addEventListener', listen.addEventListener);
define('removeEventListener', listen.removeEventListener);
const { Tilt, gravity, rollAxis, rolled, shape } = await import('../site/tilt.js');

const send = (type, e = {}) => listeners[type]?.forEach((l) => l.handleEvent({ type, ...e }));
const tick = () => new Promise((r) => setTimeout(r, 0));
function phone(ask) {
  time = 0; listeners = {}; angle = 0; document.hidden = false;
  if (ask) DeviceOrientationEvent.requestPermission = ask; else delete DeviceOrientationEvent.requestPermission;
  return new Tilt();
}
/** Let time pass while the phone is held in a pose, or moved through poses. */
function pass(tilt, seconds, pose, mode = 'play', still = false) {
  for (let t = 0; t < seconds - 1e-9; t += 1 / 60) {
    time += 1 / 60;
    if (pose) { const [beta, gamma] = report(typeof pose === 'function' ? pose(t) : pose, angle); send('deviceorientation', { beta, gamma }); }
    tilt.update(1 / 60, { mode, still });
  }
}

// ---- the maths ----------------------------------------------------------------------------------------------
const GRIPS = [0, 5, 15, 30, 45, 60, 75, 85, 89.9, 90, 90.1, 95, 110, 135, 160, 175, 180];
const FELT = { wheel: (p) => Math.sin(p * D) > 0.45, tip: (p) => Math.abs(Math.cos(p * D)) > 0.45, bank: () => true }; // the rest hardly moves gravity

test('rolling right steers right, evenly, in every grip, landscape or not', () => {
  const need = {};
  for (const angle of [0, 90, 180, 270]) for (const pitch of GRIPS) for (const way in WAYS) {
    if (!FELT[way](pitch)) continue;
    const at = (d) => gravity(...report(roll(way, pitch, d, 37), angle), angle);
    const rest = at(0);
    let last = rolled(at(-60), rest), full = 0;
    for (let d = -59.5; d <= 60; d += 0.5) {
      const now = rolled(at(d), rest);
      const name = `${way} ${d} at pitch ${pitch}, screen ${angle}`;
      assert.ok(now > last - 0.13, `${name} went back: ${last} to ${now}`); // a tenth of a degree of rounding is allowed
      assert.ok(now - last < 1.3, `${name} jumped: ${last} to ${now}`);
      if (Math.abs(d) >= 5) assert.equal(Math.sign(shape(now)), Math.sign(d), name);
      if (!full && shape(now) >= 1) full = d;
      last = now;
    }
    (need[`${way} ${pitch}`] ??= new Set()).add(full);
  }
  const table = Object.entries(need).map(([k, v]) => `${k}: ${[...v].join('/')}`);
  console.log('degrees for full steer:', table.join(', '));
  for (const [k, v] of Object.entries(need)) {
    const [way, pitch] = k.split(' ');
    // nobody turns a flat phone like a wheel or tips an upright one, so those may need more
    const natural = way === 'bank' || Math.abs(way === 'wheel' ? Math.sin(pitch * D) : Math.cos(pitch * D)) > 0.7;
    for (const d of v) assert.ok(d >= 16.5 && d <= (natural ? 24.5 : 40), `${k} needs ${d}`);
  }
});

test('nodding the phone through upright does not steer, although beta and gamma jump there', () => {
  for (const angle of [0, 90, 270]) for (const lean of [0, 0.2, 3]) {
    let flips = 0, lastGamma = null;
    const rest = gravity(...report(roll('bank', 70, lean), angle), angle);
    for (let pitch = 70; pitch <= 110; pitch += 0.25) {
      const [beta, gamma] = report(roll('bank', pitch, lean), angle);
      if (lastGamma !== null && Math.abs(gamma - lastGamma) > 60) flips++;
      lastGamma = gamma;
      const now = rolled(gravity(beta, gamma, angle), rest);
      assert.ok(Math.abs(now) < 1, `pitch ${pitch}, lean ${lean}, screen ${angle}: ${now}`);
    }
    if (angle === 0 && lean) assert.ok(flips > 0, 'this sweep should cross a jump in gamma');
  }
});

test('lying on either side with the screen locked upright, turning the wheel right still steers right', () => {
  for (const side of [-90, -75, 75, 90]) for (const pitch of [60, 75, 90, 105]) {
    const lying = times(roll('bank', 90, side), about.x(pitch - 90)); // head on the pillow, phone turned with it
    const at = (d) => gravity(...report(times(lying, about.z(-d)), 0), 0);
    let last = rolled(at(-40), at(0));
    for (let d = -39; d <= 40; d++) {
      const now = rolled(at(d), at(0));
      assert.ok(now > last && now - last < 2, `side ${side} pitch ${pitch} at ${d}: ${last} to ${now}`);
      if (Math.abs(d) >= 5) assert.equal(Math.sign(shape(now)), Math.sign(d));
      last = now;
    }
  }
});

test('the roll axis turns smoothly as the resting pose changes', () => {
  let last = null;
  for (let d = -100; d <= 100; d += 0.5) {
    const axis = rollAxis([Math.sin(d * D) * 0.95, -Math.cos(d * D) * 0.95, -Math.sqrt(1 - 0.95 ** 2)]);
    if (last) assert.ok(Math.hypot(axis[0] - last[0], axis[1] - last[1], axis[2] - last[2]) < 0.06, `at ${d}`);
    last = axis;
  }
});

test('the curve: nothing up to 1.5 degrees, gentle, full at 20', () => {
  assert.equal(Math.abs(shape(1.5)), 0);
  assert.ok(shape(3) > 0 && shape(3) < 0.08);
  assert.ok(shape(10) > 0.3 && shape(10) < 0.45);
  assert.equal(shape(20), 1);
  assert.equal(shape(-90), -1);
});

// ---- the class, over time ----------------------------------------------------------------------------------
test('Android: on by default, quick, and forgiving of the grip at the start', () => {
  store = {};
  const t = phone();
  assert.equal(t.state, 'waiting');
  assert.equal(t.steer, null);
  pass(t, 0.1, hold(50), 'title');
  assert.equal(t.state, 'on');
  t.calibrate();
  pass(t, 2.7, (s) => roll('bank', 50, Math.min(12, s * 8)), 'throw'); // shifts grip while the name falls
  pass(t, 0.3, roll('bank', 50, 12));
  assert.ok(Math.abs(t.steer) < 0.02, `straight ahead after the throw: ${t.steer}`);
  pass(t, 0.2, roll('bank', 50, 32));
  assert.ok(t.steer > 0.8, `full right within 0.2 s: ${t.steer}`);
  pass(t, 0.3, roll('bank', 50, -8));
  assert.ok(t.steer < -0.9, `full left: ${t.steer}`);
});

test('a hard turn can be held, a slightly changed grip is forgiven', () => {
  store = {};
  const t = phone();
  pass(t, 0.2, hold(60));
  t.calibrate();
  pass(t, 0.5, roll('wheel', 60, 15));
  const held = t.steer;
  pass(t, 8, roll('wheel', 60, 15));
  assert.ok(Math.abs(t.steer - held) < 0.01, `still turning after 8 s: ${held} to ${t.steer}`);
  pass(t, 1, hold(60));
  assert.ok(Math.abs(t.steer) < 0.01);
  pass(t, 0.5, roll('wheel', 60, 4));
  assert.ok(t.steer > 0.05);
  pass(t, 14, roll('wheel', 60, 4));
  assert.equal(Math.abs(t.steer), 0);
});

test('lets go after half a second of silence, and picks up again in the same grip', () => {
  store = {};
  const t = phone();
  pass(t, 0.5, hold(60));
  pass(t, 0.5, roll('bank', 60, 15));
  assert.ok(t.steer > 0.5);
  pass(t, 0.4, null);
  assert.ok(t.steer > 0.5);
  pass(t, 0.2, null);
  assert.equal(t.steer, null);
  assert.equal(t.look, null);
  assert.equal(t.on, false);
  pass(t, 0.1, roll('bank', 60, 15));
  assert.ok(t.steer > 0.5, `after the gap: ${t.steer}`);
  document.hidden = true; send('visibilitychange');
  assert.equal(t.steer, null, 'nothing while the page is hidden');
  document.hidden = false; send('visibilitychange');
  pass(t, 0.1, roll('bank', 20, -30));
  assert.ok(Math.abs(t.steer) < 0.02, 'a new grip after coming back');
});

test('one very long frame is not silence', () => {
  store = {};
  const t = phone();
  pass(t, 0.5, hold(60));
  time += 2;
  t.update(0.05, { mode: 'play' });
  assert.notEqual(t.steer, null);
});

test('turning the phone to landscape during a run starts level again', () => {
  store = {};
  for (const to of [90, 270]) {
    const t = phone();
    pass(t, 0.5, hold(60));
    angle = to;
    pass(t, 1.5, hold(60));
    assert.ok(Math.abs(t.steer) < 0.02);
    pass(t, 0.4, roll('wheel', 60, 20));
    assert.ok(t.steer > 0.6, `screen ${to}: ${t.steer}`);
  }
});

test('looking around on the title: right is right, flatter is higher, and it comes back to the middle', () => {
  store = {};
  const t = phone();
  pass(t, 0.2, hold(60), 'title');
  pass(t, 0.4, roll('bank', 60, 15), 'title');
  assert.ok(t.look[0] > 0.4 && Math.abs(t.look[1]) < 0.1, `right: ${t.look}`);
  pass(t, 0.4, hold(40), 'title');
  assert.ok(t.look[1] > 0.4, `flatter: ${t.look}`);
  pass(t, 15, hold(40), 'title');
  assert.ok(Math.hypot(...t.look) < 0.02);
  pass(t, 0.2, hold(60), 'title', true);
  const calm = phone();
  pass(calm, 0.4, hold(60), 'title', true);
  assert.equal(calm.look, null, 'not with reduced motion');
  assert.notEqual(calm.steer, null);
});

test('no sensor: an empty event, or nothing at all', () => {
  store = {};
  let t = phone();
  send('deviceorientation', { beta: null, gamma: null });
  assert.equal(t.state, 'none');
  pass(t, 0.1, hold(60));
  assert.equal(t.state, 'on', 'a real event later still counts');
  t = phone();
  pass(t, 2, null);
  assert.equal(t.state, 'none');
  assert.equal(t.offered, false);
  coarse = false;
  t = phone();
  assert.deepEqual([t.supported, t.state, t.offered, Object.keys(listeners).length], [false, 'none', false, 0], 'a desktop is left alone');
  coarse = true;
});

test('switching off is remembered', async () => {
  store = {};
  let t = phone();
  pass(t, 0.1, hold(60));
  t.disable();
  assert.deepEqual([t.state, t.steer, t.offered, listeners.deviceorientation.size], ['off', null, true, 0]);
  t = phone();
  assert.deepEqual([t.state, t.offered], ['off', true]);
  assert.equal(await t.enable(), true);
  pass(t, 0.1, hold(60));
  assert.equal(t.state, 'on');
  assert.equal(store.tilt, 'on');
});

test('iPhone: never asks uninvited, asks in a tap, and remembers', async () => {
  store = {};
  let inTap = false, memory = null, choice = 'granted', dialogs = 0;
  const safari = async () => {
    if (memory) return memory;
    if (!inTap) throw new Error('NotAllowedError');
    dialogs++;
    return (memory = choice);
  };
  const tap = (f) => { inTap = true; const r = f(); inTap = false; return r; };
  let t = phone(safari);
  await tick();
  assert.deepEqual([t.state, t.needsAsk, t.askAgain, t.offered, dialogs], ['off', true, false, true, 0], 'first visit');
  assert.equal(await t.enable(), false, 'a tap that does not count');
  assert.equal(t.state, 'off');
  const [a, b] = tap(() => [t.enable(), t.enable()]);
  assert.equal(a, b, 'one question at a time');
  assert.ok(t.asking);
  assert.equal(await a, true);
  assert.deepEqual([t.state, t.asking, dialogs], ['waiting', null, 1]);
  pass(t, 0.1, hold(60));
  assert.equal(t.state, 'on');

  t = phone(safari); // a reload in the same visit
  await tick();
  assert.equal(t.state, 'waiting', 'already allowed, so no tap is needed');
  assert.equal(dialogs, 1);

  memory = null; // Safari was restarted
  t = phone(safari);
  await tick();
  assert.deepEqual([t.state, t.askAgain], ['off', true]);
  choice = 'denied';
  assert.equal(await tap(() => t.enable()), false);
  assert.deepEqual([t.state, t.askAgain, t.steer, store.tilt], ['denied', false, null, 'off']);
});

test('Chrome that allows motion is not mistaken for an iPhone', async () => {
  store = {};
  define('navigator', { permissions: { query: async () => ({ state: 'granted' }) } });
  let asked = 0;
  let t = phone(async () => { asked++; return 'granted'; });
  await tick();
  assert.deepEqual([t.state, t.needsAsk, asked], ['waiting', false, 0]);
  define('navigator', { permissions: { query: async () => ({ state: 'denied' }) } });
  t = phone(async () => 'denied');
  await tick();
  assert.deepEqual([t.state, t.offered], ['off', true], 'no complaint until they ask for it');
  await t.enable();
  assert.equal(t.state, 'denied');
});
