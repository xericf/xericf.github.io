// The craft: a small swing-wing vessel built from rings of points when the page loads, no model file.
// It is drawn into its own little multisampled picture (the main one has jagged edges), then laid over the scene.
import { HEAD, LIGHT, DISK, SEEN } from './shaders.js';
import { program } from './renderer.js';
import { clamp, cross, dot, mix, norm, scale, smooth, add } from './vec.js';

/** Where the exhaust leaves, in model space: x right, y up, z towards the nose. */
export const ENGINES = [
  { x: -0.2, y: 0.03, z: -0.75, radius: 0.075 },
  { x: 0.2, y: 0.03, z: -0.75, radius: 0.075 },
];

// what a surface is made of
const CERAMIC = 0, DARK = 1, GOLD = 2, GLASS = 3, METAL = 4, FIRE = 5, RADIATOR = 6, DUCT = 7;
// what moves it (0 = nothing)
const WING = 1, ELEVON = 2, RUDDER = 3, CANARD = 4;
const PIVOT = { x: 0.33, z: -0.16 }; // the wings swing about this point
const SWEEP = 0.5; // radians between spread and swept back

// ---- shape ---------------------------------------------------------------------------------------

const ramp = (a, b, x) => smooth((x - a) / (b - a));
const along = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

/** Collects triangles, works out smooth or hard shading from the angle between them, and shares corners. */
class Shape {
  constructor() { this.data = []; this.index = []; this.seen = new Map(); }

  /**
   * rings: rows of points joined into a skin. mat may be a function of the row. skin(i, j) gives [panel s, panel t,
   * edge]: a panel line falls on every whole s and t, and edge (0..1) marks what heats up first. A mirrored copy is
   * made for the left-hand side unless `one`.
   */
  add(rings, { mat = CERAMIC, bone = 0, skin = () => [0.5, 0.5, 0], crease = 38, open = false, caps = false, inside = false, one = false }) {
    const n = rings[0].length, byRow = typeof mat === 'function';
    const spot = (i, j) => [...rings[i][j % n], ...skin(i, j)];
    const tris = [];
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < (open ? n - 1 : n); j++) {
      const a = spot(i, j), b = spot(i, j + 1), c = spot(i + 1, j + 1), d = spot(i + 1, j);
      tris.push([a, b, c], [a, c, d]);
      if (byRow) for (const k of [2, 1]) tris[tris.length - k].mat = mat(i);
    }
    if (caps) for (const i of [0, rings.length - 1]) for (let j = 1; j + 1 < n; j++) {
      const t = [spot(i, 0), spot(i, j), spot(i, j + 1)];
      tris.push(i ? t : t.reverse());
    }
    if (byRow) mat = mat(rings.length);
    this.put(tris, mat, bone, crease, inside);
    if (!one) this.put(tris.map((t) => t.map(([x, ...rest]) => [-x, ...rest])), mat, bone, crease, inside);
  }

  put(tris, mat, bone, crease, inside) {
    const faces = [];
    let middle = [0, 0, 0], volume = 0;
    for (const t of tris) for (const p of t) middle = add(middle, p, 1 / (tris.length * 3));
    for (const t of tris) {
      const n = cross(add(t[1], t[0], -1), add(t[2], t[0], -1));
      const size = Math.hypot(...n);
      if (size < 1e-9) continue;
      volume += dot(n, add(t[0], middle, -1));
      faces.push({ t, n, unit: scale(n, 1 / size) });
    }
    const flip = volume < 0 !== inside ? -1 : 1; // every skin must face outwards, whichever way its rings ran
    const key = (p) => `${p[0].toFixed(4)},${p[1].toFixed(4)},${p[2].toFixed(4)}`;
    const at = new Map();
    for (const f of faces) for (const p of f.t) { const k = key(p); if (at.has(k)) at.get(k).push(f); else at.set(k, [f]); }
    const limit = Math.cos((crease * Math.PI) / 180);
    for (const f of faces) {
      const corners = f.t.map((p) => {
        let n = [0, 0, 0];
        for (const g of at.get(key(p))) if (dot(g.unit, f.unit) > limit) n = add(n, g.n);
        n = scale(norm(n), flip);
        const v = [p[0], p[1], p[2], ...n, p[3], p[4], p[5], shade(p, n), f.t.mat ?? mat, bone];
        const k = v.map((x) => x.toFixed(3)).join();
        if (!this.seen.has(k)) { this.seen.set(k, this.data.length / v.length); this.data.push(...v); }
        return this.seen.get(k);
      });
      // the camera's frame is left-handed, so the front of a face runs the other way round
      this.index.push(...(flip > 0 ? [corners[0], corners[2], corners[1]] : corners));
    }
  }
}

/** Soft shadow where parts meet: how much of the sky the body and the engines hide from this spot. */
function shade(p, n) {
  let open = 1;
  for (const [x, y, z0, z1, r] of [[0, 0, -0.6, 1, 0.1], [0.2, 0.03, -0.66, 0.2, 0.1], [-0.2, 0.03, -0.66, 0.2, 0.1]]) {
    const to = [x - p[0], y - p[1], clamp(p[2], z0, z1) - p[2]];
    const d = Math.max(Math.hypot(...to), r);
    open *= 1 - clamp(dot(n, to) / d, 0, 1) * Math.min(1, (r / d) ** 1.5) * 0.9;
  }
  return open;
}

// Body, nose to tail: z, half-width, height above and below the side edge, height of that edge
const BODY = [
  [1.45, 0.004, 0.004, 0.004, -0.045], [1.4, 0.021, 0.016, 0.014, -0.044], [1.3, 0.043, 0.032, 0.026, -0.041], [1.15, 0.068, 0.052, 0.038, -0.036],
  [0.98, 0.093, 0.071, 0.049, -0.028], [0.8, 0.116, 0.088, 0.059, -0.02], [0.6, 0.136, 0.103, 0.068, -0.012], [0.38, 0.15, 0.115, 0.076, -0.005],
  [0.12, 0.156, 0.12, 0.084, 0], [-0.15, 0.152, 0.115, 0.086, 0.004], [-0.4, 0.136, 0.099, 0.08, 0.01], [-0.58, 0.108, 0.076, 0.062, 0.016], [-0.72, 0.066, 0.044, 0.038, 0.022],
];
function bodyAt(z) {
  let i = 0;
  while (i < BODY.length - 2 && BODY[i + 1][0] > z) i++;
  return along(BODY[i], BODY[i + 1], clamp((BODY[i][0] - z) / (BODY[i][0] - BODY[i + 1][0]), 0, 1));
}

