// The bench: a second stage for experiments that do not need the arena. It takes over the game view, draws an "off" and an "on"
// picture with raw WebGPU, times every pass on the real GPU, and lays handles and notes over the top.
import { Timer, BU, TU } from './gpu.js';
import { BENCHES } from './benches.js';
const HEAD = /* wgsl */`struct FS { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> FS { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return FS(vec4f(p * 2 - 1, 0, 1), vec2f(p.x, 1 - p.y)); }
`;
export const LIB = /* wgsl */`@group(0) @binding(0) var<uniform> U: array<vec4f, 32>;
const PI = 3.14159265;
fn enc(c: vec3f) -> vec3f { let x = clamp(c, vec3f(0), vec3f(1)); return select(1.055 * pow(x, vec3f(1 / 2.4)) - 0.055, x * 12.92, x < vec3f(0.0031308)); }
fn dec(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c < vec3f(0.04045)); }
fn heat(t: f32) -> vec3f { let x = clamp(t, 0, 1); return clamp(vec3f(x * 2.6, x * 2.6 - 1.0, x * 3.2 - 2.2), vec3f(0), vec3f(1)); }
fn rnd2(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hue(h: f32) -> vec3f { return 0.25 + 0.75 * clamp(abs(fract(h + vec3f(0, 0.667, 0.333)) * 6 - 3) - 1, vec3f(0), vec3f(1)); }
fn spin2(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
`;
const SHOW = /* wgsl */`@group(0) @binding(1) var left: texture_2d<f32>;
@group(0) @binding(2) var right: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { let p = vec2i(i.pos.xy); let l = textureLoad(left, p, 0); let r = textureLoad(right, p, 0); if (U[0].y > 0.5) { return vec4f(heat(length(l.rgb - r.rgb) * 3), 1); } if (abs(i.pos.x - U[0].x) < U[0].z) { return vec4f(1); } return select(l, r, i.pos.x > U[0].x); }`;
export const INK = { blue: '#6fb0ff', aqua: '#6fe9dc', white: '#f2f8ff', gold: '#ffc861', red: '#ff8f84', dim: 'rgba(180,200,222,.75)' };
export class Bench {
  constructor(app, canvas, ink) {
    const g = this.g = app.g; this.app = app; this.d = g.device; this.head = HEAD + LIB; this.c = canvas; this.k = ink; this.x = ink.getContext('2d'); this.fmt = navigator.gpu.getPreferredCanvasFormat(); this.timer = new Timer(g); this.pipes = new Map(); this.mods = new Map(); this.free = []; this.used = []; this.pend = {}; this.out = {}; this.cpu = { A: {}, B: {} }; this.t = 0; this.n = 0; this.mouse = null; this.inst = null; this.watch();
    new ResizeObserver(es => { const b = es[0].devicePixelContentBoxSize?.[0]; this.exact = b ? [b.inlineSize, b.blockSize] : null; }).observe(canvas);
  }
  get on() { return !!this.inst; }
  start(name) { this.stop(); this.ctx ||= (() => { const c = this.c.getContext('webgpu'); c.configure({ device: this.d, format: this.fmt, alphaMode: 'opaque' }); return c; })(); this.c.hidden = this.k.hidden = false; this.timer.reset(); this.cpu = { A: {}, B: {} }; this.t = 0; this.n = 0; this.name = name; this.inst = BENCHES[name](this) || {}; }
  stop() { this.walker = null; if (!this.inst) return; this.inst.end?.(); this.inst = null; this.c.hidden = this.k.hidden = true; }
  opts(side) { return side === 'A' ? { ...this.app.X, ...this.app.Xoff } : this.app.X; }
  // ---------- pointer ----------
  watch() {
    const k = this.k, at = e => { const b = k.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top, w: b.width, h: b.height, u: (e.clientX - b.left) / b.width, v: (e.clientY - b.top) / b.height, e }; }; let drag = null;
    const near = p => (this.hs || []).filter(h => Math.hypot(h.x - p.x, h.y - p.y) < (h.r || 13) + 7).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const split = p => this.app.show === 'split' && Math.abs(p.u - this.app.split) * p.w < 9;
    k.addEventListener('pointerdown', e => { const p = at(e), h = near(p); this.mouse = p; k.setPointerCapture(e.pointerId); if (h) drag = { h }; else if (split(p)) drag = { split: 1 }; else drag = { own: this.inst?.down?.(p) !== false }; });
    k.addEventListener('pointermove', e => { const p = at(e), q = this.mouse; this.mouse = p; if (!drag) { const h = near(p); this.hot = h?.id; k.style.cursor = h ? 'grab' : split(p) ? 'ew-resize' : this.inst?.cursor || 'default'; return; } p.dx = p.x - (q?.x ?? p.x); p.dy = p.y - (q?.y ?? p.y); if (drag.h) drag.h.drag(p); else if (drag.split) this.app.split = Math.min(.98, Math.max(.02, p.u)); else if (drag.own) this.inst?.drag?.(p); });
    const up = e => { if (drag?.own) this.inst?.up?.(at(e)); drag = null; }; k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up); k.addEventListener('pointerleave', () => { if (!drag) { this.mouse = null; this.hot = null; } }); k.addEventListener('wheel', e => { if (this.inst?.wheel) { e.preventDefault(); this.inst.wheel(e.deltaY); } }, { passive: false });
  }
  // ---------- small WebGPU helpers ----------
  module(code) { let m = this.mods.get(code); if (!m) this.mods.set(code, m = this.d.createShaderModule({ code })); return m; }
  pipe(code, o = {}) { // render pipeline, cached by source and options
    const key = JSON.stringify(o) + code; let p = this.pipes.get(key); if (p) return p; const m = this.module(code), blend = { add: { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } }, over: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }[o.blend];
    p = this.d.createRenderPipeline({ layout: this.d.createPipelineLayout({ bindGroupLayouts: [this.g.layout(o.spec || 'u')] }), vertex: { module: m, entryPoint: o.vs || 'vs' }, fragment: { module: m, entryPoint: o.fs || 'fs', targets: [{ format: o.fmt || 'rgba8unorm', blend }] }, primitive: { topology: o.topo || 'triangle-list', cullMode: o.cull || 'none' }, multisample: { count: o.samples || 1 }, depthStencil: o.depth ? { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } : undefined }); this.pipes.set(key, p); return p;
  }
  comp(code, spec, entry = 'main') { const key = 'c' + entry + spec + code; let p = this.pipes.get(key); if (!p) this.pipes.set(key, p = this.d.createComputePipeline({ layout: this.d.createPipelineLayout({ bindGroupLayouts: [this.g.layout(spec)] }), compute: { module: this.module(code), entryPoint: entry } })); return p; }
  u(a) { const b = this.free.pop() || this.g.buf(512, BU.UNIFORM, 'bench'); this.used.push(b); this.d.queue.writeBuffer(b, 0, a instanceof Float32Array ? a : new Float32Array(a)); return b; }
  bind(spec, ...r) { return this.g.bind(spec, ...r); }
  mark(side, name, extra) { return this.timer.mark(side, name, extra); }
  tex(key, w, h, fmt = 'rgba16float', use = 0, samples = 1) { w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h)); const k = [w, h, fmt, use, samples].join(), T = this.texs ||= {}; let e = T[key]; if (!e || e.k !== k) { const old = e?.t; if (old) setTimeout(() => old.destroy(), 600); const t = this.d.createTexture({ size: [w, h], format: fmt, sampleCount: samples, usage: TU.RENDER_ATTACHMENT | (samples > 1 ? 0 : TU.TEXTURE_BINDING | TU.COPY_SRC) | use }); e = T[key] = { k, t, view: t.createView(), w, h, fresh: true }; } return e; }
  // one triangle that covers the target; U is always binding 0
  fx(enc, side, name, to, code, u, spec = 'u', res = [], o = {}) { const p = this.pipe(HEAD + LIB + code, { spec, fmt: o.fmt || 'rgba8unorm', blend: o.blend, fs: o.fs }), r = enc.beginRenderPass({ colorAttachments: [{ view: to.view || to, loadOp: o.load ? 'load' : 'clear', storeOp: 'store' }], timestampWrites: name ? this.mark(side, name, o.debug) : undefined }); r.setPipeline(p); r.setBindGroup(0, this.bind(spec, this.u(u), ...res)); r.draw(3); r.end(); }
  cs(enc, side, name, code, spec, res, n, o = {}) { const p = this.comp(code, spec, o.entry), c = enc.beginComputePass({ timestampWrites: name ? this.mark(side, name, o.debug) : undefined }); c.setPipeline(p); c.setBindGroup(0, this.bind(spec, ...res)); c.dispatchWorkgroups(...n); c.end(); }
  read(enc, key, src, size, cb) { if (this.pend[key]) return; const b = this.d.createBuffer({ size, usage: BU.MAP_READ | BU.COPY_DST }), inst = this.inst; enc.copyBufferToBuffer(src, 0, b, 0, size); this.pend[key] = true; this.after.push(() => b.mapAsync(1).then(() => { const x = b.getMappedRange().slice(0); b.destroy(); this.pend[key] = false; if (this.inst === inst) cb(x); }).catch(() => { this.pend[key] = false; })); }
  // ---------- one frame ----------
  frame(dt) {
    const a = this.app, dpr = Math.min(devicePixelRatio || 1, 2) * (a.quality || 1), w = Math.max(16, this.exact && a.quality === 1 && devicePixelRatio <= 2 ? this.exact[0] : Math.round(this.c.clientWidth * dpr)), h = Math.max(16, this.exact && a.quality === 1 && devicePixelRatio <= 2 ? this.exact[1] : Math.round(this.c.clientHeight * dpr)); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } this.w = w; this.h = h;
    if (a.paused) dt = 0; this.t += dt; this.n++; const enc = this.enc = this.d.createCommandEncoder(), I = this.inst, show = I.solo ? 'on' : a.show, sides = show === 'on' ? ['B'] : show === 'off' ? ['A'] : ['A', 'B']; this.after = []; this.timer.begin(); I.tick?.(enc, dt, sides); for (const s of sides) { this.out[s] = this.tex('out' + s, w, h, 'rgba8unorm'); I.draw?.(enc, s, this.opts(s), this.out[s], dt); }
    const L = this.out[sides[0]], R = this.out[sides.at(-1)], to = this.target || this.ctx.getCurrentTexture().createView(); this.fx(enc, 'B', null, to, SHOW, [sides.length > 1 ? a.split * w : -9, show === 'diff' ? 1 : 0, sides.length > 1 && show !== 'diff' ? dpr : 0, 0], 'u tex tex', [L.view, R.view], { fmt: this.targetFmt || this.fmt });
    const done = this.timer.resolve(enc), t0 = performance.now(); this.d.queue.submit([enc.finish()]); done?.(); for (const f of this.after) f(); const used = this.used; this.used = []; a.inflight = (a.inflight || 0) + 1; this.d.queue.onSubmittedWorkDone().then(() => { a.inflight--; this.free.push(...used); if (!this.timer.on) this.timer.take([{ view: sides.at(-1), name: 'Whole frame (estimate)' }], [0n, BigInt(Math.round((performance.now() - t0) * 1e6))]); });
    this.paint();
  }
  paint() {
    const k = this.k, x = this.x, d = Math.min(devicePixelRatio || 1, 2), w = k.clientWidth, h = k.clientHeight; if (k.width !== Math.round(w * d) || k.height !== Math.round(h * d)) { k.width = Math.round(w * d); k.height = Math.round(h * d); } x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); x.font = '500 13px Geist, Inter, system-ui, sans-serif'; x.lineCap = x.lineJoin = 'round'; x.textBaseline = 'middle'; this.hs = this.inst.handles?.(w, h) || []; this.inst.ink?.(x, w, h); for (const q of this.hs) this.knob(q);
  }
  // ---------- drawing over the picture ----------
  knob(h) { const x = this.x, r = h.r || 11, hot = this.hot === h.id; x.save(); x.shadowColor = h.ink || INK.blue; x.shadowBlur = hot ? 22 : 12; x.beginPath(); x.arc(h.x, h.y, r * (hot ? 1.15 : 1), 0, 7); x.fillStyle = 'rgba(10,26,46,.72)'; x.fill(); x.lineWidth = 2.5; x.strokeStyle = h.ink || INK.blue; x.stroke(); x.beginPath(); x.arc(h.x, h.y, 2.6, 0, 7); x.fillStyle = '#fff'; x.fill(); x.restore(); if (h.label) this.tag(h.label, h.x + r + 8, h.y); }
  tag(t, X, Y, o = {}) { const x = this.x; x.font = `${o.bold ? 600 : 500} ${o.size || 13}px Geist, Inter, system-ui, sans-serif`; const w = x.measureText(t).width + 16, h = (o.size || 13) + 11; if (o.center) X -= w / 2; if (o.right) X -= w; X = Math.max(6, Math.min(X, this.k.clientWidth - w - 6)); Y = Math.max(h / 2 + 4, Math.min(Y, this.k.clientHeight - h / 2 - 4)); x.fillStyle = 'rgba(10,24,40,.84)'; x.beginPath(); x.roundRect(X, Y - h / 2, w, h, 4); x.fill(); if (o.ink) { x.fillStyle = o.ink; x.fillRect(X, Y - h / 2 + 3, 2.5, h - 6); } x.fillStyle = '#fff'; x.fillText(t, X + 8, Y + .5); return w; }
  line(a, b, ink = INK.blue, w = 1.5, al = 1, dash) { const x = this.x; x.save(); x.globalAlpha = al; x.setLineDash(dash || []); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.lineWidth = w; x.strokeStyle = ink; x.stroke(); x.restore(); }
  ring(X, Y, r, ink = INK.blue, w = 1.5, al = 1, fill) { const x = this.x; x.save(); x.globalAlpha = al; x.beginPath(); x.arc(X, Y, Math.max(0, r), 0, 7); if (fill) { x.fillStyle = fill; x.fill(); } x.lineWidth = w; x.strokeStyle = ink; x.stroke(); x.restore(); }
  // tests: the finished picture as a texture
  async grab(again) { const w = this.w, h = this.h, t = this.g.tex(w, h, 'rgba8unorm', TU.RENDER_ATTACHMENT | TU.COPY_SRC); this.target = t.createView(); this.targetFmt = 'rgba8unorm'; this.frame(0); this.target = this.targetFmt = null; return !again && (this.w !== w || this.h !== h) ? this.grab(1) : t; }
}
