import { LightTable, shadowAngle, dilation, PHI_MAX } from '../site/physics.js';
// brute-force reference: RK4 with tiny steps
function trace(r, a, stop) {
  let u = 1 / r, v = (u * Math.sqrt(1 - u)) / Math.tan(a), p = 0; const h = 2e-4, f = (u) => -u + 1.5 * u * u;
  while (p < stop) {
    const k1u = v, k1v = f(u), k2u = v + h/2*k1v, k2v = f(u + h/2*k1u), k3u = v + h/2*k2v, k3v = f(u + h/2*k2u), k4u = v + h*k3v, k4v = f(u + h*k3u);
    const w = u; u += h/6*(k1u+2*k2u+2*k3u+k4u); v += h/6*(k1v+2*k2v+2*k3v+k4v); p += h;
    if (u >= 1) return { swallowed: true, p }; if (u <= 0) return { end: p - h + h * w / (w - u) };
  }
  return { u };
}
let bad = 0;
const t = new LightTable();
for (const r of [12, 8, 4, 2, 1.5, 1.2, 1.05]) {
  t.update(r); const e = shadowAngle(r);
  // shadow edge: just inside is swallowed, just outside escapes
  const inside = trace(r, e - 1e-4, 40).swallowed, outside = trace(r, e + 1e-4, 40).end !== undefined;
  let worstEnd = 0, worstU = 0, n = 0;
  for (let k = 0; k < 150; k++) {
    const a = 0.03 + (Math.PI - 0.06) * k / 149; const ref = trace(r, a, PHI_MAX);
    if (ref.end && Math.abs(a - e) > 0.003) worstEnd = Math.max(worstEnd, Math.abs(ref.end - t.endOf(a)));
    for (const p of [0.1, 0.5, 1.5, 3, 4.5]) { const q = trace(r, a, p); if (q.u && q.u < .95 && q.u > 0.02) { n++; worstU = Math.max(worstU, Math.abs(1/q.u - 1/t.lookup(a, p)) * q.u); } }
  }
  if (!inside || !outside || worstEnd * 180 / Math.PI > 0.2 || worstU > 0.03) { bad++; console.log('FAIL'); }
  console.log(`r=${r} edge=${(e*180/Math.PI).toFixed(2)}deg in/out=${inside}/${outside} worst sky error=${(worstEnd*180/Math.PI).toFixed(3)}deg worst object distance error=${(worstU*100).toFixed(2)}% (${n} points) clock x${dilation(r).toFixed(2)}`);
}
t.update(4000); const a = Math.asin(100 * Math.sqrt(1 - 1/4000) / 4000);
process.exitCode = bad ? 1 : 0;
console.log('far bend at b=100: expected ~', (2/100).toFixed(4), 'got', (trace(4000, a, 9).end - (Math.PI - Math.asin(100/4000))).toFixed(4));
const s = performance.now(); for (let i = 0; i < 300; i++) t.update(1.1 + i * .02); console.log('table ms', ((performance.now() - s) / 300).toFixed(2));
const q = new LightTable(256, 224), s2 = performance.now(); for (let i = 0; i < 300; i++) q.update(1.1 + i * .02); console.log('small table ms', ((performance.now() - s2) / 300).toFixed(2));
