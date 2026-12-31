// Drawing without triangles: one formula, "how far to the nearest surface?", is stepped along, combined, repeated and lit.
import { INK, LIB } from './bench.js';
import { BU } from './gpu.js';
const { sin, cos, max, min, hypot, abs, sqrt, round } = Math, clamp = (x, a = 0, b = 1) => min(b, max(a, x));
export const PRIMS = ['ball', 'box', 'ring', 'can'], OPS = { join: 'Join', cut: 'Cut away', both: 'Keep overlap', melt: 'Melt' };
const S = (t, p, s, h = .3) => ({ t, p, s, h });
export const START = () => ({ s: [S('ball', [-.55, 0, 0], .55), S('box', [.45, -.1, 0], .4, .4), S('ring', [.1, .75, 0], .34, .09)], op: ['melt', 'melt'], k: .25 });
export const TARGETS = { bead: { name: 'Bead', s: [S('box', [0, 0, 0], .62, .62), S('ball', [0, 0, 0], .82), S('can', [0, 0, 0], .3, 1.1)], op: ['both', 'cut'], k: .25 }, mug: { name: 'Mug', s: [S('can', [0, 0, 0], .62, .62), S('can', [0, .24, 0], .46, .62), S('ring', [.72, .02, 0], .34, .1)], op: ['cut', 'join'], k: .25 }, blob: { name: 'Snowman', s: [S('ball', [0, -.5, 0], .6), S('ball', [0, .32, 0], .42), S('ball', [0, .88, 0], .28)], op: ['melt', 'melt'], k: .22 } };
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const recipe = app => app.sdf ||= (() => { const q = app.ui?.store.get('gr.sdf', null); return q?.s?.length === 3 && q.op?.length === 2 ? q : START(); })();
export const keep = app => app.ui.store.set('gr.sdf', app.sdf);
// The learner's shape as one line of code, with their own numbers in it
const f2 = x => { const s = (+x).toFixed(2); return s === '-0.00' ? '0.00' : s; }, v3s = p => `vec3f(${p.map(f2).join(', ')})`;
export const primCode = (s, p = 'p') => `${s.t}(${s.p.every(x => abs(x) < .005) ? p : `${p} - ${v3s(s.p)}`}, ${s.t === 'ball' ? f2(s.s) : `${f2(s.s)}, ${f2(s.h)}`})`;
export const sdfLines = (r, X = {}) => [X.twist ? `p = twist(p, ${f2(X.twist)});` : null, X.gap ? `p = repeat(p, ${f2(X.gap)});` : null, `var d = ${primCode(r.s[0])};`, ...r.op.map((o, i) => `d = ${{ join: 'min', cut: 'max', both: 'max', melt: 'melt' }[o]}(d, ${o === 'cut' ? '-' : ''}${primCode(r.s[i + 1])}${o === 'melt' ? `, ${f2(r.k)}` : ''});`)].filter(Boolean);
export const PRIMLIB = /* wgsl */`fn ball(p: vec3f, r: f32) -> f32 { return length(p) - r; }
fn box(p: vec3f, r: f32, h: f32) -> f32 { let q = abs(p) - vec3f(r, h, r) + 0.03; return length(max(q, vec3f(0))) + min(max(q.x, max(q.y, q.z)), 0) - 0.03; }
fn ring(p: vec3f, r: f32, h: f32) -> f32 { return length(vec2f(length(p.xy) - r, p.z)) - h; }
fn can(p: vec3f, r: f32, h: f32) -> f32 { let d = vec2f(length(p.xz) - r, abs(p.y) - h); return min(max(d.x, d.y), 0) + length(max(d, vec2f(0))); }
fn melt(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0) / max(k, 1e-4); return min(a, b) - h * h * k * 0.25; }
`;
// U: 0 size, time, step limit | 1 yaw, pitch, distance, look | 2 gap, twist, melt, flags | 3 ops, base | 4-9 my shapes (position + kind, size) | 12-17 target shapes | 18 target ops, melt | 19 shadow softness, light angle
const MAP = PRIMLIB + /* wgsl */`fn prim(k: i32, p: vec3f, s: vec4f) -> f32 { switch (k) { case 0: { return ball(p, s.x); } case 1: { return box(p, s.x, s.y); } case 2: { return ring(p, s.x, s.y); } default: { return can(p, s.x, s.y); } } }
fn op(a: f32, b: f32, o: f32, k: f32) -> f32 { switch (i32(o)) { case 0: { return min(a, b); } case 1: { return max(a, -b); } case 2: { return max(a, b); } default: { return melt(a, b, k); } } }
struct M { d: f32, hue: f32 };
fn shapes(p: vec3f, at: i32, ops: vec2f, k: f32) -> M { var d = 0.0; var h = 0.0; for (var i = 0; i < 3; i++) { let a = U[at + i * 2]; let e = prim(i32(a.w), p - a.xyz, U[at + i * 2 + 1]); if (i == 0) { d = e; } else { let o = ops[i - 1]; let w = select(select(0.0, 1.0, e < d), clamp(0.5 + (d - e) / max(k, 0.01) * 0.5, 0, 1), o > 2.5); if (o != 2) { h = mix(h, f32(i), select(w, select(0.0, 1.0, -e > d), o == 1)); } d = op(d, e, o, k); } } return M(d, h); }
var<private> FLOOR: bool; var<private> TARGET: bool;
fn map(q: vec3f) -> M { if (TARGET) { return shapes(q, 12, U[18].xy, U[18].z); } var p = q; if (U[2].y != 0) { let a = p.y * U[2].y; p = vec3f(p.x * cos(a) - p.z * sin(a), p.y, p.x * sin(a) + p.z * cos(a)); } if (U[2].x > 0) { p = vec3f(p.x - U[2].x * round(p.x / U[2].x), p.y, p.z - U[2].x * round(p.z / U[2].x)); }
  var m = shapes(p, 4, U[3].xy, U[2].z); m.d *= 1 - min(abs(U[2].y) * 0.35, 0.6); if (FLOOR && q.y + 1.25 < m.d) { m = M(q.y + 1.25, 9); } return m; }
`;
const DRAW = MAP + /* wgsl */`fn normalAt(p: vec3f) -> vec3f { let e = vec2f(1, -1) * 0.0008; return normalize(e.xyy * map(p + e.xyy).d + e.yyx * map(p + e.yyx).d + e.yxy * map(p + e.yxy).d + e.xxx * map(p + e.xxx).d); }
fn shadow(p: vec3f, l: vec3f, k: f32) -> f32 { var r = 1.0; var t = 0.02; for (var i = 0; i < 48; i++) { let d = map(p + l * t).d; if (d < 0.0008) { return 0; } r = min(r, k * d / t); t += clamp(d, 0.012, 0.3); if (t > 8) { break; } } return r; }
fn creases(p: vec3f, n: vec3f) -> f32 { var o = 0.0; for (var i = 1; i < 6; i++) { let h = f32(i) * 0.06; o += (h - map(p + n * h).d) / exp2(f32(i)); } return clamp(1 - 2.6 * o, 0, 1); }
fn scene(uv: vec2f, asp: f32, tgt: bool) -> vec4f { TARGET = tgt; let fl = i32(U[2].w); let lit = tgt || (fl & 1) != 0; FLOOR = !tgt && (fl & 8) != 0; let c = cos(U[1].xy); let s = sin(U[1].xy); let f = -vec3f(s.x * c.y, s.y, c.x * c.y); let r = vec3f(c.x, 0, -s.x); let u = cross(r, f); let o = -f * U[1].z; let q = (uv * 2 - 1) * vec2f(asp, -1); let d = normalize(f * 1.8 + r * q.x + u * q.y);
  var t = 0.0; var n = 0.0; var hit = false; let lim = U[0].w; for (var i = 0.0; i < lim; i += 1) { n += 1; let m = map(o + d * t).d; if (m < 0.0012 * max(t, 1) * 0.6) { hit = true; break; } t += m; if (t > 30) { break; } }
  let bg = mix(vec3f(0.018, 0.04, 0.085), vec3f(0.06, 0.13, 0.24), clamp(0.5 - q.y * 0.5, 0, 1)); if (!tgt && U[1].w > 0.5) { return vec4f(heat(n / 80), n / 255); } if (!hit) { return vec4f(bg, n / 255); }
  let p = o + d * t; let m = map(p); var col = mix(mix(vec3f(0.18, 0.5, 1), vec3f(0.2, 0.9, 0.82), clamp(m.hue, 0, 1)), vec3f(1, 0.72, 0.28), clamp(m.hue - 1, 0, 1)); if (m.hue > 5) { let g = fract(p.xz) - 0.5; col = vec3f(0.16, 0.22, 0.3) * select(1.0, 0.72, min(abs(g.x), abs(g.y)) < 0.012); }
  if (lit) { let nn = normalAt(p); let L = normalize(vec3f(cos(U[19].y) * 0.8, 0.85, sin(U[19].y) * 0.8)); var sun = max(dot(nn, L), 0); if ((fl & 2) != 0 && !tgt) { sun *= shadow(p + nn * 0.004, L, U[19].x); } var sky = 0.22 + 0.18 * nn.y; if ((fl & 4) != 0 && !tgt) { sky *= creases(p, nn); } let h = normalize(L - d); col = col * (sky + sun * 1.05) + pow(max(dot(nn, h), 0), 50) * 0.35 * sun; if ((fl & 16) != 0) { col = nn * 0.5 + 0.5; } } else { col *= 0.62; }
  col = mix(bg, col, exp(-max(t - 5, 0) * 0.07)); return vec4f(enc(col), n / 255); }
@fragment fn fs(i: FS) -> @location(0) vec4f { let asp = U[0].x / U[0].y; if (U[18].w > 0.5) { let w = 0.34; let q = vec2f((i.uv.x - 1) * asp / w + 1 - 0.05, i.uv.y / w - 0.05); if (all(q > vec2f(0)) && all(q < vec2f(1))) { let e = min(min(q.x, 1 - q.x), min(q.y, 1 - q.y)); if (e < 0.006) { return vec4f(0.45, 0.69, 1, 0); } return vec4f(scene(q, 1, true).rgb, 0); } }
  var c = scene(i.uv, asp, false); if (U[3].z > 0.5) { let g = scene(i.uv, asp, true).rgb; c = vec4f(mix(c.rgb, g.bgr, 0.4), c.a); } return c; }`;
