// Drives the page with real mouse, key and touch events. usage: node input.mjs desktop|phone [root]
import { open, sleep } from './chrome.mjs';
const kind = process.argv[2], phone = kind === 'phone', W = phone ? 390 : 1440, H = phone ? 844 : 810;
let bad = 0; const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(kind, ok ? 'ok  ' : 'FAIL', name, extra); };
const b = await open({ root: process.argv[3] || 'site', width: W, height: H, dpr: phone ? 3 : 1, touch: phone });
const { run, call } = b;
const until = async (js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await run(js)) return true; await sleep(60); } return false; };
const mouse = (type, x, y) => call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
const finger = (type, x, y) => call('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
const down = (x, y) => (phone ? finger('touchStart', x, y) : mouse('mousePressed', x, y));
const move = (x, y) => (phone ? finger('touchMove', x, y) : mouse('mouseMoved', x, y));
const up = (x, y) => (phone ? finger('touchEnd') : mouse('mouseReleased', x, y));
const space = (type) => call('Input.dispatchKeyEvent', { type, code: 'Space', key: ' ' });
const r = () => run('app.game.craft.r');
try {
  await down(W / 2, H / 2); await sleep(50); await up(W / 2, H / 2);
  check('a press while the name is still coming out is remembered', await until('app.mode==="throw"', 4000));
  check('play starts by itself', await until('app.mode==="play"', 7000));
  const r0 = await r(); await down(W / 2, H / 2); await sleep(700); const r1 = await r(); check('holding dives', r1 < r0 - 0.8, `${r0.toFixed(2)} -> ${r1.toFixed(2)}`);
  await move(W * 0.95, H / 2); await sleep(300); check('steering reaches the craft', Math.abs(await run('app.steer')) > 0.8, String(await run('app.steer')));
  await up(W * 0.95, H / 2); await sleep(700); check('letting go climbs', (await run('app.game.craft.vr')) > 0);
  if (phone) await down(W / 2, H / 2); else await space('keyDown');
  await sleep(500); check(phone ? 'holding again dives' : 'space dives', (await run('app.game.craft.vr')) < 0);
  check('falling in ends the run', await until('app.mode==="title"', 7000), await run('app.game.over')); if (phone) await up(); else await space('keyUp');
  await until('!app.fall.looking', 5000); await sleep(1400); await b.shot(`shot-${kind}-over.jpg`); check('the result is shown', (await run(`document.getElementById('result').innerText`)).includes('horizon'));
  await down(W / 2, H * 0.4); await sleep(60); await up(W / 2, H * 0.4); check('playing again works', await until('app.mode==="play"', 8000), `score ${await run('app.game.score')}`);
  check('nothing spills sideways', (await run('document.documentElement.scrollWidth - innerWidth')) <= 0); check('no errors', !b.errors.length, b.errors.join());
} catch (e) { bad++; console.log(kind, 'failed', e.message); } finally { await b.close(); process.exit(bad ? 1 : 0); }
