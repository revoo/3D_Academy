// Runs GLSL the way Shadertoy does: one function, called for every pixel. All pictures of the shader part come out of the one hidden canvas here.
import { trace, live, plain, endless } from './glsl.js';
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec3 iResolution; uniform float iTime, iTimeDelta, iFrameRate, iSampleRate; uniform int iFrame; uniform vec4 iMouse, iDate; uniform sampler2D iChannel0, iChannel1, iChannel2, iChannel3; uniform vec3 iChannelResolution[4]; uniform float iChannelTime[4];
uniform vec4 K[72], _at, _pr; uniform int _k; uniform float _n; out vec4 _o; vec4 _cap = vec4(0); int _kd = 0;
#line 1
`, TAIL = `
vec3 _see() { if (_kd == 0) return vec3(.05, .08, .12); if (_kd == 1) { float v = _cap.x; if (!(v == v)) return vec3(1, 0, 1); return v < 0. ? mix(vec3(.13, .03, .04), vec3(1, .42, .36), min(-v, 1.)) : v > 1. ? mix(vec3(1, .97, .88), vec3(1, .68, .12), min((v - 1.) * .6 + .25, 1.)) : vec3(v); } if (_kd == 2) return vec3(max(_cap.xy, 0.), max(0., -min(_cap.x, _cap.y)) * .65); return _cap.rgb; }
void main() { vec4 c = vec4(0, 0, 0, 1); mainImage(c, (gl_FragCoord.xy - _at.xy) * _at.z + _pr.xy); if (_k == -2) _o = c; else if (_k == -1) _o = vec4(c.rgb, 1); else if (_at.w > .5) _o = _kd == 0 ? vec4(0, 0, 0, -12345) : _cap; else _o = vec4(clamp(_see(), 0., 1.), 1); }`;
const VS = '#version 300 es\nvoid main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }';
export class GL {
  constructor() {
    const c = this.c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = this.g = c.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' }); this.ok = !!g; if (!g) return;
    c.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; }); c.addEventListener('webglcontextrestored', () => { this.init(); this.lost = false; this.back?.(); }); this.init();
  }
  init() { const g = this.g; this.cache = new Map(); this.gen = (this.gen || 0) + 1; this.float = !!g.getExtension('EXT_color_buffer_float'); g.getExtension('OES_texture_float_linear'); this.par = g.getExtension('KHR_parallel_shader_compile'); this.vs = g.createShader(g.VERTEX_SHADER); g.shaderSource(this.vs, VS); g.compileShader(this.vs); this.vao = g.createVertexArray(); g.bindVertexArray(this.vao); this.black = this.target(1, 1, true); }
  room(w, h) { const c = this.c; if (c.width < w || c.height < h) { c.width = Math.max(c.width, Math.ceil(w / 64) * 64); c.height = Math.max(c.height, Math.ceil(h / 64) * 64); } }
  async compile(src) { // { p, loc } or { log }
    if (this.lost) return { log: 'ERROR: 0:1: \'\' : the graphics card is starting again' }; const old = this.cache.get(src); if (old) return old; const g = this.g, gen = this.gen, f = g.createShader(g.FRAGMENT_SHADER), p = g.createProgram(); g.shaderSource(f, HEAD + src + TAIL); g.compileShader(f); g.attachShader(p, this.vs); g.attachShader(p, f); g.linkProgram(p);
    if (this.par) while (!g.isContextLost() && !g.getProgramParameter(p, this.par.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 8)); if (gen !== this.gen || g.isContextLost()) return { log: 'lost' };
    if (!g.getProgramParameter(p, g.LINK_STATUS)) { const log = g.getShaderInfoLog(f) || g.getProgramInfoLog(p) || 'failed'; g.deleteShader(f); g.deleteProgram(p); const r = { log }; return r; }
    g.deleteShader(f); const loc = {}; for (const n of ['iResolution', 'iTime', 'iTimeDelta', 'iFrameRate', 'iSampleRate', 'iFrame', 'iMouse', 'iDate', 'iChannel0', 'iChannel1', 'iChannel2', 'iChannel3', 'iChannelResolution', 'K', '_at', '_pr', '_k', '_n']) loc[n] = g.getUniformLocation(p, n); const r = { p, loc }; this.cache.set(src, r); if (this.cache.size > 90) { const [k, v] = this.cache.entries().next().value; this.cache.delete(k); setTimeout(() => { if (gen === this.gen && ![...this.cache.values()].includes(v)) g.deleteProgram(v.p); }, 5000); } return r;
  }
  target(w, h, float) { const g = this.g, t = g.createTexture(), f = g.createFramebuffer(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, float ? this.float ? g.RGBA16F : g.RGBA8 : g.RGBA8, w, h); for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.clearColor(0, 0, 0, 0); g.disable(g.SCISSOR_TEST); g.clear(g.COLOR_BUFFER_BIT); g.bindFramebuffer(g.FRAMEBUFFER, null); return { t, f, w, h, free() { g.deleteTexture(t); g.deleteFramebuffer(f); } }; }
  precise(w, h) { const g = this.g, t = g.createTexture(), f = g.createFramebuffer(); g.bindTexture(g.TEXTURE_2D, t); g.texStorage2D(g.TEXTURE_2D, 1, this.float ? g.RGBA32F : g.RGBA8, w, h); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0); g.bindFramebuffer(g.FRAMEBUFFER, null); return { t, f, w, h }; }
  // one rectangle of one program. o: { x, y, w, h, res, fbo, k, raw, scale, from } ; e: { time, dt, frame, mouse, K, ch, n }
  draw(P, o, e) {
    const g = this.g, L = P.loc, R = o.res; g.bindFramebuffer(g.FRAMEBUFFER, o.fbo || null); g.viewport(o.x || 0, o.y || 0, o.w, o.h); g.useProgram(P.p); g.disable(g.BLEND); const s = o.scale || 1, d = new Date();
    g.uniform3f(L.iResolution, R[0], R[1], 1); g.uniform1f(L.iTime, e.time); g.uniform1f(L.iTimeDelta, e.dt || 1 / 60); g.uniform1f(L.iFrameRate, 60); g.uniform1f(L.iSampleRate, 44100); g.uniform1i(L.iFrame, e.frame | 0); const m = e.mouse || [0, 0, 0, 0]; g.uniform4f(L.iMouse, ...m); g.uniform4f(L.iDate, d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()); if (L.K && e.K) g.uniform4fv(L.K, e.K); g.uniform4f(L._at, o.x || 0, o.y || 0, s, o.raw ? 1 : 0); g.uniform4f(L._pr, ...(o.from || [0, 0]), 0, 0); g.uniform1i(L._k, o.k ?? -1); g.uniform1f(L._n, e.n || 0);
    for (let i = 0; i < 4; i++) { g.activeTexture(g.TEXTURE0 + i); const t = (!i && e.ch) || this.black; g.bindTexture(g.TEXTURE_2D, t.t); g.uniform1i(L['iChannel' + i], i); } g.uniform3fv(L.iChannelResolution, new Float32Array(12).map((_, i) => i % 3 === 2 ? 1 : i < 3 && e.ch ? (i ? e.ch.h : e.ch.w) : 1)); g.drawArrays(g.TRIANGLES, 0, 3);
  }
  read(T, w, h, float) { const g = this.g, a = float && this.float ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4); g.bindFramebuffer(g.FRAMEBUFFER, T.f); g.readPixels(0, 0, w, h, g.RGBA, float && this.float ? g.FLOAT : g.UNSIGNED_BYTE, a); g.bindFramebuffer(g.FRAMEBUFFER, null); return a; }
}
let one = null; export const gl = () => one ||= new GL();
// ---------- a shader with everything it needs: its picture, an optional memory, and the version that can be looked into ----------
export class Sketch {
  constructor() { this.src = { image: '', memory: null }; this.P = {}; this.job = 0; this.lines = {}; this.problems = []; }
  get ready() { return !!this.P.image; }
  // o.num = { tab, line, from, to }: that one number becomes a dial for as long as it is being dragged
  async set(src, o = {}) {
    const G = gl(), job = ++this.job, tabs = src.memory != null ? ['memory', 'image'] : ['image'], N = {}, T = {}, L = {}; let problems = []; const put = o.num;
    for (const k of tabs) { let s = src[k]; if (put?.tab === k) { const l = s.split('\n'); l[put.line] = l[put.line].slice(0, put.from) + '_n' + l[put.line].slice(put.to); s = l.join('\n'); } const run = live(s), e = endless(run); if (e >= 0) { problems.push({ tab: k, line: e, say: 'This loop has no end, and that can freeze a graphics card. Give it a number of rounds.' }); continue; } const p = await G.compile(run); if (job !== this.job) return null; if (p.log) { if (p.log === 'lost') return null; problems.push(...plain(p.log, s).map(q => ({ ...q, tab: k }))); continue; } N[k] = p; if (o.look !== false) { let t; try { t = trace(run); } catch { t = null; } if (t) { const q = await G.compile(t.code); if (job !== this.job) return null; if (!q.log) { T[k] = q; L[k] = t.lines; } else if (globalThis.TRACE) console.log('trace', q.log, t.code); } } }
    if (problems.length) { if (!put) this.problems = problems; return problems; } if (!put) { this.src = { ...src }; this.problems = []; } this.P = N; this.T = T; this.lines = L; this.gen = G.gen; return [];
  }
  memory(R) { const G = gl(); if (!this.P.memory) { if (this.mem) { this.mem.forEach(m => m.free()); this.mem = null; } return null; } if (!this.mem || this.mem[0].w !== R[0] || this.mem[0].h !== R[1] || this.memGen !== G.gen) { this.mem?.forEach(m => m.free()); this.mem = [G.target(R[0], R[1], true), G.target(R[0], R[1], true)]; this.memGen = G.gen; this.frame = 0; } return this.mem; }
  forget() { this.mem?.forEach(m => m.free()); this.mem = null; this.frame = 0; }
  step(R, e) { const m = this.memory(R); this.frame = (this.frame || 0); if (m) { gl().draw(this.P.memory, { w: R[0], h: R[1], res: R, fbo: m[1].f, k: -2 }, { ...e, frame: this.frame, ch: m[0] }); m.reverse(); } this.frame++; }
  env(e) { return { ...e, frame: Math.max(0, (this.frame || 1) - 1), ch: this.P.memory ? this.mem?.[0] : null }; }
  picture(o, e) { gl().draw(this.P.image, o, this.env(e)); }
  inside(tab, line, o, e) { const P = this.T?.[tab]; if (!P) return false; const E = this.env(e); if (tab === 'memory' && this.mem) E.ch = this.mem[1]; gl().draw(P, { ...o, k: line }, E); return true; }
  end() { this.job++; this.forget(); }
}
// ---------- are two shaders drawing the same thing? ----------
const W = 160, H = 90; let judgeT = null, judgeGen = 0; export const TIMES = [.35, 1.6, 4.1];
export function frames(S, o = {}) { const G = gl(); if (!judgeT || judgeGen !== G.gen) { judgeT = G.target(W, H); judgeGen = G.gen; } const out = [], R = [W, H]; for (const [i, t] of (o.times || TIMES).entries()) { const mouse = o.mouse ? [o.mouse[i % o.mouse.length][0] * W, o.mouse[i % o.mouse.length][1] * H, 1, 1] : [0, 0, 0, 0], e = { time: t, K: o.K, mouse }; if (S.P.memory) { S.forget(); for (let f = 0; f < (o.frames || 40); f++) S.step(R, { ...e, time: t + f / 60 }); } S.picture({ w: W, h: H, res: R, fbo: judgeT.f }, e); out.push(G.read(judgeT, W, H)); } if (S.P.memory) S.forget(); return out; }
export function alike(A, B) { // 0 to 1. Counts wrong pixels against the part of the target that shows something, so a small shape on black is not a free pass
  let worst = 1; for (let f = 0; f < A.length; f++) {
    const a = A[f], b = B[f], seen = new Map(), key = i => (a[i] >> 4) << 8 | (a[i + 1] >> 4) << 4 | a[i + 2] >> 4; for (let i = 0; i < a.length; i += 4) seen.set(key(i), (seen.get(key(i)) || 0) + 1); const common = [...seen].sort((p, q) => q[1] - p[1])[0][0]; let wrong = 0, n = 0, busy = 0;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const at = (y * W + x) * 4; let far = 0; for (let c = 0; c < 3; c++) { let s = 0; for (const o of [0, -4, 4, -W * 4, W * 4]) s += a[at + c + o] - b[at + c + o]; far = Math.max(far, Math.abs(s / 5)); } n++; if (key(at) !== common) busy++; wrong += far < 9 ? 0 : far > 40 ? 1 : (far - 9) / 31; }
    worst = Math.min(worst, Math.max(0, 1 - wrong / Math.max(n * .1, busy)));
  } return worst;
}
export async function compare(srcA, srcB, o) { const a = new Sketch(), b = new Sketch(); const p = await a.set(srcA, { look: false }), q = await b.set(srcB, { look: false }); if (!p || !q || p.length || q.length) return { near: 0, bad: [...(p || []), ...(q || [])] }; const r = alike(frames(a, o), frames(b, o)); a.end(); b.end(); return { near: r }; }
export const PASS = .95;