const SCORE = MAP + /* wgsl */`@group(0) @binding(1) var<storage, read_write> sum: array<atomic<u32>, 4>;
@compute @workgroup_size(4, 4, 4) fn main(@builtin(global_invocation_id) g: vec3u) { let p = (vec3f(g) + 0.5) / 48 * 3.2 - 1.6; TARGET = false; FLOOR = false; let a = map(p).d < 0; TARGET = true; let b = map(p).d < 0; if (a && b) { atomicAdd(&sum[0], 1u); } if (a || b) { atomicAdd(&sum[1], 1u); } }`;
const AVG = /* wgsl */`@group(0) @binding(0) var t: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> sum: array<atomic<u32>, 4>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) g: vec3u) { let p = g.xy * 2; if (any(p >= textureDimensions(t))) { return; } atomicAdd(&sum[0], u32(textureLoad(t, p, 0).a * 255 + 0.5)); atomicAdd(&sum[1], 1u); }`;
export function sculptBench(b) {
  const A = b.app, R = recipe(A), info = {}, sum = b.g.buf(16, BU.STORAGE | BU.COPY_SRC); let yaw = .55, pitch = .32, dist = 4.6, sel = 0;
  const pack = r => r.s.flatMap(s => [...s.p, PRIMS.indexOf(s.t), s.s, s.h, 0, 0]), ops = r => r.op.map(o => Object.keys(OPS).indexOf(o));
  const uni = o => { const T = TARGETS[o.target], fl = (o.lit ? 1 : 0) | (o.shadow ? 2 : 0) | (o.ao ? 4 : 0) | (o.floor ? 8 : 0) | (o.look === 'normal' ? 17 : 0), u = new Float32Array(128); u.set([b.w, b.h, b.t, o.max || 90, yaw, pitch, dist * (o.gap ? 1.5 : 1), o.look === 'steps' ? 1 : 0, o.gap || 0, o.twist || 0, R.k, fl, ...ops(R), o.ghost ? 1 : 0, 0]); u.set(pack(R), 16); if (T) { u.set(pack(T), 48); u.set([...ops(T), T.k, 1], 72); } u.set([o.soft || 12, (o.sun ?? 40) * Math.PI / 180], 76); return u; };
  const cam = () => { const o = A.X, cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch), f = [-sy * cp, -sp, -cy * cp], r = [cy, 0, -sy], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]], D = dist * (o.gap ? 1.5 : 1); return { f, r, u, D }; };
  const dot = (a, c) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
  return { R, info, get sel() { return sel; }, set sel(i) { sel = i; }, cursor: 'move', drag(p) { yaw -= p.dx * .008; pitch = clamp(pitch + p.dy * .006, -1.3, 1.45); }, wheel(d) { dist = clamp(dist * (1 + d * .001), 2.4, 10); }, view(y, p) { yaw = y; pitch = p; },
    handles(w, h) { if (!A.X.handles) return []; const c = cam(); return R.s.map((s, i) => { const z = dot(s.p, c.f) + c.D, k = 1.8 / z * h / 2; return { id: 's' + i, x: w / 2 + dot(s.p, c.r) * k, y: h / 2 - dot(s.p, c.u) * k, r: sel === i ? 12 : 9, ink: [INK.blue, INK.aqua, INK.gold][i], label: sel === i ? `${i + 1}: ${s.t}` : '', drag: m => { if (sel !== i) { sel = i; A.emit('sdf'); } const e = [m.dx / k, -m.dy / k]; s.p = s.p.map((v, j) => clamp(+(v + c.r[j] * e[0] + c.u[j] * e[1]).toFixed(3), -1.5, 1.5)); if (A.X.snap) for (let j = 0; j < 3; j++) if (abs(s.p[j]) < .05) s.p[j] = 0; keep(A); A.emit('sdf'); } }; }); },
    down() { return true; },
    draw(enc, side, o, out) { b.fx(enc, side, 'Walk every ray', out, DRAW, uni(o)); if (!b.pend['av' + side] && b.n % 5 === 0) { enc.clearBuffer(sum); b.cs(enc, side, null, AVG, 'tex rw', [out.view, sum], [Math.ceil(b.w / 16), Math.ceil(b.h / 16)]); b.read(enc, 'av' + side, sum, 16, x => { const u = new Uint32Array(x); info[side] = u[0] / max(1, u[1]); }); }
      if (TARGETS[o.target] && side === 'B' && !b.pend.iou && b.n % 5 === 2) { enc.clearBuffer(sum); b.cs(enc, side, null, LIB + SCORE, 'u rw', [b.u(uni(o)), sum], [12, 12, 12]); b.read(enc, 'iou', sum, 16, x => { const u = new Uint32Array(x); A.shapeMatch = u[0] / max(1, u[1]); }); } },
    ink(x, w, h) { const o = A.X; if (TARGETS[o.target]) b.tag('Target: ' + TARGETS[o.target].name, w - 24, h * .37 + 20, { right: 1 }); if (o.look === 'steps') { b.tag('Few steps', 16, h - 26, { ink: '#66100a' }); b.tag('40', 104, h - 26, { ink: '#ff8010' }); b.tag('80 or more', 146, h - 26, { ink: '#fff' }); } if (o.handles && !b.mouse) b.tag('Drag the dots to move shapes, drag anywhere else to turn, scroll to zoom', w / 2, h - 26, { center: 1 }); },
    stats: s => [['Triangles', '0'], ['Steps per pixel', info[s] ? info[s].toFixed(1) : '–'], ['Drawing at', `${b.w} × ${b.h}`]] };
}

