// Taps on the pipes between stages. The renderer calls at() right after a stage has written its picture, and a tap can then blank it,
// scramble it, hold an old one, or replace it with the picture from another stage. Nothing is faked: later stages read what the tap left.
import { BU, TU } from './gpu.js';
import { INST, MAXBOTS } from './scene.js';
import { SRC, ORIGINAL, POST } from './shaders.js';
import { m4 } from './math.js';
const add = (k, s) => { SRC[k] = ORIGINAL[k] = s; if (!POST.includes(k)) POST.push(k); };
// P.a: mode (0 one value, 1 noise, 2 copy), value, seed, gain
const PICK = /* wgsl */`fn mess(p: vec2f) -> f32 { return fract(sin(dot(floor(p), vec2f(12.9898, 78.233)) + P.a.z) * 43758.5453); }
fn pick(i: FS) -> vec4f { if (P.a.x < 0.5) { return vec4f(P.a.y); } if (P.a.x < 1.5) { let q = i.pos.xy / P.b.x; return vec4f(mess(q), mess(q + 17), mess(q + 43), 1); } return textureLoad(src, vec2i(i.uv * vec2f(textureDimensions(src))), 0) * vec4f(vec3f(P.a.w), 1); }\n`;
add('tapColor', `@group(1) @binding(0) var src: texture_2d<f32>;\n${PICK}@fragment fn fs(i: FS) -> @location(0) vec4f { return pick(i); }\n`);
add('tapDepth', `@group(1) @binding(0) var src: texture_2d<f32>;\n${PICK}@fragment fn fs(i: FS) -> @builtin(frag_depth) f32 { let c = pick(i); return clamp(select(c.r, dot(c.rgb, vec3f(0.3, 0.5, 0.2)), P.b.y > 0.5), 0, 1); }\n`);
add('tapKeep', `@group(1) @binding(0) var src: texture_depth_2d;\n@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(textureLoad(src, vec2i(i.pos.xy), 0), 0, 0, 1); }\n`);
add('showMaps', `@group(1) @binding(0) var src: texture_2d_array<f32>;\n@fragment fn fs(i: FS) -> @location(0) vec4f { let q = i.uv * vec2f(4, 2); let c = floor(q); return vec4f(textureSampleLevel(src, samp, fract(q), u32(c.y * 4 + c.x), 0).rgb, 1); }\n`);

