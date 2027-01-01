// Every mesh lives in one shared vertex buffer and one shared index buffer.
// 15 floats per vertex: position 3, normal 3, uv 2, tangent 4, color (packed), joints (packed), weights (packed)
import { v3, m4 } from './math.js';
export const STRIDE = 15;
export const JOINTS = ['pelvis', 'chest', 'head', 'arm L', 'forearm L', 'arm R', 'forearm R', 'thigh L', 'shin L', 'thigh R', 'shin R'];

class Builder {
  constructor() { this.v = []; this.i = []; this.cuts = []; }
  cut() { this.cuts.push(this.i.length); } // start a new cluster here, so each one is a compact patch facing roughly one way
  vert(p, n, uv, col = [1, 1, 1, 0], j = [0, 0, 0, 0], w = [1, 0, 0, 0], t = null) { this.v.push({ p, n, uv, col, j, w, t }); return this.v.length - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // Tangents follow the texture's U direction. Normal maps need them.
  finish(tangents = true) {
    const T = this.v.map(() => [0, 0, 0]), B = this.v.map(() => [0, 0, 0]);
    if (tangents) for (let k = 0; k < this.i.length; k += 3) {
      const [a, b, c] = [this.i[k], this.i[k + 1], this.i[k + 2]].map(x => this.v[x]);
      const e1 = v3.sub(b.p, a.p), e2 = v3.sub(c.p, a.p), du1 = b.uv[0] - a.uv[0], dv1 = b.uv[1] - a.uv[1], du2 = c.uv[0] - a.uv[0], dv2 = c.uv[1] - a.uv[1];
      const d = du1 * dv2 - du2 * dv1; if (Math.abs(d) < 1e-9) continue; const r = Math.sign(d);
      const t = v3.mul(v3.sub(v3.mul(e1, dv2), v3.mul(e2, dv1)), r), bt = v3.mul(v3.sub(v3.mul(e2, du1), v3.mul(e1, du2)), r);
      for (let q = 0; q < 3; q++) { const i = this.i[k + q]; T[i] = v3.add(T[i], t); B[i] = v3.add(B[i], bt); }
    }
    this.v.forEach((v, i) => {
      let t = v3.sub(T[i], v3.mul(v.n, v3.dot(v.n, T[i])));
      if (v3.len(t) < 1e-6) t = Math.abs(v.n[1]) < .9 ? v3.cross([0, 1, 0], v.n) : [1, 0, 0];
      t = v3.norm(t); v.t = [...t, v3.dot(v3.cross(v.n, t), B[i]) < 0 ? -1 : 1];
    });
    return this;
  }
}
const FACES = [[[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]];
function addBox(b, c, s, uvPerMetre = 0, col, joint = 0) { // uvPerMetre 0 = one texture per face
  for (const [n, u, v] of FACES) {
    const hu = Math.abs(v3.dot(u, s)) / 2, hv = Math.abs(v3.dot(v, s)) / 2, hn = Math.abs(v3.dot(n, s)) / 2, o = v3.mad(c, n, hn);
    const U = uvPerMetre ? hu * 2 * uvPerMetre : 1, V = uvPerMetre ? hv * 2 * uvPerMetre : 1;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => b.vert(v3.mad(v3.mad(o, u, x * hu), v, y * hv), n, [(x + 1) / 2 * U, (1 - (y + 1) / 2) * V], col, [joint, 0, 0, 0]));
    b.quad(...q);
  }
}
// A tube through a list of rings {p, r, j:[a,b], w}: used for limbs, barrels and pillars.
function addTube(b, rings, seg, col, axisHint, flat) {
  const base = b.v.length;
  rings.forEach((R, k) => {
    const a = rings[Math.max(0, k - 1)], c = rings[Math.min(rings.length - 1, k + 1)], ax = v3.norm(v3.sub(c.p, a.p));
    const u = v3.norm(v3.cross(axisHint || (Math.abs(ax[1]) > .9 ? [0, 0, 1] : [0, 1, 0]), ax)), w = v3.cross(ax, u);
    const slope = (a.r - c.r) / (v3.dist(a.p, c.p) || 1);
    for (let s = 0; s <= seg; s++) {
      const t = s / seg * Math.PI * 2, d = v3.add(v3.mul(u, Math.cos(t)), v3.mul(w, Math.sin(t)));
      b.vert(v3.mad(R.p, d, R.r), v3.norm(v3.mad(d, ax, flat ? 0 : slope)), [s / seg * (R.uw || 2), k / (rings.length - 1) * (R.uh || 2)], R.col || col, [R.j ? R.j[0] : 0, R.j ? R.j[1] : 0, 0, 0], [R.w === undefined ? 1 : R.w, R.w === undefined ? 0 : 1 - R.w, 0, 0]);
    }
  });
  for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < seg; s++) { const a = base + k * (seg + 1) + s, c = a + seg + 1; b.quad(a, a + 1, c + 1, c); }
}
function addCap(b, p, n, r, seg, col, joint = 0) {
  const u = v3.norm(v3.cross(Math.abs(n[1]) > .9 ? [0, 0, 1] : [0, 1, 0], n)), w = v3.cross(n, u), c = b.vert(p, n, [.5, .5], col, [joint, 0, 0, 0]), q = [];
  for (let s = 0; s <= seg; s++) { const t = s / seg * Math.PI * 2; q.push(b.vert(v3.add(p, v3.add(v3.mul(u, Math.cos(t) * r), v3.mul(w, Math.sin(t) * r))), n, [.5 + Math.cos(t) / 2, .5 + Math.sin(t) / 2], col, [joint, 0, 0, 0])); }
  for (let s = 0; s < seg; s++) b.tri(c, q[s], q[s + 1]);
}
function sphere(seg, rings) {
  const b = new Builder();
  for (let y = 0; y <= rings; y++) for (let x = 0; x <= seg; x++) {
    const th = y / rings * Math.PI, ph = x / seg * Math.PI * 2, n = [Math.sin(th) * Math.cos(ph), Math.cos(th), -Math.sin(th) * Math.sin(ph)];
    b.vert(n, n, [x / seg * 3, y / rings * 1.5]);
  }
  for (let y0 = 0; y0 < rings; y0 += 4) for (let x0 = 0; x0 < seg; x0 += 8) { b.cut(); for (let y = y0; y < Math.min(rings, y0 + 4); y++) for (let x = x0; x < Math.min(seg, x0 + 8); x++) { const a = y * (seg + 1) + x, c = a + seg + 1; if (y) b.tri(a, c, a + 1); if (y < rings - 1) b.tri(a + 1, c, c + 1); } }
  return b;
}
function knot(seg, sides, P = 2, Q = 3, R = .62, r = .2) {
  const b = new Builder(), at = t => { const c = R * (1 + .42 * Math.cos(Q * t)); return [c * Math.cos(P * t), R * .62 * Math.sin(Q * t), c * Math.sin(P * t)]; };
  for (let i = 0; i <= seg; i++) {
    const t = i / seg * Math.PI * 2, p = at(t), ax = v3.norm(v3.sub(at(t + .01), at(t - .01))), up = v3.norm(p), u = v3.norm(v3.cross(up, ax)), w = v3.cross(ax, u);
    for (let s = 0; s <= sides; s++) { const a = s / sides * Math.PI * 2, d = v3.add(v3.mul(u, Math.cos(a)), v3.mul(w, Math.sin(a))); b.vert(v3.mad(p, d, r), d, [i / seg * 12, s / sides]); }
  }
  for (let i0 = 0; i0 < seg; i0 += 8) for (let s0 = 0; s0 < sides; s0 += 4) { b.cut(); for (let i = i0; i < Math.min(seg, i0 + 8); i++) for (let s = s0; s < Math.min(sides, s0 + 4); s++) { const a = i * (sides + 1) + s, c = a + sides + 1; b.quad(a, a + 1, c + 1, c); } }
  return b;
}
const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// Joint positions in the bind pose. The robot stands 1.8 m tall and looks down -Z.
export const BIND = [[0, .95, 0], [0, 1.2, 0], [0, 1.55, 0], [.24, 1.42, 0], [.27, 1.14, 0], [-.24, 1.42, 0], [-.27, 1.14, 0], [.1, .92, 0], [.11, .5, 0], [-.1, .92, 0], [-.11, .5, 0]];
export const PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];
function robot(q) { // q: 0 = close-up, 1 = mid, 2 = far
  const b = new Builder(), seg = [18, 9, 5][q], cuts = [10, 5, 2][q], body = [1, 1, 1, 0], dark = [.16, .17, .19, 0], glow = [1, .85, .7, 1];
  const limb = (top, mid, end, r0, r1, r2, ja, jb, foot) => {
    const R = [];
    for (let i = 0; i <= cuts * 2; i++) {
      const t = i / cuts, p = t <= 1 ? v3.lerp(top, mid, t) : v3.lerp(mid, end, t - 1), r = t <= 1 ? r0 + (r1 - r0) * t : r1 + (r2 - r1) * (t - 1);
      R.push({ p, r: r * (1 + .12 * Math.sin(t * Math.PI)), j: [ja, jb], w: 1 - smooth((t - .75) / .5), col: Math.abs(t - 1) < .17 ? dark : body });
    }
    addTube(b, R, seg); addCap(b, end, v3.norm(v3.sub(end, mid)), r2, seg, dark, jb); addCap(b, top, v3.norm(v3.sub(top, mid)), r0, seg, body, ja);
    if (foot) addBox(b, v3.add(end, [0, -.02, -.05]), [.11, .08, .25], 0, dark, jb); else if (q < 2) addBox(b, v3.add(end, [0, -.04, 0]), [.07, .1, .08], 0, dark, jb);
  };
  // torso: one tube, blended from pelvis to chest
  const T = [[.86, .12], [.93, .155], [1.02, .13], [1.12, .145], [1.25, .19], [1.38, .2], [1.46, .13], [1.5, .07]].filter((_, i) => q < 2 || [0, 2, 5, 7].includes(i));
  addTube(b, T.map(([y, r]) => ({ p: [0, y, 0], r, j: [0, 1], w: 1 - smooth((y - .95) / .2), col: Math.abs(y - 1.02) < .03 ? dark : body })), seg + 4);
  addCap(b, [0, .86, 0], [0, -1, 0], .12, seg, dark, 0);
  if (q < 2) { addBox(b, [0, 1.3, -.17], [.2, .16, .08], 0, dark, 1); addBox(b, [0, 1.3, -.215], [.06, .06, .02], 0, glow, 1); addBox(b, [0, 1.28, .19], [.24, .28, .12], 0, body, 1); }
  addTube(b, [{ p: [0, 1.48, 0], r: .055, j: [2, 2] }, { p: [0, 1.56, 0], r: .055, j: [2, 2] }], seg, dark);
  addTube(b, [[1.55, .07], [1.58, .11], [1.68, .125], [1.77, .105], [1.81, .05]].map(([y, r]) => ({ p: [0, y, 0], r, j: [2, 2] })), seg + 2, body);
  addCap(b, [0, 1.81, 0], [0, 1, 0], .05, seg, body, 2);
  addBox(b, [0, 1.68, -.105], [.17, .05, .06], 0, glow, 2);
  limb(BIND[3], BIND[4], [.27, .88, 0], .075, .055, .05, 3, 4); limb(BIND[5], BIND[6], [-.27, .88, 0], .075, .055, .05, 5, 6);
  limb(BIND[7], BIND[8], [.11, .08, 0], .1, .07, .055, 7, 8, 1); limb(BIND[9], BIND[10], [-.11, .08, 0], .1, .07, .055, 9, 10, 1);
  return b;
}
function gun(part) { // points down -Z, grip near the origin
  const b = new Builder(), tube = (z0, z1, r, y, seg = 20, x = 0) => { addTube(b, [{ p: [x, y, z0], r }, { p: [x, y, z1], r }], seg, undefined, undefined, true); addCap(b, [x, y, z1], [0, 0, Math.sign(z1 - z0)], r, seg); addCap(b, [x, y, z0], [0, 0, -Math.sign(z1 - z0)], r, seg); };
  if (part === 'metal') {
    tube(-.3, -.62, .013, .035); tube(-.6, -.69, .02, .035); tube(-.02, -.18, .026, .118); tube(.0, .035, .03, .118); tube(-.18, -.2, .033, .118);
    addBox(b, [0, .055, -.1], [.045, .05, .3]); addBox(b, [0, .088, -.14], [.022, .015, .34]); addBox(b, [.026, .06, -.05], [.006, .016, .07]);
    for (let i = 0; i < 7; i++) addBox(b, [0, .1, -.24 - i * .022], [.024, .01, .011]);
  } else {
    addBox(b, [0, .035, -.31], [.05, .055, .2]); addBox(b, [0, .02, -.08], [.042, .04, .22]); addBox(b, [0, -.055, -.005], [.034, .13, .045]);
    addBox(b, [0, -.06, -.12], [.026, .16, .055]); addBox(b, [0, .03, .1], [.036, .05, .16]); addBox(b, [0, .005, .2], [.04, .13, .05]);
    for (let i = 0; i < 5; i++) addBox(b, [0, .035, -.25 - i * .03], [.056, .045, .012]);
  }
  return b;
}
function disc(r, seg) { const b = new Builder(); addCap(b, [0, 0, 0], [0, 0, 1], r, seg); return b; }