// ---------- one ray in a flat slice ----------
const FIELD2 = /* wgsl */`fn sd(p: vec2f) -> f32 { let a = length(p - U[1].xy) - U[1].z; let q = abs(p - U[2].xy) - U[2].zw; let b = length(max(q, vec2f(0))) + min(max(q.x, q.y), 0); let c = length(p - U[3].xy) - U[3].z; return min(min(a, b), c); }
@fragment fn fs(i: FS) -> @location(0) vec4f { let p = i.uv * vec2f(U[0].x / U[0].y, 1); let d = sd(p); if (d < 0) { return vec4f(mix(vec3f(0.12, 0.4, 0.78), vec3f(0.08, 0.27, 0.55), clamp(-d * 9, 0, 1)), 1); } let k = abs(fract(d / 0.05) - 0.5) * 2; var c = vec3f(0.035, 0.065, 0.11) + vec3f(0.03, 0.07, 0.13) * exp(-d * 6); c += vec3f(0.10, 0.17, 0.25) * smoothstep(0.9, 1, k) * exp(-d * 2.5); return vec4f(c, 1); }`;
export function rayBench(b) {
  const P = { eye: [.14, .56], aim: [.62, .47], ball: [.98, .30, .16], box: [.72, .82, .17, .07], dot: [1.34, .62, .11] }, info = {}; let asp = 1.7, auto = 0;
  const sd = p => { const q = [abs(p[0] - P.box[0]) - P.box[2], abs(p[1] - P.box[1]) - P.box[3]]; return min(hypot(p[0] - P.ball[0], p[1] - P.ball[1]) - P.ball[2], hypot(max(q[0], 0), max(q[1], 0)) + min(max(q[0], q[1]), 0), hypot(p[0] - P.dot[0], p[1] - P.dot[1]) - P.dot[2]); };
  const walk = (fixed) => { const l = hypot(P.aim[0] - P.eye[0], P.aim[1] - P.eye[1]) || 1, d = [(P.aim[0] - P.eye[0]) / l, (P.aim[1] - P.eye[1]) / l], out = []; let t = 0; for (let i = 0; i < 400; i++) { const p = [P.eye[0] + d[0] * t, P.eye[1] + d[1] * t], r = sd(p); out.push({ p, r, t }); if (r < .0025 || p[0] < -.1 || p[0] > asp + .1 || p[1] < -.1 || p[1] > 1.1) { out.hit = r < .0025 || (fixed && r < .004); break; } t += fixed ? .012 : r; } out.d = d; return out; };
  const hnd = (w, h, id, q, ink, label) => ({ id, x: q[0] * h, y: q[1] * h, ink, label, r: 10, drag: m => { q[0] = clamp(m.x / h, .02, w / h - .02); q[1] = clamp(m.y / h, .02, .98); } });
  return { info, P, walk, draw(enc, s, o, out) { b.fx(enc, s, 'Distance field', out, FIELD2, [b.w, b.h, 0, 0, ...P.ball, 0, ...P.box, ...P.dot, 0]); },
    handles(w, h) { asp = w / h; return [hnd(w, h, 'eye', P.eye, INK.white, 'eye'), hnd(w, h, 'aim', P.aim, INK.gold, 'aim'), hnd(w, h, 'ball', P.ball, INK.blue), hnd(w, h, 'box', P.box, INK.blue), hnd(w, h, 'dot', P.dot, INK.blue)]; },
    ink(x, w, h) { const o = b.app.X, show = b.app.show, safe = walk(0), slow = walk(1), n = clamp(o.step, 1, safe.length), at = p => [p[0] * h, p[1] * h]; info.safe = safe.length; info.slow = slow.length; info.hit = safe.hit; info.at = safe[n - 1]; info.n = n; const end = show === 'off' ? slow.at(-1) : safe[n - 1]; b.line(at(P.eye), at(end.p), INK.white, 2, .9);
      if (show !== 'on') { slow.forEach(s => b.ring(...at(s.p), 2.2, INK.gold, 1, .9, INK.gold)); } if (show !== 'off') for (let i = 0; i < n; i++) { const s = safe[i], now = i === n - 1; b.ring(...at(s.p), s.r * h, now ? INK.white : INK.aqua, now ? 2.5 : 1.3, now ? 1 : .55, now ? 'rgba(111,233,220,.14)' : 'rgba(111,176,255,.05)'); b.ring(...at(s.p), 3, INK.white, 1, 1, '#fff'); }
      const s = info.at; if (show !== 'off') b.tag(s.r < .0025 ? `Step ${n}: close enough. Hit.` : `Step ${n}: nothing within ${s.r.toFixed(2)}, so jump ${s.r.toFixed(2)}`, ...[at(s.p)[0] + 16, at(s.p)[1] + 26]); if (show === 'split') b.tag('Gold: small equal steps. Circles: safe distance.', w / 2, h - 28, { center: 1 }); },
    stats: s => [['Steps taken', String(s === 'A' ? info.slow || 0 : info.safe || 0)], ['Small equal steps', String(info.slow || 0)], ['Safe-distance steps', String(info.safe || 0)]] };
}
