// The game around the renderer: input, cameras, shooting, the pixel gun, debug overlays and the frame loop.
import { v3, m4, clamp, RAD } from './math.js';
import { initGPU } from './gpu.js';
import { Scene, MATS } from './scene.js';
import { Renderer } from './renderer.js';
import { STRIDE } from './geometry.js';
import { BASE } from './settings.js';
import { traceSteps } from './bvh.js';
import { Bench } from './bench.js';
import { Swarm } from './swarm.js';

export const RED = [.95, .16, .1, 1], WHITE = [1, 1, 1, .9], BLUE = [.35, .65, 1, 1], GREY = [.6, .62, .66, .7], GOLD = [1, .8, .3, 1];
export class App {
  static async create(canvas, onError) { const g = await initGPU(onError), scene = new Scene(), r = new Renderer(g, scene, canvas); return new App(g, scene, r, canvas); }
  constructor(g, scene, r, canvas) {
    Object.assign(this, { g, scene, r, canvas }); this.W = scene.W; this.W0 = { ...scene.W, probeAt: [...scene.W.probeAt], tubeAt: [...scene.W.tubeAt], smokeAt: [...scene.W.smokeAt] };
    this.B = { ...BASE }; this.off = {}; this.show = 'on'; this.split = .5; this.paused = false; this.step = null; this.tool = 'rifle'; this.quality = 1; this.O = {}; this.lab = {};
    this.player = { pos: [0, 0, 16], yaw: 0, pitch: 0, vy: 0, phase: 0, speed: 0, eye: [0, 1.65, 16], gunModel: m4.id(), kick: 0, bob: 0 }; this.camMode = 'first'; this.free = null; this.frozen = null;
    this.keys = new Set(); this.stick = [0, 0]; this.mouse = [0, 0]; this.fire = 0; this.queue = []; this.lag = 0; this.hitch = 0; this.uneven = 0; this.cap = 0; this.times = []; this.cpu = 0; this.fps = 60; this.listeners = {}; this.hitAt = 0; this.shotLog = []; this.sens = 1;
    this.X = {}; this.Xoff = {}; this.layers = new Set(); this.bench = new Bench(this, document.getElementById('bench'), document.getElementById('ink')); r.swarm = new Swarm(g, scene, r); this.on('shot', () => r.swarm.shot(scene.lastHit)); this.input(); this.last = performance.now(); this.nextHitch = this.last + 2000; this.raf = requestAnimationFrame(t => this.frame(t));
  }
  on(k, f) { (this.listeners[k] ||= []).push(f); } emit(k, x) { for (const f of this.listeners[k] || []) f(x); }
  get timer() { return this.bench.on ? this.bench.timer : this.r.timer; }
  get A() { return { ...this.B, ...this.off }; }
  // ---------- input ----------
  input() {
    const c = this.canvas; let drag = null, moved = 0, grip = null;
    addEventListener('keydown', e => { if (e.target.closest?.('input,textarea,select,[contenteditable]')) return; const k = e.key.toLowerCase(); if (e.ctrlKey || e.metaKey || e.altKey) return; if ((k === ' ' || k.startsWith('arrow')) && !e.target.closest?.('button,a,summary')) e.preventDefault(); if (!e.repeat) { this.keys.add(k); this.hotkey(k); } });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase())); addEventListener('blur', () => this.keys.clear());
    c.addEventListener('pointerdown', e => {
      c.focus({ preventScroll: true }); const b = c.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height; if (this.locked) { this.fire++; return; }
      if (this.hands?.down(x, y, e)) { drag = 'hands'; moved = 0; c.setPointerCapture(e.pointerId); return; }
      if (this.show === 'split' && Math.abs(x - this.split) < Math.max(.02, 14 / b.width)) { drag = 'split'; grip = [x, y]; moved = 0; c.setPointerCapture(e.pointerId); return; } drag = [e.clientX, e.clientY, x, y]; moved = 0; c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', e => {
      if (this.locked) { this.mouse[0] += e.movementX; this.mouse[1] += e.movementY; return; } const b = c.getBoundingClientRect(); if (this.hands) { this.hands.at = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; if (drag === 'hands') { this.hands.move(e); return; } } if (drag === 'split') { moved += Math.abs(e.movementX); this.split = clamp((e.clientX - b.left) / b.width, .02, .98); return; }
      if (drag) { const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; moved += Math.abs(dx) + Math.abs(dy); drag[0] = e.clientX; drag[1] = e.clientY; this.mouse[0] += dx * 1.4; this.mouse[1] += dy * 1.4; }
      else c.style.cursor = this.show === 'split' && Math.abs((e.clientX - b.left) / b.width - this.split) < .02 ? 'ew-resize' : 'crosshair';
    });
    c.addEventListener('wheel', e => { if (this.hands?.wheel(e)) e.preventDefault(); }, { passive: false }); c.addEventListener('contextmenu', e => { if (this.hands) e.preventDefault(); }); c.addEventListener('pointerleave', () => { if (this.hands && !drag) this.hands.at = null; });
    c.addEventListener('pointerup', e => { if (drag === 'hands') { drag = null; this.hands?.up(e); return; } if (drag && moved < 6 && this.hands?.tools.has(this.tool) && !this.hands.D.sheets.on) { drag = null; return; } if (drag && moved < 6) { const [x, y] = drag === 'split' ? grip : drag.slice(2); if (this.hands?.D.sheets.on) this.hands.D.sheets.click(); else if (this.tool === 'pixel' || this.tool === 'hood') this.pick(x, y); else if (this.tool !== 'follow') { this.aim = [x, y]; this.fire++; if (e.pointerType === 'mouse') this.lock(); } } drag = null; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === c; this.emit('lock', this.locked); });
  }
  lock() { if (this.hands?.tools.has(this.tool) || this.tool === 'pixel' || this.tool === 'hood' || this.noLock) return; try { const p = this.canvas.requestPointerLock(); p?.catch?.(() => { this.noLock = true; }); } catch { this.noLock = true; } }
  setTool(t) { this.tool = t; if (t === 'pixel' || t === 'hood') { document.exitPointerLock?.(); } this.picked = null; this.emit('ui'); }
  hotkey(k) {
    const f = { v: () => this.setCam(this.camMode === 'first' ? 'third' : 'first'), c: () => this.setCam(this.camMode === 'free' ? 'first' : 'free'), p: () => this.setPaused(!this.paused), t: () => this.setShow(this.show === 'on' ? 'off' : 'on'), x: () => this.setShow(this.show === 'split' ? 'on' : 'split'), f: () => { this.B.flashlight = !this.B.flashlight; this.emit('ui'); }, 1: () => this.setTool('rifle'), 2: () => this.setTool('pixel'), 3: () => this.setTool('hood'), g: () => { const e = this.camera(), h = this.scene.raySolid(e.eye, e.fwd, 14); this.scene.throwSmoke(v3.mad(e.eye, e.fwd, h.t - .3)); }, '[': () => this.stepBy(-1), ']': () => this.stepBy(1), r: () => this.emit('reset'), h: () => this.emit('keys'), i: () => this.emit('stats') }[k]; if (this.hands?.key(k)) return; if (f) f();
  }
  setShow(s) { this.show = s; this.emit('ui'); }
  setPaused(p) { this.paused = p; if (!p) this.step = null; this.emit('ui'); }
  stepBy(n) { const total = this.r.views.B.events.length; this.paused = true; if (this.show !== 'on') this.show = 'on'; this.step = clamp((this.step ?? total) + n, 1, Math.max(1, total)); this.emit('ui'); }
  setCam(m) { if (m === 'free') { this.frozen = this.camera(); const c = this.frozen, p = this.player; this.free = { eye: v3.add(v3.mad(c.eye, c.fwd, -7), [0, 5, 0]), yaw: p.yaw, pitch: -.4 }; } else { this.frozen = null; this.free = null; } this.camMode = m; this.emit('ui'); }
  fwd(yaw, pitch) { return [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)]; }
  camera() {
    const p = this.player, f = this.fwd(p.yaw, p.pitch); if (this.camMode === 'free' && this.free) return { eye: this.free.eye, fwd: this.fwd(this.free.yaw, this.free.pitch) };
    if (this.camMode === 'third') { const side = [Math.cos(p.yaw), 0, -Math.sin(p.yaw)], from = v3.add(p.eye, [0, .15, 0]), back = v3.norm(v3.add(v3.mul(f, -1), v3.mul(side, .22))), h = this.scene.raySolid(from, back, 3.4); return { eye: v3.mad(from, back, Math.min(3.4, h.t - .2)), fwd: f }; } return { eye: p.eye, fwd: f };
  }
  place(c) { const p = this.player; if (c.pos) { p.pos = [c.pos[0], c.pos[1] || 0, c.pos[2]]; p.eye = v3.add(p.pos, [0, 1.65, 0]); } if (c.yaw !== undefined) p.yaw = c.yaw * RAD; if (c.pitch !== undefined) p.pitch = c.pitch * RAD; this.setCam(c.mode || 'first'); if (c.free) { this.free = { eye: [...c.free.eye], yaw: c.free.yaw * RAD, pitch: c.free.pitch * RAD }; } for (const v of Object.values(this.r.views)) { v.histOK = false; v.giLast = v.areaLast = -9; v.vis.fill(1); v.prevVP = null; v.prevGun = null; } }
  move(dt, inp) {
    const p = this.player, S = this.scene, sens = .0022 * this.sens, fl = this.free && this.camMode === 'free' ? this.free : null, who = fl || p; who.yaw -= inp.mouse[0] * sens; who.pitch = clamp(who.pitch - inp.mouse[1] * sens, -1.5, 1.5);
    const [mx, mz] = inp.move, L = Math.hypot(mx, mz), s = Math.sin(who.yaw), c = Math.cos(who.yaw); if (fl) { const f = this.fwd(fl.yaw, fl.pitch), v = inp.run ? 22 : 9; fl.eye = v3.add(fl.eye, v3.mul([f[0] * mz + c * mx, f[1] * mz + inp.up, f[2] * mz - s * mx], dt * v)); return; }
    const v = inp.run ? 7.5 : 4.2, k = L > 1 ? 1 / L : 1, dx = (-s * mz + c * mx) * k * v * dt, dz = (-c * mz - s * mx) * k * v * dt, blocked = (x, z) => S.solid.some(b => x > b.lo[0] - .28 && x < b.hi[0] + .28 && z > b.lo[2] - .28 && z < b.hi[2] + .28 && p.pos[1] + .42 < b.hi[1] && p.pos[1] + 1.7 > b.lo[1]);
    if (!blocked(p.pos[0] + dx, p.pos[2])) p.pos[0] += dx; if (!blocked(p.pos[0], p.pos[2] + dz)) p.pos[2] += dz; const g = S.groundAt(p.pos[0], p.pos[2], p.pos[1]); p.vy -= 18 * dt; if (inp.jump && p.pos[1] <= g + .02) p.vy = 6; p.pos[1] += p.vy * dt; if (p.pos[1] <= g) { p.pos[1] += (g - p.pos[1]) * Math.min(1, dt * 18 + (p.vy < -1 ? 1 : 0)); if (p.pos[1] > g - .01) p.pos[1] = g; p.vy = 0; }
    p.pos[0] = clamp(p.pos[0], -55, 55); p.pos[2] = clamp(p.pos[2], -128, 29.4); p.speed += (L * v - p.speed) * Math.min(1, dt * 10); p.phase += p.speed * dt * 1.9; p.eye = [p.pos[0], p.pos[1] + 1.65 + Math.sin(p.phase * 2) * .018 * Math.min(1, p.speed / 4), p.pos[2]];
    p.kick *= Math.exp(-dt * 14); const b = Math.min(1, p.speed / 4); p.gunModel = m4.mul(m4.trs(p.eye, p.yaw, 1, p.pitch), m4.trs([.17 + Math.sin(p.phase) * .006 * b, -.16 + Math.abs(Math.cos(p.phase)) * .006 * b, -.42 + p.kick * .06], .03, .68, .02 + p.kick * .05));
    if (inp.fire) this.shoot(inp.aim);
  }
  rayAt(x, y, cam = this.camera(), S = this.B) { const a = this.canvas.width / this.canvas.height, t = Math.tan(S.fov * RAD / 2), r = v3.norm(v3.cross(cam.fwd, [0, 1, 0])), u = v3.cross(r, cam.fwd); return v3.norm(v3.add(cam.fwd, v3.add(v3.mul(r, (x * 2 - 1) * t * a), v3.mul(u, (1 - y * 2) * t)))); }
  shoot(aim) { if (this.camMode === 'free') return; const p = this.player, cam = this.camera(), dir = aim ? this.rayAt(aim[0], aim[1], cam) : cam.fwd, muzzle = this.camMode === 'first' ? m4.pt(p.gunModel, [0, .035, -.75]).slice(0, 3) : v3.add(p.eye, v3.add([0, -.3, 0], v3.mul(dir, .7))); p.kick = 1; const res = this.scene.shoot(cam.eye, dir, muzzle); this.r.scene.instDirty = true; this.shotLog.push({ t: performance.now(), res }); if (res !== 'miss') this.hitAt = performance.now(); this.emit('shot', res); }
  // ---------- pixel gun: every triangle under one pixel, in draw order ----------
  pick(x, y, quiet) { // quiet: only give back the list, and show nothing
    const v = this.r.views[this.show === 'off' || (this.show === 'split' && x < this.split) ? 'A' : 'B'], S = v.S, cam = this.camera(), sc = this.scene, d = this.rayAt(x, y, cam, S), hits = []; let order = 0; const gunD = this.rayAt(x, y, cam, { fov: S.gunFov });
    const list = S.gpu ? sc.items.filter(i => i.on).map(it => ({ it, mesh: it.lods[0] })) : v.batches.flatMap(b => b.items);
    for (const { it, mesh } of list) {
      if (quiet && it.body && this.camMode === 'first') continue; order++; const gun = it.flags & 1, dir = gun ? gunD : d; if (!gun) { const oc = v3.sub(it.c, cam.eye), t = v3.dot(oc, d); if (v3.dot(oc, oc) - t * t > it.r * it.r + .01 || t < -it.r) continue; }
      const f = mesh.data, by = new Uint8Array(f.buffer), P = i => { const o = i * STRIDE; let p = [f[o], f[o + 1], f[o + 2]]; if (it.flags & 2) { const j = (o + 13) * 4, w = by[(o + 14) * 4] / 255, B = k => sc.bones.subarray((it.bone + k) * 16, (it.bone + k) * 16 + 16); p = v3.lerp(m4.pt(B(by[j + 1]), p), m4.pt(B(by[j]), p), w); } return m4.pt(it.model, p); };
      const cache = new Map(), Q = i => { let p = cache.get(i); if (!p) cache.set(i, p = P(i)); return p; };
      for (let k = 0; k < mesh.idx.length; k += 3) { const a = Q(mesh.idx[k]), b = Q(mesh.idx[k + 1]), c = Q(mesh.idx[k + 2]), e1 = v3.sub(b, a), e2 = v3.sub(c, a), pv = v3.cross(dir, e2), det = v3.dot(e1, pv); if (Math.abs(det) < 1e-12) continue; const s = v3.mul(v3.sub(cam.eye, a), 1 / det), u = v3.dot(s, pv); if (u < 0 || u > 1) continue; const q = v3.cross(s, e1), w = v3.dot(dir, q); if (w < 0 || u + w > 1) continue; const t = v3.dot(e2, q); if (t < .02) continue; hits.push({ name: it.name, tri: k / 3, order, depth: t * v3.dot(dir, cam.fwd) * (gun ? .001 : 1), dist: t, front: det > 0, pts: [a, b, c].map(p => p.slice(0, 3)), mat: it.matName }); }
    }
    let near = 1e9; const pre = S.prepass || v.need || S.path === 'deferred', best = Math.min(...hits.filter(h => h.front || !S.cullBack).map(h => h.depth)); let shaded = 0;
    for (const h of hits) { if (!h.front && S.cullBack) h.what = 'back'; else if (!S.depthTest) { h.what = 'over'; shaded++; } else if (pre) { h.what = h.depth === best ? 'win' : 'rejected'; if (h.what === 'win') shaded++; } else if (h.depth < near) { near = h.depth; h.what = 'over'; shaded++; } else h.what = 'rejected'; }
    const last = hits.filter(h => h.what === 'over').at(-1); if (last) last.what = 'win'; if (quiet) return hits; this.picked = { x, y, hits, shaded, rgb: null }; this.r.wantPixel = { tag: v.tag, x, y, cb: b => { this.picked && (this.picked.rgb = b); this.emit('pick', this.picked); } }; this.emit('pick', this.picked);
  }
  // ---------- debug drawing ----------
  line(a, b, c) { this.r.lines.push([a, b, c]); }
  box(lo, hi, c) { const p = i => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]; for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) this.line(p(a), p(b), c); }
  clipBox(inv, c) { const p = i => m4.proj(inv, [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : 0]).slice(0, 3); for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) this.line(p(a), p(b), c); }
  overlays(cam, cull) {
    const O = this.O, B = this.B, a = this.canvas.width / this.canvas.height; if (cam !== cull) this.clipBox(m4.inv(m4.mul(m4.persp(B.fov * RAD, a, .3, 40, false), m4.view(cull.eye, cull.fwd))), WHITE);
    if (O.cascades) this.r.views.B.slices?.forEach((s, i) => { this.clipBox(m4.inv(m4.mul(m4.persp(B.fov * RAD, a, Math.max(.3, s.near), s.far, false), m4.view(cull.eye, cull.fwd))), [RED, GOLD, BLUE, GREY][i]); });
    if (O.lampViews && this.scene.lampPos) { const p = this.scene.lampPos; for (let i = 0; i < 8; i++) this.line(p, v3.add(p, [i & 1 ? 1.6 : -1.6, i & 2 ? 1.6 : -1.6, i & 4 ? 1.6 : -1.6]), GOLD); this.box(v3.sub(p, [1.6, 1.6, 1.6]), v3.add(p, [1.6, 1.6, 1.6]), GOLD); }
    if (O.bounds) { const v = this.r.views.B, seen = new Set(v.batches.flatMap(b => b.items.map(e => e.it.idx))); let n = 0; for (const it of this.scene.items) if (it.on && !(it.flags & 1) && it.group !== 'decal' && n++ < 1200) this.box(it.lo, it.hi, seen.has(it.idx) ? BLUE : RED); }
    if (O.normals) this.normalLines(); if (O.axes) { const o = [0, .02, 8]; this.line(o, [2, .02, 8], RED); this.line(o, [0, 2.02, 8], [.3, .9, .3, 1]); this.line(o, [0, .02, 10], BLUE); }
    if (O.probes) { const lo = [-29.8, 0, 13.3], hi = [-19.3, 3.8, 24.7]; for (let z = 0; z < 8; z++) for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const p = [x, y, z].map((q, i) => lo[i] + (q + .5) / [8, 4, 8][i] * (hi[i] - lo[i])), s = .07; for (let k = 0; k < 3; k++) { const e = [0, 0, 0]; e[k] = s; this.line(v3.sub(p, e), v3.add(p, e), GOLD); } } }
    if (O.probeBox) { const p = this.W.probeAt; this.box(v3.sub(p, [.25, .25, .25]), v3.add(p, [.25, .25, .25]), GOLD); if (B.probeBox) this.box([-17.5, .02, -30], [14, 9, 30], [1, .8, .3, .6]); }
    for (const f of this.layers) f(cam); if (O.bvh || O.bvhDepth) this.bvhLines(cull); if (O.fogRay) this.fogRay(cull); if (this.picked) this.picked.hits.forEach(h => { const c = h.what === 'win' ? RED : h.what === 'over' ? GOLD : GREY; h.pts.forEach((p, i) => this.line(p, h.pts[(i + 1) % 3], c)); });
  }
  normalLines() { const it = this.scene.items.find(i => i.name === 'jade knot'), balls = this.scene.items.filter(i => /ball/.test(i.name)); for (const o of [it, ...balls]) { const m = o.lods.at(-1), f = m.data, s2 = v3.dot(o.model.slice(0, 3), o.model.slice(0, 3)); for (let i = 0; i < m.nverts; i++) { const q = i * STRIDE, p = m4.pt(o.model, [f[q], f[q + 1], f[q + 2]]).slice(0, 3), n = v3.norm(m4.dir(o.model, [f[q + 3], f[q + 4], f[q + 5]].map(x => x / s2))); this.line(p, v3.mad(p, n, .09), BLUE); } } }
  bvhLines(cam) {
    const b = this.scene.staticBVH(); if (this.O.bvhDepth) { const N = b.nodes, U = new Uint32Array(N.buffer, N.byteOffset, N.length), go = (i, d) => { const o = i * 8; if (d === this.O.bvhDepth || U[o + 7]) { this.box([N[o], N[o + 1], N[o + 2]], [N[o + 4], N[o + 5], N[o + 6]], d % 2 ? GOLD : BLUE); return; } go(U[o + 3], d + 1); go(U[o + 3] + 1, d + 1); }; go(0, 1); }
    if (this.O.bvh) { const st = this.raySteps = traceSteps(b, cam.eye, cam.fwd), n = Math.min(this.O.bvhStep ?? st.length, st.length); this.line(v3.add(cam.eye, [0, -.05, 0]), v3.mad(cam.eye, cam.fwd, Math.min(st.hitT, 100)), WHITE); for (let i = 0; i < n; i++) { const s = st[i], now = i === n - 1; if (!now && s.kind === 'miss') continue; this.box(s.box.slice(0, 3), s.box.slice(3), now ? RED : s.kind === 'leaf' ? GOLD : [.6, .75, 1, .35]); if (s.tris) for (const t of s.tris) t.forEach((p, k) => this.line(p, t[(k + 1) % 3], now ? RED : GOLD)); } if (n >= st.length && st.lastHit) st.lastHit.forEach((p, k) => this.line(p, st.lastHit[(k + 1) % 3], RED)); }
  }
  fogRay(cam) { // sample points along the view ray, and whether the sun reaches each one
    const b = this.scene.staticBVH(), sun = this.r.views.B.sun; if (!sun) return; const end = Math.min(40, traceSteps(b, cam.eye, cam.fwd).hitT), n = this.B.fogSteps, out = []; let before = 0; for (let k = 0; k < n; k++) { const t1 = end * Math.pow((k + 1) / n, 1.4), t = (before + t1) / 2; before = t1; const p = v3.mad(cam.eye, cam.fwd, t), lit = !(traceSteps(b, p, sun).hitT < 1e8); out.push({ t, lit }); const c = lit ? GOLD : GREY, s = .02 + t * .006; this.line(v3.add(p, [0, -s, 0]), v3.add(p, [0, s, 0]), c); if (lit) this.line(p, v3.mad(p, sun, .5), GOLD); } this.fogSamples = out;
  }
  size() { const c = this.canvas, k = Math.min(devicePixelRatio || 1, 2) * this.quality, w = Math.max(64, Math.round(c.clientWidth * k)), h = Math.max(64, Math.round(c.clientHeight * k)); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  // ---------- the loop ----------
  frame(now) {
    this.raf = requestAnimationFrame(t => this.frame(t)); if (this.stop || this.hold || this.inflight >= 3) return; /* never queue more than three frames, or the frame rate would be a lie */ if (this.cap && now - this.last < 1000 / this.cap - 2) return; const real = now - this.last; this.last = now; if (document.hidden) return; const dt = Math.min(.1, real / 1000); this.times.push(real); if (this.times.length > 240) this.times.shift(); { let ms = 0, n = 0; for (let i = this.times.length - 1; i >= 0 && ms < 1000; i--, n++) ms += this.times[i]; this.fps = n * 1000 / Math.max(1, ms); } /* frames shown in the last second, not an average of speeds, which a few quick frames would flatter */
    const t0 = performance.now(); if (this.hitch && now > this.nextHitch) { this.nextHitch = now + 1600 + Math.random() * 1600; const e = performance.now() + this.hitch; while (performance.now() < e); this.hitches = (this.hitches || 0) + 1; } if (this.uneven && this.r.frame % 2) { const e = performance.now() + this.uneven; while (performance.now() < e); }
    const K = this.keys, inp = { mouse: this.mouse, fire: this.fire, aim: this.locked ? null : this.aim, move: [clamp((K.has('d') || K.has('arrowright') ? 1 : 0) - (K.has('a') || K.has('arrowleft') ? 1 : 0) + this.stick[0], -1, 1), clamp((K.has('w') || K.has('arrowup') ? 1 : 0) - (K.has('s') || K.has('arrowdown') ? 1 : 0) - this.stick[1], -1, 1)], run: K.has('shift'), jump: K.has(' '), up: (K.has('e') || K.has(' ') ? 1 : 0) - (K.has('q') ? 1 : 0) }; this.mouse = [0, 0]; this.fire = 0;
    this.queue.push(inp); const idle = { mouse: [0, 0], move: [0, 0], fire: 0, up: 0 }, used = this.queue.length > this.lag ? this.queue.splice(0, this.queue.length - this.lag) : [idle]; const last = used.at(-1), merged = { ...last, mouse: used.reduce((a, q) => [a[0] + q.mouse[0], a[1] + q.mouse[1]], [0, 0]), fire: used.some(q => q.fire), aim: used.find(q => q.fire)?.aim }; this.move(dt, merged); this.emit('tick', dt);
    this.size(); if (this.maker && !document.getElementById('art').hidden) { this.lastCpu = performance.now() - t0; this.emit('frame', real); return; } if (this.bench.on) { this.bench.frame(dt); this.lastCpu = performance.now() - t0; this.cpu += (this.lastCpu - this.cpu) * .06; this.emit('frame', real); return; } if (this.canvas.width) this.draw(this.paused ? 0 : dt); this.lastCpu = performance.now() - t0; this.cpu += (this.lastCpu - this.cpu) * .06; this.emit('frame', real);
  }
  draw(dt) {
    if (this.tape?.frame(dt)) dt = 0; const { r, scene } = this, cam = this.camera(), cull = this.frozen || cam, ow = this.canvas.width, oh = this.canvas.height, st = this.step != null, show = st ? 'on' : this.show; scene.step(dt, this.player, this.camMode); const enc = r.frameStart(), { A, B } = r.views; B.limit = st ? this.step : null; A.limit = null; this.onEncode?.(enc); if (this.B.swarm !== 'none') r.swarm.step(enc, this.B, dt, this.player.eye);
    const both = r.taps.watch || this.both, useA = both || show !== 'on', useB = both || show !== 'off'; if (useA) r.render(enc, A, this.A, cam, cull, this.Woff ? { ...this.W, ...this.Woff } : this.W, ow, oh); if (useB) r.render(enc, B, this.B, cam, cull, this.W, ow, oh); if (this.wantMatch && useA && useB) r.reduce(enc, B, 'match', 1, A.outE.view, B.outE.view, ow, oh, (at => u => { this.matchAt = at; this.match = u[0] / 4096 / Math.max(1, u[1]); })(r.frame));
    this.mid?.(enc, cam, cull, ow, oh); this.overlays(cam, cull); if (r.taps.peek === 2) { r.taps.readOne(enc, this.onTiles); r.taps.peek = 1; } if (r.taps.watch && this.onTiles && performance.now() - (this.tileAt || 0) > 90) { this.tileAt = performance.now(); r.taps.read(enc, this.onTiles); } r.taps.seed++; this.late?.(enc); r.present(show !== 'on' ? A : null, show !== 'off' ? B : null, this.split, show === 'diff'); this.inflight = (this.inflight || 0) + 1; this.g.q.onSubmittedWorkDone().then(() => { this.inflight--; });
  }
}