export class Meshes {
  constructor() { this.verts = []; this.index = []; this.map = new Map(); this.vcount = 0; }
  add(key, build, radius) {
    if (this.map.has(key)) return this.map.get(key);
    const b = build().finish(), f = new Float32Array(b.v.length * STRIDE), u = new Uint8Array(f.buffer), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    b.v.forEach((v, i) => {
      const o = i * STRIDE; f.set(v.p, o); f.set(v.n, o + 3); f.set(v.uv, o + 6); f.set(v.t, o + 8);
      for (let k = 0; k < 4; k++) { u[(o + 12) * 4 + k] = v.col[k] * 255; u[(o + 13) * 4 + k] = v.j[k]; u[(o + 14) * 4 + k] = v.w[k] * 255; }
      if (v.w[0] < 1) u[(o + 14) * 4 + 1] = 255 - u[(o + 14) * 4]; // weights must add up to exactly 1
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v.p[k]); hi[k] = Math.max(hi[k], v.p[k]); }
    });
    const m = { key, first: this.index.length, count: b.i.length, tris: b.i.length / 3, nverts: b.v.length, lo, hi, data: f, idx: Uint32Array.from(b.i), cuts: b.cuts, base: this.vcount };
    for (const i of b.i) this.index.push(i + this.vcount);
    this.verts.push(f); this.vcount += b.v.length; this.map.set(key, m); return m;
  }
  box(s, uvm = 0) { return this.add(`box ${s.map(x => +x.toFixed(3)).join('×')}${uvm ? ' tiled ' + uvm : ''}`, () => { const b = new Builder(); addBox(b, [0, 0, 0], s, uvm); return b; }); }
  sphere(q = 0) { return this.add('sphere ' + 'ABC'[q], () => sphere([48, 20, 8][q], [28, 12, 6][q])); }
  knot(q = 0) { return this.add('knot ' + 'ABC'[q], () => knot([320, 110, 40][q], [28, 10, 5][q])); }
  pillar(r, h) { return this.add(`pillar ${r} ${h}`, () => { const b = new Builder(); addTube(b, [{ p: [0, -h / 2, 0], r, uw: 4, uh: h / 2 }, { p: [0, h / 2, 0], r, uw: 4, uh: h / 2 }], 28, undefined, undefined, true); addCap(b, [0, h / 2, 0], [0, 1, 0], r, 28); addCap(b, [0, -h / 2, 0], [0, -1, 0], r, 28); return b; }); }
  barrel() { return this.add('barrel', () => { const b = new Builder(), P = [[-.45, .28], [-.43, .3], [-.2, .3], [-.17, .32], [-.14, .3], [.14, .3], [.17, .32], [.2, .3], [.43, .3], [.45, .28]]; addTube(b, P.map(([y, r]) => ({ p: [0, y, 0], r })), 28); addCap(b, [0, .45, 0], [0, 1, 0], .28, 28); addCap(b, [0, -.45, 0], [0, -1, 0], .28, 28); return b; }); }
  // free play: parts for machines
  wheel() { return this.add('wheel', () => { const b = new Builder(), D = [.6, .61, .63, 0], C = [.05, .05, .055, 0], P = [[-.16, .3, C], [-.16, .44, C], [-.13, .5, C], [.13, .5, C], [.16, .44, C], [.16, .3, C]]; addTube(b, P.map(([y, r, col]) => ({ p: [0, y, 0], r, uw: 6, col })), 28, undefined, [0, 0, 1]); for (const y of [-.15, .15]) { addCap(b, [0, y, 0], [0, Math.sign(y), 0], .31, 28, D); for (let i = 0; i < 5; i++) { const a = i * 1.2566; addBox(b, [Math.cos(a) * .19, y * 1.1, Math.sin(a) * .19], [.07, .03, .07], 0, [1, 1, 1, 0]); } } return b; }); }
  nozzle() { return this.add('nozzle', () => { const b = new Builder(), D = [.25, .25, .27, 0]; addTube(b, [[-.5, .34], [-.3, .24], [-.12, .16], [-.1, .25], [.36, .25], [.5, .12]].map(([y, r]) => ({ p: [0, y, 0], r })), 24, undefined, [0, 0, 1]); addCap(b, [0, .5, 0], [0, 1, 0], .12, 24); addCap(b, [0, -.46, 0], [0, -1, 0], .32, 24, D); return b; }); }
  pad() { return this.add('pad', () => { const b = new Builder(), D = [.16, .17, .18, 0]; addBox(b, [0, -.25, 0], [1, .5, 1], 0, D); addTube(b, [{ p: [0, 0, 0], r: .4 }, { p: [0, .42, 0], r: .4 }, { p: [0, .5, 0], r: .36 }], 28, undefined, [0, 0, 1]); addCap(b, [0, .5, 0], [0, 1, 0], .36, 28); return b; }); }
  toycam() { return this.add('toy camera', () => { const b = new Builder(), D = [.14, .15, .16, 0], rod = (p, q, r, col) => { const n = v3.norm(v3.sub(q, p)); addTube(b, [{ p, r, col }, { p: q, r, col }], 20, undefined, Math.abs(n[1]) > .9 ? [0, 0, 1] : [0, 1, 0], true); addCap(b, q, n, r, 20, col); addCap(b, p, v3.mul(n, -1), r, 20, col); }; addBox(b, [0, 0, .08], [.36, .4, .62]); rod([0, 0, -.2], [0, 0, -.42], .15, D); rod([0, 0, -.42], [0, 0, -.5], .19, D); addCap(b, [0, 0, -.503], [0, 0, -1], .13, 20, [.25, .5, .9, 0]); for (const z of [-.08, .26]) rod([-.06, .33, z], [.06, .33, z], .16, D); return b; }); }
  tv() { return this.add('screen', () => { const b = new Builder(), D = [0, 0, 0, 0]; addBox(b, [0, 0, -.02], [1.06, 1.1, .9], 0, D); b.quad(...[[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]].map(([x, y]) => b.vert([x, y, .44], [0, 0, 1], [x + .5, .5 - y]))); return b; }); }
  ring() { return this.add('ring', () => { const b = new Builder(), N = 48, D = [.16, .17, .18, 0]; addTube(b, Array.from({ length: N + 1 }, (_, i) => { const a = i / N * Math.PI * 2; return { p: [Math.cos(a) * .5, Math.sin(a) * .5, 0], r: .028 }; }), 10, undefined, [0, 0, 1]); addTube(b, [{ p: [0, -.52, 0], r: .03, col: D }, { p: [0, -.86, 0], r: .042, col: D }], 14, undefined, [0, 0, 1]); addCap(b, [0, -.86, 0], [0, -1, 0], .042, 14, D); return b; }); }
  gremlin() { return this.add('gremlin', () => { // a round body, two big ears, two eyes, and a grin
    const b = new Builder(), G = [1, 1, 1, 0], D = [.03, .03, .04, 0], Y = [1, .8, .1, 0], tube = (P, col, seg = 16, hint) => addTube(b, P.map(([p, r]) => ({ p, r, col })), seg, undefined, hint); tube([[[0, -.5, 0], .01], [[0, -.47, 0], .2], [[0, -.36, 0], .33], [[0, -.15, 0], .41], [[0, .1, 0], .39], [[0, .3, 0], .29], [[0, .42, 0], .15], [[0, .46, 0], .01]], G, 22);
    for (const s of [-1, 1]) { tube([[[s * .3, .2, .02], .12], [[s * .5, .36, .04], .13], [[s * .7, .55, .1], .01]], G, 10, [0, 0, 1]); const e = [s * .15, .14, -.33]; tube([[v3.add(e, [0, 0, .03]), .1], [v3.add(e, [0, 0, -.03]), .1]], Y, 16, [0, 1, 0]); addCap(b, v3.add(e, [0, 0, -.031]), [0, 0, -1], .1, 16, Y); addCap(b, v3.add(e, [-s * .02, -.01, -.036]), [0, 0, -1], .045, 12, D); tube([[[s * .17, -.42, -.06], .09], [[s * .19, -.53, -.14], .07]], G, 10, [1, 0, 0]); addCap(b, [s * .19, -.53, -.14], [0, -.8, -.6], .07, 10, G); addBox(b, [s * .07, -.13, -.41], [.05, .07, .02], 0, [1, 1, .9, 0]); } addBox(b, [0, -.1, -.395], [.34, .035, .03], 0, D); return b; }); }
  // meshes whose points are written anew in every frame
  grid(key, n, both, tile) { return this.add(key, () => { const b = new Builder(); for (let s = 0; s < (both ? 2 : 1); s++) { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) b.vert([i / n - .5, 0, j / n - .5], [0, 1, 0], [i / (n - 1) * tile, j / (n - 1) * tile]); const o = s * n * n; for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = o + j * n + i; if (both ? s : 1) b.quad(a, a + n, a + n + 1, a + 1); else b.quad(a, a + 1, a + n + 1, a + n); } } return b; }); }
  jelly(key, n) { const P = [], m = this.add(key, () => { const b = new Builder(); for (const [N, U, V] of FACES) { const o = b.v.length; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const u = i / (n - 1) * 2 - 1, v = j / (n - 1) * 2 - 1, c = v3.add(N, v3.add(v3.mul(U, u), v3.mul(V, v))), [x, y, z] = c, r = [x * Math.sqrt(1 - y * y / 2 - z * z / 2 + y * y * z * z / 3), y * Math.sqrt(1 - x * x / 2 - z * z / 2 + x * x * z * z / 3), z * Math.sqrt(1 - y * y / 2 - x * x / 2 + y * y * x * x / 3)], q = v3.lerp(c, v3.mul(r, 1.06), .3); P.push(...q.map(k => (k + 1) / 2)); b.vert(v3.mul(q, .5), N, [i / (n - 1), j / (n - 1)]); } for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = o + j * n + i; b.quad(a, a + 1, a + n + 1, a + n); } } return b; }); m.param = P; const by = new Map(); for (let i = 0; i < P.length / 3; i++) { const k = P.slice(i * 3, i * 3 + 3).map(x => Math.round(x * 500)).join(); by.set(k, [...(by.get(k) || []), i]); } m.weld = [...by.values()].filter(g => g.length > 1); return m; }
  bar() { return this.add('bar', () => { const b = new Builder(); addTube(b, [{ p: [-.92, 0, 0], r: .026 }, { p: [.92, 0, 0], r: .026 }], 12, undefined, [0, 0, 1], true); for (const s of [-1, 1]) { addCap(b, [s * .92, 0, 0], [s, 0, 0], .026, 12); addBox(b, [s * .9, 0, 0], [.05, .09, .09]); } return b; }); }
  tray() { return this.add('tray', () => { const b = new Builder(); for (const s of [-1, 1]) { addBox(b, [s * .515, 0, 0], [.03, 1, 1.06], .5); addBox(b, [0, 0, s * .515], [1, 1, .03], .5); } addBox(b, [0, -.46, 0], [1, .08, 1], .5); return b; }); }
  tub() { return this.add('tub', () => { const b = new Builder(); for (const s of [-1, 1]) { addBox(b, [s * .475, 0, 0], [.05, 1, 1]); addBox(b, [0, 0, s * .475], [.9, 1, .05]); } addBox(b, [0, -.46, 0], [.9, .08, .9]); return b; }); }
  spout() { return this.add('spout', () => { const b = new Builder(), R = (P, h) => addTube(b, P.map(([p, r]) => ({ p, r })), 18, undefined, h); R([[[0, .5, 0], .16], [[0, .1, 0], .16]], [0, 0, 1]); addCap(b, [0, .5, 0], [0, 1, 0], .16, 18); R([[[0, .22, 0], .11], [[0, .22, -.34], .11], [[0, .12, -.46], .11], [[0, -.12, -.5], .11]], [1, 0, 0]); addCap(b, [0, .1, 0], [0, -1, 0], .16, 18); addBox(b, [0, .58, 0], [.5, .06, .08]); addBox(b, [0, .58, 0], [.08, .06, .5]); addBox(b, [0, .53, 0], [.07, .1, .07]); return b; }); }
  rod() { return this.add('rod', () => { const b = new Builder(); addTube(b, [{ p: [0, -.5, 0], r: .5 }, { p: [0, .5, 0], r: .5 }], 8, undefined, [0, 0, 1], true); addCap(b, [0, .5, 0], [0, 1, 0], .5, 8); addCap(b, [0, -.5, 0], [0, -1, 0], .5, 8); return b; }); }
  robot(q = 0) { return this.add('robot ' + 'ABC'[q], () => robot(q)); }
  gun(p) { return this.add('rifle ' + p, () => gun(p)); }
  disc(r = 1) { return this.add('disc ' + r, () => disc(r, 14)); }
  // Clusters: runs of 64 neighboring triangles with a bounding sphere and a cone that contains all their normals.
  clusters() {
    if (this._cl) return this._cl; const out = [], of = new Map(), T = 64;
    for (const m of this.map.values()) {
      const q = 'ABC'.indexOf(m.key.at(-1)), lods = /^(robot|knot|sphere) [ABC]$/.test(m.key) ? 3 : 1, list = [], at = i => { const o = m.idx[i] * STRIDE; return [m.data[o], m.data[o + 1], m.data[o + 2]]; };
      for (let s = 0, e; s < m.count; s = e) {
        e = Math.min(m.count, s + T * 3, m.cuts.find(c => c > s) ?? m.count); const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let ax = [0, 0, 0]; const ns = [];
        for (let i = s; i < e; i++) { const p = at(i); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } }
        for (let i = s; i < e; i += 3) { const a = at(i), n = v3.cross(v3.sub(at(i + 1), a), v3.sub(at(i + 2), a)); if (v3.len(n) < 1e-10) continue; const u = v3.norm(n); ns.push(u); ax = v3.add(ax, u); }
        const c = v3.mul(v3.add(lo, hi), .5); let r = 0; for (let i = s; i < e; i++) r = Math.max(r, v3.dist(c, at(i))); const len = v3.len(ax); ax = v3.norm(ax); let d = len < 1e-4 ? -1 : 1; for (const n of ns) d = Math.min(d, v3.dot(n, ax));
        list.push(out.length); out.push({ c, r, ax, cut: d <= .1 ? 1 : Math.sqrt(1 - d * d), first: m.first + s, count: (e - s) / 3, lod: lods > 1 ? q : 0, lods, radius: v3.len(v3.mul(v3.sub(m.hi, m.lo), .5)), skinned: /^robot/.test(m.key) ? 1 : 0 });
      }
      of.set(m, list);
    }
    const f = new Float32Array(out.length * 16), u = new Uint32Array(f.buffer); out.forEach((k, i) => { f.set([...k.c, k.r, ...k.ax, k.cut], i * 16); u.set([k.first, k.count, k.lod, k.lods], i * 16 + 8); f[i * 16 + 12] = k.radius; u[i * 16 + 13] = k.skinned; });
    return this._cl = { data: f, of, n: out.length };
  }
  packSmall(only) { // 28 bytes per vertex: half floats, octahedral normals, two joints
    const all = only || this.verts, n = only ? only.reduce((s, f) => s + f.length / STRIDE, 0) : this.vcount, b = new ArrayBuffer(n * 28), d = new DataView(b), h = x => { const f = new Float32Array([x]), i = new Uint32Array(f.buffer)[0], s = (i >>> 16) & 0x8000, e = ((i >>> 23) & 255) - 112, m = i & 0x7fffff; return e <= 0 ? s : e >= 31 ? s | 0x7bff : Math.min(s | 0x7bff, (s | (e << 10) | (m >> 13)) + ((m >> 12) & 1)); };
    const oct = v => { const s = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) || 1; let x = v[0] / s, y = v[1] / s; if (v[2] < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), c = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; y = c; } return [x, y]; }; let i = 0;
    for (const f of all) { const by = new Uint8Array(f.buffer); for (let o = 0; o < f.length; o += STRIDE, i++) { const p = i * 28; for (let k = 0; k < 3; k++) d.setUint16(p + k * 2, h(f[o + k]), true); oct([f[o + 3], f[o + 4], f[o + 5]]).forEach((x, k) => d.setInt16(p + 8 + k * 2, Math.round(x * 32767), true)); d.setUint16(p + 12, h(f[o + 6]), true); d.setUint16(p + 14, h(f[o + 7]), true); const t = oct([f[o + 8], f[o + 9], f[o + 10]]); d.setInt8(p + 16, Math.round(t[0] * 127)); d.setInt8(p + 17, Math.round(t[1] * 127)); d.setInt8(p + 18, f[o + 11] < 0 ? -127 : 127); for (let k = 0; k < 4; k++) d.setUint8(p + 20 + k, by[(o + 12) * 4 + k]); for (let k = 0; k < 2; k++) { d.setUint8(p + 24 + k, by[(o + 13) * 4 + k]); d.setUint8(p + 26 + k, by[(o + 14) * 4 + k]); } } }
    return new Uint8Array(b);
  }
  pack() { const v = new Float32Array(this.vcount * STRIDE); let o = 0; for (const f of this.verts) { v.set(f, o); o += f.length; } return { verts: v, index: Uint32Array.from(this.index) }; }
}

