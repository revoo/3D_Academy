// Free play: ropes, springs, glue, hinges, and motors. Each joint is one sentence that has to stay true, such as "these two points are never
// further apart than two meters". In every small step, both things are moved just enough to make the sentence true again.
import { v3 } from '../math.js';
import { quat } from './body.js';
const { add, sub, mul, mad, dot, cross, len, norm } = v3, { min, max } = Math, NO = [0, 0, 0];
const at = (b, l) => b ? add(b.p, b.out(l)) : l, arm = (b, l) => b ? b.out(l) : NO, weight = (b, r, n) => b ? b.heavy(r, n) : 0;
// pull the two points together along n until the gap is closed. `soft` makes it give way like a spring
function pull(j, n, gap, soft = 0) { const { a, b } = j, ra = arm(a, j.la), rb = arm(b, j.lb), W = weight(a, ra, n) + weight(b, rb, n) + soft; if (W < 1e-9) return 0; const k = gap / W, d = mul(n, k); a.push(ra, d); b?.push(rb, d, -1); return k; }
const stiff = (b, n) => !b || b.still || b.held && b.pinned ? 0 : dot(n, b.spin(n));
function turn(b, t) { if (b.still) return; const q = quat.mul([...t, 0], b.q); b.q = quat.norm(b.q.map((x, i) => x + q[i] * .5)); b.R = quat.axes(b.q); }
function align(j, t) { const L = len(t); if (L < 1e-6) return; const n = mul(t, 1 / L), wa = stiff(j.a, n), wb = stiff(j.b, n), W = wa + wb; if (W < 1e-9) return; turn(j.a, mul(t, wa / W)); if (j.b) turn(j.b, mul(t, -wb / W)); }
export function solve(j, h) {
  const { a, b } = j, d = sub(at(b, j.lb), at(a, j.la)), L = len(d), n = L > 1e-7 ? mul(d, 1 / L) : [0, 1, 0];
  if (j.type === 'rope') { j.tight = L > j.len; if (j.tight) pull(j, n, L - j.len); return; }
  if (j.type === 'spring') { pull(j, n, L - j.len, 1 / (j.k * h * h)); return; }
  if (j.type === 'glue') { const want = b ? quat.mul(b.q, j.rel) : j.rel; let q = quat.mul(want, [-a.q[0], -a.q[1], -a.q[2], a.q[3]]); if (q[3] < 0) q = q.map(x => -x); align(j, mul(q.slice(0, 3), 2)); }
  else align(j, cross(a.out(j.ua), b ? b.out(j.ub) : j.ub)); // a hinge: both axes must point the same way
  const e = sub(at(b, j.lb), at(a, j.la)), E = len(e); if (E > 1e-6) pull(j, mul(e, 1 / E), E);
}
// a motor changes only the speed of turning around its axis, and it has a limited strength
export function drive(j, h) {
  if (j.type !== 'motor' || !j.speed && !j.brake) return; const n = j.a.out(j.ua), wa = stiff(j.a, n), wb = stiff(j.b, n), W = wa + wb; if (W < 1e-9) return; const now = dot(j.a.w, n) - (j.b ? dot(j.b.w, n) : 0), most = j.force * h, k = max(-most, min(most, (j.speed - now) / W)); if (!j.a.still) j.a.w = add(j.a.w, j.a.spin(mul(n, k))); if (j.b && !j.b.still) j.b.w = sub(j.b.w, j.b.spin(mul(n, k)));
}
export const LINKS = {
  rope: { name: 'Rope', say: 'The two points cannot get further apart. They can come closer.' },
  spring: { name: 'Spring', say: 'It pulls and pushes until it has its own length again.' },
  glue: { name: 'Glue', say: 'Both things move as if they were one.' },
  hinge: { name: 'Hinge', say: 'The first thing can only turn around one axis. Think of a door.' },
  motor: { name: 'Motor', say: 'A hinge that turns by itself. Put it on wheels.' },
};
// make a joint between a point on body a and a point on body b (or a fixed point, if there is no b). axis: the direction a hinge turns around
export function join(type, a, pa, b, pb, axis, o = {}) {
  const j = { type, a, b: b || null, la: a.into(sub(pa, a.p)), lb: b ? b.into(sub(pb, b.p)) : [...pb] }; if (type === 'rope' || type === 'spring') { j.len = o.len ?? v3.dist(pa, pb); if (type === 'spring') j.k = o.k ?? 60; }
  if (type === 'glue') j.rel = quat.norm(quat.mul(b ? [-b.q[0], -b.q[1], -b.q[2], b.q[3]] : [0, 0, 0, 1], a.q)); if (type === 'hinge' || type === 'motor') { const n = norm(axis); j.ua = a.into(n); j.ub = b ? b.into(n) : n; } if (type === 'motor') { j.speed = o.speed ?? 6; j.force = o.force ?? 12; j.brake = true; } return j;
}
