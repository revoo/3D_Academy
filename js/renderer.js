// One frame, start to finish. Read render() first: it is the list of passes in order.
import { m4, v3, frustumPlanes, sphereVisible, clamp } from './math.js';
import { BU, TU, Timer } from './gpu.js';
import { STRIDE } from './geometry.js';
import { compose, PROGRAMS, POST, OWN } from './shaders.js';
import { MATS, CAP, INST, BONES_TOTAL, BAKED, JN, MAXBOTS } from './scene.js';
import { SHADER_VIEWS } from './settings.js';
import { NODE_WORDS, TRI_WORDS } from './bvh.js';
import { Taps, BW, BH } from './taps.js';

const G0 = 'u ro ro ro ro ro u', G1 = 'dyn', G2 = 'arr arr arr samp darr cmp tex tex samp darr cube tex tex fro arr', TG = 'ro ro arr u', P0 = 'u dyn samp';
const HDR = 'rgba16float', LDR = 'rgba8unorm', RT = TU?.RENDER_ATTACHMENT, TB = TU?.TEXTURE_BINDING, CS = TU?.COPY_SRC;
const VBUF = { arrayStride: STRIDE * 4, attributes: [['float32x3', 0], ['float32x3', 12], ['float32x2', 24], ['float32x4', 32], ['unorm8x4', 48], ['uint8x4', 52], ['unorm8x4', 56]].map(([format, offset], shaderLocation) => ({ format, offset, shaderLocation })) };
const VSMALL = { arrayStride: 28, attributes: [['float16x4', 0], ['snorm16x2', 8], ['float16x2', 12], ['snorm8x4', 16], ['unorm8x4', 20], ['uint8x4', 24]].map(([format, offset], shaderLocation) => ({ format, offset, shaderLocation })) };
export const BPP = { rgba16float: 8, rgba8unorm: 4, 'rgba8unorm-srgb': 4, rg16float: 4, r16float: 2, r32float: 4, r8unorm: 1, depth32float: 4, depth16unorm: 2, rgb10a2unorm: 4, rg11b10ufloat: 4 };
const CULLG = 'ro ro ro rw rw utex u';
const SRCA = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
const OVER = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }, ADD = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
export const TEXN = 512, LAYERS = 10; // layer 8 is the big screen, layer 9 is for a model you bring
// the steps that work on the picture, in their usual order, and the ones that only add a layer to it
export const CHAIN = ['ssr', 'fog', 'smoke', 'taa', 'bloom', 'tone', 'fxaa', 'fun'], LAYS = ['fog', 'smoke', 'bloom'];
export const SCREENS = 3, SCW = 512, SCH = 288; // free play: cameras whose picture can be shown on a screen in the arena
export const OWNNAME = k => 'Your pass ' + k.slice(3);
const PSLOT = 256, IDCAP = 400000, QCAP = 4096;
let rid = 0; const idOf = o => (o.__id ||= ++rid);

