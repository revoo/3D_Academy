// Particles that live inside the arena, moved entirely by compute shaders: sparks that bounce off the level, smoke that flows round it,
// and a flock that keeps clear of you and of your shots. The CPU only sends a few numbers per frame.
import { BU } from './gpu.js';
const MAX = 100000, CELLS = 30 * 5 * 30, SLOTS = 15;
export const SIM = /* wgsl */`// One workgroup moves 64 particles. src is last frame, dst is this frame, so nobody reads a half-finished neighbour.
struct Part { p: vec4f, v: vec4f };                                   // p.w = seconds left to live, v.w = a random number
struct Box { lo: vec4f, hi: vec4f };
@group(0) @binding(0) var<uniform> U: array<vec4f, 32>;               // 0: dt, time, kind, count   1: emitter, bounce   2: player, boxes   3: last shot, seconds ago   4: shot normal, collisions on
@group(0) @binding(1) var<storage, read> boxes: array<Box>;
@group(0) @binding(2) var<storage, read> src: array<Part>;
@group(0) @binding(3) var<storage, read_write> dst: array<Part>;
@group(0) @binding(4) var<storage, read_write> grid: array<atomic<u32>>;
const LO = vec3f(-30, 0, -30); const N = vec3i(30, 5, 30); const S = 16u;
fn cell(p: vec3f) -> vec3i { return clamp(vec3i(floor((p - LO) / 2)), vec3i(0), N - 1); }
fn at(c: vec3i) -> u32 { return u32(c.x + N.x * (c.y + N.y * c.z)) * S; }
fn rnd(s: ptr<function, u32>) -> f32 { *s = *s * 747796405u + 2891336453u; let w = ((*s >> ((*s >> 28u) + 4u)) ^ *s) * 277803737u; return f32((w >> 22u) ^ w) / 4294967296.0; }
fn swirl(p: vec3f, t: f32) -> vec3f { return vec3f(sin(p.y * 1.9 + t) + sin(p.z * 1.3 - t * 0.7), 0.4 * sin(p.x * 1.7 + t * 0.6), cos(p.y * 1.6 - t * 0.8) + cos(p.x * 1.4 + t)); }
@compute @workgroup_size(64) fn bin(@builtin(global_invocation_id) id: vec3u) {   // drop every bird into a 2 m box
  if (id.x >= u32(U[0].w)) { return; } let c = at(cell(src[id.x].p.xyz)); let n = atomicAdd(&grid[c], 1u); if (n < S - 1u) { atomicStore(&grid[c + 1u + n], id.x); }
}
@compute @workgroup_size(64) fn step(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x; if (i >= u32(U[0].w)) { return; } let dt = U[0].x; let kind = u32(U[0].z); var q = src[i]; var p = q.p.xyz; var v = q.v.xyz; var life = q.p.w - dt; var s = i * 1973u + u32(U[0].y * 977.0) * 9277u + 7u; let shot = U[3].xyz; let ago = U[3].w;
  if (kind < 2u && life <= 0) {                                       // reborn: at your last shot if it just happened, otherwise at the fountain
    let a = rnd(&s) * 6.2832; let z = rnd(&s); let r = sqrt(rnd(&s)); let fromShot = kind == 0u && ago < 0.25 && i % 3u != 0u;
    if (fromShot) { let d = normalize(vec3f(cos(a) * r, z - 0.3, sin(a) * r)); p = shot + U[4].xyz * 0.05; v = (d + U[4].xyz) * (1.5 + 5 * rnd(&s)); life = 0.7 + rnd(&s) * 1.8; }
    else if (kind == 0u) { p = U[1].xyz + vec3f(cos(a), 0, sin(a)) * r * 0.12; v = vec3f(cos(a) * r * 2.4, 6 + 3 * z, sin(a) * r * 2.4); life = 0.8 + rnd(&s) * 2.8; }
    else { p = U[1].xyz + vec3f(cos(a) * r, 0.1, sin(a) * r) * 0.45; v = vec3f(0, 0.8 + z, 0); life = 3 + rnd(&s) * 4; }
  }
  if (kind == 0u) { v.y -= 9.8 * dt; }
  if (kind == 1u) { v += (swirl(p * 1.2, U[0].y * 0.5) * 0.7 + vec3f(0, 0.75, 0) - v) * min(dt * 1.6, 1); let d = p - U[2].xyz; let k = length(d); if (k < 1.6) { v += d / max(k, 0.1) * (1.6 - k) * dt * 9; } }
  if (kind == 2u) {
    let c = cell(p); var mid = vec3f(0); var dir = vec3f(0); var apart = vec3f(0); var n = 0.0;
    for (var z = max(c.z - 1, 0); z <= min(c.z + 1, N.z - 1); z++) { for (var y = max(c.y - 1, 0); y <= min(c.y + 1, N.y - 1); y++) { for (var x = max(c.x - 1, 0); x <= min(c.x + 1, N.x - 1); x++) {
      let g = at(vec3i(x, y, z)); let m = min(atomicLoad(&grid[g]), S - 1u); for (var k = 0u; k < m; k++) { let j = atomicLoad(&grid[g + 1u + k]); if (j == i) { continue; } let d = src[j].p.xyz - p; let l = dot(d, d); if (l > 4) { continue; } mid += d; dir += src[j].v.xyz; n += 1; if (l < 0.5) { apart -= d / max(l, 0.02); } } } } }
    var f = apart * 1.3; if (n > 0) { f += mid / n * 1.1 + (dir / n - v) * 1.2; }
    let home = vec3f(sin(U[0].y * 0.17) * 13, 3.6 + sin(U[0].y * 0.23), cos(U[0].y * 0.13) * 14) - p; f += home * 0.09; f.y += (3.4 - p.y) * 0.5;
    let you = p - U[2].xyz; let near = length(you); if (near < 4.5) { f += you / max(near, 0.2) * (4.5 - near) * 9; }
    let bang = p - shot; let bd = length(bang); if (ago < 1.6 && bd < 9) { f += bang / max(bd, 0.3) * (9 - bd) * 7 * (1.6 - ago); }
    for (var b = 0u; b < u32(U[2].w); b++) { let near3 = clamp(p, boxes[b].lo.xyz, boxes[b].hi.xyz); let d = p - near3; let l = length(d); if (l < 1.1 && l > 0.001) { f += d / l * (1.1 - l) * 26; } }
    v += f * dt; let sp = length(v); v *= clamp(sp, 3.0, 7.5) / max(sp, 0.01); life = 9;
  }
  p += v * dt;
  if (U[4].w > 0.5) { for (var b = 0u; b < u32(U[2].w); b++) {        // a box is six numbers, and so is the test against it
    let lo = boxes[b].lo.xyz - 0.025; let hi = boxes[b].hi.xyz + 0.025; if (any(p <= lo) || any(p >= hi)) { continue; }
    let a = p - lo; let c = hi - p; let m = min(a, c); var n = vec3f(0); if (m.y <= m.x && m.y <= m.z) { n.y = select(1.0, -1.0, a.y < c.y); } else if (m.x <= m.z) { n.x = select(1.0, -1.0, a.x < c.x); } else { n.z = select(1.0, -1.0, a.z < c.z); }
    p += n * dot(m, abs(n)); let into = dot(v, n); if (into < 0) { v -= n * into * (1 + select(U[1].w, 0.0, kind == 1u)); v *= select(1.0, 0.92, kind == 0u); } } }
  dst[i] = Part(vec4f(p, life), vec4f(v, q.v.w));
}
`;
const DRAW = /* wgsl */`struct Part { p: vec4f, v: vec4f };
@group(0) @binding(0) var<uniform> U: array<vec4f, 32>;               // 0-3: camera matrix   4: right   5: up   6: kind, sun strength, time
@group(0) @binding(1) var<storage, read> parts: array<Part>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) c: vec4f, @location(2) @interpolate(flat) kind: u32 };
@vertex fn vs(@builtin(vertex_index) i: u32, @builtin(instance_index) n: u32) -> V {
  let q = parts[n]; let kind = u32(U[6].x); let c = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1))[i]; var w = q.p.xyz; var col = vec4f(1); let vp = mat4x4f(U[0], U[1], U[2], U[3]);
  if (kind == 0u) { let k = clamp(q.p.w, 0, 1); let d = normalize(q.v.xyz + 1e-4); let side = normalize(cross(d, cross(U[4].xyz, U[5].xyz)) + 1e-5); let l = 0.02 + length(q.v.xyz) * 0.011; w += d * c.y * l + side * c.x * 0.013; col = vec4f(mix(vec3f(2.2, 0.35, 0.05), vec3f(12, 6.5, 2.4), k) * k, 0); }
  else if (kind == 1u) { let r = 0.16 + (1 - clamp(q.p.w / 6, 0, 1)) * 0.62; w += (U[4].xyz * c.x + U[5].xyz * c.y) * r; let a = 0.075 * clamp(q.p.w, 0, 1); col = vec4f(vec3f(0.62, 0.66, 0.72) * (0.4 + 0.4 * U[6].y), a); }
  else { let d = normalize(q.v.xyz + 1e-4); let r = normalize(cross(d, vec3f(0, 1, 0)) + 1e-5); let u = cross(r, d); let flap = sin(U[6].z * 13 + q.v.w * 40) * 0.6;
    let s = array<vec3f, 6>(vec3f(0, 0.2, 0), vec3f(-0.24, -0.06, 1), vec3f(0, -0.09, 0), vec3f(0, 0.2, 0), vec3f(0, -0.09, 0), vec3f(0.24, -0.06, 1))[i]; w += r * s.x * 0.8 + d * s.y * 0.8 + u * s.z * flap * 0.14; col = vec4f(mix(vec3f(0.03, 0.05, 0.09), vec3f(0.75, 0.86, 1), 0.25 + 0.6 * abs(s.z) + 0.15 * flap) * (0.35 + 0.35 * U[6].y), 1); }
  var pos = vp * vec4f(w, 1); if (q.p.w <= 0) { pos = vec4f(0, 0, -9, 1); } return V(pos, c, col, kind);
}
@fragment fn fs(v: V) -> @location(0) vec4f { if (v.kind == 2u) { return v.c; } let r = length(v.uv * select(vec2f(1), vec2f(1, 0.9), v.kind == 0u)); let k = smoothstep(1.0, 0.1, r); if (v.kind == 0u) { return vec4f(v.c.rgb * k, 0); } return vec4f(v.c.rgb * v.c.a * k, v.c.a * k); }
`;
export class Swarm {
  constructor(g, scene, r) { Object.assign(this, { g, scene, r, d: g.device, key: '', flip: 0, t: 0, shotAt: -9, shotP: [0, 0, 0], shotN: [0, 1, 0] }); }
  shot(h) { if (h?.hit) { this.shotAt = this.t; this.shotP = h.at; this.shotN = h.n; } }
  get kind() { return { sparks: 0, smoke: 1, flock: 2 }; }
  count(S) { return Math.min(S.swarmN, S.swarm === 'smoke' ? 6000 : S.swarm === 'flock' ? 12000 : MAX); }
  make(S) {
    if (!this.parts) { this.parts = [0, 1].map(() => this.g.buf(MAX * 32, BU.STORAGE)); this.grid = this.g.buf(CELLS * (SLOTS + 1) * 4, BU.STORAGE); this.boxes = this.g.buf(400 * 32, BU.STORAGE); this.us = this.g.buf(512, BU.UNIFORM); this.ud = { A: this.g.buf(512, BU.UNIFORM), B: this.g.buf(512, BU.UNIFORM) }; const m = this.d.createShaderModule({ code: SIM, label: 'arena particles' }), l = this.d.createPipelineLayout({ bindGroupLayouts: [this.g.layout('u ro ro rw rw')] }); this.ps = ['bin', 'step'].map(entryPoint => this.d.createComputePipeline({ layout: l, compute: { module: m, entryPoint } })); }
    if (this.key !== S.swarm) { this.key = S.swarm; const f = new Float32Array(MAX * 8); for (let i = 0; i < MAX; i++) { const o = i * 8, fl = S.swarm === 'flock'; f[o] = fl ? (Math.random() - .5) * 20 : 0; f[o + 1] = fl ? 2.5 + Math.random() * 2 : -9; f[o + 2] = fl ? (Math.random() - .5) * 20 : 0; f[o + 3] = fl ? 9 : -Math.random() * .01; f[o + 4] = (Math.random() - .5) * 4; f[o + 6] = (Math.random() - .5) * 4; f[o + 7] = Math.random(); if (S.swarm !== 'flock') f[o + 3] = .001 + Math.random() * 3; } for (const b of this.parts) this.d.queue.writeBuffer(b, 0, f); this.flip = 0; }
  }
  step(enc, S, dt, player) {
    this.make(S); if (!dt) return; this.t += dt; const n = this.count(S), sol = this.scene.solid, bx = new Float32Array(sol.length * 8); sol.forEach((s, i) => { bx.set(s.lo, i * 8); bx.set(s.hi, i * 8 + 4); }); this.d.queue.writeBuffer(this.boxes, 0, bx); const W = this.scene.W;
    this.d.queue.writeBuffer(this.us, 0, new Float32Array([Math.min(dt, .033), this.t, this.kind[S.swarm], n, ...(W.swarmAt || [0, .15, 8]), S.swarmBounce, ...player, sol.length, ...this.shotP, this.t - this.shotAt, ...this.shotN, S.swarmHit ? 1 : 0]));
    const [src, dst] = this.flip ? [1, 0] : [0, 1], bg = this.r.bind('u ro ro rw rw', this.us, this.boxes, this.parts[src], this.parts[dst], this.grid), g = Math.ceil(n / 64); if (S.swarm === 'flock') enc.clearBuffer(this.grid);
    if (S.swarm === 'flock') { const c = enc.beginComputePass({ timestampWrites: this.r.timer.mark('B', 'Particles: sort into boxes') }); c.setBindGroup(0, bg); c.setPipeline(this.ps[0]); c.dispatchWorkgroups(g); c.end(); }
    const c = enc.beginComputePass({ timestampWrites: this.r.timer.mark('B', 'Particles: move') }); c.setBindGroup(0, bg); c.setPipeline(this.ps[1]); c.dispatchWorkgroups(g); c.end(); this.flip ^= 1;
  }
  draw(enc, v, S, target, cf, depth, df, cmp) {
    this.make(S); const f = v.fu, kind = this.kind[S.swarm], bird = kind === 2, u = new Float32Array(28); u.set(v.VP, 0); u.set([f[16], f[20], f[24], 0, f[17], f[21], f[25], 0, kind, this.scene.W.sun, this.scene.time], 16); this.d.queue.writeBuffer(this.ud[v.tag], 0, u);
    const key = [cf, df, cmp, kind].join(); this.pd ||= {}; const p = this.pd[key] ||= this.d.createRenderPipeline({ layout: this.d.createPipelineLayout({ bindGroupLayouts: [this.g.layout('u ro')] }), vertex: { module: this.dm ||= this.d.createShaderModule({ code: DRAW, label: 'arena particle drawing' }), entryPoint: 'vs' }, fragment: { module: this.dm, entryPoint: 'fs', targets: [{ format: cf, blend: bird ? undefined : { color: { srcFactor: 'one', dstFactor: kind ? 'one-minus-src-alpha' : 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } } }] }, primitive: { topology: 'triangle-list' }, depthStencil: { format: df, depthWriteEnabled: bird, depthCompare: cmp } });
    const n = this.count(S), r = enc.beginRenderPass({ colorAttachments: [{ view: target.view, loadOp: 'load', storeOp: 'store' }], depthStencilAttachment: bird ? { view: depth.view, depthLoadOp: 'load', depthStoreOp: 'store' } : { view: depth.view, depthReadOnly: true }, timestampWrites: this.r.timer.mark(v.tag, 'Particles: draw') }); r.setPipeline(p); r.setBindGroup(0, this.r.bind('u ro', this.ud[v.tag], this.parts[this.flip])); r.draw(6, n); r.end(); v.stats.draws++; v.stats.tris += n * 2;
  }
}
