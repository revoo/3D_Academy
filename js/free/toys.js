// Free play: the things you can spawn, and the four tools (hand, place, paint, remove). Toys are ordinary objects of the arena. Every pass
// draws them like everything else, so 100 toys really cost what 100 objects cost.
import { v3, m4, clamp } from '../math.js';
import { MAT, MATS, TOYS, JN } from '../scene.js';
import { Body, simulate, rayBody, quat } from './body.js';
const { random, abs, max, min, hypot } = Math, RED = [.86, .1, .06], WHITE = [.95, .95, .95], BLUE = [.12, .26, .48], any = a => a[Math.floor(random() * a.length)];
const hue = h => [0, .667, .333].map(o => clamp(abs(((h + o) % 1) * 6 - 3) - 1, 0, 1) * .85 + .15);
export const LOOKS = { paint: 'Paint', crate: 'Wood', gunmetal: 'Metal', mirror: 'Mirror', rubber: 'Rubber', wax: 'Wax', jade: 'Jade', glow: 'Glow', stripes: 'Stripes', concrete: 'Concrete', 'tread plate': 'Tread plate', checker: 'Checker' };
export const TINTS = { red: RED, orange: [.95, .42, .05], yellow: [.95, .75, .08], green: [.2, .62, .22], blue: [.1, .3, .75], violet: [.45, .2, .7], white: WHITE, black: [.06, .06, .07] };
// name, what it teaches, size, half extents for size 1 (or a radius), look, and the model
export const KINDS = {
  crate: { name: 'Crate', say: 'Stacks well. 12 triangles.', size: .8, h: [.5, .5, .5], look: 'crate', tints: [RED, WHITE, BLUE], mesh: M => M.box([1, 1, 1]) },
  ball: { name: 'Ball', say: 'Rolls and bounces.', size: .7, r: .5, k: .5, look: 'paint', tints: Object.values(TINTS).slice(0, 7), bounce: .62, light: 3, mesh: M => [M.sphere(0), M.sphere(1), M.sphere(2)] },
  domino: { name: 'Domino', say: 'Put many in a line.', size: 1, h: [.06, .5, .25], k: [.12, 1, .5], look: 'paint', tints: [WHITE, RED], mesh: M => M.box([1, 1, 1]) },
  plank: { name: 'Plank', say: 'Good for bridges and seesaws.', size: 1, h: [1.1, .05, .2], k: [2.2, .1, .4], look: 'crate', tints: [WHITE], mesh: M => M.box([1, 1, 1]) },
  barrel: { name: 'Barrel', say: 'Falls over easily.', size: 1, h: [.27, .45, .27], look: 'gunmetal', tints: [[.5, .52, .55], RED], mesh: M => M.barrel() },
  knot: { name: 'Knot', say: 'Almost 18,000 triangles each. Spawn 50.', size: .55, h: [.95, .55, .95], look: 'gunmetal', tints: [[.95, .64, .38]], mesh: M => [M.knot(0), M.knot(1), M.knot(2)] },
  robot: { name: 'Stiff robot', say: 'A robot without a brain.', size: 1, h: [.3, .91, .2], down: .91, look: 'robot shell', flags: 2, tints: [[.9, .9, .92], [.85, .5, .1]], mesh: M => [M.robot(0), M.robot(1), M.robot(2)] },
  mirror: { name: 'Mirror ball', say: 'Shows what the engine thinks is around it.', size: .9, r: .5, k: .5, look: 'mirror', tints: [[.96, .96, .97]], bounce: .3, mesh: M => [M.sphere(0), M.sphere(1), M.sphere(2)] },
  lamp: { name: 'Lamp', say: 'A real light. It makes no shadow, so it is cheap.', size: .24, r: .5, k: .5, look: 'glow', lamp: 1, bounce: .5, light: 2, mesh: M => [M.sphere(1), M.sphere(2)] },
  pane: { name: 'Glass pane', say: 'See-through things are drawn last, and nothing is skipped behind them.', size: 1.6, h: [.5, .5, .02], pane: 1, tints: [[.9, .1, .06], [.08, .25, .75], [.2, .7, .3], WHITE] },
  smoker: { name: 'Smoke machine', say: 'Puffs of smoke are flat cards that overlap.', size: .5, h: [.5, .35, .5], k: [1, .7, 1], look: 'gunmetal', smoke: 1, tints: [[.3, .3, .33]], mesh: M => M.box([1, 1, 1]) },
  cloud: { name: 'Fog cloud', say: 'A ball of real fog. Drag it into the light.', size: 3, r: .5, ghost: 1 },
};
export const SETS = {
  dominoes: ['Row of dominoes', T => { const o = T.front(4), yaw = T.app.player.yaw, s = [Math.cos(yaw), 0, -Math.sin(yaw)]; for (let i = 0; i < 16; i++) T.make('domino', v3.add(v3.mad(o, s, (i - 7.5) * .48), [0, .5, 0]), { q: quat.yaw(yaw), tint: i % 2 ? RED : WHITE }); }],
  wall: ['Wall of crates', T => { const o = T.front(6), yaw = T.app.player.yaw, s = [Math.cos(yaw), 0, -Math.sin(yaw)]; for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) T.make('crate', v3.add(v3.mad(o, s, (x - 2.5 + (y % 2 ? .25 : 0)) * .82), [0, .4 + y * .8, 0]), { q: quat.yaw(yaw), size: .8 }); }],
  rain: ['60 falling balls', T => { const o = T.front(5); for (let i = 0; i < 60; i++) T.make('ball', v3.add(o, [(random() - .5) * 4, 3.5 + i * .16, (random() - .5) * 4]), { size: .3 + random() * .4 }); }],
  lamps: ['Ring of lamps', T => { const o = T.front(5); for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; T.make('lamp', v3.add(o, [Math.cos(a) * 3, 1.5, Math.sin(a) * 3]), { tint: hue(i / 12), frozen: true }); } }],
  knots: ['50 heavy knots', T => { const o = T.front(8); for (let i = 0; i < 50; i++) T.make('knot', v3.add(o, [(i % 10 - 4.5) * 1.15, .4 + Math.floor(i / 10) * .75, 0]), { frozen: true }); }],
};
export class Toys {
  constructor(app) { const s = app.scene; Object.assign(this, { app, s, list: [], edits: new Map(), rev: 1, gravity: 9.8, kills: 0, look: null, tint: null, kind: 'crate', size: 1, thrown: 0 }); this.pool = s.items.slice(s.toyAt, s.toyAt + TOYS).reverse(); }
  front(d) { const a = this.app, c = a.camera(), f = v3.norm([c.fwd[0], 0, c.fwd[2]]), p = v3.mad([c.eye[0], 0, c.eye[2]], f, d), y = this.s.groundAt(p[0], p[2], a.player.pos[1] + .5); return [p[0], y, p[2]]; }
  // ---------- making and removing ----------
  make(kind, p, o = {}) {
    const K = KINDS[kind]; if (!K) return null; const size = o.size || K.size; if (K.mesh && !this.pool.length || this.list.length >= TOYS) { this.full = true; return null; } const t = { kind, K, look: o.look || K.look, tint: o.tint || (K.lamp ? hue(random()) : any(K.tints || [WHITE])), size, b: new Body({ p: [...p], q: o.q ? [...o.q] : [0, 0, 0, 1], frozen: !!(o.frozen || K.ghost), bounce: K.bounce || .08, light: K.light || 1, h: null, r: 0 }) }; t.b.toy = t; this.fit(t);
    if (K.mesh) { const it = t.it = this.pool.pop(), m = K.mesh(this.s.M); it.lods = Array.isArray(m) ? m : [m]; it.flags = K.flags || 0; it.bone = it.boneP = 0; it.name = K.name.toLowerCase(); it.on = true; it.glow = 0; this.dress(t); this.pose(t); it.prev = it.model; this.s.write(it); }
    this.list.push(t); this.rev++; return t;
  }
  fit(t) { const { K, size: s, b } = t; if (K.r) b.r = K.r * s; else b.h = K.h.map(x => x * s); b.mass(); }
  dress(t) { if (!t.it) return; t.it.mat = MAT[t.look]; t.it.matName = t.look; t.it.tint = t.tint; t.it.shadow = t.look !== 'glow'; }
  pose(t) { const it = t.it, b = t.b, R = b.R, k = [].concat(t.K.k ?? 1), S = [0, 1, 2].map(i => (k[i] ?? k[0]) * t.size), d = t.K.down ? -t.K.down * t.size : 0; if (!it) return; it.prev = it.model; it.model = new Float32Array([...v3.mul(R[0], S[0]), 0, ...v3.mul(R[1], S[1]), 0, ...v3.mul(R[2], S[2]), 0, ...v3.mad(b.p, R[1], d), 1]); this.s.bounds(it); }
  drop(t) { const i = this.list.indexOf(t); if (i < 0) return; this.list.splice(i, 1); if (this.held === t) this.held = null; if (t.it) { t.it.on = false; this.s.write(t.it); this.pool.push(t.it); t.it = null; } for (const q of this.list) q.b.wake(); this.rev++; }
  clear() { while (this.list.length) this.drop(this.list.at(-1)); for (const [it, e] of this.edits) this.undoEdit(it, e); this.edits.clear(); }
  // the building itself can be painted and taken apart too
  edit(it, d) { const s = this.s; if (!this.edits.has(it)) this.edits.set(it, { mat: it.mat, matName: it.matName, tint: it.tint, glow: it.glow, on: it.on, wall: null }); const e = this.edits.get(it); if (d.look) { it.mat = MAT[d.look]; it.matName = d.look; } if (d.tint) it.tint = d.tint; if (d.on === false) { it.on = false; const w = s.solid.find(q => q !== s.doorBox && [0, 2].every(k => abs(q.lo[k] + q.hi[k] - it.lo[k] - it.hi[k]) < .2) && abs(q.lo[1] - it.lo[1]) < .3); if (w) { s.solid.splice(s.solid.indexOf(w), 1); e.wall = w; } for (const t of this.list) t.b.wake(); } s.write(it); this.changed(); }
  undoEdit(it, e) { Object.assign(it, { mat: e.mat, matName: e.matName, tint: e.tint, glow: e.glow, on: e.on }); if (e.wall) this.s.solid.push(e.wall); this.s.write(it); this.changed(); }
  restore(it) { const e = this.edits.get(it); if (e) { this.undoEdit(it, e); this.edits.delete(it); } }
  changed() { this.s.instDirty = true; this.s._sb = null; this.rev++; }
  // ---------- what is under the pointer ----------
  pick(o, d, far = 120, level = true) {
    let best = { t: far }; for (const t of this.list) { if (t === this.held) continue; const h = rayBody(t.b, o, d); if (h && h.t < best.t && !(t.K.ghost && v3.dist(o, t.b.p) < t.b.r)) best = { ...h, toy: t }; }
    const w = this.s.raySolid(o, d, best.t); if (w.hit) best = { t: w.t, n: w.n }; if (d[1] < 0) { const g = -o[1] / d[1]; if (g < best.t) best = { t: g, n: [0, 1, 0] }; }
    if (level && !best.toy) { let bt = best.t + .06, hit = null; for (const it of this.s.items) { if (it.idx >= this.s.dynStart) break; if (!it.on) continue; let a = -1e9, b = 1e9; for (let k = 0; k < 3; k++) { const i = 1 / (d[k] || 1e-9), x = (it.lo[k] - o[k]) * i, y = (it.hi[k] - o[k]) * i; a = max(a, min(x, y)); b = min(b, max(x, y)); } if (a <= b && a > .02 && a < bt) { bt = a; hit = it; } } if (hit) { best.item = hit; if (bt < best.t) best.t = bt; } }
    return best.t < far ? { ...best, at: v3.mad(o, d, best.t) } : null;
  }
  shot(o, d, far) { let best = null; for (const t of this.list) { if (t.K.ghost) continue; const h = rayBody(t.b, o, d); if (h && h.t < (best?.t ?? far)) best = { ...h, toy: t }; } if (best) best.toy.b.hit(v3.mad(o, d, best.t), v3.mul(d, min(3 / best.toy.b.im, .5 + .9 / best.toy.b.im) * 1.6)); return best; }
  blast(at) { const s = this.s; for (const t of this.list) { if (t.K.ghost || t.b.frozen) continue; const d = v3.sub(t.b.p, at), L = v3.len(d); if (L > 6) continue; const n = v3.norm(v3.add(v3.norm(d), [0, .6, 0])), k = 13 * (1 - L / 6); t.b.hit(v3.mad(t.b.p, v3.norm(d), -t.b.reach * .4), v3.mul(n, k / t.b.im)); }
    s.flash = 1.6; s.flashPos = v3.add(at, [0, .4, 0]); for (let i = 0; i < 40; i++) s.sparks.push({ p: [...at], v: [(random() - .5) * 14, random() * 9, (random() - .5) * 14], life: .4 + random() * .5, max: .9, kind: 'spark' }); for (let i = 0; i < 8; i++) s.addPuff(at, 1.2); for (const b of s.bots) if (b.near && !b.dead && b.i < s.W.bots && v3.dist(b.pos, at) < 3.2) { b.dead = .001; s.kills++; } }
  // ---------- once per frame ----------
  step(dt, player) {
    const s = this.s, W = s.W, bs = []; for (const t of this.list) if (!t.K.ghost) bs.push(t.b); this.aim?.(dt);
    if (dt && this.gravity === 0) for (const b of bs) b.quiet = 0; const near = s.bots.slice(0, 12).filter(b => b.i < W.bots && !b.dead), people = bs.length && dt ? near.map(b => ({ p: b.pos, r: .27 })) : []; if (people && this.app.camMode !== 'free' && bs.length) people.push({ p: player.pos, r: .3 });
    const fast = bs.map(b => v3.len(b.v)); if (bs.length) { const t0 = performance.now(); const n = clamp(Math.ceil(dt * 60 - .1), 1, 3); /* a slow frame is cut into pieces, so towers stand on every computer */ for (let i = 0; i < n; i++) simulate(bs, s.solid, min(dt, .05) / n, { gravity: this.gravity, people, steps: bs.filter(b => !b.still).length > 90 ? 3 : 4 }); this.ms = (this.ms || 0) + (performance.now() - t0 - (this.ms || 0)) * .06; } else this.ms = 0;
    for (const b of near) for (const [i, q] of bs.entries()) if (!q.still && q !== this.held?.b && max(fast[i], v3.len(q.v)) > 4.5 && hypot(q.p[0] - b.pos[0], q.p[2] - b.pos[2]) < q.reach + .3 + fast[i] * min(dt, .05) && q.p[1] < 2) { b.dead = .001; s.kills++; this.kills++; break; }
    for (const t of this.list) { if (t.it) { const moving = !t.b.still || t === this.held || t.dirty; if (moving || t.it.prev !== t.it.model) { if (moving) this.pose(t); else t.it.prev = t.it.model; t.dirty = false; s.write(t.it); } } if (t.K.smoke && dt && (t.acc = (t.acc || 0) + dt * 14) > 1) { t.acc--; if (s.puffs.length < 2500) s.addPuff(v3.mad(t.b.p, t.b.R[1], t.b.h[1]), .8); } }
  }
  lamps(put) { for (const t of this.list) if (t.K.lamp) put(t.b.p, 8, t.tint, 6 * (t.size / .24)); }
  panes(add) { for (const t of this.list) if (t.K.pane) add(t.b.p, 2, v3.mul(t.b.R[0], t.b.h[0]), v3.mul(t.b.R[1], t.b.h[1]), 0, t.tint, .45); }
  clouds() { return this.list.filter(t => t.K.ghost).slice(0, 8).map(t => [...t.b.p, t.b.r]); }
  soup(s) { for (const t of this.list) { if (!t.it) continue; const m = t.it.lods.at(-1); if (s.n + m.idx.length / 3 > s.cap) break; s.addMesh(m, t.it.model, t.it.mat, t.tint, t.it.flags & 2 ? { data: this.s.bones, base: t.it.bone } : undefined); } }
  // ---------- saving ----------
  save() { const r = x => +x.toFixed(3); return { t: this.list.map(t => [t.kind, t.look, t.tint.map(r), r(t.size), t.b.p.map(r), t.b.q.map(r), +t.b.frozen]), e: [...this.edits].map(([it]) => [it.idx, +it.on, it.matName, it.tint.map(r)]), g: this.gravity }; }
  load(d) { this.clear(); this.gravity = d.g ?? 9.8; for (const [k, look, tint, size, p, q, fr] of d.t || []) if (KINDS[k]) this.make(k, p, { look: MAT[look] === undefined ? undefined : look, tint, size: clamp(+size || 1, .1, 6), q, frozen: !!fr }); for (const [i, on, look, tint] of d.e || []) { const it = this.s.items[i]; if (it && i < this.s.dynStart) this.edit(it, { look: MAT[look] === undefined ? undefined : look, tint, ...(on ? {} : { on: false }) }); } }
}
export const FLOOR = it => /floor|runway|parade ground/.test(it.name);
// ---------- the tools ----------
export class Hands {
  constructor(app, toys, on = {}) { Object.assign(this, { app, T: toys, on, at: null, dist: 4, tools: new Set(['grab', 'place', 'paint', 'erase']), hover: null }); toys.aim = dt => this.tick(dt); }
  get active() { return this.tools.has(this.app.tool); }
  ray(at = this.at) { const c = this.app.camera(); return { o: c.eye, d: this.app.rayAt(at[0], at[1], c) }; }
  look(at) { const { o, d } = this.ray(at); return this.T.pick(o, d); }
  act(say, undo) { this.on.act?.(say, undo); }
  down(x, y, e) {
    if (!this.active) return false; this.at = [x, y]; const T = this.T, h = this.look(), tool = this.app.tool;
    if (e.button === 2) { if (h?.toy && !h.toy.K.ghost) { const b = h.toy.b; b.frozen = !b.frozen; b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.wake(); for (const t of T.list) t.b.wake(); this.on.say?.(b.frozen ? 'Frozen. It stays in the air now.' : 'It can move again.'); return true; } return false; }
    if (e.button || !h) return false;
    if (tool === 'grab') { if (!h.toy) return false; const t = h.toy; T.held = t; t.b.held = true; t.b.pinned = false; t.b.wake(); this.dist = v3.dist(this.ray().o, t.b.p); this.off = v3.sub(t.b.p, h.at); this.rayD = h.t; this.was = { p: [...t.b.p], q: [...t.b.q], fr: t.b.frozen }; if (!t.K.ghost) t.b.frozen = false; this.on.held?.(t); return true; }
    if (tool === 'place') { this.place(h); return true; } this.stroke = []; this.touch(h); return true;
  }
  place(h) { const T = this.T, K = KINDS[T.kind], size = K.size * T.size, flat = abs(h.n[1]) > .5, reach = K.r ? K.r * size : flat ? K.h[1] * size : max(K.h[0], K.h[2]) * size, p = v3.mad(h.at, h.n, reach + .01), t = T.make(T.kind, K.ghost ? v3.add(h.at, [0, .6, 0]) : p, { size, look: K.mesh && T.look || undefined, tint: T.tint || undefined, q: quat.yaw(this.app.player.yaw) }); if (!t) { this.on.say?.('The arena is full. Remove some toys first.'); return; } this.act(`${K.name} added`, () => T.drop(t)); }
  touch(h) { // paint or remove whatever is there
    const T = this.T, t = h?.toy, it = h?.item, tool = this.app.tool; if (!t && !it) return; const key = t || it; if (this.stroke?.includes(key)) return; this.stroke?.push(key);
    if (tool === 'erase') { if (t) { const d = [t.kind, [...t.b.p], { look: t.look, tint: t.tint, size: t.size, q: [...t.b.q], frozen: t.b.frozen }]; T.drop(t); this.act(`${t.K.name} removed`, () => T.make(...d)); } else if (FLOOR(it)) this.on.say?.('You need something to stand on, so the floor stays.'); else { const old = T.edits.get(it) ? null : 1, b = [it.mat, it.matName, it.tint]; T.edit(it, { on: false }); this.act(`${it.name} removed`, () => { const e = T.edits.get(it); if (old) T.restore(it); else if (e) { it.on = true; if (e.wall) { this.app.scene.solid.push(e.wall); e.wall = null; } [it.mat, it.matName, it.tint] = b; this.app.scene.write(it); T.changed(); } }); } return; }
    const look = T.look || 'paint', tint = T.tint || TINTS.orange; if (t) { const o = [t.look, t.tint]; if (t.K.mesh) t.look = look; t.tint = tint; T.dress(t); t.dirty = true; T.rev++; this.act(`${t.K.name} painted`, () => { [t.look, t.tint] = o; T.dress(t); t.dirty = true; }); }
    else { const o = { look: it.matName, tint: it.tint }; T.edit(it, { look, tint }); this.act(`${it.name} painted`, () => T.edit(it, o)); }
  }
  move() { if (this.stroke) { const h = this.look(); if (h && this.app.tool === 'paint') this.touch(h); } }
  up() { const t = this.T.held; this.stroke = null; if (!t) return; const b = t.b, w = this.was; b.held = false; this.T.held = null; const s = v3.len(b.v); if (s > 16) b.v = v3.mul(b.v, 16 / s); if (s > 5) this.T.thrown++; if (t.K.ghost || !this.T.gravity && s < .5) b.v = [0, 0, 0]; b.quiet = 0; this.on.held?.(null); this.act(`${t.K.name} moved`, () => { if (!this.T.list.includes(t)) return; b.p = w.p; b.q = w.q; b.R = quat.axes(w.q); b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.frozen = w.fr; b.wake(); t.dirty = true; }); }
  wheel(e) { if (!this.active) return false; const t = this.T.held || (e.shiftKey && this.look()?.toy), k = -(e.deltaY || e.deltaX), f = Math.exp(clamp(k, -120, 120) * .0012); if (!t) return this.app.tool === 'place' && (this.T.size = clamp(this.T.size * f, .25, 4), this.on.size?.(), true); if (e.shiftKey || !this.T.held) { t.size = clamp(t.size * f, t.K.size * .2, t.K.size * 6); this.T.fit(t); t.b.wake(); t.dirty = true; } else { const old = this.rayD; this.rayD = clamp(old * f, .8, 40); } return true; }
  tick(dt) { // the held toy is pulled toward the pointer. It keeps its speed when you let go, so you can throw it
    const t = this.T.held; if (!t || !this.at) return; const { o, d } = this.ray(), b = t.b, want = v3.add(v3.mad(o, d, this.rayD), this.off); want[1] = max(want[1], t.K.ghost ? .2 : (b.r || .1)); if (t.K.ghost || !dt) { b.p = want; b.v = [0, 0, 0]; t.dirty = true; return; } let v = v3.mul(v3.sub(want, b.p), 13); const s = v3.len(v); if (s > 24) v = v3.mul(v, 24 / s); b.v = v; b.w = v3.mul(b.w, Math.exp(-dt * 6)); b.wake();
  }
  mark(lines) { // outlines of what the tool would touch
    const a = this.app, T = this.T; for (const t of T.list) if (t.K.ghost) { const n = 28, p = t.b.p, r = t.b.r, on = t === T.held || this.hover?.toy === t; for (const [u, w] of [[0, 1], [0, 2], [1, 2]]) for (let i = 0; i < n; i++) { const q = k => { const c = [...p], g = k / n * 6.2832; c[u] += Math.cos(g) * r; c[w] += Math.sin(g) * r; return c; }; a.line(q(i), q(i + 1), on ? [1, .55, .2, 1] : [1, 1, 1, .35]); } }
    if (!this.active || !this.at) { this.hover = null; return; } const h = this.hover = T.held ? { toy: T.held, t: v3.dist(a.camera().eye, T.held.b.p) } : this.look(), C = a.tool === 'erase' ? [1, .3, .2, 1] : [1, .62, .2, 1]; if (!h) return;
    if (h.toy && h.toy.b.h) { const b = h.toy.b, c = b.corners().map(l => v3.add(b.p, b.out(v3.mul(l, 1.03)))); for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) a.line(c[i], c[j], b.frozen ? [.45, .8, 1, 1] : C); }
    else if (h.toy && !h.toy.K.ghost) { const p = h.toy.b.p, r = h.toy.b.r * 1.04; a.box(v3.sub(p, [r, r, r]), v3.add(p, [r, r, r]), h.toy.b.frozen ? [.45, .8, 1, 1] : C); } else if (h.item && (a.tool === 'paint' || a.tool === 'erase')) a.box(h.item.lo, h.item.hi, C);
    if (a.tool === 'place' && !h.toy) { const K = KINDS[T.kind], r = (K.r || max(...K.h)) * K.size * T.size, up = v3.mad(h.at, h.n, .02), e = r; a.box(v3.sub(v3.mad(up, h.n, r), [e, e, e]), v3.add(v3.mad(up, h.n, r), [e, e, e]), [1, .62, .2, .8]); }
  }
  key(k) {
    const a = this.app, tools = { 4: 'grab', 5: 'place', 6: 'paint', 7: 'erase' }; if (tools[k]) { a.setTool(tools[k]); return true; } if (k === 'r') return true; if (k === '3') { this.on.code?.(); return true; } if (k === 'b') { const h = this.at ? this.look() : (() => { const c = a.camera(); return this.T.pick(c.eye, c.fwd); })(); if (h) { this.T.blast(h.at); this.on.say?.('Boom.'); } return true; } if (k === 'z') { this.on.undo?.(); return true; }
    if ((k === 'delete' || k === 'backspace') && this.hover?.toy) { const t = a.tool; a.tool = 'erase'; this.stroke = null; this.touch(this.hover); a.tool = t; return true; } return false;
  }
}
