// Free play: the physics. Every toy is a box or a ball. In each small step it falls, gets pushed out of whatever it touches, and its
// speed is whatever distance it really moved. That is called position-based dynamics, and it stacks boxes without exploding.
import { v3 } from '../math.js';
import { solve, drive } from './joints.js';
const { add, sub, mul, mad, dot, cross, len } = v3, { abs, min, max, hypot, sqrt } = Math;
export const quat = {
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  norm: q => { const l = hypot(...q) || 1; return q.map(x => x / l); },
  yaw: a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)],
  axes: ([x, y, z, w]) => [[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)], [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)], [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)]],
};
export class Body {
  constructor(o) { // h: half size of a box, r: radius of a ball
    Object.assign(this, { p: [0, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], h: null, r: 0, frozen: false, quiet: 0, bounce: .1, grip: .55, light: 1 }, o); this.mass(); this.R = quat.axes(this.q);
  }
  mass() { const d = 1 / this.light; if (this.h) { const [x, y, z] = this.h, m = max(.02, 8 * x * y * z) * d; this.im = 1 / m; this.ii = [3 / (m * (y * y + z * z)), 3 / (m * (x * x + z * z)), 3 / (m * (x * x + y * y))]; this.reach = hypot(x, y, z); } else { const m = 4.19 * this.r ** 3 * d; this.im = 1 / m; this.ii = Array(3).fill(2.5 / (m * this.r * this.r)); this.reach = this.r; } }
  get still() { return this.frozen || this.asleep; }
  get asleep() { return this.quiet > .5; }
  wake() { this.quiet = 0; }
  out(l) { const R = this.R; return [0, 1, 2].map(k => R[0][k] * l[0] + R[1][k] * l[1] + R[2][k] * l[2]); } // own directions -> world
  into(d) { return this.R.map(a => dot(a, d)); }
  spin(t) { const l = this.into(t); return this.out([l[0] * this.ii[0], l[1] * this.ii[1], l[2] * this.ii[2]]); } // how a twist turns it
  heavy(r, n) { if (this.still || this.held && this.pinned) return 0; const c = cross(r, n); return this.im + dot(c, this.spin(c)); }
  push(r, d, k = 1) { if (this.still) return; this.p = mad(this.p, d, this.im * k); const s = this.spin(cross(r, d)), q = quat.mul([s[0] * k, s[1] * k, s[2] * k, 0], this.q); this.q = quat.norm(this.q.map((x, i) => x + q[i] * .5)); this.R = quat.axes(this.q); }
  hit(at, imp) { if (this.frozen) return; this.wake(); this.v = mad(this.v, imp, this.im); this.w = add(this.w, this.spin(cross(sub(at, this.p), imp))); const s = len(this.w); if (s > 25) this.w = mul(this.w, 25 / s); }
  corners() { const [x, y, z] = this.h, o = []; for (let i = 0; i < 8; i++) o.push([i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z]); return o; }
}
let STEP = 1 / 240, TOUCH = [];
const CORNERS = b => b.cs && b.csOf === b.h ? b.cs : (b.csOf = b.h, b.cs = b.corners());
// a contact pushes the two bodies apart along n, then holds them against sliding
function contact(a, b, pa, n, deep, pb, grip) {
  if (deep <= 0) return; const ra = sub(pa, a.p), rb = b ? sub(pb || pa, b.p) : null; const V = (o, r) => o.still ? 0 : dot(add(o.v, cross(o.w, r)), n), shut = (b ? V(b, rb) : 0) - V(a, ra); deep = min(deep, .006 + max(0, shut) * STEP); // never shove harder than needed, or old overlaps turn into explosions
 
  const wa = a.heavy(ra, n), wb = b ? b.heavy(rb, n) : 0, W = wa + wb; if (W < 1e-9) return; const lam = deep / W, d = mul(n, lam); const la = a.into(ra), lb = b ? b.into(rb) : null; a.push(ra, d); b?.push(rb, d, -1);
  // how far did the touching points slide in this step? Friction undoes it, up to a limit set by the pressure
  const now = add(a.p, a.out(la)), was = add(a.p0, turn(a.R0, la)); let s = sub(now, was); if (b) s = sub(s, sub(add(b.p, b.out(lb)), add(b.p0, turn(b.R0, lb)))); s = mad(s, n, -dot(s, n)); const L = len(s); if (L > 1e-7) { const t = mul(s, -1 / L), wt = a.heavy(ra, t) + (b ? b.heavy(rb, t) : 0); if (wt > 1e-9) { const f = min(L / wt, lam * grip), k = mul(t, f); a.push(ra, k); b?.push(rb, k, -1); } }
  a.touch = max(a.touch || 0, n[1]); if (b) b.touch = max(b.touch || 0, -n[1]); TOUCH.push([a, b, la, lb, n, -shut]);
}
// after a step: touching points may bounce, but they must not fly apart just because they were pushed out of each other
function settle([a, b, la, lb, n, v0]) {
  const ra = a.out(la), rb = b && b.out(lb), V = (o, r) => o.still ? [0, 0, 0] : add(o.v, cross(o.w, r)); let v = V(a, ra); if (b) v = sub(v, V(b, rb)); const vn = dot(v, n), want = v0 < -1 ? -v0 * max(a.bounce, b ? b.bounce : 0) : 0; if (vn <= want + 1e-4 && (v0 >= -1 || vn >= want)) return;
  const W = a.heavy(ra, n) + (b ? b.heavy(rb, n) : 0); if (W < 1e-9) return; const j = mul(n, (want - vn) / W); if (!a.still) { a.v = mad(a.v, j, a.im); a.w = add(a.w, a.spin(cross(ra, j))); } if (b && !b.still) { b.v = mad(b.v, j, -b.im); b.w = sub(b.w, b.spin(cross(rb, j))); }
}
const turn = (R, l) => [0, 1, 2].map(k => R[0][k] * l[0] + R[1][k] * l[1] + R[2][k] * l[2]);
function outOfBox(l, h, r = 0) { // l: a point in the box's own space. Returns the way out and how deep it is
  let best = 1e9, ax = 0, s = 1; for (let k = 0; k < 3; k++) { const d = h[k] + r - abs(l[k]); if (d <= 0) return null; if (d < best) { best = d; ax = k; s = l[k] < 0 ? -1 : 1; } } const n = [0, 0, 0]; n[ax] = s; return { n, deep: best };
}
function ballBox(l, h, r) { // l: center of a ball in the box's own space
  const c = l.map((x, k) => max(-h[k], min(h[k], x))), d = sub(l, c), L = len(d); if (L > r) return null; if (L > 1e-6) return { n: mul(d, 1 / L), deep: r - L, at: c }; const o = outOfBox(l, h); return o && { n: o.n, deep: o.deep + r, at: l };
}
export function meet(a, b) {
  const grip = sqrt(a.grip * b.grip);
  if (a.r && b.r) { const d = sub(a.p, b.p), L = len(d), deep = a.r + b.r - L; if (deep > 0) { const n = L > 1e-6 ? mul(d, 1 / L) : [0, 1, 0]; contact(a, b, mad(a.p, n, -a.r), n, deep, mad(b.p, n, b.r), grip); } return; }
  if (a.r || b.r) { const [o, x] = a.r ? [a, b] : [b, a], c = ballBox(x.into(sub(o.p, x.p)), x.h, o.r); if (c) { const n = x.out(c.n); contact(o, x, mad(o.p, n, -o.r), n, c.deep, add(x.p, x.out(c.at)), grip); } return; }
  // two boxes: first find the direction in which they overlap least. Only then push at the corners, so a stack does not wobble sideways
  const d = sub(a.p, b.p), ax = [...a.R, ...b.R]; let best = 1e9, n = null; const reach = (o, u) => o.h[0] * abs(dot(o.R[0], u)) + o.h[1] * abs(dot(o.R[1], u)) + o.h[2] * abs(dot(o.R[2], u)), test = (u, bias) => { const g = dot(d, u), over = reach(a, u) + reach(b, u) - abs(g); if (over <= 0) return false; if (over < best - bias) { best = over; n = g < 0 ? mul(u, -1) : u; } return true; };
  for (const u of ax) if (!test(u, 0)) return; for (const u of a.R) for (const w of b.R) { const c = cross(u, w), L = len(c); if (L > .05 && !test(mul(c, 1 / L), .004)) return; }
  const top = dot(b.p, n) + reach(b, n), low = dot(a.p, n) - reach(a, n), pts = [], in1 = (x, p) => { const q = x.into(sub(p, x.p)); return abs(q[0]) < x.h[0] + .01 && abs(q[1]) < x.h[1] + .01 && abs(q[2]) < x.h[2] + .01; };
  for (const l of CORNERS(a)) { const p = add(a.p, a.out(l)); if (in1(b, p)) pts.push([p, top - dot(p, n)]); } for (const l of CORNERS(b)) { const p = add(b.p, b.out(l)); if (in1(a, p)) pts.push([p, dot(p, n) - low]); }
  if (!pts.length) pts.push([mad(mul(add(a.p, b.p), .5), n, 0), best]); // two edges cross: push in the middle
  press(a, b, n, pts, grip);
}
// many touching points at once: first lift the whole body at their common center, and then fix what is left at each point
function press(a, b, n, pts, grip) {
  let W = 0, D = 0, c = [0, 0, 0]; pts = pts.filter(p => p[1] > 0); if (!pts.length) return; for (const [p, d] of pts) { W += d; c = mad(c, p, d); D += d * d; } c = mul(c, 1 / W); D /= W; for (const q of pts) { q.a = a.into(sub(q[0], a.p)); if (b) q.b = b.into(sub(q[0], b.p)); }
  contact(a, b, c, n, D, null, grip); if (pts.length > 1) for (const q of pts) { const pa = add(a.p, a.out(q.a)), go = dot(sub(pa, q[0]), n) - (b ? dot(sub(add(b.p, b.out(q.b)), q[0]), n) : 0), left = q[1] - go; if (left > 1e-5) contact(a, b, pa, n, left, null, grip); }
}
export function meetWall(a, s, grip = .6) { // s: a wall or crate of the level, {lo, hi}
  const g = sqrt(a.grip * grip), c = mul(add(s.lo, s.hi), .5), h = mul(sub(s.hi, s.lo), .5); if (a.r) { const o = ballBox(sub(a.p, c), h, a.r); if (o) contact(a, null, mad(a.p, o.n, -a.r), o.n, o.deep, null, g); return; }
  let n = null, best = 1e9; const d = sub(a.p, c); for (let k = 0; k < 3; k++) { const e = a.h[0] * abs(a.R[0][k]) + a.h[1] * abs(a.R[1][k]) + a.h[2] * abs(a.R[2][k]), over = h[k] + e - abs(d[k]); if (over <= 0) return; if (over < best) { best = over; n = [0, 0, 0]; n[k] = d[k] < 0 ? -1 : 1; } } for (const u of a.R) { const over = h[0] * abs(u[0]) + h[1] * abs(u[1]) + h[2] * abs(u[2]) + a.h[a.R.indexOf(u)] - abs(dot(d, u)); if (over <= 0) return; if (over < best - .004) { best = over; n = dot(d, u) < 0 ? mul(u, -1) : u; } }
  const pts = [], face = dot(c, n) + h[0] * abs(n[0]) + h[1] * abs(n[1]) + h[2] * abs(n[2]); for (const l of CORNERS(a)) { const p = add(a.p, a.out(l)); if (abs(p[0] - c[0]) < h[0] + .003 && abs(p[1] - c[1]) < h[1] + .003 && abs(p[2] - c[2]) < h[2] + .003) pts.push([p, min(face - dot(p, n), best + .02)]); }
  if (!pts.length) pts.push([add(c, d.map((x, k) => max(-h[k], min(h[k], x)))), best]); press(a, null, n, pts, g);
}
let FIELDS = [];
function sink(a) { // onto a table of heights
  for (const f of FIELDS) { if (a.r) { const h = f.at(a.p[0], a.p[2]); if (h === null) continue; const n = f.normal(a.p[0], a.p[2]), deep = a.r - (a.p[1] - h) * n[1]; if (deep > 0) contact(a, null, mad(a.p, n, -a.r), n, min(deep, .05), null, .8); continue; } const mid = f.at(a.p[0], a.p[2]); if (mid === null || a.p[1] - a.reach > mid + .3) continue; const pts = []; for (const l of CORNERS(a)) { const p = add(a.p, a.out(l)), h = f.at(p[0], p[2]); if (h !== null && p[1] < h) pts.push([p, min(.05, h - p[1])]); } if (pts.length) press(a, null, [0, 1, 0], pts, .9); }
}
function ground(a) { if (FIELDS.length) sink(a); if (a.r) { if (a.p[1] < a.r) contact(a, null, [a.p[0], a.p[1] - a.r, a.p[2]], [0, 1, 0], a.r - a.p[1], null, a.grip); return; } if (a.p[1] > a.reach) return; const pts = []; for (const l of CORNERS(a)) { const p = add(a.p, a.out(l)); if (p[1] < 0) pts.push([p, -p[1]]); } if (pts.length) press(a, null, [0, 1, 0], pts, a.grip); }
export function simulate(bodies, walls, dt, { gravity = 9.8, people = [], steps = 4, joints = [], fields = [] } = {}) { FIELDS = fields;
  if (!(dt > 0)) return; dt = min(dt, 1 / 20); for (const { a, b, speed } of joints) { if (speed) { a.quiet = 0; if (b) b.quiet = 0; } if (b && a.asleep !== b.asleep) { const q = a.asleep ? b : a; if (!q.frozen && len(q.v) + len(q.w) * q.reach > .12) (a.asleep ? a : b).wake(); } }
  for (const b of bodies) b.mates = null; for (const j of joints) if (j.b && j.type !== 'rope') { (j.a.mates ||= new Set()).add(j.b); (j.b.mates ||= new Set()).add(j.a); }
  const h = STEP = dt / steps, live = bodies.filter(b => !b.still), pairs = [], near = new Map(); if (!live.length && !people.length) return;
  const around = b => { const R = b.reach + len(b.v) * dt + .1; return walls.filter(s => s.hi[1] > .01 && b.p[0] > s.lo[0] - R && b.p[0] < s.hi[0] + R && b.p[1] > s.lo[1] - R && b.p[1] < s.hi[1] + R && b.p[2] > s.lo[2] - R && b.p[2] < s.hi[2] + R); }; for (const b of live) near.set(b, around(b));
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) { const a = bodies[i], b = bodies[j]; if (a.still && b.still || a.mates?.has(b)) continue; const R = a.reach + b.reach + .1 + (len(a.v) + len(b.v)) * dt; if (abs(a.p[0] - b.p[0]) < R && abs(a.p[1] - b.p[1]) < R && abs(a.p[2] - b.p[2]) < R) { pairs.push([a, b]); const go = o => len(o.v) + len(o.w) * o.reach; if (a.asleep && !a.frozen && !b.still && go(b) > .5) { a.wake(); live.push(a); near.set(a, around(a)); } else if (b.asleep && !b.frozen && !a.still && go(a) > .5) { b.wake(); live.push(b); near.set(b, around(b)); } } }
  pairs.sort((x, y) => min(x[0].p[1], x[1].p[1]) - min(y[0].p[1], y[1].p[1])); // from the bottom of a stack to its top
  for (let s = 0; s < steps; s++) { TOUCH = [];
    for (const b of bodies) { b.p0 = b.p; b.R0 = b.R; b.q0 = b.q; b.touch = 0; if (b.still) continue; if (!b.held) b.v = [b.v[0], b.v[1] - gravity * h, b.v[2]]; b.p = mad(b.p, b.v, h); const q = quat.mul([...mul(b.w, h), 0], b.q); b.q = quat.norm(b.q.map((x, i) => x + q[i] * .5)); b.R = quat.axes(b.q); }
    for (const [a, b] of pairs) meet(a, b); for (const b of live) { for (const w of near.get(b)) meetWall(b, w); ground(b); }
    for (const m of people) for (const b of bodies) { if (b.frozen) continue; const y = max(m.p[1] + m.r, min(m.p[1] + 1.7 - m.r, b.p[1])), d = sub(b.p, [m.p[0], y, m.p[2]]); if (len(d) > b.reach + m.r) continue; const l = b.into(sub([m.p[0], y, m.p[2]], b.p)), c = b.r ? null : ballBox(l, b.h, m.r), n = b.r ? mul(d, 1 / (len(d) || 1)) : c && mul(b.out(c.n), -1), deep = b.r ? b.r + m.r - len(d) : c?.deep; if (n && deep > 0) { b.wake(); contact(b, null, b.r ? mad(b.p, n, -b.r) : add(b.p, b.out(c.at)), [n[0], n[1] * .2, n[2]], min(deep, .05), null, .2); } }
    for (let i = 0; i < 6; i++) for (let k = 0; k < joints.length; k++) solve(joints[i % 2 ? joints.length - 1 - k : k], h); // back and forth, so a pull travels along a chain
    for (const b of live) { if (b.still) continue; const v0 = b.v; b.v = mul(sub(b.p, b.p0), 1 / h); let q = quat.mul(b.q, [-b.q0[0], -b.q0[1], -b.q0[2], b.q0[3]]); if (q[3] < 0) q = q.map(x => -x); b.w = mul(q.slice(0, 3), 2 / h); }
    for (const j of joints) drive(j, h);
    for (const t of TOUCH) { settle(t); const [a, b] = t; if (b && a.asleep !== b.asleep) { const q = a.asleep ? b : a, z = a.asleep ? a : b; if (!z.frozen && !q.frozen && len(q.v) + len(q.w) * .3 > .13) z.wake(); } }
  }
  for (const b of live) { const calm = b.touch > .3 && len(b.v) < .3 && len(b.w) < .5, k = b.touch > .3 ? calm ? 4 : b.r ? .5 : .3 : .05; b.v = mul(b.v, Math.exp(-dt * k)); b.w = mul(b.w, Math.exp(-dt * (b.r && !calm ? .6 : k))); const V = len(b.v); if (V > 40) b.v = mul(b.v, 40 / V); if (!b.held && b.touch > .3 && V < .16 && len(b.w) < .3) b.quiet += dt; else b.quiet = 0; if (b.asleep) { b.v = [0, 0, 0]; b.w = [0, 0, 0]; } if (b.p[1] < -5 || !b.p.every(Number.isFinite)) { b.p = [0, 3, 6]; b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.q = [0, 0, 0, 1]; b.R = quat.axes(b.q); } }
}
export function rayBody(b, o, d) { // nearest distance along a ray, or null
  const m = sub(o, b.p); if (b.r) { const B = dot(m, d), c = dot(m, m) - b.r * b.r, D = B * B - c; if (D < 0) return null; const t = -B - sqrt(D); return t > .02 ? { t, n: mul(sub(mad(o, d, t), b.p), 1 / b.r) } : null; }
  const l = b.into(m), e = b.into(d); let t0 = -1e9, t1 = 1e9, ax = 0; for (let k = 0; k < 3; k++) { const i = 1 / (abs(e[k]) < 1e-9 ? 1e-9 : e[k]), x = (-b.h[k] - l[k]) * i, y = (b.h[k] - l[k]) * i; if (min(x, y) > t0) { t0 = min(x, y); ax = k; } t1 = min(t1, max(x, y)); } if (t0 > t1 || t0 < .02) return null; const n = [0, 0, 0]; n[ax] = -Math.sign(e[ax]); return { t: t0, n: b.out(n) };
}
