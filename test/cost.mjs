// Quick milliseconds per frame at 1080p ; to pick a graphics chip set CHROME_FLAGS=--use-adapter-luid=…: node cost.mjs root [root...]. One after another on purpose.
import { open } from './chrome.mjs';
for (const root of process.argv.slice(2)) {
  const b = await open({ root, width: 1920, height: 1080, flags: (process.env.CHROME_FLAGS || '').split(' ').filter(Boolean) });
  const cost = (setup) => b.run(`(async()=>{${setup};const g=app.renderer.gl,b=new Uint8Array(4);app.renderer.quality=.72;const f=()=>{app.run(1/60);g.readPixels(0,0,1,1,g.RGBA,g.UNSIGNED_BYTE,b)};f();f();const a=[];for(let i=0;i<24;i++){const t=performance.now();f();a.push(performance.now()-t)}return a.sort((x,y)=>x-y)[8].toFixed(1)})()`);
  const old = await b.run('!app.name');
  try { console.log(root.padEnd(10), 'title', await cost(`app.run(${old ? 0.1 : 6})`), ' throw', await cost(`app.begin();app.run(${old ? 1 : 1.8})`), ' playing', await cost(`app.run(${old ? 3 : 4});for(let i=0;i<60&&app.game.craft.r>4;i++)app.run(1/30)`)); }
  catch (e) { console.log(root, e.message); } finally { await b.close(); }
}
process.exit();
