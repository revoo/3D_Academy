// A small room that rays can bounce around in. Slow light uses it to follow light through time. The tiny AI learns from its noisy pictures.
// The room is 4 m wide, 2.6 m high and 4.5 m deep. The front is open, and light that leaves through it is gone.
import { LIB } from './bench.js';
import { v3 } from './math.js';
const { tan, PI } = Math;
export const ROOM = LIB + /* wgsl */`
// U[0] w h frame seed, U[1] eye + lens, U[2] forward + how many things, U[3] lamp + its radius, U[4] left wall + power, U[5] right wall + pattern, U[6..7] free, U[8..] things: middle + kind, size + turn, color + mirror
struct Hit { t: f32, n: vec3f, c: vec3f, m: f32, id: i32 };
var<private> seed: u32;
fn rnd() -> f32 { seed = seed * 747796405u + 2891336453u; let w = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u; return f32((w >> 22u) ^ w) / 4294967296.0; }
fn start(p: vec2u, k: u32) { seed = p.x * 1973u + p.y * 9277u + k * 26699u + 1u; _ = rnd(); _ = rnd(); }
fn camRay(uv: vec2f) -> vec3f { let f = U[2].xyz; let r = normalize(cross(f, vec3f(0, 1, 0))); let u = cross(r, f); let q = (uv * 2 - 1) * vec2f(U[0].x / U[0].y, -1) * U[1].w; return normalize(f + r * q.x + u * q.y); }
fn wall(h: ptr<function, Hit>, t: f32, p: vec3f, n: vec3f, c: vec3f) { if (t > 0.0005 && t < (*h).t && p.x > -2.001 && p.x < 2.001 && p.y > -0.001 && p.y < 2.601 && p.z > -2.501 && p.z < 2.001) { *h = Hit(t, n, c, 0, 100); } }
fn trace(o: vec3f, d: vec3f) -> Hit {
  var h = Hit(1e9, vec3f(0), vec3f(0), 0, -1); let W = vec3f(0.76, 0.75, 0.72); var t: f32; var p: vec3f;
  if (d.y < 0) { t = -o.y / d.y; p = o + d * t; var c = W; if (U[5].w > 0.5) { let k = (i32(floor(p.x * 2)) + i32(floor(p.z * 2 + 20))) & 1; c = select(vec3f(0.72, 0.68, 0.6), vec3f(0.26, 0.24, 0.24), k == 1); } wall(&h, t, p, vec3f(0, 1, 0), c); }
  if (d.y > 0) { t = (2.6 - o.y) / d.y; wall(&h, t, o + d * t, vec3f(0, -1, 0), W); }
  if (d.x < 0) { t = (-2 - o.x) / d.x; wall(&h, t, o + d * t, vec3f(1, 0, 0), U[4].rgb); }
  if (d.x > 0) { t = (2 - o.x) / d.x; wall(&h, t, o + d * t, vec3f(-1, 0, 0), U[5].rgb); }
  if (d.z < 0) { t = (-2.5 - o.z) / d.z; p = o + d * t; var c = W; if (U[5].w > 1.5 && abs(p.y - 1.45) < 0.55 && abs(p.x) < 1.1) { let s = i32(floor((p.x + 1.1) * 5)) + i32(floor((p.y - 0.9) * 5)); c = mix(vec3f(0.8, 0.7, 0.45), hue(rnd2(vec2f(f32(s), U[0].w + floor((p.y - 0.9) * 5)))) * 0.75, 0.85); } wall(&h, t, p, vec3f(0, 0, 1), c); }
  for (var i = 0; i < i32(U[2].w); i++) { let a = U[8 + i * 3]; let b = U[9 + i * 3]; let c = U[10 + i * 3];
    if (a.w < 0.5) { let q = o - a.xyz; let e = dot(q, d); let k = e * e - dot(q, q) + b.x * b.x; if (k > 0) { let s = sqrt(k); var x = -e - s; if (x < 0.0005) { x = -e + s; } if (x > 0.0005 && x < h.t) { h = Hit(x, normalize(q + d * x), c.rgb, c.w, i); } } }
    else { let s = sin(b.w); let k = cos(b.w); let q0 = o - a.xyz; let q = vec3f(q0.x * k - q0.z * s, q0.y, q0.x * s + q0.z * k); let e = vec3f(d.x * k - d.z * s, d.y, d.x * s + d.z * k); let inv = 1 / select(e, vec3f(1e-7), abs(e) < vec3f(1e-7)); let lo = (-b.xyz - q) * inv; let hi = (b.xyz - q) * inv; let n0 = min(lo, hi); let f0 = max(lo, hi); let tn = max(n0.x, max(n0.y, n0.z)); let tf = min(f0.x, min(f0.y, f0.z)); if (tn < tf && tn > 0.0005 && tn < h.t) { var n = -sign(e) * step(vec3f(tn), n0); n = normalize(n); h = Hit(tn, vec3f(n.x * k + n.z * s, n.y, -n.x * s + n.z * k), c.rgb, c.w, i); } } }
  let q = o - U[3].xyz; let e = dot(q, d); let k = e * e - dot(q, q) + U[3].w * U[3].w; if (k > 0) { let x = -e - sqrt(k); if (x > 0.0005 && x < h.t) { h = Hit(x, normalize(q + d * x), vec3f(0), 0, 200); } }
  return h; }
fn ball() -> vec3f { let z = rnd() * 2 - 1; let a = rnd() * 6.2831853; let r = sqrt(max(0, 1 - z * z)); return vec3f(cos(a) * r, z, sin(a) * r); }
fn lampGlow() -> f32 { return U[4].w / (12.566 * U[3].w * U[3].w); }
// light that comes straight from the lamp to a point: xyz unused for color, w = how far the light had to go
fn fromLamp(p: vec3f, n: vec3f) -> vec2f { let c = U[3].xyz + ball() * U[3].w * 0.98; let v = c - p; let l = length(v); let d = v / l; let k = dot(n, d); if (k <= 0) { return vec2f(0, l); } let h = trace(p + n * 0.002, d); if (h.id != 200 && h.t < l) { return vec2f(0, l); } return vec2f(U[4].w * k / (12.566 * l * l) , l); }
`;
// things: { ball: [x, y, z], r } or { box: [x, y, z], s: [half sizes], turn }, with c = color and m = 1 for a mirror
export function roomU(o) { // everything the shaders need to know about a room, as 128 numbers
  const u = new Float32Array(128), f = v3.norm(v3.sub(o.at || [0, 1.25, -.6], o.eye || [0, 1.35, 5.6])), T = o.things || THINGS; u.set([o.w, o.h, o.frame || 0, o.seed || 0, ...(o.eye || [0, 1.35, 5.6]), tan((o.fov || 40) * PI / 360), ...f, T.length, ...(o.lamp || [0, 2.2, -.5]), o.size ?? .16, ...(o.left || [.72, .12, .09]), o.power ?? 30, ...(o.right || [.12, .28, .72]), o.pattern || 0, ...(o.a || [0, 0, 0, 0]), ...(o.b || [0, 0, 0, 0])]);
  T.slice(0, 8).forEach((q, i) => u.set([...(q.ball || q.box), q.box ? 1 : 0, ...(q.box ? q.s : [q.r, 0, 0]), q.turn || 0, ...q.c, q.m || 0], 32 + i * 12)); return u;
}
export const THINGS = [{ box: [-.75, .75, -1.1], s: [.42, .75, .42], turn: .32, c: [.76, .75, .72] }, { ball: [.72, .5, -.35], r: .5, c: [.76, .75, .72] }, { ball: [1.35, .28, .75], r: .28, c: [.9, .92, .95], m: 1 }];
