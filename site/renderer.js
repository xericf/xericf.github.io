import { LightTable } from './physics.js';
import { nameStrip, STRIP } from './letters.js';
import { TEXELS } from './name.js';
import * as S from './shaders.js';
import { cross, norm } from './vec.js';

// the galaxy's band in the painted sky (same axis as in the SKY shader)
const AXIS = norm([0.35, 0.55, 0.75]);
const ACROSS = norm(cross(AXIS, [0.2, -1, 0.3]));
const BAND = [ACROSS, cross(AXIS, ACROSS), AXIS];

export function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
    p[type] = s;
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error([gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].map((t) => gl.getShaderInfoLog(p[t])).join('\n') + gl.getProgramInfoLog(p));
  }
  const at = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace('[0]', '');
    at[name] = gl.getUniformLocation(p, name);
  }
  return { p, at };
}

/** Smooth noise that tiles, for the gas in the disk. */
function noiseTile(size) {
  const out = new Uint8Array(size * size * 4);
  const layers = [0, 1].map((c) => {
    const sum = new Float32Array(size * size);
    for (let o = 0, amp = 0.5, n = 8; o < 5; o++, amp *= 0.55, n *= 2) {
      const grid = Float32Array.from({ length: n * n }, () => Math.random());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, fy = (y / size) * n;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const s = (t) => t * t * (3 - 2 * t);
        const tx = s(fx - ix), ty = s(fy - iy);
        const g = (a, b) => grid[(b % n) * n + (a % n)];
        sum[y * size + x] += amp * ((g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty);
      }
    }
    return sum;
  });
  for (let i = 0; i < size * size; i++) layers.forEach((l, c) => { out[i * 4 + c] = Math.min(255, l[i] * 230); });
  return out;
}