/** A wing-like slab between two ends. at(u, c, side): u runs root to tip, c front to back, side +1 top, -1 underneath. */
function blade(root, tip, up) {
  const fat = (c) => (c < 0.07 ? mix(0.14, 0.52, c / 0.07) : c < 0.34 ? mix(0.52, 1, ramp(0, 0.34, c)) : mix(1, 0.1, ((c - 0.34) / 0.66) ** 1.35));
  return (u, c, side, lift = 0) => add(along(along(root.front, root.back, c), along(tip.front, tip.back, c), u), up, side * (0.5 * mix(root.thick, tip.thick, u) * fat(c) + lift));
}
/** Cut a closed piece out of a blade. */
function piece(shape, at, us, cs, look, { lines = [4, 3], lift = 0, sink = 0, hot = 1 } = {}) {
  const loop = [...cs.map((c) => [c, 1]), ...[...cs].reverse().map((c) => [c, -1])];
  shape.add(us.map((u) => loop.map(([c, side]) => at(u, c, side, side > 0 ? lift : -sink))), {
    caps: true, crease: 30, ...look,
    skin: (i, j) => { const [c] = loop[j % loop.length]; return [us[i] * lines[0], c * lines[1], hot * (c === 0 ? 1 : c < 0.08 ? 0.45 : c === 1 ? 0.5 : 0)]; },
  });
}

const wingAt = blade({ front: [0.27, 0, 0.06], back: [0.27, 0, -0.4], thick: 0.066 }, { front: [0.88, -0.03, -0.36], back: [0.88, -0.03, -0.57], thick: 0.026 }, [0, 1, 0]);
const finUp = norm([1, -0.42, 0]);
const finAt = blade({ front: [0.262, 0.1, -0.28], back: [0.262, 0.1, -0.67], thick: 0.036 }, { front: [0.36, 0.335, -0.56], back: [0.36, 0.335, -0.77], thick: 0.014 }, finUp);
const canardAt = blade({ front: [0.075, -0.012, 0.95], back: [0.075, -0.012, 0.72], thick: 0.03 }, { front: [0.3, 0, 0.75], back: [0.3, 0, 0.65], thick: 0.012 }, [0, 1, 0]);
const TIP = [0.905, 0.075, -0.6]; // top of the wing-tip fins, where the navigation lights sit

// hinge lines on the right-hand side, from inboard to outboard
const HINGES = [
  [wingAt(0.2, 0.75, 0), wingAt(0.86, 0.75, 0)],
  [finAt(0.1, 0.68, 0), finAt(0.92, 0.68, 0)],
  [[0, -0.01, 0.82], [0.3, -0.004, 0.72]],
].map(([a, b]) => ({ at: a, axis: norm(add(b, a, -1)) }));

