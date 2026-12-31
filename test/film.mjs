// Contact sheet of a moment: node film.mjs <root> <out.jpg> <setup js> <seconds between> <count> [phone]
import { open } from './chrome.mjs'; import { execFileSync } from 'node:child_process'; import { rmSync } from 'node:fs'; import path from 'node:path'; import { here } from './serve.mjs';
const [root, out, setup, gap, count, phone] = process.argv.slice(2);
const b = await open({ root, width: phone ? 390 : 960, height: phone ? 844 : 540, dpr: phone ? 2 : 1, touch: !!phone }); const files = [];
try {
  await b.run(`import('/pilot.test.js').then(m=>{window.pilot=m.pilot;app.setPilot(m.pilot);app.run(0);${setup}})`);
  for (let i = 0; i < +count; i++) { const f = `${out}.${i}.jpg`; await b.shot(f, 90); files.push(path.join(here, 'out', f)); await b.run(`app.run(${gap})`); }
  if (b.errors.length) console.log('errors', b.errors.slice(0, 3)); console.log(out, await b.run('app.mode'));
} catch (e) { console.log(out, 'failed', e.message.slice(0, 200), b.errors.slice(0, 2).join(' | ').slice(0, 900)); } finally { await b.close(); }
if (!files.length) process.exit(1);
execFileSync('python', ['-c', `import sys\nfrom PIL import Image\nf=sys.argv[2:]\nims=[Image.open(x) for x in f]\ncols=${phone ? 6 : 3}\nw,h=(${phone ? '320,692' : '640,360'})\ns=Image.new('RGB',(cols*w,((len(ims)+cols-1)//cols)*h))\nfor i,im in enumerate(ims): s.paste(im.resize((w,h)),((i%cols)*w,(i//cols)*h))\ns.save(sys.argv[1],quality=88)`, path.join(here, 'out', out), ...files]);
files.forEach((f) => rmSync(f));
