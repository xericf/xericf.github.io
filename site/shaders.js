import { PHI_MAX } from './physics.js';
import { FIRST, LAST, STRIP } from './letters.js';
import { TEXELS } from './name.js';

export const ORBS = 24;

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

// Shared by the picture and the star points: the camera, and look-ups into the table of light paths.
export const LIGHT = `
const float PI = 3.14159265;
const float PHI_MAX = ${PHI_MAX.toFixed(6)};
uniform sampler2D uPath;   // 1/distance along each ray
uniform sampler2D uEnd;    // where each ray leaves to infinity
uniform vec2 uSize;        // steps, rays
uniform float uEdge;       // angle of the shadow's edge
uniform float uR;          // camera distance
uniform float uBlue;       // how much bluer and brighter light from far away arrives there
uniform float uEyes;       // 1, or less when the eyes have got used to the glare of the gas
uniform vec3 uN, uRight, uUp, uFwd;
uniform vec2 uTan;         // half-width and half-height of the view

float rowOf(float a) {
  float h = (uSize.y - 1.0) * 0.5;
  return a < uEdge ? min(h - h * sqrt(max(0.0, 1.0 - a / uEdge)), uSize.y * 0.5 - 1.0)
                   : max(h + h * sqrt((a - uEdge) / (PI - uEdge)), uSize.y * 0.5);
}
float angleOf(float row) {
  float h = (uSize.y - 1.0) * 0.5, s = (row - h) / h;
  return s < 0.0 ? uEdge * (1.0 - s * s) : uEdge + (PI - uEdge) * s * s;
}
float pathAt(float row, float p) {
  return textureLod(uPath, vec2((sqrt(p / PHI_MAX) * (uSize.x - 1.0) + 0.5) / uSize.x, (row + 0.5) / uSize.y), 0.0).r;
}
// How far round the hole a path has gone when it passes an object at angle p, distance R.
// Rays that end in the hole only ever get closer to it, so for them look for distance R instead:
// one that falls almost straight in may never reach angle p at all.
float passAt(float row, bool caught, float p, float R) {
  if (!caught) return p;
  float lo = 0.0, hi = 1.0;
  for (int i = 0; i < 11; i++) { float m = 0.5 * (lo + hi); if (pathAt(row, m * m * PHI_MAX) * R < 1.0) lo = m; else hi = m; }
  return lo * lo * PHI_MAX;
}
// The same, following a curve through four rays instead of a straight line through two: no faint rings in the sky.
float endSmooth(float row) {
  int i = clamp(int(row), int(uSize.y * 0.5) + 1, int(uSize.y) - 3);
  float t = row - float(i);
  if (t < 0.0) return -1.0;
  float a = texelFetch(uEnd, ivec2(i - 1, 0), 0).r, b = texelFetch(uEnd, ivec2(i, 0), 0).r;
  float c = texelFetch(uEnd, ivec2(i + 1, 0), 0).r, d = texelFetch(uEnd, ivec2(i + 2, 0), 0).r;
  return b + 0.5 * t * (c - a + t * (2.0 * a - 5.0 * b + 4.0 * c - d + t * (3.0 * (b - c) + d - a)));
}
float endAt(float row) {
  int i = int(min(row, uSize.y - 2.0));
  return mix(texelFetch(uEnd, ivec2(i, 0), 0).r, texelFetch(uEnd, ivec2(i + 1, 0), 0).r, row - float(i));
}
`;

export const QUAD = `${HEAD}
out vec2 vUv;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0); vUv = p; gl_Position = vec4(p, 0, 1); }`;

const NOISE = `
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }
`;