export const STAGES = {
  world: { name: 'Positions', at: [0, 0], makes: 'where every object and robot is standing', cpu: 1 }, list: { name: 'Draw list', at: [0, 1], makes: 'the list of things in view, nearest first', cpu: 1 }, maps: { name: 'Textures', at: [0, 2], makes: 'the images wrapped around objects' },
  shadow: { name: 'Shadow map', at: [1, 0], pass: ['Shadow map'], makes: 'how far the sun can see in each direction' }, depth: { name: 'Depth', at: [1, 1], pass: ['Depth and normals'], makes: 'how far away each pixel is' }, normal: { name: 'Normals', at: [1, 2], pass: ['Depth and normals'], shared: 1, makes: 'which way each pixel faces' },
  motion: { name: 'Motion', at: [2, 0], pass: ['Depth and normals'], shared: 1, makes: 'how far each pixel moved since the last frame' }, ao: { name: 'Creases', at: [2, 2], pass: ['Ambient occlusion', 'Occlusion blur'], makes: 'which corners the sky cannot reach' }, light: { name: 'Main light', at: [2, 1], pass: ['Main pass'], makes: 'the lit picture, before any finishing' },
  fog: { name: 'Fog', at: [3, 0], pass: ['Fog march', 'Fog composite'], makes: 'light scattered by the air' }, smoke: { name: 'Smoke', at: [3, 2], pass: ['Smoke and glass', 'Smoke upsample'], makes: 'a layer of see-through puffs' }, taa: { name: 'Smoothing', at: [3, 1], pass: ['Temporal AA'], makes: 'a blend of this frame and earlier ones' },
  bloom: { name: 'Bloom', at: [4, 0], pass: ['Bloom'], makes: 'a glow around bright things' }, tone: { name: 'Tone curve', at: [4, 1], pass: ['Tone map'], makes: 'the numbers your screen receives' },
};
// from, to, and what the reader uses it for
export const PIPES = [
  ['world', 'list', 'To know what is in view, you need to know where things are.', 1], ['world', 'shadow', 'The sun looks at the same objects in the same places.'], ['world', 'depth', 'Every vertex is moved into place before anything is drawn.'], ['world', 'motion', 'Motion compares where things are with where they were.'], ['world', 'light', 'The main pass moves every vertex again.'],
  ['list', 'depth', 'Only listed objects are drawn.'], ['list', 'light', 'Only listed objects are lit.'], ['list', 'normal', 'Only listed objects are drawn.'], ['list', 'motion', 'Only listed objects are drawn.'], ['maps', 'normal', 'The bumps come from a texture.'], ['maps', 'light', 'Color, roughness and bumps all come from textures.'],
  ['shadow', 'light', 'Every pixel asks the shadow map whether something nearer to the sun is in the way.'], ['shadow', 'fog', 'The fog asks it too, once per step. That is what makes shafts of light.'], ['depth', 'light', 'A pixel is only lit if its distance matches the depth buffer exactly.'], ['depth', 'ao', 'Creases are found by comparing the depth of neighbors.'], ['depth', 'fog', 'The fog stops marching at the first surface.'], ['depth', 'smoke', 'Smoke hides behind walls and fades where it touches them.'],
  ['normal', 'ao', 'Samples are taken above the surface, so it has to know which way is up.'], ['ao', 'light', 'It darkens the light from the sky.'], ['light', 'taa', 'The new frame.'], ['fog', 'taa', 'The fog is laid over the lit picture first.'], ['smoke', 'taa', 'The smoke is laid over the lit picture first.'], ['motion', 'taa', 'To reuse an old pixel you need to know where it went.'], ['taa', 'bloom', 'The glow is a blur of the bright parts.'], ['taa', 'tone', 'The picture itself.'], ['bloom', 'tone', 'The glow is added just before the curve.'],
];
export const MODES = { cut: 'Pull it out', white: 'All white', noise: 'Scramble it', freeze: 'Freeze it', late: 'One frame late', plug: 'Plug in another' };
export const modesOf = id => id === 'world' || id === 'list' ? ['cut', 'noise', 'freeze', 'plug'] : id === 'maps' ? ['cut', 'white', 'noise', 'plug'] : ['cut', 'white', 'noise', 'freeze', 'late', 'plug'];
export const TW = 192, TH = 108, COLS = 4, ROWS = 6, ORDER = Object.keys(STAGES).filter(k => !STAGES[k].cpu), SHOWN = [...ORDER, 'spot', 'ray', 'gi', 'ssr', 'own1', 'own2', 'own3', 'own4', 'cam', 'end', 'water'];
export const BW = 640, BH = 360; // free play: bigger pictures for the exploded frame
const RT = 0x10, TB = 0x04, CS = 0x01;
export class Taps {
  constructor(r) { this.r = r; this.fault = {}; this.watch = false; this.last = {}; this.store = new Map(); this.tiles = {}; this.on = {}; this.seed = 1; this.frozen = null; }
  get busy() { return this.watch || this.peek || this.blow || Object.keys(this.fault).length > 0; }
  set(id, f) { for (const v of Object.values(this.r.views)) v.histOK = false; /* both copies forget their past together, so old damage is never blamed on the next fault */ if (f) this.fault[id] = f; else delete this.fault[id]; for (const k of [...this.store.keys()]) if (k.startsWith(id + ':')) { const t = this.store.get(k); setTimeout(() => t.tex.destroy(), 600); this.store.delete(k); } this.listHeld = id === 'list' ? null : this.listHeld; if (id === 'world') this.worldHeld = null; }
  clear() { for (const k of Object.keys(this.fault)) this.set(k, null); }
  hit(v, id) { return v.tag === 'B' ? this.fault[id] : null; }
  copyTex(key, w, h, fmt) { let e = this.store.get(key); if (e && (e.w !== w || e.h !== h || e.fmt !== fmt)) { const old = e.tex; setTimeout(() => old.destroy(), 600); e = null; } if (!e) { const tex = this.r.g.tex(w, h, fmt, RT | TB, { label: 'held ' + key }); e = { tex, view: tex.createView(), w, h, fmt, fresh: true }; this.store.set(key, e); } return e; }
  // draw `src` (or a value, or noise) over a target. Depth targets need a pass that writes depth instead of color
  paint(enc, v, to, isDepth, src, a, b = [1, 0, 0, 0]) {
    const r = this.r, spec = 'utex', off = r.slot(null, a, b), p = r.pipe(isDepth ? 'tapDepth' : 'tapColor', isDepth ? { groups: ['u dyn samp', spec], t: [], d: { f: to.fmt, w: 1, c: 'always' } } : { groups: ['u dyn samp', spec], t: [to.fmt] });
    const q = enc.beginRenderPass(isDepth ? { colorAttachments: [], depthStencilAttachment: { view: to.view, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' } } : { colorAttachments: [{ view: to.view, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] }); q.setPipeline(p); q.setBindGroup(0, r.bind('u dyn samp', v.frame, r.pslotRes, r.clampS), [off]); q.setBindGroup(1, r.bind(spec, src || r.blackV)); q.draw(3); q.end();
  }
  keep(enc, v, src, isDepth, to) { // copy a stage's raw numbers aside
    const r = this.r; if (!isDepth) return this.paint(enc, v, to, false, src, [2, 0, 0, 1]); const p = r.pipe('tapKeep', { groups: ['u dyn samp', 'depth'], t: [to.fmt] }), q = enc.beginRenderPass({ colorAttachments: [{ view: to.view, loadOp: 'clear', storeOp: 'store' }] }); q.setPipeline(p); q.setBindGroup(0, r.bind('u dyn samp', v.frame, r.pslotRes, r.clampS), [r.slot(null)]); q.setBindGroup(1, r.bind('depth', src)); q.draw(3); q.end();
  }
  at(enc, v, id, e) {
    if (v.limit != null) return; const f = this.hit(v, id), fmt = e.tex.format, isDepth = fmt.startsWith('depth'), layers = e.slices ? e.slices.slice(0, v.S.cascades) : [e.view], w = e.w, h = e.h;
    if (f) layers.forEach((view, i) => {
      const to = { view, fmt }, m = f.mode, one = v => this.paint(enc, this.r.views.B, to, isDepth, null, v, [Math.max(1, Math.round(h / 90)), 0, 0, 0]);
      if (m === 'cut') one([0, 0, 0, 1]); else if (m === 'white') one([0, 1, 0, 1]); else if (m === 'noise') one([1, 0, this.seed % 97, 1]);
      else if (m === 'freeze') { const k = this.copyTex(`${id}:${i}`, w, h, isDepth ? 'r32float' : fmt); if (k.fresh) { this.keep(enc, v, view, isDepth, k); k.fresh = false; } this.paint(enc, v, to, isDepth, k.view, [2, 0, 0, 1]); }
      else if (m === 'late') { const n = this.r.frame & 1, k = [0, 1].map(q => this.copyTex(`${id}:${i}:${q}`, w, h, isDepth ? 'r32float' : fmt)), now = k[n], old = k[n ^ 1]; this.keep(enc, v, view, isDepth, now); now.fresh = false; if (!old.fresh) this.paint(enc, v, to, isDepth, old.view, [2, 0, 0, 1]); }
      else if (m === 'plug') { const s = this.copyOf(f.from); if (s) this.paint(enc, v, to, isDepth, s.view, [2, 0, 0, s.depth && !isDepth ? 12 : 1], [1, isDepth && !s.depth ? 1 : 0, 0, 0]); }
    });
    this.source(enc, v, id, e, isDepth, layers[0]); if (this.watch || this.peek === 2 && v.tag === this.peekAt) this.tile(enc, v, id, e); if (this.blow === v.tag) this.tile(enc, v, id, e, this.bigAtlas(), BW, BH);
  }
  // a stage that something else is plugged into keeps a copy, so a later stage can feed an earlier one with last frame's picture
  source(enc, v, id, e, isDepth, view) { if (v.tag !== 'B' || !Object.values(this.fault).some(f => f.mode === 'plug' && f.from === id)) return; const k = this.copyTex(`src:${id}`, e.w, e.h, isDepth ? 'r32float' : e.tex.format); this.keep(enc, v, view, isDepth, k); k.depth = isDepth; k.fresh = false; }
  copyOf(id) { const k = this.store.get(`src:${id}`); return k && !k.fresh ? k : null; }
  // ---------- things that are not pictures ----------
  worldFor(v) { // the buffer of positions, after tampering
    const f = this.hit(v, 'world'), r = this.r, sc = r.scene; if (!f) return r.inst; const n = sc.items.length * INST, src = sc.inst; let d = this.worldData; if (!d || d.length < src.length) d = this.worldData = new Float32Array(src.length); this.instB ||= r.g.buf(src.byteLength, BU.STORAGE, 'tampered positions');
    if (f.mode === 'freeze') { if (!this.worldHeld) { this.worldHeld = true; d.set(src); } }
    else { d.set(src); const U = new Uint32Array(d.buffer); for (const it of sc.items) { if (!it.on) continue; const o = it.idx * INST; if (f.mode === 'cut') { d.fill(0, o, o + 32); } else if (f.mode === 'noise') { const s = Math.sin(it.idx * 91.7 + Math.floor(r.frame / 6)) * 43758, a = s - Math.floor(s); d[o + 12] += (a - .5) * 1.6; d[o + 13] += (a * 7 % 1 - .5) * 1.2; d[o + 14] += (a * 13 % 1 - .5) * 1.6; } } if (f.mode === 'plug') { const L = sc.items.filter(i => i.on && !(i.flags & 1)); L.forEach((it, i) => { const q = L[(i * 37 + 11) % L.length]; d.copyWithin(it.idx * INST, 0, 0); d.set(src.subarray(q.idx * INST, q.idx * INST + 32), it.idx * INST); }); } }
    r.d.queue.writeBuffer(this.instB, 0, d, 0, n); return this.instB;
  }
  listFor(v, out, shadow) { const f = shadow ? null : this.hit(v, 'list'); if (!f) return out; if (f.mode === 'cut') return []; if (f.mode === 'noise') return out.filter(() => Math.random() < .5); if (f.mode === 'freeze') return this.listHeld ||= out.slice(); return out.slice().sort((a, b) => b.d - a.d); }
  mapsFor(v, maps) { const f = this.hit(v, 'maps'); if (!f) return maps; const flat = (c, key) => this[key] ||= (() => { const n = 64, t = this.r.g.tex(n, n, 'rgba8unorm', TB | 2, { layers: 9 }), px = new Uint8Array(n * n * 4); for (let l = 0; l < 9; l++) { for (let i = 0; i < px.length; i++) px[i] = i % 4 === 3 ? 255 : c < 0 ? Math.random() * 255 : c; this.r.d.queue.writeTexture({ texture: t, origin: [0, 0, l] }, px, { bytesPerRow: n * 4 }, [n, n]); } return t.createView({ dimension: '2d-array' }); })(); return f.mode === 'cut' ? Array(3).fill(flat(0, 'mBlack')) : f.mode === 'white' ? Array(3).fill(flat(255, 'mWhite')) : f.mode === 'noise' ? Array(3).fill(flat(-1, 'mNoise')) : [maps[1], maps[0], maps[2]]; }
  // ---------- small pictures of every stage ----------
  tile(enc, v, id, e, at = this.atlas(v.tag), W = TW, H = TH) {
    const r = this.r, i = SHOWN.indexOf(id),  kind = { shadow: 'showShadow', spot: 'showShadow', depth: 'showDepth', maps: 'showMaps' }[id] || 'show', spec = { showShadow: 'darr', showDepth: 'depth', showMaps: 'arr', show: 'tex' }[kind], mode = { depth: 2, normal: 4, motion: 5, ao: 6, tone: 0, cam: 0, end: 0 }[id] ?? (e.toned ? 0 : 1), p = r.pipe(kind, { groups: ['u dyn samp', spec], t: ['rgba8unorm'] });
    const q = enc.beginRenderPass({ colorAttachments: [{ view: at.view, loadOp: 'load', storeOp: 'store' }] }); q.setViewport((i % COLS) * W, Math.floor(i / COLS) * H, W, H, 0, 1); q.setScissorRect((i % COLS) * W, Math.floor(i / COLS) * H, W, H); if (at.has && !at.has.includes(id)) at.has.push(id); q.setPipeline(p); q.setBindGroup(0, r.bind('u dyn samp', v.frame, r.pslotRes, r.clampS), [r.slot(null, [mode, id === 'spot' ? 4 : v.S.cascades, 0, 0])]); q.setBindGroup(1, r.bind(spec, e.view)); q.draw(3); q.end();
  }
  atlas(tag) { return this.tiles[tag] ||= (() => { const tex = this.r.g.tex(COLS * TW, ROWS * TH, 'rgba8unorm', RT | TB | CS); return { tex, view: tex.createView() }; })(); }
  bigAtlas() { return this.big ||= (() => { const tex = this.r.g.tex(COLS * BW, ROWS * BH, 'rgba8unorm', RT | TB | CS); return { tex, view: tex.createView(), has: [] }; })(); }
  readOne(enc, cb) { // free play: the small pictures of one side only
    const t = this.tiles[this.peekAt]; if (this.reading || !t) return; this.reading = true; const row = COLS * TW * 4, size = row * ROWS * TH, b = this.r.d.createBuffer({ size, usage: BU.MAP_READ | BU.COPY_DST }); enc.copyTextureToBuffer({ texture: t.tex }, { buffer: b, bytesPerRow: row }, [COLS * TW, ROWS * TH]);
    this.r.after.push(() => b.mapAsync(1).then(() => { const x = new Uint8ClampedArray(b.getMappedRange().slice(0)); b.destroy(); this.reading = false; cb(x); }).catch(() => { this.reading = false; }));
  }
  read(enc, cb) { // both sets of small pictures, to the CPU, for the cards and for the damage score
    if (this.reading || !this.tiles.A || !this.tiles.B) return; this.reading = true; const d = this.r.d, row = COLS * TW * 4, size = row * ROWS * TH, bs = ['A', 'B'].map(t => { const b = d.createBuffer({ size, usage: BU.MAP_READ | BU.COPY_DST }); enc.copyTextureToBuffer({ texture: this.tiles[t].tex }, { buffer: b, bytesPerRow: row }, [COLS * TW, ROWS * TH]); return b; });
    this.r.after.push(() => Promise.all(bs.map(b => b.mapAsync(1))).then(() => { const [A, B] = bs.map(b => { const x = new Uint8ClampedArray(b.getMappedRange().slice(0)); b.destroy(); return x; }); this.reading = false; cb(A, B); }).catch(() => { this.reading = false; }));
  }
}
export const cut = (px, id) => { const i = SHOWN.indexOf(id), x = (i % COLS) * TW * 4, y = Math.floor(i / COLS) * TH, o = new Uint8ClampedArray(TW * TH * 4), row = COLS * TW * 4; for (let k = 0; k < TH; k++) o.set(px.subarray((y + k) * row + x, (y + k) * row + x + TW * 4), k * TW * 4); for (let k = 3; k < o.length; k += 4) o[k] = 255; return o; };
export const changed = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n / (a.length / 4); };
