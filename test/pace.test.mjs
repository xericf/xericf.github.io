// Runs the frame pacing against simulated machines: a processor cost, a graphics cost that shrinks with the picture, and a screen or browser limit.
const root = process.argv[2] || 'site';
const { Pace: P } = await import(`../${root}/pace.js`);
function machine({ cpu = 3, gpu = 5, hz = 60, noise = 0.05 }, seconds, pace = new P()) {
  const shown = [pace.quality, pace.quality, pace.quality]; // a new size reaches the frame times two frames later
  let t = 0, seed = 1, frames = 0, soft = 0; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  while (t < seconds) {
    const q = shown.shift(); shown.push(pace.quality);
    const ms = Math.max(cpu, gpu * q * q) * (1 + rnd() * 2 * noise);
    const dt = Math.ceil((ms * hz) / 1000 - 1e-6) / hz;
    t += dt; pace.frame(dt);
    if (t > seconds - 10) { frames++; soft += q; }
  }
  return { fps: frames / 10, q: soft / frames, pace };
}
const cases = [
  ['fast 60', { gpu: 5 }, 40, (r) => r.fps > 58 && r.q > 0.99], ['fast 144', { gpu: 4, hz: 144 }, 40, (r) => r.fps > 130 && r.q > 0.99],
  ['capped 30', { gpu: 8, hz: 30 }, 60, (r) => r.fps > 29 && r.q > 0.95], ['capped 48', { gpu: 8, hz: 48 }, 60, (r) => r.fps > 46 && r.q > 0.95], ['capped 50', { gpu: 8, hz: 50 }, 60, (r) => r.fps > 48 && r.q > 0.95],
  ['laptop 25 ms', { gpu: 25 }, 40, (r) => r.fps > 55], ['laptop 45 ms', { gpu: 45 }, 40, (r) => r.fps > 55], ['weak 110 ms', { gpu: 110 }, 40, (r) => r.fps > 50], ['very weak 300 ms', { gpu: 300 }, 40, (r) => r.fps > 28],
  ['slow processor', { cpu: 28, gpu: 8 }, 60, (r) => r.q > 0.9], ['uneven', { gpu: 20, noise: 0.4 }, 40, (r) => r.fps > 50],
];
let bad = 0;
for (const [name, m, s, ok] of cases) { const r = machine(m, s); const good = ok(r); bad += !good; console.log(good ? 'ok  ' : 'FAIL', name.padEnd(18), r.fps.toFixed(0).padStart(4), 'fps  picture', (r.q * 100).toFixed(0) + '%'); }
// what was true a minute ago must not stick
{ const a = machine({ cpu: 50, gpu: 45 }, 8), r = machine({ gpu: 45 }, 60, a.pace); const good = r.fps > 50; bad += !good; console.log(good ? 'ok  ' : 'FAIL', 'busy start, then a 45 ms chip', r.fps.toFixed(0), 'fps', (r.q * 100).toFixed(0) + '%'); }
{ const a = machine({ gpu: 8, hz: 30 }, 40), r = machine({ gpu: 8 }, 40, a.pace); const good = r.fps > 58 && r.q > 0.99; bad += !good; console.log(good ? 'ok  ' : 'FAIL', 'battery saver switched off', r.fps.toFixed(0), 'fps', (r.q * 100).toFixed(0) + '%'); }
console.log(bad ? `${bad} FAILED` : 'all passed');
process.exit(bad ? 1 : 0);