// Painted once into a cube map at start-up: a band of dust and faint glow behind everything.
export const SKY = `${HEAD}
in vec2 vUv; out vec4 o;
uniform mat3 uFace;
${NOISE}
void main() {
  vec3 d = normalize(uFace * vec3(vUv, 1.0));
  vec3 axis = normalize(vec3(0.35, 0.55, 0.75));
  float lat = dot(d, axis) + 0.10 * (fbm(d * 2.5) - 0.5);
  float band = exp(-lat * lat * 22.0);
  float cloud = fbm(d * 4.0 + 5.0), fine = fbm(d * 13.0);
  float dust = smoothstep(0.42, 0.68, fbm(d * 6.0 + 40.0)) * exp(-lat * lat * 90.0);
  float core = exp(-3.0 * (1.0 - dot(d, normalize(cross(axis, vec3(0.2, -1.0, 0.3))))));
  vec3 c = band * (0.25 + cloud) * mix(vec3(0.10, 0.13, 0.22), vec3(0.34, 0.25, 0.20), core) * (0.5 + fine);
  c += pow(cloud, 4.0) * vec3(0.05, 0.10, 0.16);
  c *= 1.0 - 0.85 * dust;
  o = vec4(sqrt(c * 0.55 + 0.0015), 1.0);
}`;

// The glowing gas. Needs LIGHT before it.
export const DISK = `
uniform sampler2D uNoise;
uniform float uTime, uFlare;
uniform vec2 uRipple;                 // a bright ring running outward: distance, strength
const float DISK_IN = 3.0, DISK_OUT = 9.5;

vec3 blackbody(float t) {           // t = 1 is about 4600 degrees
  vec3 x = vec3(4.95, 5.70, 6.75) / max(t, 0.05);
  return vec3(141.0, 298.0, 853.0) / (exp(x) - 1.0);
}

// The glowing gas: orbiting at the true orbital speed, so one side is brightened and one side dimmed.
vec4 disk(float r, vec3 pos, float spin, float order) {
  float rim = smoothstep(DISK_IN, DISK_IN + 0.25, r) * (1.0 - smoothstep(5.5, DISK_OUT, r));
  if (rim <= 0.0) return vec4(0);
  float omega = sqrt(0.5 / (r * r * r));
  float ang = atan(pos.y, pos.x) / (2.0 * PI);
  float swirl = 0.0;
  for (int k = 0; k < 2; k++) {     // two copies of the pattern take turns, so it never winds up
    float ph = fract(uTime / 26.0 + float(k) * 0.5);
    float x = ang - omega * (ph - 0.5) * 26.0 * 1.6 / (2.0 * PI);
    float lod = 1.7 * order;
    float n = textureLod(uNoise, vec2(x * 2.0 + float(k) * 0.37, r * 0.23), lod).r * 0.62
            + textureLod(uNoise, vec2(x * 5.0, r * 0.71 + 0.4), lod).g * 0.38;
    if (order < 0.5) n += (textureLod(uNoise, vec2(x * 13.0, r * 2.3), 0.0).r - 0.5) * 0.28;
    swirl += n * (1.0 - abs(2.0 * ph - 1.0));
  }
  float x = DISK_IN / r;
  float heat = pow(x, 0.75) * pow(1.0 - 0.94 * sqrt(x), 0.25) * 1.62;
  float shift = sqrt(1.0 - 1.5 / r) * uBlue / (1.0 + 0.85 * omega * spin);
  float body = smoothstep(0.14, 0.80, swirl);
  vec3 light = blackbody(heat * shift * (0.86 + 0.22 * body)) * vec3(1.0, 0.60, 0.33);
  float a = rim * mix(0.45, 0.98, body);
  return vec4(light * uEyes * (0.35 + 3.0 * body * body) * rim * (1.0 + uFlare * 2.0 * exp(-(r - 3.0)) + uRipple.y * exp(-(r - uRipple.x) * (r - uRipple.x) * 2.5)), a);
}
`;