export class View {
  constructor(tag) { this.tag = tag; this.t = {}; this.hist = 0; this.histOK = false; this.vis = new Uint8Array(CAP).fill(1); this.cpu = 0; this.stats = {}; this.events = []; this.overdraw = 0; this.ray = null; }
}
export class Renderer {
  constructor(g, scene, canvas) {
    Object.assign(this, { g, scene, canvas }); const d = g.device; this.d = d;
    this.ctx = canvas.getContext('webgpu'); this.fmt = navigator.gpu.getPreferredCanvasFormat(); this.ctx.configure({ device: d, format: this.fmt, alphaMode: 'opaque' });
    this.timer = new Timer(g); this.views = { A: new View('A'), B: new View('B') }; this.modules = {}; this.pipes = new Map(); this.binds = new Map(); this.lines = []; this.frame = 0; this.pending = {};
    const pk = scene.M.pack(); this.vb = g.bufOf(pk.verts, BU.VERTEX | BU.STORAGE, 'vertices'); this.ib = g.bufOf(pk.index, BU.INDEX | BU.STORAGE, 'indices'); this.geoBytes = pk.verts.byteLength + pk.index.byteLength; this.vbSmall = g.bufOf(scene.M.packSmall(), BU.VERTEX, 'small vertices'); this.sizes = new WeakMap();
    this.inst = g.bufOf(scene.inst, BU.STORAGE, 'instances'); this.ids = new Uint32Array(IDCAP); this.idBuf = g.buf(IDCAP * 4, BU.STORAGE, 'draw ids'); this.boneBuf = g.buf(BONES_TOTAL * 64, BU.STORAGE, 'bones'); g.q.writeBuffer(this.boneBuf, 0, scene.bones);
    this.lightBuf = g.buf(scene.lightData.byteLength, BU.STORAGE, 'lights'); const mt = new Float32Array(64 * 8); MATS.forEach((m, i) => mt.set(m, i * 8)); this.matBuf = g.bufOf(mt, BU.UNIFORM, 'materials');
    this.pdata = new Float32Array(PSLOT * 512); this.pbuf = g.buf(this.pdata.byteLength, BU.UNIFORM, 'pass data'); this.lineBuf = g.buf(28 * 60000, BU.VERTEX, 'lines');
    for (const v of Object.values(this.views)) this.ready(v);
    const S = o => d.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', ...o });
    this.samplers = { nearest: S({ lodMaxClamp: 0 }), linear: S({ magFilter: 'linear', minFilter: 'linear', lodMaxClamp: 0 }), mips: S({ magFilter: 'linear', minFilter: 'linear' }), trilinear: S({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' }), aniso: S({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 16 }) };
    this.clampS = d.createSampler({ magFilter: 'linear', minFilter: 'linear' }); this.cmpS = d.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
    this.black = g.tex(1, 1, HDR, TB); this.white = g.tex(1, 1, 'r8unorm', TB | TU.COPY_DST); g.q.writeTexture({ texture: this.white }, new Uint8Array([255]), {}, [1, 1]);
    this.noDepth = g.tex(1, 1, 'depth32float', TB | RT); this.noShadow = g.tex(1, 1, 'depth32float', TB | RT); this.noShadowView = this.noShadow.createView({ dimension: '2d-array' });
    const e = d.createCommandEncoder(); for (const t of [this.noDepth, this.noShadow]) e.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: t.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } }).end(); g.q.submit([e.finish()]);
    this.gi = g.buf(14848 * 16, BU.STORAGE, 'baked light'); this.bakeN = 0; this.bakeKey = ''; this.probeTex = d.createTexture({ size: [128, 128, 6], format: HDR, usage: TB | RT | TU.STORAGE_BINDING, mipLevelCount: 8 }); this.probeCube = this.probeTex.createView({ dimension: 'cube' }); this.probeKey = '';
    this.makeTextures(); this.taps = new Taps(this); this.tweak = new Float32Array(64).fill(1); this.knobs = new Float32Array(56); this.air = new Float32Array(40); this.shot = new Float32Array(32); this.own = {}; this.cams = []; this.noScreens = g.tex(1, 1, 'rgba8unorm', TB).createView({ dimension: '2d-array' }); this.hooked = true; this.blackV = this.black.createView();
  }
  ready(v) { const { g } = this; v.fu = new Float32Array(1024); v.frame = g.buf(4096, BU.UNIFORM, 'frame ' + v.tag); v.clusters = g.buf(16 * 9 * 24 * 128 * 4, BU.STORAGE, 'clusters'); v.quads = g.buf(4000 * 64, BU.STORAGE, 'quads'); v.boxes = g.buf(QCAP * 24, BU.VERTEX, 'boxes'); v.sums = g.buf(16, BU.STORAGE | BU.COPY_SRC); v.rstats = g.buf(16, BU.STORAGE | BU.COPY_SRC); return v; }
  // ---------- shaders and pipelines ----------
  module(name) {
    if (!this.modules[name]) { const { code, map } = compose(name, this.nonce); this.modules[name] = { m: this.d.createShaderModule({ code, label: name }), code, map, names: new Set([...code.matchAll(/^override (\w+)/gm)].map(x => x[1])) }; }
    return this.modules[name];
  }
  users(mod) { return [...Object.keys(PROGRAMS), ...POST, 'cluster', ...Object.keys(OWN)].filter(p => compose(p).map.some(x => x.module === mod)); }
  // Compile an edited module everywhere it is used. Keeps the old one if there is an error.
  freshShaders() { this.nonce = (this.nonce || 0) + 1; this.modules = {}; this.pipes.clear(); } // forces a genuine recompile, for the stutter lesson
  async recompile(mod) {
    if (mod === 'texgen') { const { code } = compose('texgen'), m = this.d.createShaderModule({ code }), info = await m.getCompilationInfo(), bad = info.messages.filter(x => x.type === 'error').map(x => ({ module: 'texgen', line: x.lineNum, text: x.message })); if (!bad.length) { delete this.modules.texgen; this.makeTextures(); this.bcMaps = null; this.mapCache = {}; this.binds.clear(); } return bad; }
    const names = this.users(mod), errs = [], fresh = {};
    for (const n of names) {
      const { code, map } = compose(n, this.nonce); this.d.pushErrorScope('validation'); const m = this.d.createShaderModule({ code, label: n }); const info = await m.getCompilationInfo(); await this.d.popErrorScope();
      for (const x of info.messages) if (x.type === 'error') { const where = [...map].reverse().find(q => q.start <= x.lineNum) || map[0]; errs.push({ module: where.module, line: x.lineNum - where.start + 1, text: x.message }); }
      fresh[n] = { m, code, map, names: new Set([...code.matchAll(/^override (\w+)/gm)].map(x => x[1])) };
      if (errs.length) break;
    }
    if (!errs.length) { Object.assign(this.modules, fresh); for (const k of [...this.pipes.keys()]) if (names.includes(k.split('|')[0])) this.pipes.delete(k); }
    return errs;
  }
  async recompileAll(mods) { // several edited modules at once: every program that uses any of them is built a single time
    const names = [...new Set(mods.flatMap(m => this.users(m)))], errs = [], fresh = {}; await Promise.all(names.map(async n => { const { code, map } = compose(n, this.nonce); this.d.pushErrorScope('validation'); const m = this.d.createShaderModule({ code, label: n }), scope = this.d.popErrorScope(), info = await m.getCompilationInfo(); await scope; for (const x of info.messages) if (x.type === 'error') { const w = [...map].reverse().find(q => q.start <= x.lineNum) || map[0]; errs.push({ module: w.module, line: x.lineNum - w.start + 1, text: x.message }); } fresh[n] = { m, code, map, names: new Set([...code.matchAll(/^override (\w+)/gm)].map(x => x[1])) }; }));
    if (!errs.length) { Object.assign(this.modules, fresh); for (const k of [...this.pipes.keys()]) if (names.includes(k.split('|')[0])) this.pipes.delete(k); } return errs;
  }
  consts(mod, c) { const o = {}; for (const k in c) if (mod.names.has(k)) o[k] = +c[k]; return o; }
  pipe(prog, o) {
    if (this.hooks) o = { ...o, c: { ...o.c, HOOKED: this.hooked } };
    const key = prog + '|' + JSON.stringify(o); let p = this.pipes.get(key); if (p) return p;
    const mod = this.module(prog), layout = this.d.createPipelineLayout({ bindGroupLayouts: o.groups.map(s => this.g.layout(s)) }), constants = this.consts(mod, o.c || {});
    if (o.cs) p = this.d.createComputePipeline({ layout, compute: { module: mod.m, entryPoint: o.cs, constants } });
    else p = this.d.createRenderPipeline({
      label: key.slice(0, 60), layout, vertex: { module: mod.m, entryPoint: o.vs || 'vs', constants, buffers: o.vb === 'mesh' ? [VBUF] : o.vb === 'small' ? [VSMALL] : o.vb === 'line' ? [{ arrayStride: 28, attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }, { format: 'float32x4', offset: 12, shaderLocation: 1 }] }] : o.vb === 'box' ? [{ arrayStride: 24, stepMode: 'instance', attributes: [{ format: 'float32x3', offset: 0, shaderLocation: 0 }, { format: 'float32x3', offset: 12, shaderLocation: 1 }] }] : [] },
      fragment: o.fs === null ? undefined : { module: mod.m, entryPoint: o.fs || 'fs', constants, targets: o.t.map((format, i) => ({ format, blend: i === 0 && o.blend ? ({ add: ADD, over: OVER, src: SRCA })[o.blend] : undefined })) },
      primitive: { topology: o.topo || 'triangle-list', cullMode: o.cull || 'none' }, depthStencil: o.d ? { format: o.d.f, depthWriteEnabled: !!o.d.w, depthCompare: o.d.c } : undefined,
    });
    this.pipes.set(key, p); return p;
  }
  bind(spec, ...res) {
    const k = spec + res.map(idOf).join(','); let b = this.binds.get(k); if (!b) { if (this.binds.size > 900) this.binds.clear(); b = this.g.bind(spec, ...res); this.binds.set(k, b); } return b;
  }
  // ---------- textures ----------
  makeTextures() {
    const { g, d } = this, mips = Math.log2(TEXN) + 1, mk = (srgb) => g.tex(TEXN, TEXN, srgb ? 'rgba8unorm-srgb' : 'rgba8unorm', TB | RT | TU.COPY_DST, { layers: LAYERS, mips });
    const tmp = [0, 1, 2].map(() => g.tex(TEXN, TEXN, 'rgba8unorm', TU.STORAGE_BINDING | CS, { layers: LAYERS })); this.maps = [mk(true), mk(false), mk(false)]; this.mapViews = this.maps.map(t => t.createView({ dimension: '2d-array' }));
    const m = this.module('texgen'), p = d.createComputePipeline({ layout: 'auto', compute: { module: m.m, entryPoint: 'main' } }), enc = d.createCommandEncoder(), c = enc.beginComputePass();
    c.setPipeline(p); c.setBindGroup(0, d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: tmp.map((t, binding) => ({ binding, resource: t.createView({ dimension: '2d-array' }) })) })); c.dispatchWorkgroups(TEXN / 8, TEXN / 8, LAYERS); c.end();
    tmp.forEach((t, i) => enc.copyTextureToTexture({ texture: t }, { texture: this.maps[i] }, [TEXN, TEXN, LAYERS])); this.maps.forEach(t => { for (let l = 0; l < LAYERS; l++) this.mipLayer(enc, t, l); }); g.q.submit([enc.finish()]);
  }
  // The same textures, compressed on the GPU the first time a lesson asks for them.
  compressed() {
    if (this.bcMaps) return this.bcMaps; const { d, g } = this, enc = d.createCommandEncoder(), mod = this.module('compress'), p = d.createComputePipeline({ layout: 'auto', compute: { module: mod.m, entryPoint: 'main' } }), mips = Math.log2(TEXN) - 1; // the smallest block is 4x4
    this.bcMaps = this.maps.map((t, k) => {
      const two = k === 1, fmt = two ? 'bc5-rg-unorm' : k === 0 ? 'bc1-rgba-unorm-srgb' : 'bc1-rgba-unorm', out = d.createTexture({ size: [TEXN, TEXN, LAYERS], format: fmt, usage: TB | TU.COPY_DST, mipLevelCount: mips }), bytes = two ? 16 : 8;
      for (let l = 0; l < LAYERS; l++) for (let m = 0; m < mips; m++) { const n = TEXN >> m, nb = n / 4, row = Math.ceil(nb * bytes / 256) * 256, buf = d.createBuffer({ size: row * nb, usage: BU.STORAGE | BU.COPY_SRC }), info = g.bufOf(new Uint32Array([row / 4, two ? 1 : k === 0 ? 2 : 0, 0, 0]), BU.UNIFORM), c = enc.beginComputePass(); c.setPipeline(p); c.setBindGroup(0, d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [{ binding: 0, resource: t.createView({ dimension: '2d', baseMipLevel: m, mipLevelCount: 1, baseArrayLayer: l, arrayLayerCount: 1 }) }, { binding: 1, resource: { buffer: buf } }, { binding: 2, resource: { buffer: info } }] })); c.dispatchWorkgroups(Math.ceil(nb / 8), Math.ceil(nb / 8)); c.end(); enc.copyBufferToTexture({ buffer: buf, bytesPerRow: row }, { texture: out, mipLevel: m, origin: [0, 0, l] }, [n, n, 1]); }
      return out;
    }); g.q.submit([enc.finish()]); return this.bcMaps;
  }
  surfaceMaps(S) { const bc = S.texFormat === 'bc' && this.g.bc; if (!bc && !S.texDrop) return this.mapViews; const key = bc + ':' + S.texDrop; this.mapCache ||= {}; return this.mapCache[key] ||= (bc ? this.compressed() : this.maps).map(t => t.createView({ dimension: '2d-array', baseMipLevel: Math.min(S.texDrop, t.mipLevelCount - 1) })); }
  textureBytes(S) { const bc = S.texFormat === 'bc' && this.g.bc, n = TEXN >> S.texDrop, px = n * n * LAYERS * 4 / 3; return px * (bc ? .5 + 1 + .5 : 12); }
  mipLayer(enc, t, layer) {
    this.mipViews ||= new Map(); const key = idOf(t) + ':' + layer; let vs = this.mipViews.get(key); if (!vs) { vs = Array.from({ length: t.mipLevelCount }, (_, i) => t.createView({ dimension: '2d', baseMipLevel: i, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 })); this.mipViews.set(key, vs); }
    const p = this.pipe('mip', { groups: ['tex samp'], t: [t.format] });
    for (let i = 1; i < vs.length; i++) { const r = enc.beginRenderPass({ colorAttachments: [{ view: vs[i], loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(p); r.setBindGroup(0, this.bind('tex samp', vs[i - 1], this.clampS)); r.draw(3); r.end(); }
  }
  tex(v, name, w, h, format, usage, layers = 1) { // a render target owned by one view, rebuilt when its size changes
    w = Math.max(1, w | 0); h = Math.max(1, h | 0); const k = [w, h, format, usage, layers].join(); let e = v.t[name]; if (e) e.used = this.frame;
    if (!e || e.k !== k) { if (e) { const old = e.tex; setTimeout(() => old.destroy(), 500); } const t = this.g.tex(w, h, format, usage, { layers, label: v.tag + ' ' + name }); e = v.t[name] = { k, tex: t, view: t.createView(layers > 1 || name.startsWith('shadow') ? { dimension: '2d-array' } : {}), w, h, fresh: true, used: this.frame }; if (name.startsWith('shadow')) e.slices = Array.from({ length: layers }, (_, i) => t.createView({ dimension: '2d', baseArrayLayer: i, arrayLayerCount: 1 })); if (name.startsWith('hist')) v.histOK = false; this.sizes.set(e.view, w * h * layers * (BPP[format] || 4)); }
    return e;
  }
  // ---------- small helpers used while recording ----------
  slot(vp, a = [0, 0, 0, 0], b = [0, 0, 0, 0], c) { const i = this.pn++; if (i >= 512) throw new Error('too many passes'); const o = i * PSLOT / 4; if (vp) this.pdata.set(vp, o); this.pdata.set(a, o + 16); this.pdata.set(b, o + 20); if (c) this.pdata.set(c, o + 24); return i * PSLOT; }
  moved(v, kind, bytes) { v.bw[kind] = (v.bw[kind] || 0) + bytes; }
  out(v, pass) { return v.S.yank.length > 0 && v.S.yank.includes(pass); } // free play: this pass was pulled out of the frame
  ev(v, pass, label, tris, show) { v.events.push({ pass, label, tris, show }); if (this.out(v, pass)) return false; return v.limit == null || v.events.length <= Math.ceil(v.limit); }
  part(v) { const n = v.limit == null ? 0 : Math.ceil(v.limit); return n && v.events.length === n ? v.limit - n + 1 : 1; } // slow motion: how much of the newest step is done
  cut(v, r, w, h, k = 1) { // a lens only needs the part of the picture that it covers
    const q = v.rect; if (!q && k >= 1) return; const [x0, y0, x1, y1] = q || [0, 0, 1, 1], x = Math.floor(x0 * w), y = Math.floor(y0 * h); r.setScissorRect(x, y, Math.max(0, Math.min(w, Math.ceil(x1 * w)) - x), Math.max(0, Math.round((Math.min(h, Math.ceil(y1 * h)) - y) * k)));
  }
  full(enc, v, name, prog, target, o = {}) { // fullscreen pass: one triangle that covers the target
    const ok = o.silent || this.ev(v, name, o.label || 'full-screen triangle', 1, o.show || { e: target, mode: o.mode || 0 });
    const p = this.pipe(prog, { groups: [P0, o.spec], fs: o.fs || 'fs', t: [target.fmt || target.tex.format], blend: o.blend, c: o.c }), off = this.slot(null, o.a, o.b);
    const r = enc.beginRenderPass({ label: name, colorAttachments: [{ view: target.view, loadOp: o.load ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], timestampWrites: o.notime ? undefined : this.timer.mark(v.tag, name, o.debug) });
    if (!o.silent) { this.moved(v, 'Screen-sized images', (this.sizes.get(target.view) || 0) * (o.blend ? 2 : 1)); for (const x of o.res) this.moved(v, 'Screen-sized images', Math.min(this.sizes.get(x) || 0, target.w * target.h * 8)); }
    if (ok) { if (o.box) r.setScissorRect(...o.box); else if (v.rect && Math.abs(target.w / target.h / (v.w / v.h) - 1) < .05) this.cut(v, r, target.w, target.h); r.setPipeline(p); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [off]); r.setBindGroup(1, this.bind(o.spec, ...o.res)); r.draw(3); } r.end();
  }
  readback(enc, key, src, size, cb) { // copy a few bytes to the CPU, skipping frames while one copy is in flight
    if (this.pending[key]) return; const b = this.d.createBuffer({ size, usage: BU.MAP_READ | BU.COPY_DST }); if (src instanceof GPUBuffer) enc.copyBufferToBuffer(src, 0, b, 0, size); else enc.copyTextureToBuffer(src, { buffer: b, bytesPerRow: 256 }, [1, 1]);
    this.pending[key] = true; this.after.push(() => b.mapAsync(GPUMapMode.READ).then(() => { cb(b.getMappedRange().slice(0)); b.destroy(); this.pending[key] = false; }).catch(() => { this.pending[key] = false; }));
  }
  // ---------- visibility and batching ----------
  gather(v, S, cam, planes, shadow, gunOnly) { // gunOnly: what the GPU cannot pick by itself, the gun and the soft things
    let out = []; const items = this.scene.items, st = v.stats, occ = S.occlusion && !shadow; let lod = S.lod, eye = cam.eye;
    for (let i = 0; i < items.length; i++) {
      const it = items[i]; if (!(it.on || v.cam && it.body) || (shadow && !it.shadow) || ((S.hideGun || this.noGun || v.cam) && it.flags & 1) || (gunOnly && !(it.flags & 1) && !it.lods[0].busy)) continue; if (!shadow) st.objects++;
      const gun = it.flags & 1; if (planes && !gun && !sphereVisible(planes, it.c, it.r * (shadow ? 1 : S.boundsScale))) { if (!shadow) st.frustumCulled++; continue; }
      if (!shadow) v.candidates.push(it); if (occ && !gun && !v.vis[i]) { st.occluded++; continue; }
      const dx = it.c[0] - eye[0], dy = it.c[1] - eye[1], dz = it.c[2] - eye[2], dist = Math.sqrt(dx * dx + dy * dy + dz * dz); let q = 0;
      if (it.lods.length > 1 && lod) { const x = dist * S.lodScale * (S.fov / 75) / Math.max(.6, it.r); q = x < 7 ? 0 : x < 20 ? 1 : 2; }
      out.push({ it, mesh: it.lods[Math.min(q, it.lods.length - 1)], d: gun ? 0 : dist });
    }
    if (S.sort === 'front') out.sort((a, b) => a.d - b.d); else if (S.sort === 'back') out.sort((a, b) => b.d - a.d);
    if (S.noDraw) out.length = 0; if (this.taps.fault.list) out = this.taps.listFor(v, out, shadow); const batches = []; const push = (mesh, list) => { const first = this.idn; for (const e of list) this.ids[this.idn++] = e.it.idx; batches.push({ mesh, n: list.length, first, label: list.length > 1 ? `${list[0].it.name} × ${list.length}` : list[0].it.name, items: list }); };
    if (this.idn + out.length > IDCAP) return batches;
    if (S.instancing) { const by = new Map(); for (const e of out) { const k = e.mesh; if (!by.has(k)) by.set(k, []); by.get(k).push(e); } for (const [m, l] of by) push(m, l); } else for (const e of out) push(e.mesh, [e]);
    return batches;
  }
  drawBatches(r, v, pass, batches, show, pull) {
    const st = v.stats, ps = st.pass[pass] ||= { draws: 0, tris: 0 };
    if (!pull) for (const b of batches) this.moved(v, 'Vertices', b.n * (b.mesh.nverts * (v.S.smallVerts ? 28 : 60) + b.mesh.count * 4));
    if (v.rect && !/hadow/.test(pass)) this.cut(v, r, v.w, v.h);
    for (const b of batches) { const ok = pull || this.ev(v, pass, b.label, b.mesh.tris * b.n, show), part = pull ? 1 : this.part(v); if (!pull) { v.events.at(-1).grow = true; ps.draws++; ps.tris += b.mesh.tris * b.n; st.draws++; st.tris += b.mesh.tris * b.n; } if (ok) { if (pull) r.draw(b.mesh.count, b.n, b.mesh.first, b.first); else if (part < 1) { const q = part * b.n, n = Math.floor(q), c = Math.floor((q - n) * b.mesh.tris) * 3; if (n) r.drawIndexed(b.mesh.count, n, b.mesh.first, 0, b.first); if (c) r.drawIndexed(c, 1, b.mesh.first, 0, b.first + n); } else r.drawIndexed(b.mesh.count, b.n, b.mesh.first, 0, b.first); } }
  }
  // ---------- the camera and everything derived from it ----------
  setupFrame(v, S, cam, cull, W, w, h, ow, oh) {
    const sc = this.scene, asp = ow / oh, P = m4.persp(clamp(S.fov, 5, 170) * Math.PI / 180, asp, S.near, S.far, S.reversed), Vw = m4.view(cam.eye, cam.fwd, cam.up), clean = m4.mul(P, Vw);
    const GP = m4.persp(S.gunFov * Math.PI / 180, asp, .02, 10, S.reversed); // the gun gets the closest 10% of the depth range so it never pokes into walls
    if (S.reversed) { GP[10] = GP[10] * .1 - .9; GP[14] *= .1; } else { GP[10] *= .1; GP[14] *= .1; }
    const gclean = m4.mul(GP, Vw); let jx = 0, jy = 0; const useJ = S.aa === 'taa' && S.jitter;
    if (useJ) { const hal = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }, n = Math.ceil(8 / (S.scale * S.scale)), k = this.frame % n + 1; jx = hal(k, 2) - .5; jy = hal(k, 3) - .5; }
    const PJ = P.slice(), GJ = GP.slice(); PJ[8] += 2 * jx / w; PJ[9] += 2 * jy / h; GJ[8] += 2 * jx / w; GJ[9] += 2 * jy / h;
    if (S.noCamera) { Vw.set?.(m4.id()); for (let i = 0; i < 16; i++) { Vw[i] = i % 5 ? 0 : 1; PJ[i] = 0; } PJ[0] = 1 / 34; PJ[5] = asp / 34; PJ[13] = -.45; PJ[10] = -.004; PJ[14] = .5; PJ[15] = 1; for (let i = 0; i < 16; i++) { P[i] = PJ[i]; GJ[i] = i === 15 ? 1 : 0; clean[i] = PJ[i]; gclean[i] = GJ[i]; } }
    const VP = m4.mul(PJ, Vw), f = v.fu; let o = 0; const M = m => { f.set(m, o); o += 16; }, V = (a, b, c, d) => { f[o++] = a; f[o++] = b; f[o++] = c; f[o++] = d; };
    M(VP); M(Vw); M(PJ); M(m4.inv(VP)); M(v.prevVP || clean); M(clean); M(m4.mul(GJ, Vw)); M(gclean); M(v.prevGun || gclean); v.prevVP = clean; v.prevGun = gclean; v.clean = clean; v.gclean = gclean;
    const sp = W.sunPitch * Math.PI / 180, sy = W.sunYaw * Math.PI / 180, sun = [Math.cos(sp) * Math.sin(sy), Math.sin(sp), Math.cos(sp) * Math.cos(sy)]; v.sun = sun;
    // cascades: slice the player's view into depth ranges and fit one square shadow map around each slice
    const n = S.cascades, ends = [], maps = [], tf = Math.tan(S.fov * Math.PI / 360); for (let i = 1; i <= n; i++) { const t = i / n; ends.push(.7 * (.3 * Math.pow(S.shadowDist / .3, t)) + .3 * (.3 + (S.shadowDist - .3) * t)); } v.slices = [];
    for (let i = 0; i < 4; i++) {
      if (i >= n) { maps.push(maps[n - 1]); continue; } const a = i ? ends[i - 1] : .05, b = ends[i], k = tf * tf * (1 + asp * asp), mid = Math.min(b, (a + b) / 2 * (1 + k)), rad = Math.ceil(Math.max(Math.hypot(b - mid, b * Math.sqrt(k)), Math.hypot(mid - a, a * Math.sqrt(k))) * 8) / 8, c = v3.mad(cull.eye, cull.fwd, mid);
      const up = Math.abs(sun[1]) > .99 ? [0, 0, 1] : [0, 1, 0], L = m4.view([0, 0, 0], v3.mul(sun, -1), up), q = m4.pt(L, c), tx = rad * 2 / S.shadowRes; q[0] = Math.round(q[0] / tx) * tx; q[1] = Math.round(q[1] / tx) * tx; // snap to whole shadow pixels so edges do not crawl
      const m = m4.mul(m4.ortho(q[0] - rad, q[0] + rad, q[1] - rad, q[1] + rad, -q[2] - 90, -q[2] + 90), L); maps.push(m); v.slices.push({ m, rad, near: a, far: b });
    }
    maps.forEach(M); for (let i = 0; i < 4; i++) f[o++] = ends[Math.min(i, n - 1)];
    const t = sc.time, fly = S.flashlight ? 1 : 0; V(...cam.eye, t); V(...cull.eye, S.flipNormal ? 1 : 0); V(...cull.fwd, 0); V(...sun, W.sun); const warm = clamp((W.sunPitch - 4) / 35, 0, 1); V(1, .72 + .24 * warm, .45 + .43 * warm, W.ambient); V(w, h, 1 / w, 1 / h); V(ow, oh, 1 / ow, 1 / oh); V(S.near, S.far, S.reversed ? 0 : 1, S.reversed ? 1 : 0);
    V(...v3.add(cull.eye, [0, -.15, 0]), fly); V(...cull.fwd, 0); V(S.ambientOn, S.diffuseOn, S.specOn, S.exposure * (S.autoExposure ? v.auto || 1 : 1)); V(S.shadowBias / 180, S.normalBias, S.shadowRes, S.shadowSoft); V(sc.nlights, S.tex ? 1 : 0, S.wet, S.normalStrength); V(-jx / w, jy / h, this.frame % 65536, this.frame % 64); V(S.rough, S.metal, S.mipBias, S.gbuffer === 'packed' ? 1 : 0);
    const wk = { none: 0, jelly: 1, twist: 2, planet: 3, ripple: 4, blocky: 5 }[S.warp] || 0; V(wk, S.warpAmt, t, v.lastT ?? t); v.lastT = t;
    const torchAt = v3.add(v3.mad(cull.eye, v3.norm(v3.cross(cull.fwd, [0, 1, 0])), .28), [0, -.22, 0]), LP = sc.lampPos || [0, 0, 0], spots = [m4.mul(m4.persp(56 * Math.PI / 180, 1, .12, 40, false), m4.view(torchAt, cull.fwd))]; if (fly) f.set(torchAt, 144 + 64 + 9 * 4);
    [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(q => spots.push(m4.mul(m4.persp(Math.PI / 2, 1, .12, 14, false), m4.view(LP, q, Math.abs(q[1]) ? [0, 0, 1] : [0, 1, 0])))); spots.forEach(M); v.spots = spots;
    const [ta, tb] = sc.tubeEnds || [[0, 0, 0], [0, 0, 0]]; V(...LP, W.lamp ? 1 : 0); V(34, 22, 11, 12); V(...ta, W.tubeRad); V(...tb, W.area ? W.tubePow : 0); V(S.through && S.shadows ? S.through : 0, S.probeBox ? 1 : 0, S.sunSize * Math.PI / 180, S.spotShadows ? 1 : 0); V(S.fog, S.fogSteps, S.fogForward, S.fogSlice); V(...W.probeAt, S.linear ? 0 : 1); f.set(this.tweak, o); f.set(this.knobs, o + 64); const am = this.air, cl = sc.toys?.clouds() || []; am.set([S.airSpread, S.airFall, S.airWisps, S.airWispSize, cl.length, S.airWind, Math.min(12, sc.nlights), 0]); cl.forEach((c, i) => am.set(c, 8 + i * 4)); v.nclouds = cl.length; f.set(am, o + 120); f.set(this.shot, o + 160); this.d.queue.writeBuffer(v.frame, 0, f, 0, o + 192); v.VP = VP;
  }
  // ---------- one frame of one view ----------
  render(enc, v, S, cam, cull, W, ow, oh) {
    const t0 = performance.now(), sc = this.scene, { d } = this, w = Math.max(16, Math.round(ow * S.scale)), h = Math.max(16, Math.round(oh * S.scale)), T = v.tag, frozen = cam !== cull; if (S.noCamera) S = { ...S, frustum: false, hideGun: true, cullBack: false };
    v.events = []; v.stats = { objects: 0, frustumCulled: 0, occluded: 0, draws: 0, tris: 0, pass: {} }; v.candidates = []; v.bw = {}; v.w = w; v.h = h; v.S = S;
    const dbg = SHADER_VIEWS[S.view] || 0, need = v.need = S.ssao || S.ssr || S.aa === 'taa' || S.rtReflect || S.rtShadow || S.view === 'velocity' || S.view === 'ao' || S.gi === 'traced' || (W.area && S.areaShadow === 'traced') || (!v.cam && this.ownNeeds(S)), deferred = S.path === 'deferred' && ![7, 8, 14, 15].includes(dbg) && S.shading !== 'unlit' && !S.rtPrimary, warped = S.warp !== 'none';
    this.setupFrame(v, S, cam, cull, W, w, h, ow, oh);
    const cf = !S.hdr ? 'rgba8unorm-srgb' : S.hdrFormat === 'rg11b10ufloat' && this.g.r11 ? 'rg11b10ufloat' : HDR, NF = S.gbuffer === 'packed' ? 'rgb10a2unorm' : HDR, VF = S.gbuffer === 'wasteful' ? HDR : 'rg16float', AF = S.gbuffer === 'wasteful' ? HDR : 'rgba8unorm', small = S.smallVerts, VBK = small ? 'small' : 'mesh', VS = small ? 'vsSmall' : 'vs', gpu = S.gpu && !need && !deferred && !S.rtPrimary && !S.prepass && v.limit == null, df = S.depthFormat, clear = S.reversed ? 0 : 1, cmp = !S.depthTest ? 'always' : S.reversed ? 'greater' : 'less', skyCmp = !S.depthTest || S.skyAt === 'first' ? 'always' : S.reversed ? 'greater-equal' : 'less-equal', cull3 = S.cullBack ? 'back' : 'none';
    const depth = this.tex(v, 'depth', w, h, df, RT | TB), color = this.tex(v, 'color', w, h, cf, RT | TB | CS), showDepth = { e: depth, mode: 2 }; v.depthE = depth;
    const planes = S.frustum && !warped ? frustumPlanes(m4.mul(m4.persp(S.fov * Math.PI / 180, ow / oh, S.near, S.far, false), m4.view(cull.eye, cull.fwd, cull.up))) : null, batches = gpu ? this.gather(v, S, cull, planes, false, true) : this.gather(v, S, cull, planes, false); v.batches = batches;
    const shading = { unlit: 0, lambert: 1, phong: 2, pbr: 3 }[S.shading], lit = shading > 0, shadows = S.shadows && lit && !S.rtPrimary && !S.rtShadow, clustered = S.clustered && sc.nlights > 0 && lit;
    const C = { NORMAL_MAP: S.normalMap && S.tex, SHADING: shading, SHADOWS: shadows, CASCADES: S.cascades, FILTER: { hard: 0, pcf3: 1, pcf5: 2, disc: 3, pcss: 4 }[S.shadowFilter], CLUSTERED: clustered, DEBUG: dbg, AO: S.ssao, RAYS: (S.rtReflect ? 1 : 0) | (S.rtShadow ? 2 : 0), WARP: warped, PROBE: S.probe, GI: { flat: 0, none: 1, baked: 2, probes: 3, traced: 4 }[S.gi], LAMP_SHADOWS: S.lampShadows && W.lamp };
    const g0 = this.bind(G0, v.frame, this.taps.fault.world ? this.taps.worldFor(v) : this.inst, this.idBuf, this.boneBuf, this.lightBuf, v.clusters, this.matBuf), g1 = this.bind(G1, this.pslotRes);
    const geo = (r, off = 0) => { r.setBindGroup(0, g0); r.setBindGroup(1, g1, [off]); r.setVertexBuffer(0, small ? this.vbSmall : this.vb); r.setIndexBuffer(this.ib, 'uint32'); };
    const tap = this.taps.busy && !v.cam && !v.lens ? this.taps : null;
    this.hooked = S.hooked;
    // 1. assign lights to clusters
    if (clustered && !this.out(v, 'Light clusters')) { const p = this.pipe('cluster', { cs: 'main', groups: ['u', 'ro rw u'] }), c = enc.beginComputePass({ timestampWrites: this.timer.mark(T, 'Light clusters') }); c.setPipeline(p); c.setBindGroup(0, this.bind('u', v.frame)); c.setBindGroup(1, this.bind('ro rw u', this.lightBuf, v.clusters, v.frame)); c.dispatchWorkgroups(4, 3, 6); c.end(); }
    // 2. shadow maps: draw the scene from the sun, depth only
    let shadowView = this.noShadowView;
    if (shadows) {
      const sm = this.tex(v, 'shadow', S.shadowRes, S.shadowRes, 'depth32float', RT | TB, S.cascades); shadowView = sm.view; const p = this.pipe('shadow', { groups: [G0, G1], vs: small ? 'vsShadowSmall' : 'vsShadow', fs: null, vb: VBK, d: { f: 'depth32float', w: 1, c: 'less' }, cull: 'none', c: { WARP: warped } });
      for (let i = 0; i < S.cascades; i++) {
        const m = v.slices[i].m, pl = S.frustum && !warped ? frustumPlanes(m).slice(0, 4) : null, b = this.gather(v, { ...S, sort: 'none' }, cull, pl, true), r = enc.beginRenderPass({ label: 'shadow', colorAttachments: [], depthStencilAttachment: { view: sm.slices[i], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, timestampWrites: this.timer.mark(T, 'Shadow map') });
        r.setPipeline(p); geo(r, this.slot(m)); this.drawBatches(r, v, 'Shadow map', b, { shadow: sm, n: S.cascades }); r.end();
      }
      if (tap) tap.at(enc, v, 'shadow', sm);
    }
    // 2b. lamp shadows: one extra view for the flashlight, six for a lamp that shines in every direction
    let spotView = this.noShadowView; const wantT = S.spotShadows && S.flashlight, wantL = S.lampShadows && W.lamp;
    if (lit && !S.rtPrimary && (wantT || wantL)) {
      const sm = this.tex(v, 'shadowSpot', S.lampRes, S.lampRes, 'depth32float', RT | TB, 7); spotView = sm.view; const p = this.pipe('shadow', { groups: [G0, G1], vs: small ? 'vsShadowSmall' : 'vsShadow', fs: null, vb: VBK, d: { f: 'depth32float', w: 1, c: 'less' }, cull: 'none', c: { WARP: warped } });
      for (let i = 0; i < 7; i++) { if (i ? !wantL : !wantT) continue; const b = this.gather(v, { ...S, sort: 'none' }, cull, frustumPlanes(v.spots[i]), true), nm = i ? 'Lamp shadow (6 views)' : 'Flashlight shadow', r = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: sm.slices[i], depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' }, timestampWrites: this.timer.mark(T, nm) }); r.setPipeline(p); geo(r, this.slot(v.spots[i])); this.drawBatches(r, v, nm, b.filter(q => q.items[0].it.group !== 'you' || i), { shadow: sm, n: 4 }); r.end(); this.moved(v, 'Shadow maps', S.lampRes ** 2 * 4); }
    }
    const bakedOn = S.gi === 'baked' || S.gi === 'probes'; if (bakedOn && !this.nodeBuf) this.uploadBVH(); if (S.probe) this.captureProbe(enc, v, W); if (bakedOn) this.bake(enc, v, S, W);
    let giV = null, areaV = null; const maps = tap ? tap.mapsFor(v, this.surfaceMaps(S)) : this.surfaceMaps(S), surf = (ao, ray) => this.bind(G2, ...maps, this.samplers[S.filter], shadowView, this.cmpS, ao, ray, this.clampS, spotView, this.probeCube, giV || blackV, areaV || whiteV, this.gi, this.screens?.view || this.noScreens), blackV = this.blackV ||= this.black.createView(), whiteV = this.whiteV ||= this.white.createView();
    if (tap?.watch || tap?.peek === 2 && T === tap.peekAt) tap.tile(enc, v, 'maps', { view: maps[0] });
    let aoV = whiteV, rayV = blackV; const nrm = need || deferred ? this.tex(v, 'normal', w, h, NF, RT | TB) : null, vel = nrm ? this.tex(v, 'velocity', w, h, VF, RT | TB) : null, alb = deferred ? this.tex(v, 'albedo', w, h, AF, RT | TB) : null;
    const dAtt = (load) => ({ view: depth.view, depthClearValue: clear, depthLoadOp: load ? 'load' : 'clear', depthStoreOp: 'store' }), att = (e, load) => ({ view: e.view, loadOp: load ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] });
    // 3. optional passes that write depth (and surface data) before any lighting
    let pre = false;
    if (!S.rtPrimary) {
      if (deferred) {
        const p = this.pipe('geo', { groups: [G0, G1, G2], vs: VS, fs: 'fsFat', t: [NF, VF, AF], vb: VBK, d: { f: df, w: 1, c: cmp }, cull: cull3, c: C }), r = enc.beginRenderPass({ colorAttachments: [att(nrm), att(vel), att(alb)], depthStencilAttachment: dAtt(), timestampWrites: this.timer.mark(T, 'G-buffer') }); r.setPipeline(p); geo(r); r.setBindGroup(2, surf(whiteV, blackV)); this.drawBatches(r, v, 'G-buffer', batches, { e: alb, mode: 0 }); r.end(); pre = true;
      } else if (need) {
        const p = this.pipe('geo', { groups: [G0, G1, G2], vs: VS, fs: 'fsThin', t: [NF, VF], vb: VBK, d: { f: df, w: 1, c: cmp }, cull: cull3, c: C }), r = enc.beginRenderPass({ colorAttachments: [att(nrm), att(vel)], depthStencilAttachment: dAtt(), timestampWrites: this.timer.mark(T, 'Depth and normals') }); r.setPipeline(p); geo(r); r.setBindGroup(2, surf(whiteV, blackV)); this.drawBatches(r, v, 'Depth and normals', batches, { e: nrm, mode: 4 }); r.end(); pre = true;
      } else if (S.prepass && S.depthTest) {
        const p = this.pipe('main', { groups: [G0, G1, G2], vs: VS, fs: null, vb: VBK, d: { f: df, w: 1, c: cmp }, cull: cull3, c: C }), r = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: dAtt(), timestampWrites: this.timer.mark(T, 'Depth pre-pass') }); r.setPipeline(p); geo(r); r.setBindGroup(2, surf(whiteV, blackV)); this.drawBatches(r, v, 'Depth pre-pass', batches, showDepth); r.end(); pre = true;
      }
      if (tap && pre) { tap.at(enc, v, 'depth', depth); if (nrm) { tap.at(enc, v, 'normal', nrm); tap.at(enc, v, 'motion', vel); } }
      // 4. ambient occlusion
      if (S.ssao) {
        const k = S.aoHalf ? 2 : 1, a = this.tex(v, 'ao0', w / k, h / k, 'r8unorm', RT | TB); this.full(enc, v, 'Ambient occlusion', 'ssao', a, { spec: 'depth tex', res: [depth.view, nrm.view], a: [S.aoRadius, S.aoSamples, S.aoStrength, .025], mode: 6 }); aoV = a.view; v.aoE = a;
        if (S.aoBlur) { const b = this.tex(v, 'ao1', w / k, h / k, 'r8unorm', RT | TB); this.full(enc, v, 'Occlusion blur', 'ssaoblur', b, { spec: 'depth tex', res: [depth.view, a.view], mode: 6 }); aoV = b.view; v.aoE = b; }
        if (tap) tap.at(enc, v, 'ao', v.aoE);
      }
    }
    // 5. ray tracing
    if (S.rtReflect || S.rtShadow || S.rtPrimary) {
      this.uploadBVH(); const spec = `depth tex out:${HDR} out:${HDR} rw`, a = this.tex(v, 'ray', w, h, HDR, RT | TB | TU.STORAGE_BINDING), b = this.tex(v, 'raycost', w, h, HDR, TB | TU.STORAGE_BINDING), mode = S.rtPrimary ? 4 : (S.rtReflect ? 1 : 0) | (S.rtShadow ? 2 : 0); enc.clearBuffer(v.rstats);
      if (this.ev(v, 'Ray tracing', `${w} × ${h} pixels, up to ${S.rtBounces} bounce${S.rtBounces > 1 ? 's' : ''}`, 0, { e: a, mode: 1 })) this.dispatch(enc, v, 'Ray tracing', 'raytrace', spec, [S.rtPrimary ? (this.noDepthV ||= this.noDepth.createView()) : depth.view, nrm ? nrm.view : blackV, a.view, b.view, v.rstats], [mode, this.dynRoot, S.rtBounces, 0], [0, 0, 0, 0], Math.ceil(w / 8), Math.ceil(h / 8));
      rayV = a.view; if (tap) tap.at(enc, v, 'ray', a); this.readback(enc, 'ray' + T, v.rstats, 16, x => { const u = new Uint32Array(x); if (u[0]) v.ray = { boxes: u[1] / u[0], tris: u[2] / u[0], total: this.triTotal }; });
    }
    // 5b. per-pixel bounced light and area-light shadows: few rays, reuse last frame, then blur
    if (nrm && !S.rtPrimary) for (const [on, key, job, label, rays, from, to, smooth, half] of [[S.gi === 'traced', 'gi', 0, 'Bounced light rays', S.giRays, S.giFrom, S.giTo, S.giSmooth, S.giHalf], [W.area && S.areaShadow === 'traced', 'area', 1, 'Area light rays', S.areaRays, 0, 0, S.areaSmooth, false]]) {
      if (!on) { v[key + 'Last'] = -9; continue; } this.uploadBVH(); const k = half ? 2 : 1, gw = Math.ceil(w / k), gh = Math.ceil(h / k), raw = this.tex(v, key + 'Raw', gw, gh, HDR, RT | TB | TU.STORAGE_BINDING), H = [0, 1].map(i => this.tex(v, key + 'Hist' + i, gw, gh, HDR, RT | TB)), fl = this.frame & 1, stamp = [gw, gh, from, to, key === 'gi' ? [W.sunPitch, W.sunYaw, W.sun, W.ambient, sc.doorAt.toFixed(2)] : [W.tubeLen, W.tubeRad]].join();
      if (this.ev(v, label, `${gw} × ${gh} pixels × ${rays} rays`, 0, { e: raw, mode: 1 })) this.dispatch(enc, v, label, 'gi', `depth tex out:${HDR}`, [depth.view, nrm.view, raw.view], [job, this.dynRoot, rays, k], [from, to, 0, 0], Math.ceil(gw / 8), Math.ceil(gh / 8));
      this.full(enc, v, label + ': reuse', 'settle', H[fl], { spec: 'tex tex tex', res: [raw.view, H[fl ^ 1].view, vel.view], a: [v[key + 'Last'] === this.frame - 1 && v[key + 'Stamp'] === stamp ? 1 : 0, key === 'gi' ? 200 : 24, 0, 0], mode: 1 }); v[key + 'Last'] = this.frame; v[key + 'Stamp'] = stamp; let res = H[fl];
      if (smooth) for (let i = 0; i < 3; i++) { const t = this.tex(v, key + 'Blur' + (i & 1), gw, gh, HDR, RT | TB); this.full(enc, v, label + ': smooth', 'smoothlight', t, { spec: 'tex depth tex', res: [res.view, depth.view, nrm.view], a: [1 << i, 0, 0, 0], mode: 1 }); res = t; }
      if (key === 'gi') { giV = res.view; v.giE = res; if (tap) tap.at(enc, v, 'gi', res); } else { areaV = res.view; v.areaE = res; }
    }
    // GPU-driven path: a compute shader picks the clusters and fills in the draw call
    if (gpu) this.gpuCull(enc, v, S, cull, planes, W, frozen);
    { const px = w * h, layers = S.view === 'overdraw' || v.overdraw ? Math.max(1, v.overdraw || 1) : 1.6, map = S.tex ? (S.texFormat === 'bc' && this.g.bc ? 2 : 12) / (1 << S.texDrop) : 0; this.moved(v, 'Surface textures', px * layers * map); this.moved(v, 'Screen-sized images', px * layers * ((BPP[cf] || 4) + BPP[df]) + (nrm ? px * (BPP[NF] + BPP[VF]) * 2 : 0) + (alb ? px * BPP[AF] * 2 : 0)); if (shadows) this.moved(v, 'Shadow maps', S.shadowRes ** 2 * 4 * S.cascades); }
    // 6. the main pass: color
    let cur = color;
    if (S.rtPrimary) { enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: dAtt() }).end(); this.full(enc, v, 'Copy rays to screen', 'upsample', color, { spec: 'tex', res: [rayV], mode: 1 }); }
    else if (deferred) {
      const p = this.pipe('deferred', { groups: [G0, G1, G2, 'tex tex depth'], vs: 'vsFull', fs: 'fsDeferred', t: [cf], c: C }), r = enc.beginRenderPass({ colorAttachments: [att(color)], timestampWrites: this.timer.mark(T, 'Lighting') }); if (this.ev(v, 'Lighting', 'light every pixel once', 1, { e: color, mode: 1 })) { r.setPipeline(p); r.setBindGroup(0, g0); r.setBindGroup(1, g1, [0]); r.setBindGroup(2, surf(aoV, rayV)); r.setBindGroup(3, this.bind('tex tex depth', nrm.view, alb.view, depth.view)); r.draw(3); } r.end();
    } else {
      const p = this.pipe('main', { groups: [G0, G1, G2], vs: VS, fs: 'fsMain', t: [cf], vb: VBK, d: { f: df, w: pre || !S.depthTest ? 0 : 1, c: pre ? 'equal' : cmp }, cull: cull3, c: C }), sky = this.pipe('main', { groups: [G0, G1, G2], vs: 'vsSky', fs: 'fsSky', t: [cf], d: { f: df, w: 0, c: skyCmp }, c: C });
      const r = enc.beginRenderPass({ colorAttachments: [att(color)], depthStencilAttachment: dAtt(pre), timestampWrites: this.timer.mark(T, 'Main pass') }), show = { e: color, mode: 1 }; geo(r); r.setBindGroup(2, surf(aoV, rayV));
      const doSky = () => { const ok = this.ev(v, 'Main pass', 'sky', 1, show); v.events.at(-1).grow = true; if (ok) { const k = this.part(v); if (k < 1) this.cut(v, r, w, h, k); r.setPipeline(sky); r.draw(3); } }; const skyAt = S.noSky ? '' : S.skyAt || (S.depthTest ? 'last' : 'first'); if (skyAt === 'first') doSky(); r.setPipeline(p); this.drawBatches(r, v, 'Main pass', batches, show);
      if (gpu) { r.setPipeline(this.pipe('mainc', { groups: [G0, G1, G2, 'vro vro vro'], vs: 'vsCluster', fs: 'fsMain', t: [cf], d: { f: df, w: S.depthTest ? 1 : 0, c: cmp }, cull: cull3, c: C })); r.setBindGroup(3, this.bind('vro vro vro', this.vb, this.ib, v.kept)); if (!this.out(v, 'Main pass')) r.drawIndirect(v.args, 0); v.stats.draws++; this.ev(v, 'Main pass', 'everything the GPU kept (one indirect draw)', v.gpuInfo ? v.gpuInfo.kept * 64 : 0, show); }
      if (skyAt === 'last') doSky(); r.end();
      if (gpu && S.gpuHiz && !frozen) this.buildPyramid(enc, v, depth, w, h);
    }
    if (tap) { if (!pre && tap.blow === T) tap.tile(enc, v, 'depth', depth, tap.bigAtlas(), BW, BH); tap.at(enc, v, 'light', color); }
    if (S.wire !== 'off' || S.view === 'wire' || S.view === 'tris') {
      const solid = S.view === 'tris' || S.wire === 'tris', xray = S.wire === 'xray', only = S.view === 'wire' || solid, p = this.pipe('pull', { groups: [G0, G1, G2, 'vro vro'], vs: 'vsPull', fs: 'fsWire', t: [cf], blend: 'src', d: { f: df, w: 0, c: xray || !S.depthTest ? 'always' : S.reversed ? 'greater-equal' : 'less-equal' }, cull: xray ? 'none' : cull3, c: { WARP: warped } });
      const r = enc.beginRenderPass({ colorAttachments: [att(color, !only)], depthStencilAttachment: { view: depth.view, depthReadOnly: true }, timestampWrites: this.timer.mark(T, 'Wireframe', true) }); r.setPipeline(p); r.setBindGroup(0, g0); r.setBindGroup(1, g1, [this.slot(null, [solid ? 1 : 0, only && !solid ? .8 : 0, 0, 0])]); r.setBindGroup(2, surf(whiteV, blackV)); r.setBindGroup(3, this.bind('vro vro', this.vb, this.ib)); if (v.limit == null) this.drawBatches(r, v, 'Wireframe', batches, null, true); r.end();
    }
    if (S.hog) { const r = enc.beginRenderPass({ colorAttachments: [att(color, true)], timestampWrites: this.timer.mark(T, 'Mystery layers') }); if (this.ev(v, 'Mystery layers', `${S.hog} full-screen layers`, S.hog, { e: color, mode: 1 })) { r.setPipeline(this.pipe('fill', { groups: [P0, 'tex'], t: [cf], blend: 'add' })); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [0]); r.setBindGroup(1, this.bind('tex', blackV)); r.draw(3, S.hog); } r.end(); this.moved(v, 'Screen-sized images', S.hog * w * h * (BPP[cf] || 4) * 2); }
    // 7. occlusion queries for the next frames
    if (S.occlusion && !frozen && v.limit == null) this.occlusionPass(enc, v, S, cam, df); else if (!S.occlusion) v.vis.fill(1);
    // 8 to 12. Everything that works on the picture. Each step takes the picture, changes it, and hands it on. Free play can move the steps.
    const flat = dbg || S.view === 'tris' || S.view === 'wire', fun = !dbg && (S.pixel > 1 || S.steps > 1 || S.mirrors > 1 || S.outline > 0 || S.tv > 0 || S.thermal > 0 || S.hue > 0 || S.waves > 0 || (this.hooks?.last && S.hooked));
    const runs = { ssr: S.ssr && !S.rtPrimary && lit && !dbg, fog: (S.fog > 0 || v.nclouds) && !dbg && lit, smoke: true, taa: S.aa === 'taa' && !dbg, bloom: S.bloom && !flat, tone: true, fxaa: S.aa === 'fxaa', fun }, chain = (S.order.length ? S.order : CHAIN).filter(k => runs[k] ?? (!flat && !v.cam && this.own[k]?.on && (!this.inLens?.(k) || !!S.lensOwn?.includes(k)))), last = chain.findLast(k => !LAYS.includes(k)); v.chain = chain;
    const out = this.tex(v, 'out', ow, oh, LDR, RT | TB | CS); v.outE = out; v.hdrE = cur; let toned = false, metered = false, bloomV = blackV, n = 0; const M = () => toned ? 0 : 1;
    const next = k => k === last && toned ? out : toned ? this.tex(v, 'ldr' + n++, ow, oh, LDR, RT | TB) : this.tex(v, 'mid' + n++, cur.w, cur.h, HDR, RT | TB); // where a step writes
    const base = () => { if (!cur.keep) return cur; const t = toned ? this.tex(v, 'ldr' + n++, cur.w, cur.h, LDR, RT | TB) : this.tex(v, 'mid' + n++, cur.w, cur.h, HDR, RT | TB); this.full(enc, v, 'Copy the picture', 'upsample', t, { spec: 'tex', res: [cur.view], mode: M() }); return cur = t; }; // never paint over a picture that the next frame still needs
    const right = v3.norm(v3.cross(cam.fwd, cam.up || [0, 1, 0])), up = v3.cross(right, cam.fwd), qspec = 'ro depth'; let nq = 0;
    const steps = {
      // screen-space reflections
      ssr: () => { const c2 = this.tex(v, 'color2', cur.w, cur.h, cur.tex.format, RT | TB | CS); this.full(enc, v, 'Screen reflections', 'ssr', c2, { spec: 'depth tex tex cube', res: [depth.view, nrm.view, cur.view, this.probeCube], a: [S.ssrSteps, S.ssrDist, S.ssrThick, S.ssrMiss ? 1 : 0], b: [S.probe ? 1 : 0, 0, 0, 0], mode: M() }); cur = c2; if (tap) tap.at(enc, v, 'ssr', c2); },
      // fog: light scattered by the air, then laid over the picture like a sheet of tinted glass
      fog: () => { const k = S.fogHalf ? 2 : 1, t = this.tex(v, 'fog', w / k, h / k, HDR, RT | TB); this.full(enc, v, 'Fog march', 'fog', t, { spec: 'depth darr darr cmp ro', res: [depth.view, shadowView, spotView, this.cmpS, this.lightBuf], a: [S.fogNoise ? 1 : 0, 0, 0, 0], c: { CASCADES: S.cascades, SUN: S.airSun, SUN_SHADOW: S.airShadow, SKYLIGHT: S.airSky, TORCH: S.flashlight, LAMPS: S.airLamps && sc.nlights > 0, FORWARD: S.airForward, HIDE: S.airHide, WISPS: S.airWisps > 0, CLOUDS: v.nclouds > 0, LOOK: { off: 0, thick: 1, sun: 2, clear: 3, steps: 4 }[S.airLook] }, mode: 1 }); v.fogE = t; if (tap) tap.at(enc, v, 'fog', t); this.full(enc, v, 'Fog composite', 'upsample', base(), { spec: 'tex', res: [t.view], blend: 'over', load: true, mode: M() }); },
      // transparency: sorted quads, blended on top
      smoke: () => {
        const quads = dbg ? [] : sc.buildQuads(right, up, cam.eye); if (S.sortAlpha) quads.sort((a, b) => b.d - a.d); nq = v.nquads = Math.min(4000, quads.length); const fits = cur.w === w && cur.h === h;
        if (nq) {
          const q = this.qdata ||= new Float32Array(64000); for (let i = 0; i < nq; i++) { const z = quads[i]; q.set([...z.c, z.kind, ...z.r, z.seed, ...z.u, 0, ...z.col, z.a], i * 16); } d.queue.writeBuffer(v.quads, 0, q, 0, nq * 16);
          const half = S.halfSmoke || !fits, wr = S.smokeDepthWrite && !half, tgt = half ? this.tex(v, 'smoke', w / 2, h / 2, HDR, RT | TB) : base(), p = this.pipe('particles', { groups: [P0, qspec], t: [tgt.tex.format], blend: 'over', d: half ? undefined : { f: df, w: wr, c: cmp } });
          const r = enc.beginRenderPass({ colorAttachments: [att(tgt, !half)], depthStencilAttachment: half ? undefined : wr ? dAtt(true) : { view: depth.view, depthReadOnly: true }, timestampWrites: this.timer.mark(T, 'Smoke and glass') });
          if (this.ev(v, 'Smoke and glass', `${nq} transparent quads`, nq * 2, { e: tgt, mode: half ? 1 : M() })) { v.stats.draws++; v.stats.tris += nq * 2; r.setPipeline(p); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [this.slot(null, [S.soft && !wr ? 1 : 0, half ? 1 : 0, S.additive ? 1 : 0, 0], [half ? 2 : 1, 0, 0, 0])]); r.setBindGroup(1, this.bind(qspec, v.quads, wr ? (this.noDepthV ||= this.noDepth.createView()) : depth.view)); r.draw(6, Math.ceil(nq * this.part(v))); v.events.at(-1).grow = true; } r.end(); if (tap && half) tap.at(enc, v, 'smoke', tgt);
          if (half) this.full(enc, v, 'Smoke upsample', 'upsample', base(), { spec: 'tex', res: [tgt.view], blend: 'over', load: true, mode: M() });
        }
        if (S.swarm !== 'none' && !dbg && !v.cam && fits) { const t = base(); this.swarm?.draw(enc, v, S, t, t.tex.format, depth, df, cmp); }
        if (S.skyAt === 'late' && !S.noSky && !S.rtPrimary && !deferred && fits) { // engine builder: sky drawn after the smoke wipes out smoke that has no wall behind it
          const t = base(), p = this.pipe('main', { groups: [G0, G1, G2], vs: 'vsSky', fs: 'fsSky', t: [t.tex.format], d: { f: df, w: 0, c: skyCmp }, c: C }), r = enc.beginRenderPass({ colorAttachments: [att(t, true)], depthStencilAttachment: { view: depth.view, depthReadOnly: true }, timestampWrites: this.timer.mark(T, 'Sky, drawn late') }); r.setPipeline(p); r.setBindGroup(0, g0); r.setBindGroup(1, g1, [0]); r.setBindGroup(2, surf(aoV, rayV)); if (this.ev(v, 'Sky, drawn late', 'sky', 1, { e: t, mode: 1 })) r.draw(3); r.end(); }
      },
      // temporal anti-aliasing and upscaling
      taa: () => {
        const a = this.tex(v, 'hist0', ow, oh, HDR, RT | TB), b = this.tex(v, 'hist1', ow, oh, HDR, RT | TB), [from, to] = v.hist ? [b, a] : [a, b]; if (v.wasTAA !== this.frame - 1) v.histOK = false;
        this.full(enc, v, 'Temporal AA', 'taa', to, { spec: 'tex tex tex depth', res: [cur.view, from.view, vel ? vel.view : blackV, depth.view], a: [S.blend, S.motion ? 1 : 0, S.clampHist ? 1 : 0, v.histOK ? 1 : 0], mode: M() }); v.hist ^= 1; v.histOK = true; v.wasTAA = this.frame; cur = to; cur.keep = true; if (tap) tap.at(enc, v, 'taa', to);
      },
      // bloom: shrink, shrink, shrink, then add back up. The tone curve adds it to the picture if it comes next
      bloom: () => {
        const L = [0, 1, 2, 3, 4].map(i => this.tex(v, 'bloom' + i, ow >> (i + 1), oh >> (i + 1), HDR, RT | TB)); let src = cur; L.forEach((t, i) => { this.full(enc, v, 'Bloom', 'bloom', t, { fs: 'fsDown', spec: 'tex', res: [src.view], a: [S.bloomThreshold, i ? 0 : 1, 0, 0], label: `shrink to 1/${2 << i}`, mode: 1 }); src = t; });
        for (let i = 3; i >= 0; i--) this.full(enc, v, 'Bloom', 'bloom', L[i], { fs: 'fsUp', spec: 'tex', res: [L[i + 1].view], blend: 'add', load: true, label: `grow to 1/${2 << i}`, mode: 1 }); v.bloomE = L[0]; if (tap) tap.at(enc, v, 'bloom', L[0]);
        if (chain[chain.indexOf('bloom') + 1] === 'tone') bloomV = L[0].view; else this.full(enc, v, 'Bloom', 'glowadd', base(), { spec: 'tex', res: [L[0].view], a: [S.bloomStrength, 0, 0, 0], blend: 'add', load: true, label: 'add the glow to the picture', mode: M() });
      },
      tone: () => { v.hdrE = cur; toned = true; const t = next('tone'); this.full(enc, v, 'Tone map', 'tonemap', t, { spec: 'tex tex', res: [cur.view, bloomV], a: [{ clamp: 0, reinhard: 1, filmic: 2 }[S.tonemap], S.bloom ? S.bloomStrength : 0, S.upscale === 'nearest' ? 1 : 0, flat ? 1 : 0], b: [S.linear ? 0 : 1, flat || S.levels > 255 ? 0 : S.levels, S.dither ? 1 : 0, S.ditherLive ? 1 : 0] }); cur = t; if (tap?.blow === T) tap.tile(enc, v, 'tone', t, tap.bigAtlas(), BW, BH); },
      fxaa: () => { const t = next('fxaa'); this.full(enc, v, 'FXAA', 'fxaa', t, { spec: 'tex', res: [cur.view], mode: M() }); cur = t; },
      fun: () => { const t = next('fun'); this.full(enc, v, 'Picture effects', 'remix', t, { spec: 'tex depth', res: [cur.view, depth.view], a: [S.pixel, S.steps, S.mirrors, S.outline], b: [S.tv, S.thermal, S.hue, S.waves], mode: M() }); cur = t; },
      // a pass that the learner wrote. If it looks at its own last picture, it gets two pictures and swaps them every frame
      own: k => {
        const o = this.own[k], m = v['own_' + k] ||= { i: 0, at: -9 }; let was = cur, t; if (o.uses.includes('before')) { const H = [0, 1].map(i => this.tex(v, k + 'was' + i, cur.w, cur.h, HDR, RT | TB)); if (m.at === this.frame - 1 && m.w === cur.w && m.toned === toned) was = H[m.i]; m.i ^= 1; t = H[m.i]; t.keep = true; } else t = next(k); Object.assign(m, { at: this.frame, w: cur.w, toned });
        this.full(enc, v, OWNNAME(k), k, t, { spec: 'tex tex depth tex tex tex tex tex', res: [cur.view, was.view, depth.view, nrm?.view || blackV, vel?.view || blackV, runs.bloom && v.bloomE?.view || blackV, runs.fog && v.fogE?.view || blackV, S.ssao && aoV || whiteV], b: [...o.knobs], mode: M() }); cur = t; if (tap) { t.toned = toned; tap.at(enc, v, k, t); }
      },
    };
    if (this.water?.n && !dbg && !flat && !S.rtPrimary && depth) { const t = this.water.draw(this, enc, v, S, { cur, depth, w, h, df, cmp, clear }); if (t) { cur = t; if (tap) tap.at(enc, v, 'water', t); } } // free play
    for (const k of chain) { if (S.autoExposure && !dbg && !metered && !toned && !v.cam && (k === 'bloom' || k === 'tone')) { metered = true; this.meter(enc, v, S, cur); } if (steps[k]) steps[k](); else steps.own(k); }
    if (cur !== out) this.full(enc, v, 'Copy to the screen', 'upsample', out, { spec: 'tex', res: [cur.view] });
    if (tap) { const blow = tap.blow; tap.blow = null; tap.at(enc, v, 'tone', out); tap.blow = blow; }
    // ---- everything below only runs for inspection and is not counted in the frame cost ----
    if ((S.view === 'overdraw' || v.wantOverdraw) && !S.rtPrimary) this.overdrawPass(enc, v, S, batches, { w, h, cmp, pre, df, C, geo, surf, clear, nq, qspec, cull3 });
    let sh = null; if (v.limit != null) { const i = Math.min(Math.ceil(v.limit), v.events.length) - 1, e = v.events[i], k = Math.ceil(v.limit) > v.events.length ? 1 : v.limit - i; sh = e ? e.show : null; v.at = e; v.wipe = null; if (e && !e.grow && k < 1) v.wipe = { k, sh: v.events.slice(0, i).findLast(q => !this.out(v, q.pass))?.show }; } else sh = { depth: { e: depth, mode: 2 }, velocity: vel && { e: vel, mode: 5 }, ao: v.aoE && S.ssao && { e: v.aoE, mode: 6 }, shadowmap: shadows && { shadow: v.t.shadow, n: S.cascades }, overdraw: v.t.overdraw && { e: v.t.overdraw, mode: 7, k: 12 }, bloom: S.bloom && { e: v.bloomE, mode: 1 }, lampmap: spotView !== this.noShadowView && { shadow: v.t.shadowSpot, n: 4, first: wantT ? 0 : 1 }, area: areaV && { e: v.areaE, mode: 6 }, fog: (S.fog > 0 || v.nclouds) && v.fogE && { e: v.fogE, mode: 1 }, rtcost: v.t.raycost && (S.rtReflect || S.rtShadow || S.rtPrimary) && { e: v.t.raycost, mode: 9, k: 120 } }[S.view] || null;
    const inspect = (sh, box) => { const isD = sh.e === depth; this.full(enc, v, 'Inspect', sh.shadow ? 'showShadow' : isD ? 'showDepth' : 'show', out, { spec: sh.shadow ? 'darr' : isD ? 'depth' : sh.e.tex?.format === 'r32float' ? 'utex' : 'tex', res: [sh.shadow ? sh.shadow.view : sh.e.view], a: [sh.mode || 0, sh.n || sh.k || 1, 0, 0], silent: true, debug: true, notime: true, box, load: !!box }); };
    if (sh && sh.e !== out) inspect(sh);
    if (v.limit != null && v.wipe) { const y = Math.round(oh * v.wipe.k), p = v.wipe.sh; if (y < oh) { if (p && p.e !== out) inspect(p, [0, y, ow, oh - y]); else if (!p) this.full(enc, v, 'Inspect', 'fill', out, { spec: 'tex', res: [blackV], silent: true, debug: true, notime: true, box: [0, y, ow, oh - y], load: true }); } } // slow motion: the older picture is still there below the line
    if (this.wantPixel?.tag === T) { const { x, y, cb } = this.wantPixel, X = clamp(Math.floor(x * ow), 0, ow - 1), Y = clamp(Math.floor(y * oh), 0, oh - 1); this.wantPixel = null; this.readback(enc, 'px', { texture: out.tex, origin: [X, Y] }, 4, b => cb([...new Uint8Array(b)])); }
    v.cpu += (performance.now() - t0 - v.cpu) * .06;
  }
  ownNeeds(S) { return S.order.some(k => this.own[k]?.on && this.own[k].uses.some(u => u === 'normal' || u === 'moved')); }
  overdrawPass(enc, v, S, batches, o) {
    const t = this.tex(v, 'overdraw', o.w, o.h, 'r16float', RT | TB), od = this.tex(v, 'odepth', o.w, o.h, o.df, RT | TB), pre = o.pre && S.path !== 'deferred', dep = pre ? v.t.depth : od;
    const p = this.pipe('geo', { groups: [G0, G1, G2], vs: S.smallVerts ? 'vsSmall' : 'vs', fs: 'fsCount', t: ['r16float'], blend: 'add', vb: S.smallVerts ? 'small' : 'mesh', d: { f: o.df, w: pre || !S.depthTest ? 0 : 1, c: pre ? 'equal' : o.cmp }, cull: o.cull3, c: o.C });
    const r = enc.beginRenderPass({ colorAttachments: [{ view: t.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }], depthStencilAttachment: { view: dep.view, depthClearValue: o.clear, depthLoadOp: pre ? 'load' : 'clear', depthStoreOp: 'store' } }); r.setPipeline(p); o.geo(r); r.setBindGroup(2, o.surf(this.whiteV, this.blackV));
    for (const b of batches) r.drawIndexed(b.mesh.count, b.n, b.mesh.first, 0, b.first);
    if (o.nq) { r.setPipeline(this.pipe('particles', { groups: [P0, o.qspec], t: ['r16float'], blend: 'add', d: { f: o.df, w: 0, c: o.cmp } })); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [this.slot(null, [0, 0, 0, 1], [1, 0, 0, 0])]); r.setBindGroup(1, this.bind(o.qspec, v.quads, this.noDepthV ||= this.noDepth.createView())); r.draw(6, o.nq); } r.end();
    this.reduce(enc, v, 'od' + v.tag, 0, t.view, t.view, o.w, o.h, u => { v.overdraw = u[0] / Math.max(1, u[1]); });
  }
  reduce(enc, v, key, mode, a, b, w, h, cb) { if (this.pending[key]) return; enc.clearBuffer(v.sums); const c = enc.beginComputePass(), n = mode === 1 ? 64 : 8; c.setPipeline(this.pipe('reduce', { cs: 'main', groups: [P0, 'tex tex rw'] })); c.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [this.slot(null, [mode, 0, 0, 0])]); c.setBindGroup(1, this.bind('tex tex rw', a, b, v.sums)); c.dispatchWorkgroups(Math.ceil(w / n), Math.ceil(h / n)); c.end(); this.readback(enc, key, v.sums, 16, x => cb(new Uint32Array(x))); }
  occlusionPass(enc, v, S, cam, df) {
    const key = 'occ' + v.tag; if (this.pending[key]) return; const list = v.candidates.filter(it => !(it.flags & 1) && it.group !== 'decal').slice(0, QCAP), n = list.length; if (!n) return; v.qs ||= this.d.createQuerySet({ type: 'occlusion', count: QCAP }); v.qres ||= this.d.createBuffer({ size: QCAP * 8, usage: BU.QUERY_RESOLVE | BU.COPY_SRC });
    const f = this.boxData ||= new Float32Array(QCAP * 6); list.forEach((it, i) => { for (let k = 0; k < 3; k++) { f[i * 6 + k] = it.lo[k] - .03; f[i * 6 + 3 + k] = it.hi[k] + .03; } }); this.d.queue.writeBuffer(v.boxes, 0, f, 0, n * 6);
    const p = this.pipe('occlusion', { groups: [P0], fs: null, vb: 'box', d: { f: df, w: 0, c: S.reversed ? 'greater-equal' : 'less-equal' } }), r = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: v.t.depth.view, depthReadOnly: true }, occlusionQuerySet: v.qs, timestampWrites: this.timer.mark(v.tag, 'Occlusion tests') }); r.setPipeline(p); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [0]); r.setVertexBuffer(0, v.boxes);
    for (let i = 0; i < n; i++) { r.beginOcclusionQuery(i); r.draw(36, 1, 0, i); r.endOcclusionQuery(); } r.end(); enc.resolveQuerySet(v.qs, 0, n, v.qres, 0); const e = cam.eye, inside = list.map(it => e[0] > it.lo[0] - .3 && e[0] < it.hi[0] + .3 && e[1] > it.lo[1] - .3 && e[1] < it.hi[1] + .3 && e[2] > it.lo[2] - .3 && e[2] < it.hi[2] + .3);
    this.readback(enc, key, v.qres, n * 8, x => { const u = new BigUint64Array(x); v.vis.fill(1); list.forEach((it, i) => { v.vis[it.idx] = inside[i] || u[i] > 0n ? 1 : 0; }); });
  }
  // ---------- GPU-driven rendering ----------
  gpuCull(enc, v, S, cull, planes, W, frozen) {
    const sc = this.scene, d = this.d, cl = sc.M.clusters(), key = [W.bots, W.lights, sc.me.on, sc.holeN, sc.toys?.rev].join();
    if (!this.clTable) { this.clTable = this.g.bufOf(cl.data, BU.STORAGE, 'cluster table'); this.pairBuf = this.g.buf(300000 * 8, BU.STORAGE, 'pairs'); }
    if (this.pairKey !== key) { const u = new Uint32Array(600000); let n = 0; for (const it of sc.items) { if (!it.on || it.flags & 1 || it.lods[0].busy) continue; for (const m of it.lods) for (const c of cl.of.get(m)) { if (n >= 300000) break; u[n * 2] = it.idx; u[n * 2 + 1] = c; n++; } } d.queue.writeBuffer(this.pairBuf, 0, u, 0, n * 2); this.pairN = n; this.pairKey = key; }
    v.kept ||= this.g.buf(262144 * 16, BU.STORAGE, 'kept clusters'); v.args ||= this.g.buf(32, BU.STORAGE | BU.INDIRECT | BU.COPY_SRC, 'draw arguments'); v.cullU ||= this.g.buf(144, BU.UNIFORM, 'cull settings');
    d.queue.writeBuffer(v.args, 0, new Uint32Array([192, 0, 0, 0, 0, 0, 0, 0])); const f = new Float32Array(36), fp = frustumPlanes(m4.mul(m4.persp(S.fov * Math.PI / 180, v.w / v.h, S.near, S.far, false), m4.view(cull.eye, cull.fwd, cull.up))); for (let i = 0; i < 4; i++) f.set(fp[i], i * 4); f.set(v.hizVP || m4.id(), 16); f.set([(S.gpuFrustum ? 1 : 0) | (S.gpuCone ? 2 : 0) | (S.gpuHiz ? 4 : 0), S.lod ? S.lodScale * (S.fov / 75) : 0, v.hizVP ? 1 : 0, this.pairN], 32); d.queue.writeBuffer(v.cullU, 0, f);
    const c = enc.beginComputePass({ timestampWrites: this.timer.mark(v.tag, 'GPU culling') }); c.setPipeline(this.pipe('gpucull', { cs: 'main', groups: [P0, CULLG] })); c.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [0]); c.setBindGroup(1, this.bind(CULLG, this.inst, this.clTable, this.pairBuf, v.kept, v.args, v.hizAll || (this.blackV ||= this.black.createView()), v.cullU)); const g = Math.ceil(this.pairN / 64); c.dispatchWorkgroups(Math.min(1024, g), Math.ceil(this.pairN / 65536)); c.end();
    this.readback(enc, 'gpu' + v.tag, v.args, 32, x => { const u = new Uint32Array(x); v.gpuInfo = { kept: u[1], outside: u[4], away: u[5], hidden: u[6], tested: u[7], total: this.pairN }; });
  }
  buildPyramid(enc, v, depth, w, h) {
    const W = 2 ** Math.floor(Math.log2(w / 2)), H = 2 ** Math.floor(Math.log2(h / 2)), n = Math.floor(Math.log2(Math.max(W, H))) + 1; if (v.hizK !== W + 'x' + H) { v.hizK = W + 'x' + H; const t = this.g.tex(W, H, 'r32float', RT | TB, { mips: n }); v.hizAll = t.createView(); v.hizV = Array.from({ length: n }, (_, i) => t.createView({ baseMipLevel: i, mipLevelCount: 1 })); }
    const p = this.pipe('pyramid', { groups: [P0, 'depth utex'], t: ['r32float'] }); for (let i = 0; i < n; i++) { const r = enc.beginRenderPass({ colorAttachments: [{ view: v.hizV[i], loadOp: 'clear', storeOp: 'store' }], timestampWrites: this.timer.mark(v.tag, 'Depth pyramid') }); r.setPipeline(p); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [this.slot(null, [i ? 0 : 1, Math.max(1, W >> i), Math.max(1, H >> i), 0])]); r.setBindGroup(1, this.bind('depth utex', depth.view, i ? v.hizV[i - 1] : this.blackV)); r.draw(3); r.end(); } v.hizVP = v.clean;
  }
  // ---------- ray traced helpers ----------
  dispatch(enc, v, name, prog, spec, res, a, b, x, y, z = 1) { const c = enc.beginComputePass({ timestampWrites: this.timer.mark(v.tag, name) }); c.setPipeline(this.pipe(prog, { cs: 'main', groups: [P0, TG, spec] })); c.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.samplers.trilinear), [this.slot(null, a, b)]); c.setBindGroup(1, this.bind(TG, this.nodeBuf, this.triBuf, this.mapViews[0], this.matBuf)); c.setBindGroup(2, this.bind(spec, ...res)); c.dispatchWorkgroups(x, y, z); c.end(); }
  // Baked light is computed once and then trusted, even after the sun or the door has moved. That is the point of the lesson.
  bake(enc, v, S, W) {
    const live = S.gi === 'probes' && S.probeLive; if (this.bakeFrame === this.frame) return; this.bakeFrame = this.frame; const need = [S.giFrom, S.giTo].join(); if (this.bakeKey !== need) { this.bakeKey = need; this.bakeN = 0; } if (this.bakeN >= 48 && !live) return; this.uploadBVH();
    if (!this.bakeN) enc.clearBuffer(this.gi); this.bakeN++; this.dispatch(enc, v, 'Baking light', 'bake', 'rw', [this.gi], [live && this.bakeN > 48 ? 1 : 0, this.dynRoot, live ? 3 : 6, live && this.bakeN > 48 ? .9 : 1], [S.giFrom, S.giTo, 0, 0], Math.ceil((13824 + 256) / 64), 1);
  }
  rebake() { this.bakeN = 0; }
  captureProbe(enc, v, W) {
    const key = W.probeAt.join(); if (this.probeKey === key) return; this.probeKey = key; this.uploadBVH(); this.dispatch(enc, v, 'Probe capture', 'probe', `outarr:${HDR}`, [this.probeTex.createView({ dimension: '2d-array', mipLevelCount: 1 })], [0, this.dynRoot, 0, 0], [0, 0, 0, 0], 16, 16, 6); for (let l = 0; l < 6; l++) this.mipLayer(enc, this.probeTex, l);
  }
  meter(enc, v, S, e) { // average brightness of the picture -> exposure, eased over time like an eye
    const now = performance.now(), dt = Math.min(.1, (now - (v.meterT || now)) / 1000); v.meterT = now; const goal = .18 / Math.max(.004, v.lum ?? .18); v.auto = (v.auto || 1) * Math.pow(clamp(goal, .15, 12) / (v.auto || 1), 1 - Math.exp(-dt * S.adaptSpeed)); this.reduce(enc, v, 'lum' + v.tag, 2, e.view, e.view, e.w, e.h, u => { if (u[1]) v.lum = 2 ** (u[0] / u[1] / 256 - 10); });
  }
  uploadBVH() {
    if (this.bvhFrame === this.frame) return; this.bvhFrame = this.frame; const sc = this.scene, s = sc.staticBVH();
    if (this.bvhOf !== s) { this.bvhOf = s; this.nodeBuf = this.g.buf((s.count + 28010) * NODE_WORDS * 4, BU.STORAGE, 'bvh nodes'); this.triBuf = this.g.buf((s.ntris + 14010) * TRI_WORDS * 4, BU.STORAGE, 'bvh triangles'); this.d.queue.writeBuffer(this.nodeBuf, 0, s.nodes); this.d.queue.writeBuffer(this.triBuf, 0, s.tris); }
    const b = sc.dynamicBVH(s.count, s.ntris); this.dynRoot = b.ntris ? s.count : 0; this.triTotal = s.ntris + b.ntris; this.d.queue.writeBuffer(this.nodeBuf, s.count * NODE_WORDS * 4, b.nodes); this.d.queue.writeBuffer(this.triBuf, s.ntris * TRI_WORDS * 4, b.tris);
  }
  // ---------- called once per animation frame ----------
  frameStart() { this.scene.hideMe = this.views.B.S?.rtPrimary || this.views.A.S?.rtPrimary;
    this.frame++; this.pn = 1; this.idn = 0; this.after = []; this.pslotRes ||= { buffer: this.pbuf, size: 160 }; this.timer.begin(); const sc = this.scene, q = this.d.queue, s = sc.dynStart * INST, e = sc.items.length * INST;
    if (sc.instDirty !== false) { q.writeBuffer(this.inst, 0, sc.inst); sc.instDirty = false; } const robots = s + Math.max(1, sc.W.bots) * INST; q.writeBuffer(this.inst, s * 4, sc.inst, s, robots - s); const rest = s + MAXBOTS * INST; q.writeBuffer(this.inst, rest * 4, sc.inst, rest, e - rest);
    const half = sc.botHalf || 0, F16 = 16; if (sc.W.anim === 'cpu' && sc.W.bots) { const o = sc.slotBase(0, half) * F16; q.writeBuffer(this.boneBuf, o * 4, sc.bones, o, sc.W.bots * JN * F16); } const me = sc.slotBase(MAXBOTS, half) * F16; q.writeBuffer(this.boneBuf, me * 4, sc.bones, me, JN * F16);
    if (sc.nlights) q.writeBuffer(this.lightBuf, 0, sc.lightData, 0, sc.nlights * 8); return this.enc = this.d.createCommandEncoder();
  }
  present(left, right, split, diff) {
    const enc = this.enc, v = right || left, L = (left || right).outE, R = (right || left).outE, r0 = this.capTex || this.ctx.getCurrentTexture(), tv = { view: r0.createView(), tex: { format: this.fmt } };
    const p = this.pipe('present', { groups: [P0, 'tex tex'], t: [this.fmt] }), off = this.slot(null, [left && right ? split : left ? 2 : -1, left && right && !diff ? 1 / this.canvas.width : 0, diff ? 1 : 0, 0]), r = enc.beginRenderPass({ colorAttachments: [{ view: tv.view, loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(p); r.setBindGroup(0, this.bind(P0, v.frame, this.pslotRes, this.clampS), [off]); r.setBindGroup(1, this.bind('tex tex', L.view, R.view)); r.draw(3);
    const n = Math.min(this.lines.length, 30000); if (n) { const f = this.lineData ||= new Float32Array(60000 * 7); for (let i = 0; i < n; i++) { const [a, b, c] = this.lines[i]; f.set(a, i * 14); f.set(c, i * 14 + 3); f.set(b, i * 14 + 7); f.set(c, i * 14 + 10); } this.d.queue.writeBuffer(this.lineBuf, 0, f, 0, n * 14); r.setPipeline(this.pipe('lines', { groups: [P0, 'depth'], t: [this.fmt], blend: 'src', topo: 'line-list', vb: 'line' })); r.setBindGroup(1, this.bind('depth', v.depthE.view)); r.setVertexBuffer(0, this.lineBuf); r.draw(n * 2); } r.end();
    const done = this.timer.resolve(enc), sent = performance.now(), only = right ? 'B' : 'A'; this.d.queue.writeBuffer(this.pbuf, 0, this.pdata, 0, this.pn * PSLOT / 4); if (this.idn) this.d.queue.writeBuffer(this.idBuf, 0, this.ids, 0, this.idn); this.d.queue.submit([enc.finish()]); done?.(); if (!this.timer.on && !this.estimating) { this.estimating = true; this.d.queue.onSubmittedWorkDone().then(() => { this.estimating = false; this.timer.take([{ view: only, name: 'Whole frame (estimate)' }], [0n, BigInt(Math.round((performance.now() - sent) * 1e6))]); }); } for (const f of this.after) f(); this.lines = [];
  }
  // Draw one frame into an ordinary texture instead of the canvas (used by tests).
  capture(draw) { const t = this.capTex = this.g.tex(this.canvas.width, this.canvas.height, this.fmt, RT | CS); draw(); this.capTex = null; return t; }
  memory(v) { let b = 0; for (const k in v.t) { const t = v.t[k].tex; b += t.width * t.height * t.depthOrArrayLayers * (BPP[t.format] || 4); } return b; }
}
