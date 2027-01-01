// Runs every test, a few at a time. Each one must finish within a minute.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { here } from './serve.mjs';
const jobs = [['game.test.mjs'], ['physics.test.mjs'], ['pace.test.mjs'], ['name.test.mjs'], ['tilt.test.mjs'], ['input.mjs', 'desktop'], ['input.mjs', 'phone'], ['view.test.mjs', 'site', 'wide'], ['view.test.mjs', 'site', 'phone'],
  ...['points', 'fall', 'fingers', 'graphics', 'sound', 'keys', 'broken', '844x390', '568x320', '390x844', '320x568'].map((p) => ['fixes.test.mjs', p])];
let failed = 0;
const one = (job) => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(here, job[0]), ...job.slice(1)]); let out = '';
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
  p.on('close', (code) => { if (code) failed++; console.log(code ? 'FAIL' : 'ok  ', job.join(' ')); if (code) console.log(out); done(); });
});
await Promise.all(Array.from({ length: 5 }, async () => { while (jobs.length) await one(jobs.shift()); }));
console.log(failed ? `${failed} failed` : 'All passed.');
process.exit(failed ? 1 : 0);