// What an eye at the camera sees in any direction d (disk and sky, bent, no letters or lights): for reflections.
// Needs LIGHT and DISK before it, and a precision line for samplerCube. blur 0..6 softens the sky.
export const SEEN = `
uniform samplerCube uSky;
vec3 seen(vec3 d, float blur) {
  float ca = -dot(d, uN);
  vec3 side = d + uN * ca;
  float sa = max(length(side), 1e-6);
  side /= sa;
  float a = atan(sa, ca), row = rowOf(a);
  bool caught = a < uEdge;
  float end = caught ? PHI_MAX : endAt(row), stretch = 1.0 / sqrt(1.0 - 1.0 / uR);
  float p = atan(-uN.z, side.z);
  if (p < 0.0) p += PI;
  vec3 col = vec3(0);
  float through = 1.0;
  if (p < end) {
    float u = pathAt(row, p);
    if (u > 1.0 / DISK_OUT && u < 1.0 / DISK_IN) {
      vec4 h = disk(1.0 / u, cos(p) * uN + sin(p) * side, uR * sa * stretch * cross(uN, side).z, 1.0 + blur * 0.5);
      col = h.rgb; through = 1.0 - h.a;
    }
  }
  if (caught) return col;
  vec3 sky = textureLod(uSky, cos(end) * uN + sin(end) * side, blur).rgb;
  return col + through * sky * sky * pow(vec3(uBlue), vec3(0.6, 1.1, 1.9));
}
`;

