// A simplified graphics chip, simulated. One token of work is a bundle: up to 32 pixels, or 32 corners, that move through the chip together.
// Service times are chosen so that every stage can become the jam; they are not measured from any real chip.
export const STAGES = ['belt', 'corners', 'chopper', 'gate', 'workers', 'memory', 'stamp'];
export const JOB = { tris: 40, size: 1.5, steps: 4, fetch: 2, miss: .2, near: true, hidden: .5, blend: false };
export const CHIP = { bays: 6, lanes: 2, chop: 1, stamps: 1, belt: 1, swap: true, slots: 3 };
const QMAX = 10;
export class ChipSim {
  constructor(job = {}, chip = {}, seed = 7) { this.job = { ...JOB, ...job }; this.chip = { ...CHIP, ...chip }; this.s = seed; this.t = 0; this.busy = Object.fromEntries(STAGES.map(k => [k, 0])); this.wait = { ...this.busy }; this.frames = []; this.id = 0; this.tokens = new Set(); this.bays = []; this.trucks = []; this.events = []; this.lanesUsed = 0; this.lanesAll = 0; this.reset(); }
  rnd() { let t = this.s = (this.s + 0x6D2B79F5) | 0; t = Math.imul(t ^ (t >>> 15), 1 | t); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  tok(kind, o) { const k = { id: ++this.id, kind, at: this.t, ...o }; this.tokens.add(k); return k; }
  reset() { this.left = this.job.tris; this.q = { corners: [], chopper: [], gate: [], workers: [], stamp: [] }; this.now = { belt: null, chopper: null, gate: null, stamp: null }; this.start = this.t; this.made = 0; this.stamped = 0; this.cut = 0; this.shaded = 0; this.frac = 0; for (const k of this.tokens) k.dead = 1; this.tokens.clear(); this.trucks = []; while (this.bays.length < 8) this.bays.push([]); this.bays.forEach(b => { b.length = 0; }); this.expect = Math.max(1, Math.round(this.job.tris * Math.max(1, this.job.size))); }
  set(job, chip) { Object.assign(this.job, job || {}); Object.assign(this.chip, chip || {}); }
  room(k) { return this.q[k].length < QMAX; }
  step(dt) {
    const J = this.job, C = this.chip, q = this.q, n = this.now, B = this.busy; this.t += dt; const go = (k, time, done) => { const w = n[k]; if (!w) return; B[k] += dt; w.left -= dt; if (w.left <= 0) { const r = done(w); if (r === 'more') return; if (r) n[k] = null; else { w.left = 0; this.wait[k] += dt; B[k] -= dt; } } };
    // the CPU's list arrives on the belt, one triangle at a time
    if (!n.belt && this.left > 0) { this.left--; const t = this.tok('tri', { stage: 'belt', bundles: Math.max(1, J.size), full: Math.min(1, J.size) }); n.belt = t; t.left = t.time = .16 / C.belt; }
    go('belt', 0, t => { if (!this.room('corners')) return false; t.stage = 'corners'; t.q = 1; q.corners.push(t); return true; });
    // worker bays take corner jobs and pixel jobs from the same two queues
    for (let i = 0; i < C.bays; i++) { const b = this.bays[i], slots = C.swap ? C.slots : 1; while (b.length < slots && (q.corners.length || q.workers.length)) { const vert = q.corners.length && (!q.workers.length || (q.chopper.length < 3 && !b.some(t => t.kind === 'tri'))); const t = (vert ? q.corners : q.workers).shift(); t.q = 0; t.bay = i; t.stage = 'bay'; t.work = t.kind === 'tri' ? .14 : .12 + J.steps * .17; t.full0 = t.work; t.reads = t.kind === 'tri' ? 0 : J.fetch; t.every = t.reads ? t.work / (t.reads + 1) : 9; t.next = t.work - t.every; b.push(t); }
      const r = b.find(t => !t.asleep && !t.done); if (r) { r.run = this.t; B.workers += dt / C.bays; this.lanesAll += dt; this.lanesUsed += dt * (r.kind === 'tri' ? 1 : r.full); if (r.kind === 'tri') B.corners += dt / C.bays; r.work -= dt; if (r.reads > 0 && r.work <= r.next) { r.reads--; r.next -= r.every; if (this.rnd() < J.miss) { r.asleep = 1; this.trucks.push({ for: r, wait: 1, left: .75, id: ++this.id }); } } if (r.work <= 0) r.done = 1; } else if (b.some(t => t.asleep)) this.wait.workers += dt / C.bays;
      for (const t of [...b]) if (t.done) { if (t.kind === 'tri') { if (!this.room('chopper')) continue; t.stage = 'chopper'; t.q = 1; t.done = 0; q.chopper.push(t); } else { if (!this.room('stamp')) continue; t.stage = 'stamp'; t.q = 1; t.done = 0; q.stamp.push(t); this.shaded++; } b.splice(b.indexOf(t), 1); } }
    for (let i = C.bays; i < 8; i++) if (this.bays[i].length) { for (const t of this.bays[i]) { t.asleep = 0; t.done = 0; t.q = 1; if (t.kind === 'tri') { t.stage = 'corners'; q.corners.unshift(t); } else { t.stage = 'workers'; q.workers.unshift(t); } } this.trucks = this.trucks.filter(k => this.bays[i].indexOf(k.for) < 0); this.bays[i].length = 0; }
    let road = 0; for (const k of this.trucks) { if (road >= C.lanes) break; road++; k.wait = 0; k.left -= dt; } B.memory += dt * road / C.lanes; if (this.trucks.length > road) this.wait.memory += dt; for (const k of [...this.trucks]) if (k.left <= 0) { k.for.asleep = 0; this.trucks.splice(this.trucks.indexOf(k), 1); }
    // the chopper cuts triangles into bundles of pixels
    if (!n.chopper && q.chopper.length) { const t = q.chopper.shift(); t.q = 0; t.stage = 'chop'; n.chopper = t; t.left = t.time = (.1 + .02) / C.chop; this.frac += t.bundles; t.cutN = Math.max(1, Math.floor(this.frac)); this.frac = Math.max(0, this.frac - t.cutN); t.n0 = t.cutN; }
    go('chopper', 0, t => { if (!this.room('gate')) return false; const p = this.tok('px', { stage: 'gate', q: 1, full: t.full, from: t.id }); q.gate.push(p); this.cut++; t.cutN--; if (t.cutN > 0) { t.left = t.time = .1 / C.chop; return 'more'; } this.tokens.delete(t); t.dead = 1; this.made++; return true; });
    if (!n.gate && q.gate.length) { const t = q.gate.shift(); t.q = 0; t.stage = 'gateNow'; n.gate = t; t.left = t.time = .045; }
    go('gate', 0, t => { if (t.hid ??= J.near && this.rnd() < J.hidden) { t.stage = 'bin'; t.gone = this.t; this.binned = (this.binned || 0) + 1; this.events.push(['bin', t]); return true; } if (!this.room('workers')) return false; t.stage = 'workers'; t.q = 1; q.workers.push(t); return true; });
    if (!n.stamp && q.stamp.length) { const t = q.stamp.shift(); t.q = 0; t.stage = 'stampNow'; n.stamp = t; t.left = t.time = (J.blend ? .3 : .075) / C.stamps; }
    go('stamp', 0, t => { t.stage = 'wall'; t.gone = this.t; this.stamped++; return true; });
    for (const t of this.tokens) if (t.gone && this.t - t.gone > 1.2) { this.tokens.delete(t); t.dead = 1; }
    const idle = !this.left && !n.belt && !n.chopper && !n.gate && !n.stamp && Object.values(q).every(a => !a.length) && this.bays.every(b => !b.length); if (idle) { this.frames.push(this.t - this.start); if (this.frames.length > 12) this.frames.shift(); this.reset(); this.events.push(['frame']); }
  }
  // share of time each stage was working, since the last call to clear()
  use() { const T = Math.max(1e-6, this.t - (this.from || 0)), o = {}; for (const k of STAGES) o[k] = Math.min(1, (this.busy[k] - (this.b0?.[k] || 0)) / T); return o; }
  clear() { this.from = this.t; this.b0 = { ...this.busy }; this.l0 = [this.lanesUsed, this.lanesAll]; }
  get lanes() { const [a, b] = this.l0 || [0, 0]; return (this.lanesUsed - a) / Math.max(1e-6, this.lanesAll - b); }
}
// The jam is the stage that is busiest. Pixel work that sleeps on memory counts as a memory jam.
export function jamOf(sim) { const u = sim.use(), pick = { belt: u.belt, chopper: u.chopper, workers: u.workers, memory: u.memory, stamp: u.stamp }, [k, v] = Object.entries(pick).sort((a, b) => b[1] - a[1])[0]; return { k: v > .55 ? k : null, v, u }; }
export function trial(job, chip, frames = 3, dt = 1 / 60) { const s = new ChipSim(job, chip); let g = 0; while (s.frames.length < 1 && g++ < 60000) s.step(dt); s.clear(); s.frames = []; while (s.frames.length < frames && g++ < 90000) s.step(dt); const j = jamOf(s); return { time: s.frames.reduce((a, b) => a + b, 0) / Math.max(1, s.frames.length), jam: j.k, u: j.u, lanes: s.lanes }; }