function buildCraft() {
  const s = new Shape();
  const circle = (n, f) => Array.from({ length: n }, (_, j) => f((j / n) * 2 * Math.PI, j));

  // body: a lens-shaped section with a sharp edge along each side
  const N = 24;
  s.add(BODY.map(([z, w, top, under, y]) => circle(N, (a) => {
    const u = Math.cos(a), k = Math.sin(a);
    return [w * u, y + (k > 0 ? top : -under) * Math.abs(k) ** mix(1.35, 1.05, ramp(1.45, 0.9, z)), z];
  })), { one: true, caps: true, crease: 42, mat: (i) => (i < 10 ? CERAMIC : DARK), skin: (i, j) => { const z = BODY[i][0]; return [z * 4.2 + 0.3, (j / N) * 10 + 0.5, Math.max(Math.exp((z - 1.45) * 7), j % (N / 2) === 0 ? 0.6 * ramp(-0.2, 0.8, z) : 0)]; } });

  // canopy, and the spine running back from it
  const hump = (rows, mat, lines) => s.add(rows.map(([z, w, h]) => {
    const b = bodyAt(z), base = b[4] + b[2] * (1 - (w / b[1]) ** 2) ** 0.6 - 0.012;
    return Array.from({ length: 11 }, (_, j) => { const a = (j / 10) * Math.PI; return [w * Math.cos(a), base + (h + 0.012) * Math.sin(a) ** 0.9, z]; });
  }), { mat, one: true, open: true, crease: 50, skin: (i, j) => [rows[i][0] * lines, (j / 10) * 3, 0] });
  hump([[0.86, 0.008, 0.004], [0.82, 0.03, 0.018], [0.74, 0.05, 0.038], [0.64, 0.064, 0.056], [0.53, 0.07, 0.067], [0.42, 0.069, 0.07], [0.31, 0.062, 0.066], [0.2, 0.05, 0.056]], GLASS, 4.4);
  hump([[0.21, 0.056, 0.058], [0.17, 0.058, 0.061], [0, 0.052, 0.058], [-0.2, 0.044, 0.05], [-0.42, 0.034, 0.04], [-0.6, 0.02, 0.026], [-0.68, 0.006, 0.006]], DARK, 6);

  // shoulders: the fixed inner wing that the moving one slides into
  const shoulder = blade({ front: [0.1, -0.005, 0.68], back: [0.1, -0.005, -0.5], thick: 0.08 }, { front: [0.37, 0, 0.02], back: [0.37, 0, -0.42], thick: 0.082 }, [0, 1, 0]);
  piece(s, shoulder, [0, 0.35, 0.7, 1], [0, 0.05, 0.2, 0.45, 0.7, 1], {}, { lines: [2, 5] });

  // moving wing: inner part, middle part with a gap at the back for the control surface, tip
  const wing = { bone: WING };
  piece(s, wingAt, [0, 0.19], [0, 0.07, 0.34, 0.65, 1], wing);
  piece(s, wingAt, [0.19, 0.5, 0.87], [0, 0.07, 0.34, 0.735], wing);
  piece(s, wingAt, [0.87, 1], [0, 0.07, 0.34, 0.65, 1], { ...wing, mat: DARK });
  piece(s, wingAt, [0.205, 0.5, 0.855], [0.765, 0.88, 1], { bone: ELEVON, mat: DARK }, { lines: [6, 0] });
  piece(s, wingAt, [0.22, 0.42, 0.62], [0.2, 0.4, 0.62], { bone: WING, mat: RADIATOR }, { lines: [1, 1], lift: 0.006, sink: -0.02, hot: 0 });
  const tipFin = blade({ front: [0.875, -0.045, -0.35], back: [0.875, -0.045, -0.6], thick: 0.02 }, { front: [0.905, 0.075, -0.52], back: [0.905, 0.075, -0.62], thick: 0.01 }, norm([1, -0.2, 0]));
  piece(s, tipFin, [0, 1], [0, 0.07, 0.5, 1], wing, { lines: [0.4, 0.4] });

  // tail fins with rudders, small foreplanes, and two keels underneath
  piece(s, finAt, [0, 0.5, 1], [0, 0.07, 0.34, 0.665], {}, { lines: [2, 2] });
  piece(s, finAt, [0.06, 0.94], [0.69, 0.85, 1], { bone: RUDDER, mat: DARK }, { lines: [3, 0] });
  piece(s, finAt, [1, 1.06], [0, 0.07, 0.34, 0.665, 1], { mat: GOLD }, { lines: [0, 0] });
  piece(s, canardAt, [0, 0.5, 1], [0, 0.07, 0.34, 1], { bone: CANARD }, { lines: [1.4, 1.4] });
  piece(s, blade({ front: [0.22, -0.05, -0.2], back: [0.22, -0.05, -0.6], thick: 0.022 }, { front: [0.27, -0.15, -0.45], back: [0.27, -0.15, -0.63], thick: 0.01 }, norm([1, 0.4, 0])), [0, 1], [0, 0.07, 0.4, 1], { mat: DARK }, { lines: [0, 2] });

  // engines: squarish raked intake, round at the back, a foil band, then the nozzle
  const M = 20, [, engine] = ENGINES;
  const tube = (rows) => rows.map(([z, r, square = 0, rake = 0]) => circle(M, (a) => {
    const c = Math.cos(a), k = Math.sin(a), f = r / mix(1, (c ** 4 + k ** 4) ** 0.25, square);
    return [engine.x + f * c + 0.012 * square, engine.y + f * k * mix(1, 0.86, square), z - rake * (k + 0.2)];
  }));
  const wrap = (rows, lines = 6, edge = () => 0) => (i, j) => [rows[i][0] * 4.2, (j / M) * lines + 0.5, edge(i)];
  const front = [[0.36, 0.088, 0.9, 0.1], [0.33, 0.098, 0.9, 0.1], [0.2, 0.105, 0.7, 0.07], [0.02, 0.108, 0.4, 0.02], [-0.18, 0.108, 0.1], [-0.34, 0.107]];
  s.add(tube(front), { skin: wrap(front, 6, (i) => (i === 0 ? 1 : i === 1 ? 0.5 : 0)), crease: 50 });
  const duct = [[0.36, 0.088, 0.9, 0.1], [0.33, 0.077, 0.9, 0.1], [0.1, 0.05, 0.5, 0.02], [0.09, 0.002]];
  s.add(tube(duct), { mat: DUCT, inside: true });
  const foil = [[-0.34, 0.103], [-0.46, 0.103], [-0.56, 0.1]];
  s.add(tube(foil), { mat: GOLD, skin: wrap(foil) });
  const collar = [[-0.55, 0.106], [-0.58, 0.108], [-0.61, 0.104], [-0.68, 0.092], [engine.z, engine.radius], [engine.z, engine.radius - 0.009]];
  s.add(tube(collar), { mat: METAL, skin: wrap(collar, 10, (i) => (i > 2 ? 0.35 * (i - 2) : 0)), crease: 34 });
  const throat = [[engine.z, engine.radius - 0.009], [-0.68, 0.055], [-0.62, 0.043], [-0.62, 0.001]];
  s.add(tube(throat), { mat: FIRE, inside: true, skin: (i) => [0, 0, [0, 0.45, 0.8, 1][i]] });

  // small fittings: thruster blocks by the nose, vents on the back, a sensor under the chin
  const box = (x, y, z, w, h, l, mat, one = false) => s.add([z + l, z + l * 0.8, z - l].map((at, i) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => [x + a * w * (i ? 1 : 0.8), y + b * h * (i ? 1 : 0.5), at])), { mat, one, caps: true, crease: 20 });
  box(0.07, 0.004, 1.06, 0.017, 0.014, 0.035, DARK);
  box(0.105, 0.068, -0.02, 0.016, 0.03, 0.09, METAL);
  box(0.2, 0.138, -0.1, 0.03, 0.007, 0.1, DARK);
  box(0.2, 0.137, 0.08, 0.018, 0.007, 0.04, METAL);
  box(0, -0.085, 0.75, 0.03, 0.02, 0.06, DARK, true);
  box(0, 0.026, -0.74, 0.017, 0.012, 0.04, DARK, true);
  return s;
}

// ---- shaders -------------------------------------------------------------------------------------

const vec3 = (v) => `vec3(${v.map((x) => x.toFixed(5)).join()})`;