export const SCENE = `${HEAD}
precision highp samplerCube;
in vec2 vUv; out vec4 o;
${LIGHT}
uniform samplerCube uSky;
uniform sampler2D uGlyph;
uniform float uPixel;
uniform vec4 uOrb[${ORBS}];      // position, radius
uniform vec4 uOrbTint[${ORBS}];
uniform int uOrbs;
uniform sampler2D uRibbon;       // the name's shape against angle: distance, place along the strip, size, twist
uniform vec4 uBox;               // nearest, farthest, lowest, highest point of the name
uniform vec4 uSpan;              // first angle, last angle, brightness, widest view angle that can meet it

${DISK}
float glyph(vec2 p) {               // distance to the letters' outline in letter widths, negative inside
  vec2 q = vec2((p.x - ${FIRST.toFixed(3)}) / ${(LAST - FIRST).toFixed(3)}, p.y / ${STRIP.tall.toFixed(3)} + 0.5);
  vec2 c = clamp(q, 0.002, 0.998);
  return (0.502 - textureLod(uGlyph, c, 0.0).r) * 2.0 * ${STRIP.reach.toFixed(4)} + length((q - c) * vec2(${(LAST - FIRST).toFixed(3)}, ${STRIP.tall.toFixed(3)}));
}

// Distance from a point to the name. It may wind round the hole more than once, so check each winding.
// at: place along the strip, height and depth in letter widths, size. turn: its twist there.
float ribbon(vec3 X, out vec4 at, out float turn, out float past) {
  float rc = length(X.xy), th = atan(X.y, X.x), best = 0.27 * rc + 0.02;
  at = vec4(0); turn = 0.0; past = 0.0;
  float a = th + 2.0 * PI * ceil((uSpan.x - 0.3 - th) / (2.0 * PI));
  for (int k = 0; k < 3; k++, a += 2.0 * PI) {
    if (a > uSpan.y + 0.3) break;
    float q = clamp(a, uSpan.x, uSpan.y);
    vec4 s = textureLod(uRibbon, vec2(((q - uSpan.x) / (uSpan.y - uSpan.x) * ${(TEXELS - 1).toFixed(1)} + 0.5) / ${TEXELS.toFixed(1)}, 0.5), 0.0);
    float cs = cos(s.a), sn = sin(s.a);
    vec2 c = vec2(X.z - 0.66 * s.b, rc - s.r) / s.b;
    c = vec2(c.x * cs + c.y * sn, c.y * cs - c.x * sn);
    vec2 box = vec2(max(abs(c.x) - 0.56, abs(a - q) * rc / s.b), abs(c.y) - 0.165);
    float m = max(box.x, box.y);
    if (m < 0.14) {
      // once it is drawn out, a thread runs through the letters and holds them together as one line
      float drawn = smoothstep(5.3, 2.6, s.r), thread = abs(c.x) - 0.17 * drawn + 0.02 + 0.3 * (1.0 - smoothstep(0.0, 0.08, drawn));
      box.x = max(min(glyph(vec2(s.g, c.x)), thread), abs(a - q) * rc / s.b);
      m = min(max(box.x, box.y), 0.0) + length(max(box, 0.0)) - 0.012;
    }
    m *= s.b;
    if (m < best) { best = m; at = vec4(s.g, c, s.b); turn = s.a; past = abs(a - q) * rc; }
  }
  return best;
}

void main() {
  vec3 d = normalize(uFwd + vUv.x * uTan.x * uRight + vUv.y * uTan.y * uUp);
  float ca = -dot(d, uN);
  vec3 side = d + uN * ca;
  float sa = length(side);
  side /= max(sa, 1e-6);
  sa = max(sa, 0.002); // straight at the middle the path has no angle to step along
  float a = atan(sa, ca), row = rowOf(a);
  bool caught = a < uEdge;
  float end = endAt(caught ? uSize.y * 0.5 : row);
  if (!caught) { float e = endSmooth(row); if (e > 0.0) end = e; }
  vec3 plane = cross(uN, side);
  vec3 out_dir = cos(end) * uN + sin(end) * side;
  vec3 sky = texture(uSky, out_dir).rgb;
  float stretch = 1.0 / sqrt(1.0 - 1.0 / uR);
  if (caught) end = PHI_MAX;

  vec3 col = vec3(0);
  float through = 1.0;

  // where the path crosses the disk
  float spin = uR * sa * stretch * plane.z;
  float p0 = atan(-uN.z, side.z);
  if (p0 < 0.0) p0 += PI;
  vec4 hit[2];
  float hitAt[2];
  for (int k = 0; k < 2; k++) {
    hitAt[k] = p0 + float(k) * PI;
    hit[k] = vec4(0);
    if (hitAt[k] < end) {
      float u = pathAt(row, hitAt[k]);
      if (u > 1.0 / DISK_OUT && u < 1.0 / DISK_IN) {
        // the disk's second picture is squeezed into a few pixels: blur the gas by as much as one pixel covers
        // (in a fall so is the first, and what is thinner than a pixel is left out or it would break up into dots)
        float r = 1.0 / u, order = 0.0, whole = 1.0, small = 1.0 - uEyes;
        if (k == 1 || small > 0.0) {
          float u2 = pathAt(rowOf(a + uPixel), hitAt[k]), blur = log2(200.0 * abs(r - 1.0 / max(u2, 1.0 / DISK_OUT)) + 1.0) / 1.7;
          float thin = abs(r - 1.0 / max(u2, 0.03));
          if (small > 0.0) { // and the same sideways, between the pixels on either side
            float go = plane.z * uPixel / max(sa, uPixel), q = atan(-uN.z, side.z + go), s = atan(-uN.z, side.z - go), turn = float(k) * PI;
            float one = pathAt(row, (q < 0.0 ? q + PI : q) + turn), two = pathAt(row, (s < 0.0 ? s + PI : s) + turn);
            thin = max(thin, 0.5 * abs(1.0 / max(one, 0.03) - 1.0 / max(two, 0.03)));
          }
          order = k == 1 ? max(1.0, blur) : blur * small;
          whole = 1.0 - small * smoothstep(1.0, 4.5, thin);
        }
        float near = sqrt(max(0.0, uR * uR + r * r - 2.0 * uR * r * cos(hitAt[k]))); // flying through it is a haze, not a white wall
        hit[k] = disk(r, cos(hitAt[k]) * uN + sin(hitAt[k]) * side, spin, order) * smoothstep(0.0, 1.4, near) * whole;
      }
    }
  }

  // the name: walk along the light's bent path until it touches a letter
  float letterAt = 1e3, letterA = 0.0;
  vec3 letterC = vec3(0);
  if (uSpan.z > 0.0 && a < uSpan.w) {
    float b2 = uR * uR * sa * sa * stretch * stretch;  // the path's closest approach if light went straight, squared
    float p = 1e-4, best = 1e3, bestP = 0.0, was = 0.0, bestR = 1.0;
    vec4 at, bestAt = vec4(0);
    float tw, bestTw = 0.0, past, haze = 9.0, hazeR = 1.0;
    float pad = uBox.x < 2.6 ? 0.3 : 0.05; // the glow reaches further than the letters
    for (int n = 0; n < 100; n++) {
      float u = pathAt(row, p);
      if (u >= 0.998 || p >= end) break;
      float r = 1.0 / u;
      vec3 X = r * (cos(p) * uN + sin(p) * side);
      float rc = length(X.xy), room = max(max(rc - uBox.y, uBox.x - rc), max(X.z - uBox.w, uBox.z - X.z));
      if (u < was && r > uBox.y + 1.6) break;           // on its way out again
      was = u;
      float m = room, fine = uPixel * (uR + r) * 0.3;
      if (room < pad) {
        m = ribbon(X, at, tw, past);
        float h = at.w > 0.0 ? length(vec3(max(abs(at.yz) - vec2(0.15, 0.165), 0.0) * at.w, past)) : 9.0; // to the thread, not to the box round it
        if (h < haze) { haze = h; hazeR = r; }
        if (m / at.w < best && at.w > 0.0) { best = m / at.w; bestP = p; bestAt = at; bestTw = tw; bestR = r; }
        if (m < fine) break;
      }
      p += max(m * 0.78, fine) / (r * sqrt(r * r / b2 + u));
    }
    if (best < 1e2) {
      float w = bestAt.w, heat = smoothstep(4.6, 1.5, bestR);
      float soft = uPixel * (uR + bestR) * 0.75 / w;
      vec3 X = cos(bestP) * uN + sin(bestP) * side;
      vec3 rad = normalize(vec3(X.xy, 0)), run = vec3(-rad.y, rad.x, 0);
      float cs = cos(bestTw), sn = sin(bestTw);
      vec3 upw = vec3(0, 0, cs) + rad * sn, outw = rad * cs - vec3(0, 0, sn);
      // front, back or side? The crease is blended over about a pixel, and a face that looks away never shows
      float back = max(bestP - 0.01, 0.0), du = (pathAt(row, bestP + 0.01) - pathAt(row, back)) / (bestP + 0.01 - back);
      vec3 way = -du * bestR * X + cos(bestP) * side - sin(bestP) * uN; // the light path's direction here, away from the eye
      vec3 front = outw * sign(bestAt.z);
      float face = smoothstep(-soft, soft, abs(bestAt.z) - 0.165 - glyph(bestAt.xy)) * step(dot(front, way), 0.0);
      vec2 e = vec2(0.02, 0.0);
      vec2 g = vec2(glyph(bestAt.xy + e.xy) - glyph(bestAt.xy - e.xy), glyph(bestAt.xy + e.yx) - glyph(bestAt.xy - e.yx));
      vec3 wn = normalize(mix(normalize(run * g.x + upw * g.y + 1e-5), front, face) + 1e-5);
      float under = 0.5 - 0.5 * wn.z, inw = max(0.0, -dot(wn, rad));
      vec3 c = vec3(0.92, 0.95, 1.0) * mix(0.05, 0.50, face) + vec3(1.0, 0.42, 0.14) * (0.55 * under + 0.7 * inw) * (1.0 - 0.75 * face);
      c *= mix(vec3(1.25), vec3(1.12, 0.80, 0.58), face * smoothstep(0.35, -0.55, bestAt.y));
      // squeezed and stretched, it heats up to a bright thread; then the light loses its way out and it fades
      vec3 hot = mix(vec3(1.0, 0.46, 0.14), vec3(1.0, 0.80, 0.52), heat) * (0.5 + 2.6 * heat);
      c = mix(c, hot * (0.72 + 0.28 * face), heat * 0.88);
      float dim = sqrt(max(0.0, 1.0 - 1.0 / bestR)) * 1.12;
      c *= vec3(min(1.0, dim), min(1.0, dim * dim * 1.15), min(1.0, dim * dim * dim * 1.3));
      letterC = c;
      letterA = (1.0 - smoothstep(0.4 * soft, 1.2 * soft, best)) * uSpan.z;
      if (bestP > 3.6) letterA *= 0.7 * smoothstep(5.0, 18.0, abs(a - uEdge) / uPixel); // the endless tiny copies at the shadow's edge only sparkle
      letterAt = bestP;
      if (letterA <= 0.0) letterAt = 1e3;
    }
    // a soft glow round the hot part
    col += vec3(1.0, 0.45, 0.14) * smoothstep(4.6, 1.5, hazeR) * sqrt(max(0.0, 1.0 - 1.0 / hazeR)) * 0.42 * max(0.0, exp(-haze * 10.0) - 0.06) * (1.0 - letterA) * uSpan.z;
  }

  // small lights to collect; they show up on every path that passes close to them
  vec3 glow[2];
  glow[0] = vec3(0); glow[1] = vec3(0);
  for (int i = 0; i < uOrbs; i++) {
    vec3 P = uOrb[i].xyz;
    float size = uOrb[i].w, off = dot(P, plane);
    if (abs(off) > size * 5.5) continue;
    float p = atan(dot(P, side), dot(P, uN));
    if (p < 0.0) p += 2.0 * PI;
    if (p >= end || p > letterAt) continue;
    float R = length(P), was = p;
    p = passAt(row, caught, p, R);
    float dp = min(0.02, p * 0.5 + 1e-4);
    float u = pathAt(row, p), u2 = pathAt(row, p + dp);
    if (u < 0.02 || u >= 1.0) continue;
    float bendIn = (u2 - u) / dp / u;
    vec2 gap = vec2(1.0 / u - R, (p - was) * R);
    float norm_ = sqrt(1.0 + bendIn * bendIn), miss = (gap.x + gap.y * bendIn) / norm_;
    float along = abs(gap.y - gap.x * bendIn) / norm_;
    float q = (miss * miss + off * off) / (size * size);
    float s = 1.9 * exp(-2.4 * q) + 0.22 / (1.0 + q * 1.8) * smoothstep(30.0, 3.0, q);
    s *= smoothstep(size * 6.0 + 0.25, size * 2.0, along);
    glow[p > p0 ? 1 : 0] += uOrbTint[i].rgb * s;
  }

  col += glow[0];
  for (int k = 0; k < 2; k++) {
    if (letterAt < hitAt[k] && letterA > 0.0) { col += through * letterC * letterA; through *= 1.0 - letterA; letterA = 0.0; }
    col += through * hit[k].rgb;
    through *= 1.0 - hit[k].a;
    if (k == 0) col += glow[1] * mix(1.0, through, 0.6);
  }
  col += through * letterC * letterA;
  through *= 1.0 - letterA;
  // light that circled the hole at least once piles up in a hairline ring at the shadow's edge
  float w = max(uPixel * 0.9, 0.0016);
  float lean = 1.0 / (1.0 + 0.32 * max(spin, -2.7)); // at the edge itself it never goes below -2.6
  col += through * mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.72, 0.46), sqrt(uEyes)) * 0.9 * sqrt(uEyes) * lean * lean * exp(-abs(a - uEdge - w * 0.6) / w) * min(1.0, 0.0016 / w + 0.35);
  if (caught) through = 0.0;
  // light falling in from outside arrives bluer and brighter
  vec3 blue = pow(vec3(uBlue), vec3(0.6, 1.1, 1.9));
  o = vec4(col + through * sky * sky * blue, through);
}`;