export class Renderer {
  constructor(canvas, { lowPower = false } = {}) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: lowPower ? 'low-power' : 'high-performance' });
    if (!gl) throw new Error('no-webgl2');
    this.gl = gl;
    this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    this.table = new LightTable();
    this.quality = 1;
    this.scene = program(gl, S.QUAD, S.SCENE);
    this.star = program(gl, S.STAR_V, S.STAR_F);
    this.down = program(gl, S.QUAD, S.DOWN);
    this.up = program(gl, S.QUAD, S.UP);
    this.finish = program(gl, S.QUAD, S.FINISH);
    this.empty = gl.createVertexArray();
    this.makeTextures();
    this.makeStars(7000);
    this.paintSky(512);
  }

  texture(target, opts) {
    const { gl } = this;
    const t = gl.createTexture();
    gl.bindTexture(target, t);
    const { min = gl.LINEAR, mag = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE } = opts || {};
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, min);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, mag);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
    return t;
  }

  makeTextures() {
    const { gl, table } = this;
    const T = gl.TEXTURE_2D;
    this.path = this.texture(T);
    gl.texStorage2D(T, 1, gl.R16F, table.steps, table.rays);
    this.end = this.texture(T, { min: gl.NEAREST, mag: gl.NEAREST });
    gl.texStorage2D(T, 1, gl.R32F, table.rays, 1);
    this.noise = this.texture(T, { min: gl.LINEAR_MIPMAP_LINEAR, wrap: gl.REPEAT });
    gl.texImage2D(T, 0, gl.RGBA8, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseTile(512));
    gl.generateMipmap(T);
    this.glyph = this.texture(T);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(T, 0, gl.R8, STRIP.w, STRIP.h, 0, gl.RED, gl.UNSIGNED_BYTE, nameStrip());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.ribbon = this.texture(T);
    gl.texStorage2D(T, 1, gl.RGBA16F, TEXELS, 1);
    this.ripple = [0, 0];
  }

  makeStars(count) {
    const { gl } = this;
    const data = new Float32Array(count * 7);
    for (let i = 0; i < count; i++) {
      let z = Math.random() * 2 - 1;
      const a = Math.random() * 6.2832;
      const band = i > count * 0.45; // more than half of them sit in the galaxy's band
      if (band) z = (z + (Math.random() * 2 - 1) + (Math.random() * 2 - 1)) * 0.17;
      const s = Math.sqrt(1 - z * z);
      let d = [s * Math.cos(a), s * Math.sin(a), z];
      if (band) d = BAND.map((_, k) => d[0] * BAND[0][k] + d[1] * BAND[1][k] + d[2] * BAND[2][k]);
      const warm = Math.random();
      const b = (band ? 0.05 : 0.1) + (band ? 0.25 : 0.5) * Math.random() ** 3 + (Math.random() < 0.03 ? 1.6 * Math.random() : 0);
      data.set([...d, b, 0.75 + 0.35 * warm, 0.82 + 0.1 * warm, 1.15 - 0.45 * warm], i * 7);
    }
    this.stars = count;
    this.starVao = gl.createVertexArray();
    gl.bindVertexArray(this.starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
    gl.bindVertexArray(null);
  }

  paintSky(size) {
    const { gl } = this;
    const C = gl.TEXTURE_CUBE_MAP;
    this.sky = this.texture(C, { min: gl.LINEAR_MIPMAP_LINEAR });
    gl.texStorage2D(C, Math.log2(size) + 1, gl.RGBA8, size, size);
    const { p, at } = program(gl, S.QUAD, S.SKY);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.useProgram(p);
    gl.bindVertexArray(this.empty);
    gl.viewport(0, 0, size, size);
    // columns: direction of +s, +t and the face itself
    const faces = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]];
    faces.forEach((m, i) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, this.sky, 0);
      gl.uniformMatrix3fv(at.uFace, false, m);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.deleteFramebuffer(fb);
    gl.generateMipmap(C);
  }

  target(w, h, depth) {
    const { gl } = this;
    const tex = this.texture(gl.TEXTURE_2D);
    if (this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    }
    return { tex, fb, rb, w, h };
  }

  /** Match the canvas to the window; the 3D picture itself is drawn at `quality` times that. */
  resize() {
    const { gl, canvas } = this;
    const cssW = canvas.clientWidth || 1, cssH = canvas.clientHeight || 1;
    let ratio = Math.min(window.devicePixelRatio || 1, 2);
    ratio *= Math.min(1, Math.sqrt(3.7e6 / (cssW * cssH * ratio * ratio)));
    const W = Math.max(2, Math.round(cssW * ratio)), H = Math.max(2, Math.round(cssH * ratio));
    const w = Math.max(2, Math.round(W * this.quality)), h = Math.max(2, Math.round(H * this.quality));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    if (this.main && this.main.w === w && this.main.h === h) return;
    for (const t of [this.main, ...(this.blur || [])]) if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); if (t.rb) gl.deleteRenderbuffer(t.rb); }
    this.main = this.target(w, h, true);
    this.blur = [];
    for (let i = 1; i <= 5; i++) this.blur.push(this.target(Math.max(2, w >> i), Math.max(2, h >> i)));
  }

  bind(unit, target, tex, loc) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, tex);
    if (loc) gl.uniform1i(loc, unit);
  }

  light(at, cam, tan) {
    const { gl, table } = this;
    this.bind(0, gl.TEXTURE_2D, this.path, at.uPath);
    this.bind(1, gl.TEXTURE_2D, this.end, at.uEnd);
    gl.uniform2f(at.uSize, table.steps, table.rays);
    gl.uniform1f(at.uEdge, table.edge);
    gl.uniform1f(at.uR, cam.r);
    gl.uniform1f(at.uBlue, cam.blue);
    gl.uniform1f(at.uEyes, cam.eyes);
    gl.uniform3fv(at.uN, cam.n);
    gl.uniform3fv(at.uRight, cam.right);
    gl.uniform3fv(at.uUp, cam.up);
    gl.uniform3fv(at.uFwd, cam.fwd);
    gl.uniform2f(at.uTan, tan[0], tan[1]);
  }

  /** Bind the disk's noise and the sky for shaders that use DISK or SEEN (texture units 2 and 3). */
  scenery(at, time, flare = 0) {
    const { gl } = this;
    if (at.uSky) this.bind(2, gl.TEXTURE_CUBE_MAP, this.sky, at.uSky);
    if (at.uNoise) this.bind(3, gl.TEXTURE_2D, this.noise, at.uNoise);
    gl.uniform1f(at.uTime, time);
    gl.uniform1f(at.uFlare, flare);
    if (at.uRipple) gl.uniform2fv(at.uRipple, this.ripple);
  }

  /**
   * layers: functions called with a frame object once the hole and stars are drawn. They draw into
   * the same HDR picture (depth buffer cleared, depth test and blending off) and must leave blending and depth test off.
   * finish: { shader, uniforms(gl, at) } to replace the last full-screen pass.
   */
  draw({ cam, time, orbs, name, flare = 0, fade = 1, before = [], layers = [], finish = null }) {
    const { gl, table } = this;
    this.resize();
    const { main, blur, canvas } = this;
    const T = gl.TEXTURE_2D;
    if (table.r !== cam.r) { // on the title the distance never changes
      table.update(cam.r);
      this.bind(0, T, this.path);
      gl.texSubImage2D(T, 0, 0, 0, table.steps, table.rays, gl.RED, gl.FLOAT, table.u);
      this.bind(1, T, this.end);
      gl.texSubImage2D(T, 0, 0, 0, table.rays, 1, gl.RED, gl.FLOAT, table.end);
    }
    // `fov` is the full angle of the view's height, or of its width when the window is tall
    const aspect = main.w / main.h;
    const half = Math.tan(cam.fov / 2);
    const tan = aspect >= 1.1 ? [half * aspect, half] : [half * 1.1, (half * 1.1) / aspect];
    if (tan[1] > 1.35) { const k = 1.35 / tan[1]; tan[0] *= k; tan[1] *= k; }
    const frame = { gl, renderer: this, cam, tan, time, flare, w: main.w, h: main.h };
    for (const step of before) step(frame); // pictures the layers need, drawn before the big one

    gl.bindFramebuffer(gl.FRAMEBUFFER, main.fb);
    gl.viewport(0, 0, main.w, main.h);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.empty);
    let { p, at } = this.scene;
    gl.useProgram(p);
    this.light(at, cam, tan);
    this.scenery(at, time, flare);
    this.bind(4, T, this.glyph, at.uGlyph);
    gl.uniform1f(at.uPixel, (2 * tan[1]) / main.h);
    gl.uniform1i(at.uOrbs, orbs.count);
    if (orbs.count) { gl.uniform4fv(at.uOrb, orbs.at); gl.uniform4fv(at.uOrbTint, orbs.tint); }
    this.bind(5, T, this.ribbon, at.uRibbon);
    const showName = name.end > name.start;
    if (showName) gl.texSubImage2D(T, 0, 0, 0, TEXELS, 1, gl.RGBA, gl.FLOAT, name.data);
    // only rays aimed closer to the hole than this can come within the name's orbit
    const reach = Math.max(1.6, Math.hypot(name.box[1], name.box[3]));
    const wide = cam.r > 6.6 ? Math.asin(Math.min(1, ((reach / Math.sqrt(1 - 1 / reach)) * Math.sqrt(1 - 1 / cam.r)) / cam.r)) : Math.PI;
    gl.uniform4fv(at.uBox, name.box);
    gl.uniform4f(at.uSpan, name.start, name.end, showName ? 1 : 0, wide);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE, gl.ZERO, gl.ONE);
    ({ p, at } = this.star);
    gl.useProgram(p);
    this.light(at, cam, tan);
    gl.uniform1f(at.uDot, Math.max(1.8, main.h / 330));
    gl.uniform1f(at.uBoost, 1.5 * cam.blue);
    gl.bindVertexArray(this.starVao);
    gl.drawArraysInstanced(gl.POINTS, 0, this.stars, 2);
    gl.disable(gl.BLEND);

    if (layers.length) {
      gl.clear(gl.DEPTH_BUFFER_BIT);
      for (const layer of layers) layer(frame);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
    }

    gl.bindVertexArray(this.empty);
    ({ p, at } = this.down);
    gl.useProgram(p);
    let from = main;
    blur.forEach((to, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      this.bind(0, T, from.tex, at.uTex);
      gl.uniform1f(at.uFirst, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = to;
    });
    ({ p, at } = this.up);
    gl.useProgram(p);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = blur.length - 1; i > 0; i--) {
      const to = blur[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      this.bind(0, T, blur[i].tex, at.uTex);
      gl.uniform1f(at.uGain, 0.8);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (finish && finish.shader !== this.finishSource) {
      this.finishSource = finish.shader;
      this.finish = program(gl, S.QUAD, finish.shader);
    }
    ({ p, at } = this.finish);
    gl.useProgram(p);
    this.bind(0, T, main.tex, at.uTex);
    this.bind(1, T, blur[0].tex, at.uBloom);
    gl.uniform1f(at.uFade, fade);
    gl.uniform1f(at.uSeed, (time * 60) % 100);
    if (finish) finish.uniforms(gl, at);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
