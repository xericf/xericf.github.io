// Makes site/share.jpg, the picture shown when someone posts the link.
import { copyFileSync } from 'node:fs'; import path from 'node:path';
import { open } from './chrome.mjs'; import { here } from './serve.mjs';
const b = await open({ width: 1200, height: 630 });
try { await b.run(`app.run(5.6);document.querySelectorAll('.layer,#mute').forEach((e)=>{e.style.display='none'})`); await b.shot('share.jpg', 86); copyFileSync(path.join(here, 'out', 'share.jpg'), path.join(here, '..', 'site', 'share.jpg')); } finally { await b.close(); process.exit(); }