// Walk cycle: bone matrices (bind space -> posed space) written into out at offset o (floats).
const L = PARENT.map(() => m4.id()), G = PARENT.map(() => m4.id()), IB = BIND.map(p => m4.move(-p[0], -p[1], -p[2]));
export function poseRobot(phase, out, o, walk = 1, aim = 0) {
  const s = Math.sin(phase), c = Math.cos(phase), r = [
    [0, 0, s * .03 * walk], [aim * .1 + .05 * walk, -s * .12 * walk, 0], [-.04, s * .1 * walk, 0],
    aim ? [1.25, 0, -.35] : [-s * .55 * walk, 0, .06], aim ? [.55, 0, -.2] : [.35 + .25 * Math.max(0, -s) * walk, 0, 0],
    aim ? [.95, 0, .25] : [s * .55 * walk, 0, -.06], aim ? [1.0, 0, .3] : [.35 + .25 * Math.max(0, s) * walk, 0, 0],
    [s * .6 * walk, 0, 0], [-(.12 + .75 * Math.max(0, c)) * walk, 0, 0], [-s * .6 * walk, 0, 0], [-(.12 + .75 * Math.max(0, -c)) * walk, 0, 0]];
  for (let j = 0; j < PARENT.length; j++) {
    const P = PARENT[j], b = BIND[j], pb = P < 0 ? [0, 0, 0] : BIND[P];
    const l = m4.trs([b[0] - pb[0], b[1] - pb[1] + (j ? 0 : Math.abs(c) * .035 * walk - .02 * walk), b[2] - pb[2]], r[j][1], 1, r[j][0], r[j][2]);
    if (P < 0) G[j].set(l); else m4.mul(G[P], l, G[j]);
    m4.mul(G[j], IB[j], L[j]); out.set(L[j], o + j * 16);
  }
  return G;
}