const HULL_V = `${HEAD}
precision highp samplerCube;
${LIGHT}
${DISK}
${SEEN}
layout(location = 0) in vec3 aPos; layout(location = 1) in vec3 aNormal; layout(location = 2) in vec4 aSkin; layout(location = 3) in vec2 aKind;
uniform mat3 uTurn; uniform vec3 uPos; uniform vec4 uRect; uniform vec2 uDepth; uniform float uScale;
uniform vec4 uMove;                 // wing sweep, then how far each control surface is turned: roll, yaw, pitch
out vec3 vP, vM, vN, vGlow; out vec4 vSkin; flat out int vMat;
const vec3 AT[3] = vec3[3](${HINGES.map((h) => vec3(h.at)).join()});
const vec3 AXIS[3] = vec3[3](${HINGES.map((h) => vec3(h.axis)).join()});
// Light falling on a surface from the scene around it: a few blurred looks out from each corner of the model.
vec3 look(vec3 d) { return min(seen(normalize(uRight * d.x + uUp * d.y + uFwd * d.z), 5.0), vec3(3.0)); }
vec3 around(vec3 v, vec3 k, float a) { float c = cos(a); return v * c + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - c); }
void main() {
  vec3 p = aPos, n = aNormal;
  int bone = int(aKind.y + 0.5);
  if (bone > 0) {
    float s = p.x < 0.0 ? -1.0 : 1.0;
    p.x *= s; n.x *= s;             // work on the right-hand side, then mirror back
    if (bone > 1) {
      float a = bone == ${ELEVON} ? uMove.w + s * uMove.y : bone == ${RUDDER} ? -s * uMove.z : s * uMove.y * 0.5 - uMove.w;
      p = AT[bone - 2] + around(p - AT[bone - 2], AXIS[bone - 2], a);
      n = around(n, AXIS[bone - 2], a);
    }
    if (bone < ${RUDDER}) {
      float c = cos(uMove.x), k = sin(uMove.x);
      vec2 q = p.xz - vec2(${PIVOT.x}, ${PIVOT.z});
      p.xz = vec2(${PIVOT.x}, ${PIVOT.z}) + vec2(q.x * c + q.y * k, q.y * c - q.x * k);
      n.xz = vec2(n.x * c + n.z * k, n.z * c - n.x * k);
    }
    p.x *= s; n.x *= s;
  }
  vM = p; vN = uTurn * n; vSkin = aSkin; vMat = int(aKind.x + 0.5);
  vP = uPos + uTurn * p * uScale;
  vec3 a = normalize(abs(vN.y) < 0.8 ? vec3(-vN.z, 0, vN.x) : vec3(0, vN.z, -vN.y)), b = cross(vN, a);
  vGlow = 0.34 * look(vN) + 0.22 * (look(vN * 0.6 + a * 0.8) + look(vN * 0.6 - a * 0.4 + b * 0.69) + look(vN * 0.6 - a * 0.4 - b * 0.69));
  gl_Position = vec4((vP.xy / uTan - uRect.xy * vP.z) / uRect.zw, vP.z * uDepth.x + uDepth.y, vP.z);
}`;