// Each star is drawn twice: once each way around the hole.
export const STAR_V = `${HEAD}
layout(location = 0) in vec4 aStar;  // direction, brightness
layout(location = 1) in vec3 aTint;
${LIGHT}
uniform float uDot, uBoost;
out vec3 vTint;
void main() {
  vec3 side = aStar.xyz - uN * dot(aStar.xyz, uN);
  side /= max(length(side), 1e-6);
  float want = acos(clamp(dot(aStar.xyz, uN), -1.0, 1.0));
  if (gl_InstanceID == 1) { want = 2.0 * PI - want; side = -side; }
  float lo = uSize.y * 0.5, hi = uSize.y - 1.0;
  gl_Position = vec4(2, 2, 2, 1); gl_PointSize = 1.0; vTint = vec3(0);
  if (endAt(lo) < want) return;
  for (int i = 0; i < 16; i++) { float m = 0.5 * (lo + hi); if (endAt(m) > want) lo = m; else hi = m; }
  float a = angleOf(lo), da = min(0.004, 0.05 * (PI - uEdge));
  float slope = abs(endAt(rowOf(a + da)) - want) / da;
  float bright = aStar.w * min(6.0, abs(sin(a) / (max(abs(sin(want)), 0.02) * max(slope, 0.02))));
  vec3 d = -uN * cos(a) + side * sin(a);
  float z = dot(d, uFwd);
  if (z < 0.05 || bright < 0.01) return;
  gl_Position = vec4(vec2(dot(d, uRight), dot(d, uUp)) / uTan / z, 0, 1);
  float big = clamp(sqrt(bright), 0.75, 2.6);
  gl_PointSize = uDot * big;
  vTint = aTint * bright / (big * big) * uBoost;
}`;
export const STAR_F = `${HEAD}
in vec3 vTint; out vec4 o;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; o = vec4(vTint * exp(-3.5 * dot(p, p)), 0); }`;

