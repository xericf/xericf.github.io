// Measures the chase camera over whole flights: node view.test.mjs <root> [wide|phone] ['<json list of [name, view]>']
import { open } from './chrome.mjs';
const [root = 'site', kind = 'wide', json = '[["as built",{}]]'] = process.argv.slice(2), phone = kind === 'phone';
const b = await open({ root, width: phone ? 390 : 1280, height: phone ? 844 : 720, touch: phone });
let bad = 0;
try {
  for (const [name, view] of JSON.parse(json)) {
    const line = await b.run(`(async()=>{
      const {add,cross,dot,norm,scale,turn}=await import('/vec.js'),{shadowAngle}=await import('/physics.js'),{pilot}=await import('/pilot.test.js');
      const G=app.game,Z=[0,0,1],D=180/Math.PI;Object.assign(app.VIEW||{},${JSON.stringify(view)});
      let top=0,lit=0,seen=0,clear=0,hole=0,N=0,swing=[],jerk=[],ys=[],bird=0;
      for(const s of [7,21,33,58]){let q=s;G.random=()=>(q=(q*16807)%2147483647)/2147483647;app.setPilot(pilot);
        for(let i=0;i<900&&app.mode!=='title';i++){app.setPilot(()=>[true,0]);app.update(1/60)} app.setPilot(pilot);
        for(let i=0;i<600&&app.name.flow!=='ring';i++)app.update(1/60); app.begin(); for(let i=0;i<900&&app.mode!=='play';i++)app.update(1/60);
        let f0=null,w0=0;
        for(let i=0;i<60*30&&app.mode==='play';i++){const p=app.update(1/60);if(app.mode!=='play')break;const c=G.craft,e=norm(add(Z,p.n,-dot(Z,p.n))),h=turn(e,cross(e,p.n),p.twist);
          const fwd=add(scale(p.n,-Math.cos(p.look)),h,Math.sin(p.look)),up=add(scale(p.n,Math.sin(p.look)),h,Math.cos(p.look)),right=cross(fwd,up),eye=scale(p.n,p.r);
          const half=Math.tan(p.fov/2),asp=innerWidth/innerHeight;let ty=asp>=1.1?half:half*1.1/asp;let tx=ty*asp;if(ty>1.35){tx*=1.35/ty;ty=1.35}
          const at=(P)=>{const v=add(P,eye,-1),z=dot(v,fwd);return [dot(v,right)/z/tx,dot(v,up)/z/ty,z]};
          const ship=at(scale(c.n,c.r)),back=norm(add(eye,scale(c.n,c.r),-1));
          const w=Math.atan(c.vr/(1.9/(c.r+.6)*c.r)),pitch=Math.max(-.75,Math.min(.6,Math.tan(w)));const nose=norm(add(c.h,c.n,Math.max(-.6,Math.min(.25,c.vr/3.2)))),roof=norm(add(c.n,c.h,-dot(c.n,nose)/dot(c.h,nose||1)||0));
          const el=Math.asin(dot(back,c.n))*D;top+=el;if(el>50)bird++;ys.push(ship[1]);N++;
          const o=G.trails.flatMap(t=>t.orbs).find(o=>!o.taken&&!o.missed&&o.seen>.3);if(o){lit++;const s=at(scale(o.n,o.r));if(s[2]>0&&Math.abs(s[0])<1&&Math.abs(s[1])<1){seen++;if(Math.hypot((s[0]-ship[0])*asp,s[1]-ship[1])>.06||s[2]<ship[2])clear++}}
          const low=p.look-Math.atan(ty);if(shadowAngle(p.r)>low)hole++;
          if(f0){const w=Math.acos(Math.min(1,dot(fwd,f0)))*D*60;swing.push(w);jerk.push(Math.abs(w-w0)*60);w0=w}f0=fwd}}
      const pc=(a,k)=>a.sort((x,y)=>x-y)[Math.floor(a.length*k)];
      return 'above '+(top/N).toFixed(0)+'deg  bird '+(100*bird/N).toFixed(0)+'%  next light on screen '+(100*seen/lit).toFixed(1)+'% (not behind the ship '+(100*clear/lit).toFixed(1)+'%)  hole in view '+(100*hole/N).toFixed(0)+'%  swing deg/s mid '+pc(swing,.5).toFixed(0)+' fast '+pc(swing,.98).toFixed(0)+'  jerk '+pc(jerk,.98).toFixed(0)+'  ship height '+pc(ys,.02).toFixed(2)+'..'+pc(ys,.98).toFixed(2)+'  n '+N})()`);
    const [, bird, lights] = line.match(/bird (\d+)%  next light on screen ([\d.]+)%/).map(Number), [hole, jerk] = [/view (\d+)%/, /jerk (\d+)/].map((r) => Number(line.match(r)[1]));
    const ok = bird <= 2 && lights >= 98 && hole >= 98 && jerk < 1200; // never a map view, lights and hole in sight, no jolts
    if (!ok) bad++;
    console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(12), line);
  }
  if (b.errors.length) console.log(b.errors[0]);
} catch (e) { bad++; console.log('failed', e.message.slice(0, 300)); } finally { await b.close(); process.exit(bad ? 1 : 0); }