const HULL_F = `${HEAD}
precision highp samplerCube;
in vec3 vP, vM, vN, vGlow; in vec4 vSkin; flat in int vMat;
out vec4 o;
${LIGHT}
${DISK}
${SEEN}
uniform vec3 uGas, uKey;            // in the camera's frame: towards the hole, towards the bright side of the gas
uniform float uKeyLight, uSkyLight, uDeep, uHeat, uBurn, uFlash;
uniform vec4 uWave;                 // two waves of light: place along the body and strength
uniform mat3 uTurn;

// A thin line at every whole number. px: how much x changes per pixel; far away it fades out instead of flickering.
float seam(float x, float px, float wide) {
  float w = max(wide, px);
  return clamp((0.5 * w - abs(fract(x + 0.5) - 0.5)) / max(px, 1e-5) + 0.5, 0.0, 1.0) * wide / w * smoothstep(0.5, 0.15, px);
}
float chance(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
vec3 ember(float x) { return vec3(2.6 * x, 1.2 * pow(x, 1.6), 0.5 * x * x * x * x); } // dull orange to yellow

void main() {
  vec3 N = normalize(vN), V = -normalize(vP);
  float open = vSkin.w, edge = vSkin.z;
  vec2 px = fwidth(vSkin.xy);
  float detail = smoothstep(0.5, 0.15, max(px.x, px.y));

  // plates: rows are staggered like bricks, some are split again, and no two are quite the same shade
  float row = floor(vSkin.x), t = vSkin.y + 0.5 * mod(row, 2.0);
  float pick = chance(vec2(row, floor(t)));
  float lines = max(seam(vSkin.x, px.x, 0.030), seam(t, px.y, 0.030));
  lines = max(lines, 0.6 * step(0.55, pick) * seam(vSkin.x * 2.0 + 0.5, px.x * 2.0, 0.04));
  vec4 grain = texture(uNoise, vM.xz * vec2(0.9, 0.35) + vM.y * 0.6);

  vec3 paint = vec3(0.0), metal = vec3(0.065), glow = vec3(0.0);
  float blur = 3.0, shine = 1.0;
  if (vMat == ${CERAMIC}) {
    paint = mix(vec3(0.58, 0.60, 0.65), vec3(0.80, 0.81, 0.83), pick) * (0.74 + 0.45 * grain.r);
    paint = mix(paint, vec3(0.20, 0.21, 0.24), 0.8 * step(0.86, pick) * detail);  // a few plates were replaced
    float bare = smoothstep(0.62, 0.95, edge + (grain.g - 0.5) * 0.7);      // the coating wears off at the edges
    paint = mix(paint, vec3(0.06, 0.063, 0.07), max(bare, lines * 0.8));
    shine = 1.0 - 0.6 * lines;
  } else if (vMat == ${DARK}) {
    paint = vec3(0.045, 0.05, 0.06) * (0.8 + 0.5 * pick) * (1.0 + 0.6 * (grain.r - 0.5));
    paint += 0.05 * lines;
    blur = 2.0;
  } else if (vMat == ${GOLD}) {
    vec2 q = vM.xz * 3.1 + vM.y * 2.3;                                     // crumpled foil
    vec3 crease_ = vec3(texture(uNoise, q).r, texture(uNoise, q + 0.37).g, texture(uNoise, q.yx + 0.71).r) - 0.45;
    N = normalize(N + uTurn * crease_ * 1.1 * detail);
    metal = vec3(1.0, 0.64, 0.25); paint = vec3(0.30, 0.17, 0.05); blur = 1.0;
  } else if (vMat == ${GLASS}) {
    float frame = max(seam(vSkin.x, px.x, 0.10), seam(vSkin.y, px.y, 0.09));
    paint = mix(vec3(0.004, 0.007, 0.011), vec3(0.09), frame);
    glow = vec3(0.30, 0.13, 0.04) * (1.0 - frame) * smoothstep(0.66, 0.76, vM.z) * 0.25; // instruments, faintly
    metal = vec3(mix(0.16, 0.03, frame)); blur = 3.0 * frame;
  } else if (vMat == ${METAL}) {
    paint = vec3(0.05); metal = vec3(0.42, 0.39, 0.37) * (0.7 + 0.5 * grain.r) * (1.0 - 0.7 * lines); blur = 1.5;
    glow = ember(edge * uHeat) * 0.35;
  } else if (vMat == ${FIRE}) {
    glow = mix(vec3(0.06, 0.26, 1.3), vec3(0.6, 1.6, 3.4), clamp(uBurn, 0.0, 1.0)) * (0.10 + 0.9 * edge * edge) * (0.2 + 0.85 * min(uBurn, 1.2));
    metal = vec3(0.0);
  } else if (vMat == ${RADIATOR}) {
    float ribs = 0.5 + 0.5 * cos(vSkin.x * 62.83 * 2.4), fine = smoothstep(0.5, 0.15, px.x * 24.0);
    ribs = mix(0.5, ribs, fine);
    paint = vec3(0.10, 0.065, 0.04) * (0.4 + ribs); metal = vec3(0.42, 0.27, 0.13) * (0.35 + 0.65 * ribs); blur = 2.0;
    glow = ember(uHeat * (0.62 + 0.38 * ribs));
  } else { paint = vec3(0.012); metal = vec3(0.01); }

  float facing = max(dot(N, V), 0.0), graze = pow(1.0 - facing, 5.0);
  vec3 R = reflect(-V, N);
  // steep curves squeeze a lot of scene into one pixel, so blur it by as much
  blur = max(blur, log2(max(length(fwidth(R)) * 60.0, 1.0)));
  vec3 image = min(seen(normalize(uRight * R.x + uUp * R.y + uFwd * R.z), min(blur, 6.0)), vec3(2.2));
  vec3 mirror = metal + (max(vec3(vMat == ${GLASS} ? 1.0 : 0.55), metal) - metal) * graze;
  if (vMat == ${FIRE} || vMat == ${DUCT}) mirror = vec3(0.0);

  // light: warm from the hole's side, gold from the approaching side of the gas, cool from the sky
  float below = max(dot(N, uGas) * 0.6 + 0.4, 0.0), above = max(0.45 - dot(N, uGas) * 0.55, 0.0);
  vec3 cool = mix(vec3(0.62, 0.74, 0.92), vec3(0.34, 0.68, 1.18), uDeep);
  vec3 lit = vec3(1.0, 0.50, 0.20) * below * below * 0.30
           + vGlow * 0.95 + vec3(1.0, 0.63, 0.34) * max(dot(N, uKey), 0.0) * uKeyLight * 0.5
           + cool * above * above * uSkyLight + vec3(0.030, 0.034, 0.042);
  vec3 half_ = normalize(uKey + V);
  vec3 col = paint * lit * open + image * mirror * shine * mix(0.35, 1.0, open);
  col += vec3(1.0, 0.70, 0.42) * uKeyLight * pow(max(dot(N, half_), 0.0), vMat == ${GLASS} ? 220.0 : 46.0) * (metal * 1.4 + (vMat == ${GLASS} ? 0.9 : 0.12)) * open;

  // a rim of light keeps the outline readable against black
  float rim = pow(1.0 - facing, 3.0) * open;
  col += rim * mix(vec3(1.0, 0.60, 0.32) * 0.30, cool * (0.24 + 0.5 * uSkyLight), smoothstep(-0.4, 0.5, -dot(N, uGas)));

  // the exhaust lights up the tail
  for (int k = 0; k < 2; k++) {
    vec3 to = vec3(k == 0 ? ${ENGINES[0].x} : ${ENGINES[1].x}, ${ENGINES[0].y}, ${ENGINES[0].z - 0.12}) - vM;
    float d2 = dot(to, to);
    col += (paint + metal * 0.25) * vec3(0.30, 0.62, 1.5) * uBurn * max(dot(N, uTurn * to) / sqrt(d2) * 0.7 + 0.3, 0.0) * 0.026 / (0.02 + d2) * smoothstep(-0.1, -0.5, vM.z) * (1.0 - 0.7 * min(uHeat, 1.0));
  }

  // edges glow with heat near the horizon
  float hot = clamp(uHeat * (0.35 + 0.65 * edge) * smoothstep(0.0, 0.55, edge) + (uHeat - 0.75) * 0.7 * rim, 0.0, 1.2);
  col = col * mix(vec3(1.0), vec3(0.6, 0.35, 0.2), min(hot * 1.6, 1.0)) + ember(hot) * (0.75 + 0.5 * grain.r) + glow;

  // a wave of light from nose to tail when a light is picked up
  vec2 gap = (vM.z - uWave.xz) / vec2(0.17);
  float wave = dot(exp(-gap * gap), uWave.yw);
  col += vec3(0.28, 1.05, 1.5) * wave * (2.6 * lines * detail + 1.1 * rim + 0.9 * edge + 0.55 * paint.g + 0.10);
  col += vec3(0.10, 0.42, 0.62) * uFlash * (0.35 * paint + rim * 0.5);

  // Squeeze the brightness into 0..1: edges then blend evenly even next to something very bright.
  col = min(max(col, 0.0), 12.0);
  o = vec4(sqrt(col / (1.0 + col)), 1.0);
}`;