export const DOWN = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform float uFirst;
void main() {
  vec2 uv = vUv * 0.5 + 0.5, px = 1.0 / vec2(textureSize(uTex, 0));
  vec3 c = texture(uTex, uv + px * vec2(-1, -1)).rgb + texture(uTex, uv + px * vec2(1, -1)).rgb + texture(uTex, uv + px * vec2(-1, 1)).rgb + texture(uTex, uv + px).rgb;
  c *= 0.25;
  if (uFirst > 0.5) { c = min(c, 12.0); float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.35, 1.6, l); }
  o = vec4(c, 1);
}`;
export const UP = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform float uGain;
void main() {
  vec2 uv = vUv * 0.5 + 0.5, px = 1.0 / vec2(textureSize(uTex, 0));
  vec3 c = texture(uTex, uv).rgb * 4.0;
  for (int i = 0; i < 4; i++) { vec2 e = vec2(i < 2 ? 1 : -1, i % 2 == 0 ? 1 : -1); c += texture(uTex, uv + px * e).rgb * 1.5 + texture(uTex, uv + px * vec2(e.x * float(i % 3 == 0), e.y * float(i % 3 != 0)) * 2.0).rgb * 0.5; }
  o = vec4(c / 12.0 * uGain, 1);
}`;
export const FINISH = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex, uBloom; uniform float uFade, uSeed;
void main() {
  vec2 uv = vUv * 0.5 + 0.5;
  vec3 c = texture(uTex, uv).rgb + texture(uBloom, uv).rgb * 0.55;
  c *= 0.85 * (1.0 - 0.22 * dot(vUv, vUv) * 0.5) * uFade;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  c += (fract(sin(dot(gl_FragCoord.xy + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(c, 1);
}`;
