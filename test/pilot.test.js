import { fly } from './game.js';
import { cross, dot, clamp } from './vec.js';
export const pilot = (g) => {
  const c = g.craft; let to = null;
  for (const t of g.trails) { for (const o of t.orbs) if (!o.taken && dot(o.n, c.h) > 0.02 && dot(o.n, c.n) > -0.2) { to = o; break; } if (to) break; }
  if (!to) return [false, 0];
  const p = { ...c }; for (let i = 0; i < 9; i++) fly(p, 1 / 60, false, 0);
  return [p.r > to.r && c.r > 1.05, clamp((dot(to.n, cross(c.h, c.n)) * 6) / Math.max(0.15, dot(to.n, c.h)), -1, 1)];
};