// Lay the finished craft over the scene, with a thin soft shadow so it stands out from bright gas.
const LAY_V = `${HEAD}
uniform vec4 uRect; uniform vec2 uUsed; out vec2 vUv;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); vUv = q * uUsed; gl_Position = vec4(uRect.xy + (q * 2.0 - 1.0) * uRect.zw, 0, 1); }`;
const LAY_F = `${HEAD}
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uUsed; uniform float uReach;
void main() {
  vec4 c = texture(uTex, vUv);
  float near = 0.0;
  for (int i = 0; i < 4; i++) near += texture(uTex, clamp(vUv + uReach * vec2(i < 2 ? 1 : -1, i % 2 == 0 ? 1 : -1), vec2(0.0), uUsed)).a;
  vec3 e = c.a > 0.0 ? c.rgb / c.a : vec3(0.0);
  e = min(e * e, 0.93);
  o = vec4(e / (1.0 - e) * c.a, max(c.a, near * 0.25 * 0.5));
}`;

// Everything that is only light: exhaust, navigation lamps, thruster puffs. Each is a soft line from A to B.
const GLOWS = 7;
const GLOW_V = `${HEAD}
uniform vec4 uA[${GLOWS}], uB[${GLOWS}], uTint[${GLOWS}]; // start and radius, end and spread, colour and kind (1 = exhaust)
uniform vec2 uTan;
out vec2 vRay; flat out int vI;
void main() {
  vec4 A = uA[gl_InstanceID], B = uB[gl_InstanceID];
  vec2 a = A.xy / A.z, b = B.xy / B.z, d = b - a;
  float l = length(d);
  d = l > 1e-5 ? d / l : vec2(1, 0);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float reach = 2.6 * max(A.w / A.z, A.w * B.w / B.z);
  vRay = (q.x < 0.0 ? a : b) + d * q.x * reach + vec2(-d.y, d.x) * q.y * reach;
  vI = gl_InstanceID;
  gl_Position = dot(uTint[gl_InstanceID].rgb, vec3(1)) > 0.0 ? vec4(vRay / uTan, 0, 1) : vec4(2, 2, 2, 1);
}`;
const GLOW_F = `${HEAD}
in vec2 vRay; flat in int vI; out vec4 o;
uniform vec4 uA[${GLOWS}], uB[${GLOWS}], uTint[${GLOWS}];
void main() {
  vec4 A = uA[vI], B = uB[vI], tint = uTint[vI];
  vec3 d = normalize(vec3(vRay, 1.0)), u = B.xyz - A.xyz;
  // where along the line this line of sight passes closest, and how far off
  vec3 a = A.xyz - d * dot(d, A.xyz), w = u - d * dot(d, u);
  float s = clamp(-dot(a, w) / max(dot(w, w), 1e-12), 0.0, 1.0);
  float off = length(a + w * s) / A.w;
  float x = off / mix(1.0, B.w, s);
  float fade = smoothstep(2.6, 1.6, x);
  if (tint.a < 0.5) { o = vec4(tint.rgb * (exp(-7.0 * x * x) + 0.10 * exp(-1.6 * x)) * fade * (1.0 - 0.9 * s), 0); return; }
  // exhaust: a soft sheath around a bright core that pinches into diamonds
  float side = length(w) / max(length(u), 1e-6);                       // 0 when looking along it
  float knot = 0.5 + 0.5 * cos(6.283 * (s * 0.42 * length(u) / A.w + 0.1)), left = 1.0 - s;
  knot = mix(0.6, knot, smoothstep(0.15, 0.6, side));
  float sheath = exp(-2.3 * x * x) * left * left;
  float thin = off / (0.40 + 0.20 * knot);
  float core = exp(-1.6 * thin * thin) * (0.30 + 0.70 * knot * knot) * left * left;
  float hot = exp(-3.2 * off * off) * exp(-s * 9.0);
  vec3 c = mix(vec3(0.12, 0.30, 1.20), vec3(0.34, 0.20, 1.00), s) * sheath * 0.7 + vec3(0.40, 1.00, 2.3) * core * 1.2 + vec3(0.45, 0.95, 2.0) * hot;
  o = vec4(c * tint.rgb * mix(0.45, 1.0, side) * fade, 0);
}`;

// ---- drawing -------------------------------------------------------------------------------------

/** Ease towards a target without overshoot; exact for any time step. s = { x, v }. */
function ease(s, target, speed, dt) {
  const a = s.x - target, b = s.v + speed * a, k = Math.exp(-speed * dt);
  s.x = target + (a + b * dt) * k;
  s.v = (b - speed * (a + b * dt)) * k;
}
/** Where a point of the moving wing is once the wings are swept back by this angle. */
const swingX = (x, z, angle) => Math.sign(x) * (PIVOT.x + (Math.abs(x) - PIVOT.x) * Math.cos(angle) + (z - PIVOT.z) * Math.sin(angle));
const swingZ = (x, z, angle) => PIVOT.z + (z - PIVOT.z) * Math.cos(angle) - (Math.abs(x) - PIVOT.x) * Math.sin(angle);
// Points that between them reach as far out as the craft does. The first eight move with the wings.
const REACH = [[0.905, 0.075, -0.34], [0.9, -0.06, -0.34], [0.92, -0.06, -0.63], [0.92, 0.075, -0.63], [0, -0.04, 1.46], [0.31, 0, 0.8],
  [0.37, 0.35, -0.8], [0.31, 0.1, -0.8], [0.28, -0.16, -0.66], [0.33, -0.08, 0.4], [0.08, 0.2, 0.5]].flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]]);

