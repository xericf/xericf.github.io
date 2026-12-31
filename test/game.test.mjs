const root = process.argv[2] || 'site';
// Bots of different skill play the rules without any drawing.
const START = 5;
let bad = 0; const check = (name, ok) => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name); };
const { Game, fly } = await import(`../${root}/game.js`);
const { dot, cross } = await import(`../${root}/vec.js`);
let seed = 1; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// bot: aims at the next orb with a reaction delay and sloppy steering
function bot(delay, noise, caution) {
  const g = new Game(rng); g.start([1, 0, 0], [0, 0, 1], START); const q = [];
  while (!g.over && g.time < 400) {
    const c = g.craft; let target = null;
    for (const t of g.trails) { for (const o of t.orbs) if (!o.taken && dot(o.n, c.h) > 0.02 && dot(o.n, c.n) > -0.2) { target = o; break; } if (target) break; }
    let dive = false, steer = 0;
    if (target) { const p = { ...c }; for (let i = 0; i < 9; i++) fly(p, 1/60, false, 0); dive = p.r > target.r && c.r > caution; steer = Math.max(-1, Math.min(1, dot(target.n, cross(c.h, c.n)) * 6 / Math.max(.15, dot(target.n, c.h)))) + (rng() - .5) * noise; }
    q.push([dive, steer]); const [d, s] = q.length > delay ? q.shift() : [false, 0];
    g.step(1/60, d, s); g.events.length = 0;
  }
  return g;
}
const lasts = {};
for (const [name, ...a] of [['sharp', 2, .3, 1.05], ['decent', 9, .8, 1.12], ['sloppy', 15, 1.5, 1.25], ['wild', 20, 2, 1]]) {
  const runs = Array.from({ length: 60 }, () => bot(...a)); const med = (f) => runs.map(f).sort((x, y) => x - y)[30];
  lasts[name] = med(g => g.time); check(`${name} never falls by following the lights`, runs.filter(g => g.over === 'fell').length === 0);
  console.log(name.padEnd(7), 'time', med(g => g.time).toFixed(0), 'score', med(g => g.score), 'trails', med(g => g.made), 'deepest', med(g => g.deepest).toFixed(3), 'home', med(g => g.home).toFixed(0), 'fell', runs.filter(g => g.over === 'fell').length + '/60');
}
{ const g = new Game(rng); g.start([1,0,0],[0,0,1],START); while (!g.over) g.step(1/60,false,0); console.log('never touch it:', g.over, g.time.toFixed(0)+'s', g.score); check('playing better lasts longer', lasts.sharp > lasts.decent && lasts.decent > lasts.sloppy && lasts.sloppy > lasts.wild && lasts.wild > g.time * 0.95); }
{ const g = new Game(rng); g.start([1,0,0],[0,0,1],START); while (!g.over) g.step(1/60,true,0); console.log('hold forever:', g.over, g.time.toFixed(1)+'s', g.score); check('holding for ever falls in', g.over === 'fell'); }
process.exit(bad ? 1 : 0);
