// Checks for things that once went wrong. usage: node fixes.test.mjs <part> [root]; parts: points, fall, fingers, graphics, sound, keys, broken, or a size like 844x390
import { open, sleep } from './chrome.mjs';
const [, , part, root = 'site'] = process.argv;
let bad = 0; const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(part.padEnd(9), ok ? 'ok  ' : 'FAIL', name, extra); };
const size = part.match(/^(\d+)x(\d+)$/), phone = !!size || part === 'fingers' || part === 'sound';
const b = await open({ root, width: size ? +size[1] : phone ? 390 : 1280, height: size ? +size[2] : phone ? 844 : 720, dpr: phone ? 2 : 1, touch: phone, flags: part === 'sound' ? ['--autoplay-policy=user-gesture-required'] : [] });
const { run, call } = b;
await call('Page.enable');
const until = async (js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await run(js).catch(() => false)) return true; await sleep(40); } return false; };
const finger = (type, ...p) => call('Input.dispatchTouchEvent', { type, touchPoints: p.map(([id, x, y]) => ({ id, x, y })) });
const key = (type, code, extra = {}) => call('Input.dispatchKeyEvent', { type, code, key: code === 'Space' ? ' ' : code, ...extra });
const mouse = (type, x, y) => call('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
const play = `app.run(5);app.begin();app.run(4.6);`;
const events = (list) => run(`(async()=>{const v=document.getElementById('view');v.setPointerCapture=()=>{};for(const [t,id,x,p] of ${JSON.stringify(list)})v.dispatchEvent(new PointerEvent(t,{pointerId:id,pointerType:'touch',isPrimary:!!p,clientX:x,clientY:400,bubbles:true}));app.run(.25);return [app.game.craft.vr<0,app.steer]})()`);
try {
  if (part === 'fingers') {
    await run(play);
    let s = await events([['pointerdown', 1, 200, 1], ['pointerdown', 2, 300], ['pointerup', 2, 300]]); check('a second finger that taps does not end the dive', s[0]);
    await run('app.game.craft.r=5;app.game.craft.vr=0');
    s = await events([['pointermove', 1, 200], ['pointermove', 1, 290]]); check('the finger still holding steers again', s[0] && s[1] > 0.8, String(s));
    await run('app.game.craft.r=5;app.game.craft.vr=0');
    s = await events([['pointerdown', 3, 100], ['pointerup', 1, 290]]); check('changing fingers keeps the dive', s[0]);
    s = await events([['pointerup', 3, 100]]); await run('app.run(.5)'); check('lifting the last one climbs', await run('app.game.craft.vr>0'));
  }
  if (part === 'points') {
    // the pilot collects the first lights before anything is drawn, then goes on
    const seen = await run(`import('/pilot.test.js').then(async(m)=>{app.setPilot(m.pilot);app.run(5);app.begin();app.run(5.6);const seen=new Set();for(let i=0;i<150;i++){app.run(1/60);for(const e of document.querySelectorAll('#pops *'))if(e.textContent)seen.add(e.textContent)}return [...seen]})`);
    check('the points add up and are always numbers', seen.length > 3 && seen.every((t) => !/NaN|undefined|Infinity/.test(t)), seen.join(' '));
  }
  if (part === 'fall') {
    // the picture itself: the sky is one round hole of the true size that shrinks to a point in the middle, and all else is black
    const shots = await run(`(async()=>{const {shadowAngle}=await import('/physics.js'),{heightFor}=await import('/fall.js');const out=[];
      for(const [fly,steer] of [[5.5,0],[7.5,.4]]){let q=fly*10|0;app.game.random=()=>(q=(q*16807)%2147483647)/2147483647;app.setPilot(null);app.renderer.quality=1;
        for(let i=0;i<900&&app.name.flow!=='ring';i++)app.run(1/60);app.begin();app.run(fly);app.setPilot(()=>[true,steer]);while(app.mode==='play')app.run(1/60);
        let at=0;for(const t of [1.2,1.6,2,2.2]){app.run(t-at);at=t;app.renderer.quality=1;app.show(app.fall.pose());const R=app.renderer,g=R.gl,{w,h}=R.main,d=new Float32Array(w*h*4);g.bindFramebuffer(g.FRAMEBUFFER,R.main.fb);g.readPixels(0,0,w,h,g.RGBA,g.FLOAT,d);
          const per=Math.tan(app.live.cam.fov/2)*2/h,want=app.fall.circle;let stray=0,far=0,x=0,y=0,n=0;
          for(let i=0;i<w*h;i++){const v=Math.max(d[i*4],d[i*4+1],d[i*4+2]);if(!(v<1e9))stray=1e9;if(v<.12)continue;const X=i%w-w/2+.5,Y=Math.floor(i/w)-h/2+.5,a=Math.atan(Math.hypot(X,Y)*per);if(a>want+4*per)stray++;else{far=Math.max(far,a);x+=X;y+=Y;n++}}
          out.push({t,stray,want,far,per,n,off:Math.hypot(x/n,y/n),true_:Math.abs(Math.PI-shadowAngle(heightFor(want))-want)})}
        app.run(2)}return out})()`);
    for (const s of shots) check(`${s.t} s in: the circle has its true size, and nothing is lit outside it`, s.stray === 0 && Math.abs(s.far - s.want) < 4 * s.per && s.true_ < 1e-4, `${(s.want * 57.3).toFixed(2)} deg wanted, ${(s.far * 57.3).toFixed(2)} seen, ${s.stray} stray, centre off by ${s.off.toFixed(1)} px`);
    // in real time, with a real mouse
    await b.goto('?test'); await sleep(1500); await mouse('mousePressed', 640, 360); await mouse('mouseReleased', 640, 360); await until('app.mode==="play"', 9000);
    const title = `getComputedStyle(document.getElementById('title')).opacity`;
    await mouse('mousePressed', 640, 360); check('falls in', await until('app.fall.looking', 6000)); const t = Date.now(); await mouse('mouseReleased', 640, 360);
    await sleep(700); await b.shot('fall-1.jpg'); await sleep(900); await b.shot('fall-2.jpg'); check('no words over the sky', +(await run(title)) < 0.05 && await run('app.fall.looking'), String(await run(title)));
    check('the title comes back', await until('!app.fall.looking', 3000), `${((Date.now() - t) / 1000).toFixed(1)} s`); await sleep(2200); check('with the result', +(await run(title)) > 0.9 && (await run(`document.getElementById('result').textContent`)).includes('horizon')); await b.shot('fall-3.jpg');
  }
  if (part === 'graphics') {
    await run(play); await run(`window.old=1;window.x=app.renderer.gl.getExtension('WEBGL_lose_context');x.loseContext()`); await sleep(400); await run('x.restoreContext()');
    check('the page comes back after losing the graphics', await until('!window.old&&!!window.app&&!app.renderer.gl.isContextLost()', 6000)); await sleep(1500); check('and stays', await run('!!window.app&&!app.renderer.gl.isContextLost()'));
  }
  if (part === 'sound') {
    await run('app.sound.ctx===undefined'); await sleep(4500);
    await finger('touchStart', [0, 195, 400]); await sleep(60); await finger('touchEnd');
    check('the first tap starts the sound', await until('app.sound.ctx?.state==="running"', 700)); check('while the name is going in', await run('app.mode') === 'throw');
    check('the name is heard until its last piece is in', await until('app.name.t>3.6&&!!app.sound.sliding', 6000));
  }
  if (part === 'keys') {
    await sleep(600); await mouse('mouseMoved', 1100, 360); await mouse('mousePressed', 1100, 360); await mouse('mouseReleased', 1100, 360);
    check('starts', await until('app.mode==="play"', 9000)); check('the mouse steers', await run('app.steer') > 0.8);
    await key('rawKeyDown', 'ArrowLeft'); await sleep(120); await key('keyUp', 'ArrowLeft'); await sleep(60); check('after an arrow key the old mouse place is forgotten', await run('app.steer') === 0, String(await run('app.steer')));
    check('the hint speaks of keys', (await run(`document.getElementById('hint').textContent`)).match(/space|keys/) !== null, await run(`document.getElementById('hint').textContent`));
    check('no blue frame in flight', await run(`getComputedStyle(document.getElementById('view')).outlineStyle`) === 'none');
    await key('rawKeyDown', 'KeyM', { modifiers: 4 }); check('a browser shortcut does not mute', !(await run('app.sound.muted')));
    await key('rawKeyDown', 'Space'); check('falls in', await until('app.mode==="title"', 7000)); await key('keyUp', 'Space'); check('the result is said once', (await run(`document.getElementById('said').textContent`)).includes('Score'));
    const t = Date.now(); await sleep(950); await key('rawKeyDown', 'Space'); await key('keyUp', 'Space'); await until('app.mode==="throw"', 5000); await sleep(250); await key('rawKeyDown', 'Space'); await key('keyUp', 'Space'); await until('app.mode==="play"', 5000);
    check('an eager player is flying again soon', Date.now() - t < 3900, `${((Date.now() - t) / 1000).toFixed(1)} s`); await key('rawKeyDown', 'Tab'); check('Tab shows where you are', await run(`document.body.classList.contains('tabbed')`));
  }
  if (part === 'broken') {
    const message = `getComputedStyle(document.getElementById('broken')).display==='grid'&&getComputedStyle(document.getElementById('mute')).display==='none'`;
    const { result } = await call('Page.addScriptToEvaluateOnNewDocument', { source: 'HTMLCanvasElement.prototype.getContext=()=>null' });
    await b.goto('?plain'); check('no WebGL 2: says so', await run(message)); await call('Page.removeScriptToEvaluateOnNewDocument', { identifier: result.identifier }); b.errors.length = 0;
    await call('Emulation.setScriptExecutionDisabled', { value: true }); await b.goto('?plain').catch(() => {}); await b.shot('shot-noscript.jpg'); await call('Emulation.setScriptExecutionDisabled', { value: false });
    await b.goto('?plain'); check('a healthy page does not', !(await run(message)));
  }
  if (size) {
    // an iPhone that has not been asked yet, so the tilt switch shows
    await call('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.permissions.query=()=>Promise.reject(new TypeError());window.DeviceOrientationEvent=class extends Event{static requestPermission(){return Promise.reject(new DOMException("a tap is needed","NotAllowedError"))}}' }); await b.goto('?test');
    const clash = `(()=>{const seen=(e)=>{let o=1;for(let n=e;n&&n.nodeType===1;n=n.parentElement){const s=getComputedStyle(n);if(s.visibility==='hidden'||s.display==='none')return 0;o*=s.opacity}return o>.15};
      const list=[...document.querySelectorAll('#prompt,#result>*,.tilt-switch,#mute,#hint,#score,#streak,#homenote,#rate,#ratenote,.letgo,#pops *')].filter(e=>e.textContent.trim()||e.id==='mute').filter(seen).map(e=>{const g=document.createRange();g.selectNodeContents(e);const r=e.id==='mute'?e.getBoundingClientRect():g.getBoundingClientRect();return [e.id||e.className||e.textContent,r]}).filter(([,r])=>r.width>1);
      const out=[];list.forEach(([a,p],i)=>{if(p.left<0||p.right>innerWidth+.5||p.top<0||p.bottom>innerHeight+.5)out.push(a+' leaves the screen');for(const [c,q] of list.slice(i+1)){const w=Math.min(p.right,q.right)-Math.max(p.left,q.left),h=Math.min(p.bottom,q.bottom)-Math.max(p.top,q.top);if(w>2&&h>5&&!(c==='record'))out.push(a+' x '+c+' '+w.toFixed(0)+'x'+h.toFixed(0))}});return out})()`;
    const state = async (name, js, wait = 900) => { await run(js); await sleep(wait); await b.shot(`shot-${part}-${name}.jpg`); const c = await run(clash); check(`${name}: no text on text`, !c.length, c.join(' | ')); };
    await state('1title', 'app.run(5)'); check('the tilt switch shows', await run(`document.querySelector('.tilt-switch').getBoundingClientRect().width>100`));
    await state('2hint', 'app.begin();app.run(4.6);app.run(7)');
    await state('3perfect', `app.game.score=58558;app.run(.5);app.game.events.push({type:'perfect',streak:2});app.run(1/60)`, 250);
    await state('4letgo', 'app.game.craft.r=3;app.game.craft.vr=0;app.game.left=6;app.setPilot(()=>[true,0]);for(let i=0;i<600&&app.game.craft.r>1.24;i++)app.run(1/60)');
    await state('5over', 'app.run(4.5)', 2800);
  }
  check('no errors', !b.errors.length, b.errors.slice(0, 2).join().slice(0, 300));
} catch (e) { bad++; console.log(part, 'failed', e.message.slice(0, 400)); } finally { await b.close(); process.exit(bad ? 1 : 0); }