export class Craft {
  constructor(renderer) {
    this.renderer = renderer;
    const { gl } = renderer;
    this.hull = program(gl, HULL_V, HULL_F);
    this.lay = program(gl, LAY_V, LAY_F);
    this.glow = program(gl, GLOW_V, GLOW_F);
    const shape = buildCraft();
    this.count = shape.index.length;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(shape.data), gl.STATIC_DRAW);
    [[3, 0], [3, 12], [4, 24], [2, 40]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 48, at); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(shape.index), gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    this.clock = 0;
    this.sweep = { x: 0, v: 0 };
    this.roll = { x: 0, v: 0 };
    this.throttle = { x: 1, v: 0 };
    this.heat = { x: 0, v: 0 };
    this.kick = 0; // extra flare when the engines light up again
    this.puff = 0; // a breath of gas from the nose when the steering changes
    this.pulse = 0;
    this.waves = [{ from: -9, power: 0 }, { from: -9, power: 0 }];
    this.pos = [0, 0, 0];
    this.point = [0, 0, 0];
    this.used = [1, 1];
    this.axes = new Float32Array(9);
    this.rect = new Float32Array(4);
    this.a = new Float32Array(GLOWS * 4);
    this.b = new Float32Array(GLOWS * 4);
    this.tint = new Float32Array(GLOWS * 4);
    this.ready = false;
  }

  /** The craft's own small picture: 4 samples per pixel, then averaged into a texture. */
  makeRoom(size) {
    if (this.size >= size) return;
    const { gl } = this.renderer;
    if (this.size) { gl.deleteTexture(this.tex); gl.deleteFramebuffer(this.flat); gl.deleteFramebuffer(this.fine); this.stores.forEach((s) => gl.deleteRenderbuffer(s)); }
    this.size = size;
    gl.activeTexture(gl.TEXTURE5);
    this.tex = this.renderer.texture(gl.TEXTURE_2D);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
    this.flat = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flat);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
    this.fine = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fine);
    this.stores = [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]].map(([format, place]) => {
      const store = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, store);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, size, size);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, store);
      return store;
    });
  }

  /** Move everything that moves. Runs on the game's clock, so it does not matter how often it is drawn. */
  animate(pose, live) {
    const dt = clamp(live.clock - this.clock, 0, 1);
    this.clock = live.clock;
    const steer = live.steer || 0, burn = clamp(pose.burn / 1.3, 0, 1), before = this.roll.x;
    if (burn > 0.8 && this.lastBurn < 0.8) this.kick = 1;
    this.lastBurn = burn;
    ease(this.sweep, live.dive ? 1 : 0, 7, dt);
    ease(this.roll, steer, 11, dt);
    ease(this.throttle, burn, burn > this.throttle.x ? 9 : 6, dt);
    const danger = live.danger || 0;
    ease(this.heat, clamp(1.05 * smooth((live.depth - 0.12) / 0.8) + 0.45 * danger, 0, 1.15), 5, dt);
    this.kick *= Math.exp(-dt * 3.5);
    this.puff = Math.max(this.puff * Math.exp(-dt * 9), clamp(Math.abs(steer - before) * 1.6 - 0.5, 0, 1));
    this.puffSide = steer - before || this.puffSide;
    const pulse = live.pulse || 0;
    if (pulse > this.pulse + 0.05) { this.waves.reverse(); this.waves[0].from = this.clock; this.waves[0].power = Math.min(1, 0.4 + pulse); }
    this.pulse = pulse;

    // near the horizon the whole craft trembles a little
    const shake = live.still ? 0 : danger * danger * 0.011, c = this.clock;
    const tremble = [Math.sin(c * 97) + Math.sin(c * 61 + 1), Math.sin(c * 83 + 2) + Math.sin(c * 71), 0];
    const twist = shake * 1.2 * Math.sin(c * 89 + 4);
    for (let i = 0; i < 3; i++) {
      this.pos[i] = pose.pos[i] + pose.size * shake * 0.6 * tremble[i];
      this.axes[i] = pose.x[i] + pose.y[i] * twist;
      this.axes[3 + i] = pose.y[i] - pose.x[i] * twist;
      this.axes[6 + i] = pose.z[i];
    }
  }

  /** A point of the model in the camera's frame. */
  place(x, y, z, size, out, at) {
    const { axes: m, pos } = this;
    for (let i = 0; i < 3; i++) out[at + i] = pos[i] + size * (m[i] * x + m[3 + i] * y + m[6 + i] * z);
  }

  /**
   * Draw the craft into its own picture. draw() does this itself, but calling it before the scene is started
   * saves phones from putting the half-finished scene away and fetching it again.
   */
  prepare(f, pose, live) {
    const { gl, renderer, cam, tan, w, h } = f;
    this.animate(pose, live);
    const { pos, rect, point: p } = this;
    const angle = this.sweep.x * SWEEP, size = pose.size;

    // the smallest rectangle of whole pixels around it
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (let i = 0; i < REACH.length; i++) {
      const [a, b, c] = REACH[i], moves = i < 8;
      this.place(moves ? swingX(a, c, angle) : a, b, moves ? swingZ(a, c, angle) : c, size, p, 0);
      const z = Math.max(p[2], 0.05), x = (p[0] / tan[0] / z * 0.5 + 0.5) * w, y = (p[1] / tan[1] / z * 0.5 + 0.5) * h;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    x0 = Math.floor(x0) - 5; x1 = Math.ceil(x1) + 5; y0 = Math.floor(y0) - 5; y1 = Math.ceil(y1) + 5;
    const W = x1 - x0, H = y1 - y0, need = Math.max(W, H);
    this.shown = pos[2] > size * 1.6 && need < 1400 && x1 > 0 && y1 > 0 && x0 < w && y0 < h;
    this.ready = true;
    if (!this.shown) return;
    this.makeRoom(Math.min(768, Math.max(512, Math.ceil(need / 128) * 128)));
    const zoom = need * 2 <= this.size ? 2 : Math.min(1, this.size / need); // small on screen: draw it double size
    const uw = Math.floor(W * zoom), uh = Math.floor(H * zoom);
    rect[0] = (x0 + x1) / w - 1; rect[1] = (y0 + y1) / h - 1; rect[2] = W / w; rect[3] = H / h;
    this.used[0] = uw / this.size; this.used[1] = uh / this.size;
    this.zoom = zoom;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fine);
    gl.viewport(0, 0, uw, uh);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, uw, uh);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    const { p: hull, at } = this.hull;
    gl.useProgram(hull);
    renderer.light(at, cam, tan);
    renderer.scenery(at, f.time, f.flare);
    const near = pos[2] - size * 1.6, far = pos[2] + size * 1.6; // a tight range, as the depth buffer is coarse
    gl.uniform2f(at.uDepth, (far + near) / (far - near), (-2 * far * near) / (far - near));
    gl.uniformMatrix3fv(at.uTurn, false, this.axes);
    gl.uniform3fv(at.uPos, pos);
    gl.uniform1f(at.uScale, size);
    gl.uniform4fv(at.uRect, rect);
    const lift = clamp(-this.sweep.v * 0.12, -0.4, 0.4); // nose down as a dive starts, up as it ends
    gl.uniform4f(at.uMove, angle, this.roll.x * 0.5, this.roll.x * 0.4, lift);
    // the side of the gas that comes towards us is the bright one
    const n = cam.n, flat = Math.hypot(n[0], n[1]);
    const key = norm(add(scale([n[1], -n[0], 0], 1.1), n, -0.35));
    gl.uniform3f(at.uKey, dot(key, cam.right), dot(key, cam.up), dot(key, cam.fwd));
    gl.uniform1f(at.uKeyLight, 0.25 + 0.6 * flat);
    gl.uniform3fv(at.uGas, pose.sun);
    gl.uniform1f(at.uSkyLight, 0.17 + 0.45 * pose.sky);
    gl.uniform1f(at.uDeep, live.depth);
    gl.uniform1f(at.uHeat, this.heat.x);
    gl.uniform1f(at.uBurn, this.flicker());
    gl.uniform1f(at.uFlash, this.pulse);
    const [u, v] = this.waves, front = (e) => 1.6 - (this.clock - e.from) * 6.2;
    gl.uniform4f(at.uWave, front(u), u.power, front(v), v.power);
    gl.bindVertexArray(this.vao);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fine);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.flat);
    gl.blitFramebuffer(0, 0, uw, uh, 0, 0, uw, uh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
  }

  /** Engine power as seen right now: 0.4 in a dive, 1 climbing, more for a moment when it lights up. */
  flicker() {
    const c = this.clock;
    return (this.throttle.x + 0.55 * this.kick) * (1 + 0.05 * Math.sin(c * 47) + 0.04 * Math.sin(c * 71 + 1));
  }

  /** Lay the craft over the scene and add its lights. */
  draw(f, pose, live) {
    const { gl, renderer, tan, w, h } = f;
    if (!this.ready) this.prepare(f, pose, live);
    this.ready = false;
    gl.bindFramebuffer(gl.FRAMEBUFFER, renderer.main.fb);
    gl.viewport(0, 0, w, h);
    if (!this.shown) return;
    gl.bindVertexArray(renderer.empty);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    let { p, at } = this.lay;
    gl.useProgram(p);
    renderer.bind(5, gl.TEXTURE_2D, this.tex, at.uTex);
    gl.uniform4fv(at.uRect, this.rect);
    gl.uniform2fv(at.uUsed, this.used);
    gl.uniform1f(at.uReach, (this.zoom * Math.max(1.2, h / 600)) / this.size);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    this.lights(pose.size);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    ({ p, at } = this.glow);
    gl.useProgram(p);
    gl.uniform2f(at.uTan, tan[0], tan[1]);
    gl.uniform4fv(at.uA, this.a);
    gl.uniform4fv(at.uB, this.b);
    gl.uniform4fv(at.uTint, this.tint);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, GLOWS);
    gl.disable(gl.BLEND);
  }

  lights(size) {
    const { a, b, tint } = this;
    let i = 0;
    const put = (x, y, z, toX, toY, toZ, radius, spread, red, green, blue, kind = 0) => {
      this.place(x, y, z, size, a, i);
      this.place(toX, toY, toZ, size, b, i);
      a[i + 3] = radius * size; b[i + 3] = spread;
      tint[i] = red; tint[i + 1] = green; tint[i + 2] = blue; tint[i + 3] = kind;
      i += 4;
    };
    const power = this.flicker(), c = this.clock, angle = this.sweep.x * SWEEP;
    for (const e of ENGINES) {
      const long = 0.12 + 0.62 * power + 0.02 * Math.sin(c * 53 + e.x * 9), k = 0.35 + 0.75 * power;
      put(e.x, e.y, e.z + 0.03, e.x, e.y, e.z - long, e.radius * 0.85, 0.75, k, k, k, 1);
    }
    // navigation lamps: red left, green right, white at the back; each swells slowly, about every two seconds
    const swell = (at) => 0.35 + 1.65 * Math.max(0, Math.cos((c / 2.1 - at) * 2 * Math.PI)) ** 6;
    const k = swell(0), w = swell(0.5) * 0.7;
    for (const side of [-1, 1]) {
      const x = swingX(side * TIP[0], TIP[2], angle), y = TIP[1] + 0.012, z = swingZ(TIP[0], TIP[2], angle);
      if (side < 0) put(x, y, z, x, y, z, 0.05, 1, 3.2 * k, 0.22 * k, 0.12 * k);
      else put(x, y, z, x, y, z, 0.05, 1, 0.12 * k, 2.6 * k, 0.5 * k);
    }
    put(0, 0.035, -0.785, 0, 0.035, -0.785, 0.04, 1, 1.6 * w, 1.7 * w, 1.9 * w);
    // a puff from the nose, and one from the wing root, when the steering changes
    const s = this.puffSide > 0 ? -1 : 1, gas = 0.8 * this.puff;
    put(s * 0.09, 0.004, 1.05, s * 0.34, 0.01, 1.0, 0.022, 4, 0.75 * gas, 0.9 * gas, 1.1 * gas);
    put(-s * 0.33, 0.02, -0.5, -s * 0.33, -0.2, -0.52, 0.022, 4, 0.75 * gas, 0.9 * gas, 1.1 * gas);
  }
}
