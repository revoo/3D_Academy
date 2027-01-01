// WGSL source, split into small modules. The in-game shader editor edits these strings live.
export const SRC = {};

SRC.common = /* wgsl */`// Data every shader can see. One Frame per rendered view.
struct Frame {
  viewProj: mat4x4f, view: mat4x4f, proj: mat4x4f, invViewProj: mat4x4f,
  prevViewProj: mat4x4f, cleanViewProj: mat4x4f,          // without sub-pixel jitter
  gunViewProj: mat4x4f, gunClean: mat4x4f, gunPrev: mat4x4f,
  cascade: array<mat4x4f, 4>, splits: vec4f,
  camPos: vec4f,      // w = time in seconds
  cullPos: vec4f,     // the player's camera, which can differ from the one you look through
  cullFwd: vec4f,
  sunDir: vec4f,      // points toward the sun, w = strength
  sunColor: vec4f,    // w = ambient strength
  screen: vec4f,      // render width, height, 1/width, 1/height
  outSize: vec4f,
  z: vec4f,           // near, far, depth value of "nothing here", 1 if reversed
  flashPos: vec4f,    // w = 1 when the flashlight is on
  flashDir: vec4f,
  terms: vec4f,       // ambient, diffuse, specular multipliers, exposure
  shadow: vec4f,      // bias, normal bias, map size, filter radius
  misc: vec4f,        // light count, textures on, wetness, normal strength
  jitter: vec4f,      // this frame's sub-pixel offset in uv, w = frame number
  over: vec4f,        // roughness and metalness overrides (-1 = off), mip bias, small normals
  fun: vec4f,         // playground: warp kind, amount, time, previous time
  spot: array<mat4x4f, 7>, // flashlight, then the six sides of the lamp
  lamp: vec4f, lampColor: vec4f,   // lamp position (w = on), color (w = radius)
  tubeA: vec4f, tubeB: vec4f,      // area light: two ends, w = thickness and brightness
  gi: vec4f,          // light passing through materials, probe box correction, sun size in radians, flashlight shadows on
  fog: vec4f,         // density, steps, forward scattering, slice depth (-1 = all)
  probe: vec4f,       // where the reflection probe was captured
  tw: array<vec4f, 16>, // numbers you can drag while "the hood" is open
  knob: array<vec4f, 14>, // free play: four knobs for every hook
  air: array<vec4f, 10>,  // free play: step spacing, height falloff, wisps, wisp size / clouds, wind, lamps in the air / one ball (x, y, z, radius) per cloud
  shot: array<vec4f, 8>,  // free play: four knobs for every cartridge of the shader gun
};
struct Instance { model: mat4x4f, prev: mat4x4f, tint: vec4f, info: vec4u }; // info: material, flags, bones, previous bones
struct Light { pos: vec4f, color: vec4f };   // pos.w = radius
struct Material { a: vec4f, b: vec4f };      // a: texture layer, uv scale, roughness, metalness   b: normal strength, glow
struct Pass { vp: mat4x4f, a: vec4f, b: vec4f, c: mat4x4f };
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<storage, read> instances: array<Instance>;
@group(0) @binding(2) var<storage, read> drawIds: array<u32>;
@group(0) @binding(3) var<storage, read> bones: array<mat4x4f>;
@group(0) @binding(4) var<storage, read> lights: array<Light>;
@group(0) @binding(5) var<storage, read> clusters: array<u32>;
@group(0) @binding(6) var<uniform> materials: array<Material, 64>;
@group(1) @binding(0) var<uniform> P: Pass;

const PI = 3.14159265;
fn viewDepth(d: f32) -> f32 { return F.proj[3][2] / (d + F.proj[2][2]); }  // depth buffer value -> meters
fn worldAt(uv: vec2f, d: f32) -> vec3f { let h = F.invViewProj * vec4f(uv.x * 2 - 1, 1 - uv.y * 2, d, 1); return h.xyz / h.w; }
fn octEncode(n: vec3f) -> vec2f { let p = n.xy / (abs(n.x) + abs(n.y) + abs(n.z)); return select(p, (1 - abs(p.yx)) * select(vec2f(-1), vec2f(1), p >= vec2f(0)), n.z < 0); }
fn octDecode(e: vec2f) -> vec3f { var n = vec3f(e, 1 - abs(e.x) - abs(e.y)); if (n.z < 0) { n = vec3f((1 - abs(n.yx)) * select(vec2f(-1), vec2f(1), n.xy >= vec2f(0)), n.z); } return normalize(n); }
fn packNormal(n: vec3f, rough: f32, metal: f32) -> vec4f { let e = octEncode(n); if (F.over.w > 0.5) { return vec4f(e * 0.5 + 0.5, rough, metal); } return vec4f(e, rough, metal); }
fn readNormal(v: vec4f) -> vec3f { if (F.over.w > 0.5) { return octDecode(v.xy * 2 - 1); } return octDecode(v.xy); }   // over.w: normals squeezed into 10 bits per axis
fn hash(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn hashColor(i: u32) -> vec3f { let h = f32((i * 2654435761u) >> 8u) / 16777216.0; return 0.25 + 0.75 * clamp(abs(fract(h + vec3f(0, 0.667, 0.333)) * 6 - 3) - 1, vec3f(0), vec3f(1)); }
fn heat(t: f32) -> vec3f { let x = clamp(t, 0, 1); return clamp(vec3f(x * 2.6, x * 2.6 - 1.0, x * 3.2 - 2.2), vec3f(0), vec3f(1)); } // black, red, yellow, white
`;

SRC.sky = /* wgsl */`// A cheap analytic sky. "rough" blurs it, so it doubles as the reflection environment.
fn sky(d: vec3f, rough: f32) -> vec3f {
  let up = clamp(d.y, -1, 1);
  let top = vec3f(0.16, 0.30, 0.58); let horizon = vec3f(0.72, 0.76, 0.80); let ground = vec3f(0.20, 0.19, 0.18);
  let soft = 0.03 + rough * 0.6;
  var c = mix(horizon, top, pow(clamp(up, 0, 1), 0.55));
  c = mix(ground, c, smoothstep(-soft, soft, up));
  let s = max(dot(d, F.sunDir.xyz), 0);
  let gloss = mix(900.0, 3.0, sqrt(rough));
  c += F.sunColor.rgb * F.sunDir.w * pow(s, gloss) * mix(6.0, 0.12, sqrt(rough));
  return c * F.sunColor.w;
}
`;

SRC.warp = /* wgsl */`// Playground: bend the whole world by moving its vertices. The GPU does this for free, more or less.
override WARP: bool = false;
fn spin(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
fn warp(p: vec3f, t: f32) -> vec3f {
  if (!WARP) { return p; } let k = F.fun.y; let d = p - F.cullPos.xyz; let far = length(d.xz);
  switch (u32(F.fun.x)) {
    case 1u: { return p + vec3f(sin(p.y * 2 + t * 2), 0, cos(p.y * 2.3 + t * 1.7)) * 0.25 * k * clamp(p.y, 0, 2); }        // jelly
    case 2u: { let q = spin(d.xz, p.y * 0.25 * k * sin(t * 0.6)); return vec3f(q.x + F.cullPos.x, p.y, q.y + F.cullPos.z); } // twist
    case 3u: { return vec3f(p.x, p.y - far * far * 0.012 * k, p.z); }                                                        // tiny planet
    case 4u: { return vec3f(p.x, p.y + sin(far * 0.7 - t * 3) * 0.35 * k * smoothstep(1.0, 6.0, far), p.z); }               // ripple
    case 5u: { let g = 0.05 + 0.3 * k; return mix(p, round(p / g) * g, smoothstep(1.5, 3.0, far)); }                        // snap to a grid
    default: { return p; }
  }
}
`;

SRC.vertex = /* wgsl */`// Moves each vertex: bind pose -> skinned -> world -> clip space.
struct VIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) tan: vec4f, @location(4) col: vec4f, @location(5) joints: vec4u, @location(6) weights: vec4f, @builtin(instance_index) ii: u32 };
struct VOut {
  @builtin(position) @invariant clip: vec4f, @location(0) world: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) tan: vec4f, @location(4) col: vec4f,
  @location(5) @interpolate(flat) id: u32, @location(6) now: vec3f, @location(7) before: vec3f, @location(8) bary: vec3f, @location(9) @interpolate(flat) tri: u32,
};
fn skin(p: vec4f, j: vec4u, w: vec4f, base: u32) -> vec4f { // blend two bones
  return (bones[base + j.x] * w.x + bones[base + j.y] * w.y) * p;
}
fn transform(v: VIn) -> VOut { return transformId(v, drawIds[v.ii]); }
fn transformId(v: VIn, id: u32) -> VOut {
  var o: VOut; let I = instances[id];
  var p = vec4f(v.pos, 1); var q = p; var n = v.nrm; var t = v.tan.xyz;
  if ((I.info.y & 2u) != 0u) {
    p = skin(p, v.joints, v.weights, I.info.z); q = skin(q, v.joints, v.weights, I.info.w);
    n = skin(vec4f(n, 0), v.joints, v.weights, I.info.z).xyz; t = skin(vec4f(t, 0), v.joints, v.weights, I.info.z).xyz;
  }
  let world = vec4f(warp((I.model * p).xyz, F.fun.z), 1);
  // normals need the inverse scale, or squashed objects would be lit wrongly
  let s2 = vec3f(dot(I.model[0].xyz, I.model[0].xyz), dot(I.model[1].xyz, I.model[1].xyz), dot(I.model[2].xyz, I.model[2].xyz));
  o.nrm = normalize((I.model * vec4f(n / s2, 0)).xyz); o.tan = vec4f(normalize((I.model * vec4f(t, 0)).xyz), v.tan.w);
  o.world = world.xyz; o.uv = v.uv; o.col = v.col; o.id = id;
  let was = vec4f(warp((I.prev * q).xyz, F.fun.w), 1);
  if ((I.info.y & 1u) != 0u) { o.clip = F.gunViewProj * world; o.now = (F.gunClean * world).xyw; o.before = (F.gunPrev * was).xyw; }
  else { o.clip = F.viewProj * world; o.now = (F.cleanViewProj * world).xyw; o.before = (F.prevViewProj * was).xyw; }
  return o;
}
@vertex fn vs(v: VIn) -> VOut { return transform(v); }
struct VSmall { @location(0) pos: vec4f, @location(1) nrm: vec2f, @location(2) uv: vec2f, @location(3) tan: vec4f, @location(4) col: vec4f, @location(5) jw: vec4u, @builtin(instance_index) ii: u32 };
fn grow(s: VSmall) -> VIn { // 28 bytes back into the full 60-byte layout
  return VIn(s.pos.xyz, octDecode(s.nrm), s.uv, vec4f(octDecode(s.tan.xy), sign(s.tan.z)), s.col, vec4u(s.jw.xy, 0u, 0u), vec4f(vec2f(s.jw.zw) / 255, 0, 0), s.ii);
}
@vertex fn vsSmall(s: VSmall) -> VOut { return transform(grow(s)); }
@vertex fn vsShadowSmall(s: VSmall) -> @builtin(position) vec4f { return shadowClip(grow(s)); }
@vertex fn vsShadow(v: VIn) -> @builtin(position) vec4f { return shadowClip(v); }
fn shadowClip(v: VIn) -> vec4f {   // the same world position, seen from the light
  let I = instances[drawIds[v.ii]]; var p = vec4f(v.pos, 1);
  if ((I.info.y & 2u) != 0u) { p = skin(p, v.joints, v.weights, I.info.z); }
  return P.vp * vec4f(warp((I.model * p).xyz, F.fun.z), 1);
}
`;

SRC.pull = /* wgsl */`// Reads vertices by hand so each triangle knows its own corners (for wireframes and triangle IDs).
@group(3) @binding(0) var<storage, read> rawVerts: array<u32>;
@group(3) @binding(1) var<storage, read> rawIndex: array<u32>;
fn rf(o: u32) -> f32 { return bitcast<f32>(rawVerts[o]); }
@vertex fn vsPull(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let o = rawIndex[vi] * 15u; var v: VIn; v.ii = ii;
  v.pos = vec3f(rf(o), rf(o + 1u), rf(o + 2u)); v.nrm = vec3f(rf(o + 3u), rf(o + 4u), rf(o + 5u)); v.uv = vec2f(rf(o + 6u), rf(o + 7u));
  v.tan = vec4f(rf(o + 8u), rf(o + 9u), rf(o + 10u), rf(o + 11u)); v.col = unpack4x8unorm(rawVerts[o + 12u]);
  let j = rawVerts[o + 13u]; v.joints = vec4u(j & 255u, (j >> 8u) & 255u, 0u, 0u); v.weights = unpack4x8unorm(rawVerts[o + 14u]);
  var r = transform(v); let c = vi % 3u; r.bary = vec3f(f32(c == 0u), f32(c == 1u), f32(c == 2u)); r.tri = vi / 3u; return r;
}
@fragment fn fsWire(i: VOut) -> @location(0) vec4f {
  let w = fwidth(i.bary); let e = smoothstep(vec3f(0), w * 1.3, i.bary); let line = 1 - min(e.x, min(e.y, e.z));
  if (P.a.x > 0.5) { return vec4f(hashColor(i.tri + i.id * 977u), 1); }        // solid color per triangle
  if (line < 0.15) { discard; }
  return vec4f(mix(vec3f(0.95, 0.12, 0.08), vec3f(1), P.a.y), line);
}
`;

SRC.clusterdraw = /* wgsl */`// Draws whatever the culling shader kept. One indirect draw covers the whole level.
@group(3) @binding(0) var<storage, read> rawVerts: array<u32>;
@group(3) @binding(1) var<storage, read> rawIndex: array<u32>;
@group(3) @binding(2) var<storage, read> kept: array<vec4u>;        // object, first index, triangle count, cluster id
fn cf(o: u32) -> f32 { return bitcast<f32>(rawVerts[o]); }
@vertex fn vsCluster(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let k = kept[ii]; let t = vi / 3u; let o = rawIndex[k.y + min(vi, k.z * 3u - 1u)] * 15u; var v: VIn;    // spare triangles collapse to a point
  v.pos = vec3f(cf(o), cf(o + 1u), cf(o + 2u)); v.nrm = vec3f(cf(o + 3u), cf(o + 4u), cf(o + 5u)); v.uv = vec2f(cf(o + 6u), cf(o + 7u));
  v.tan = vec4f(cf(o + 8u), cf(o + 9u), cf(o + 10u), cf(o + 11u)); v.col = unpack4x8unorm(rawVerts[o + 12u]);
  let j = rawVerts[o + 13u]; v.joints = vec4u(j & 255u, (j >> 8u) & 255u, 0u, 0u); v.weights = unpack4x8unorm(rawVerts[o + 14u]);
  var r = transformId(v, k.x); r.tri = k.w * 131u + k.x; return r;
}
`;

SRC.gpucull = /* wgsl */`// Compute shader: the GPU tests every cluster itself and writes its own draw call.
struct Cluster { sphere: vec4f, cone: vec4f, first: u32, count: u32, lod: u32, lods: u32, radius: f32, skinned: u32, pad0: u32, pad1: u32 };
struct Args { verts: u32, kept: atomic<u32>, firstVert: u32, firstInst: u32, outside: atomic<u32>, away: atomic<u32>, hidden: atomic<u32>, tested: atomic<u32> };
@group(1) @binding(0) var<storage, read> instances: array<Instance>;
@group(1) @binding(1) var<storage, read> table: array<Cluster>;
@group(1) @binding(2) var<storage, read> pairs: array<vec2u>;       // every (object, cluster) in the level
@group(1) @binding(3) var<storage, read_write> kept: array<vec4u>;
@group(1) @binding(4) var<storage, read_write> args: Args;
@group(1) @binding(5) var pyramid: texture_2d<f32>;                  // farthest depth, in meters, at ever lower resolution
struct Cull { planes: array<vec4f, 4>, vp: mat4x4f, a: vec4f };      // a: tests to run (bits), lod scale, pyramid ready, pair count
@group(1) @binding(6) var<uniform> K: Cull;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
  let at = id.x + id.y * 65536u; if (at >= u32(K.a.w)) { return; } let pr = pairs[at]; let c = table[pr.y]; let I = instances[pr.x]; let tests = u32(K.a.x);
  let scale = length(I.model[0].xyz); let eye = F.cullPos.xyz; let mid = (I.model * vec4f(0, 0.95 * f32(c.skinned), 0, 1)).xyz;
  if (c.lods > 1u) { let x = distance(mid, eye) * K.a.y / max(0.6, c.radius * scale); let want = select(select(2u, 1u, x < 20), 0u, x < 7 || K.a.y == 0); if (min(want, c.lods - 1u) != c.lod) { return; } }
  atomicAdd(&args.tested, 1u);
  var p = (I.model * vec4f(c.sphere.xyz, 1)).xyz; var r = c.sphere.w * scale; if (c.skinned == 1u) { p = mid; r = 1.25; }   // limbs move, so robots use one big sphere
  if ((tests & 1u) != 0u) { for (var i = 0; i < 4; i++) { if (dot(K.planes[i].xyz, p) + K.planes[i].w < -r) { atomicAdd(&args.outside, 1u); return; } } }
  if ((tests & 2u) != 0u && c.skinned == 0u && c.cone.w < 1) {       // every triangle in the cluster faces away
    let axis = normalize((I.model * vec4f(c.cone.xyz, 0)).xyz); let d = p - eye; if (dot(d, axis) >= c.cone.w * length(d) + r) { atomicAdd(&args.away, 1u); return; }
  }
  if ((tests & 4u) != 0u && K.a.z > 0.5) {                           // hidden behind what was drawn last frame
    let q = K.vp * vec4f(p, 1); let near = q.w - r;
    if (near > 0.3) {
      let half = r / near * vec2f(F.proj[0][0], F.proj[1][1]) * 0.5; let uv = vec2f(q.x / q.w * 0.5 + 0.5, 0.5 - q.y / q.w * 0.5); let lo = clamp(uv - half, vec2f(0), vec2f(0.9999)); let hi = clamp(uv + half, vec2f(0), vec2f(0.9999));
      let span = (hi - lo) * vec2f(textureDimensions(pyramid)); let level = min(u32(ceil(log2(max(max(span.x, span.y), 1)))), textureNumLevels(pyramid) - 1u); let size = vec2f(textureDimensions(pyramid, level));
      let a = vec2u(lo * size); let b = vec2u(hi * size); let far = max(max(textureLoad(pyramid, a, level).r, textureLoad(pyramid, b, level).r), max(textureLoad(pyramid, vec2u(a.x, b.y), level).r, textureLoad(pyramid, vec2u(b.x, a.y), level).r));
      if (near > far * 1.01 + 0.05) { atomicAdd(&args.hidden, 1u); return; }
    }
  }
  let n = atomicAdd(&args.kept, 1u); if (n < arrayLength(&kept)) { kept[n] = vec4u(pr.x, c.first, c.count, pr.y); }
}
`;
SRC.pyramid = /* wgsl */`// Shrinks the depth buffer, keeping the FARTHEST value each time, so one lookup can prove something is hidden.
@group(1) @binding(0) var depthTex: texture_depth_2d;
@group(1) @binding(1) var above: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f {  // P.a: first level, output size
  let first = P.a.x > 0.5; let src = select(vec2f(textureDimensions(above)), vec2f(textureDimensions(depthTex)), first); let k = src / P.a.yz; let p = floor(i.pos.xy);
  let a = vec2i(floor(p * k)); let b = min(vec2i(ceil((p + 1) * k)) - 1, vec2i(src) - 1); var far = 0.0;
  for (var y = a.y; y <= b.y; y++) { for (var x = a.x; x <= b.x; x++) { if (first) { let d = textureLoad(depthTex, vec2i(x, y), 0); far = max(far, select(viewDepth(d), 1e5, d == F.z.z)); } else { far = max(far, textureLoad(above, vec2i(x, y), 0).r); } } }
  return vec4f(far);
}
`;
SRC.compress = /* wgsl */`// Compresses textures on the GPU. Each 4x4 block keeps two end colors and a 2-bit choice per pixel (BC1), or two such channels (BC5).
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> blocks: array<u32>;
@group(0) @binding(2) var<uniform> info: vec4u;                      // words per row, two-channel mode, offset
fn to565(c: vec3f) -> u32 { let q = vec3u(round(c * vec3f(31, 63, 31))); return (q.x << 11u) | (q.y << 5u) | q.z; }
fn from565(v: u32) -> vec3f { return vec3f(f32(v >> 11u), f32((v >> 5u) & 63u), f32(v & 31u)) / vec3f(31, 63, 31); }
fn enc(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); }
fn channel(px: array<vec3f, 16>, k: u32) -> vec2u { // BC4: two 8-bit ends, six steps between, 3 bits per pixel
  var t = px; var lo = 1.0; var hi = 0.0; for (var i = 0; i < 16; i++) { lo = min(lo, t[i][k]); hi = max(hi, t[i][k]); }
  let a = u32(round(hi * 255)); let b = u32(round(lo * 255)); var w = vec2u(a | (b << 8u), 0u); if (a == b) { return w; }
  for (var i = 0u; i < 16u; i++) { let s = u32(clamp(round((hi - t[i][k]) / (hi - lo) * 7), 0, 7)); let code = select(select(s + 1u, 1u, s == 7u), 0u, s == 0u); let bit = 16u + i * 3u; if (bit < 32u) { w.x |= code << bit; if (bit > 29u) { w.y |= code >> (32u - bit); } } else { w.y |= code << (bit - 32u); } }
  return w;
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(src); if (any(id.xy * 4u >= max(size, vec2u(4)))) { return; } var px: array<vec3f, 16>; var lo = vec3f(1); var hi = vec3f(0); let two = info.y == 1u;
  for (var i = 0u; i < 16u; i++) { var c = textureLoad(src, min(id.xy * 4u + vec2u(i % 4u, i / 4u), size - 1u), 0).rgb; if (info.y == 2u) { c = enc(c); } px[i] = c; lo = min(lo, c); hi = max(hi, c); }
  let at = info.z + id.y * info.x + id.x * select(2u, 4u, two);
  if (two) { let x = channel(px, 0u); let y = channel(px, 1u); blocks[at] = x.x; blocks[at + 1u] = x.y; blocks[at + 2u] = y.x; blocks[at + 3u] = y.y; return; }
  let inset = (hi - lo) / 16; var a = to565(clamp(hi - inset, vec3f(0), vec3f(1))); var b = to565(clamp(lo + inset, vec3f(0), vec3f(1))); if (a < b) { let t = a; a = b; b = t; }
  var bits = 0u; if (a != b) { let A = from565(a); let d = from565(b) - A; for (var i = 0u; i < 16u; i++) { let s = u32(clamp(round(dot(px[i] - A, d) / dot(d, d) * 3), 0, 3)); bits |= array<u32, 4>(0, 2, 3, 1)[s] << (i * 2u); } }
  blocks[at] = a | (b << 16u); blocks[at + 1u] = bits;
}
`;
SRC.fill = /* wgsl */`// A layer that computes nothing but still reads and writes every pixel: pure memory traffic.
@group(1) @binding(0) var src: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(textureLoad(src, vec2i(i.pos.xy) % 2, 0).rgb * 1e-6, 0); }
`;

SRC.material = /* wgsl */`// Turns interpolated vertex data and textures into a surface description.
@group(2) @binding(0) var albedoMap: texture_2d_array<f32>;
@group(2) @binding(1) var normalMap: texture_2d_array<f32>;
@group(2) @binding(2) var ormMap: texture_2d_array<f32>;    // occlusion, roughness, metalness
@group(2) @binding(3) var texSampler: sampler;
@group(2) @binding(4) var shadowMap: texture_depth_2d_array;
@group(2) @binding(5) var shadowSampler: sampler_comparison;
@group(2) @binding(6) var aoMap: texture_2d<f32>;
@group(2) @binding(7) var rayMap: texture_2d<f32>;          // ray traced reflection rgb, sun visibility a
@group(2) @binding(8) var linearSampler: sampler;
@group(2) @binding(9) var spotMap: texture_depth_2d_array;   // flashlight and lamp shadows
@group(2) @binding(10) var probeMap: texture_cube<f32>;      // reflection probe
@group(2) @binding(11) var giMap: texture_2d<f32>;           // per-pixel bounced light
@group(2) @binding(12) var areaMap: texture_2d<f32>;         // per-pixel soft shadow from the area light
@group(2) @binding(13) var<storage, read> baked: array<vec4f>;
override NORMAL_MAP: bool = true;
struct Surface { albedo: vec3f, normal: vec3f, geoNormal: vec3f, rough: f32, metal: f32, ao: f32, glow: f32, world: vec3f, pixel: vec2f, depth: f32, through: f32 };

fn surfaceOf(i: VOut) -> Surface {
  var s: Surface; let I = instances[i.id]; let m = materials[I.info.x]; let layer = u32(m.a.x); let uv = i.uv * m.a.y;
  let tex = textureSampleBias(albedoMap, texSampler, uv, layer, F.over.z); let orm = textureSampleBias(ormMap, texSampler, uv, layer, F.over.z);
  let xy = textureSampleBias(normalMap, texSampler, uv, layer, F.over.z).xy * vec2f(2, 2 - 4 * F.cullPos.w) - vec2f(1, 1 - 2 * F.cullPos.w); let nm = vec3f(xy, sqrt(max(1 - dot(xy, xy), 0)));
  s.albedo = mix(vec3f(0.6), tex.rgb, F.misc.y) * I.tint.rgb * i.col.rgb;
  if (F.probe.w > 0.5) { s.albedo = pow(max(s.albedo, vec3f(0)), vec3f(1 / 2.2)); }   // the wrong way: light sums done on the stored numbers
  let N = normalize(i.nrm); s.geoNormal = N; s.normal = N;
  if (NORMAL_MAP) { // tangent space -> world space
    let T = normalize(i.tan.xyz - N * dot(N, i.tan.xyz)); let B = cross(N, T) * i.tan.w;
    s.normal = normalize(T * nm.x * m.b.x * F.misc.w - B * nm.y * m.b.x * F.misc.w + N * max(nm.z, 0.2));
  }
  s.ao = orm.r; s.rough = clamp(m.a.z * mix(1.0, orm.g * 1.6, F.misc.y), 0.02, 1); s.metal = m.a.w * mix(1.0, orm.b, F.misc.y);
  if (F.over.x >= 0) { s.rough = max(F.over.x, 0.02); } if (F.over.y >= 0) { s.metal = F.over.y; }
  if (F.misc.z > 0 && N.y > 0.9 && i.world.y < 0.05) { // wet floor: smoother and darker, in puddles
    let puddle = smoothstep(0.35, 0.65, 0.5 + 0.25 * (sin(i.world.x * 0.7 + sin(i.world.z * 0.5) * 2) + sin(i.world.z * 0.9 + 1.7))) * F.misc.z;
    s.rough = mix(s.rough, 0.04, puddle); s.albedo *= 1 - 0.45 * puddle; s.normal = normalize(mix(s.normal, N, puddle));
  }
  s.through = m.b.z; s.glow = m.b.y + i.col.a * 6 + I.tint.a; s.world = i.world; s.pixel = i.clip.xy; s.depth = i.clip.z;
  return s;
}
`;

SRC.brdf = /* wgsl */`// How a surface answers light from one direction. SHADING: 0 unlit, 1 diffuse, 2 Blinn-Phong, 3 physically based
override SHADING: u32 = 3;
fn fresnel(cosA: f32, f0: vec3f) -> vec3f { return f0 + (1 - f0) * pow(clamp(1 - cosA, 0, 1), 5); }
fn brdf(s: Surface, V: vec3f, L: vec3f) -> vec3f {
  let N = s.normal; let nl = max(dot(N, L), 0); if (nl <= 0) { return vec3f(0); }
  let H = normalize(V + L); let nh = max(dot(N, H), 0);
  if (SHADING == 1u) { return s.albedo * nl * F.terms.y / PI; }
  if (SHADING == 2u) { // old-school: one highlight size, no energy conservation
    let shine = exp2(10 * (1 - s.rough) + 1);
    return (s.albedo * F.terms.y / PI + pow(nh, shine) * 0.35 * F.terms.z) * nl;
  }
  let nv = max(dot(N, V), 1e-3); let a = max(s.rough * s.rough, 0.002); let a2 = a * a;
  let d = nh * nh * (a2 - 1) + 1; let D = a2 / (PI * d * d);                          // how many microfacets point at H
  let k = (s.rough + 1) * (s.rough + 1) / 8; let G = 0.25 / ((nl * (1 - k) + k) * (nv * (1 - k) + k)); // how many are blocked
  let Fr = fresnel(max(dot(H, V), 0), mix(vec3f(0.04), s.albedo, s.metal));           // edges reflect more
  let diffuse = (1 - Fr) * (1 - s.metal) * s.albedo / PI;
  return (diffuse * F.terms.y + D * G * Fr * F.terms.z) * nl;
}
`;

SRC.shadows = /* wgsl */`// Is this point lit by the sun? Compare its distance from the light with the shadow map.
override SHADOWS: bool = true;
override CASCADES: u32 = 3;
override FILTER: u32 = 1;   // 0 hard, 1 = 3x3, 2 = 5x5, 3 = 16 rotated taps, 4 = blur grows with distance (PCSS)
fn cascadeOf(world: vec3f) -> u32 {
  let d = dot(world - F.cullPos.xyz, F.cullFwd.xyz); var c = 0u;
  for (var i = 0u; i < CASCADES - 1u; i++) { if (d > F.splits[i]) { c = i + 1u; } }
  return c;
}
fn sunVisible(world: vec3f, N: vec3f, pixel: vec2f) -> f32 {
  if (!SHADOWS) { return 1; }
  let c = cascadeOf(world); let M = F.cascade[c]; let texel = 2 / (length(vec3f(M[0][0], M[1][0], M[2][0])) * F.shadow.z); // size of one shadow pixel in meters
  let p = F.cascade[c] * vec4f(world + N * F.shadow.y * texel, 1);
  let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); let z = p.z - F.shadow.x;
  if (any(uv < vec2f(0)) || any(uv > vec2f(1)) || z > 1) { return 1; }
  let px = F.shadow.w / F.shadow.z;
  if (FILTER == 0u) { return textureSampleCompareLevel(shadowMap, shadowSampler, uv, c, z); }
  var sum = 0.0;
  if (FILTER == 4u) { // first find what blocks the light, then blur by how far away it is
    let perMetre = length(vec3f(M[0][0], M[1][0], M[2][0])) / 2; let a0 = hash(pixel + F.jitter.w * 5.588) * 2 * PI; var gap = 0.0; var n = 0.0; let size = vec2f(textureDimensions(shadowMap)); let wide = F.gi.z * 12 * perMetre;
    for (var i = 0u; i < 16u; i++) { let a = a0 + f32(i) * 2.39996; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 16) * wide; let b = textureLoad(shadowMap, vec2i(clamp(uv + o, vec2f(0), vec2f(0.9999)) * size), c, 0); if (b < z) { gap += z - b; n += 1; } }
    if (n == 0) { return 1; } let blur = max(gap / n * 180 * F.gi.z * perMetre, px * 0.7);
    for (var i = 0u; i < 24u; i++) { let a = a0 + f32(i) * 2.39996; let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 24) * blur; sum += textureSampleCompareLevel(shadowMap, shadowSampler, uv + o, c, z); }
    return sum / 24;
  }
  if (FILTER == 3u) {
    let a0 = hash(pixel + F.jitter.w * 5.588) * 2 * PI;
    for (var i = 0u; i < 16u; i++) { let r = sqrt((f32(i) + 0.5) / 16) * 3; let a = a0 + f32(i) * 2.39996; sum += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(cos(a), sin(a)) * r * px, c, z); }
    return sum / 16;
  }
  let r = i32(FILTER);
  for (var y = -r; y <= r; y++) { for (var x = -r; x <= r; x++) { sum += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * px, c, z); } }
  return sum / f32((2 * r + 1) * (2 * r + 1));
}
`;

SRC.lamps = /* wgsl */`// Lights with their own shadow maps: the flashlight needs one view, a bare lamp needs six.
override LAMP_SHADOWS: bool = false;
fn spotVisible(k: u32, world: vec3f, N: vec3f) -> f32 {
  let p = F.spot[k] * vec4f(world + N * 0.025, 1); if (p.w <= 0.05) { return 1; } let q = p.xyz / p.w; let uv = vec2f(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5); if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return 1; }
  let px = 1 / f32(textureDimensions(spotMap).x); var sum = 0.0; let z = q.z - 0.0006 / max(p.w, 0.5);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { sum += textureSampleCompareLevel(spotMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * px, k, z); } }
  return sum / 9;
}
fn faceOf(d: vec3f) -> u32 { let a = abs(d); if (a.x >= a.y && a.x >= a.z) { return select(1u, 0u, d.x > 0); } if (a.y >= a.z) { return select(3u, 2u, d.y > 0); } return select(5u, 4u, d.z > 0); }
fn lampLight(s: Surface, V: vec3f) -> vec3f {
  if (F.lamp.w < 0.5) { return vec3f(0); } let d = F.lamp.xyz - s.world; let r2 = dot(d, d); let R = F.lampColor.w; if (r2 > R * R) { return vec3f(0); }
  var vis = 1.0; if (LAMP_SHADOWS) { vis = spotVisible(1u + faceOf(-d), s.world, s.geoNormal); } let w = 1 - r2 * r2 / (R * R * R * R);
  return brdf(s, V, d / sqrt(r2)) * F.lampColor.rgb * vis * w * w / (r2 + 0.05);
}
fn tubeLight(s: Surface, V: vec3f) -> vec3f { // a glowing tube: diffuse sampled along it, highlight aimed at its nearest point
  if (F.tubeB.w <= 0) { return vec3f(0); } let a = F.tubeA.xyz - s.world; let ab = F.tubeB.xyz - F.tubeA.xyz; let radius = F.tubeA.w; var sum = vec3f(0); let color = vec3f(1, 0.86, 0.7) * F.tubeB.w; let keep = F.terms;
  for (var i = 0; i < 6; i++) { let d = a + ab * ((f32(i) + 0.5) / 6); let r2 = dot(d, d); let nl = max(dot(s.normal, d / sqrt(r2)), 0); sum += s.albedo * (1 - s.metal) / PI * nl / (r2 + radius * radius) / 6 * keep.y; }
  let R = reflect(-V, s.normal); let k = dot(R, ab); let t = clamp((dot(R, a) * k - dot(a, ab)) / max(dot(ab, ab) - k * k, 1e-5), 0, 1); var L = a + ab * t;
  let c = dot(L, R) * R - L; L += c * clamp(radius / max(length(c), 1e-5), 0, 1); let r2 = dot(L, L); L = L / sqrt(r2); let nl = max(dot(s.normal, L), 0);
  if (nl > 0) { let H = normalize(V + L); let nh = max(dot(s.normal, H), 0); let al = max(s.rough * s.rough, 0.002); let wide = clamp(al + (radius + length(ab) * 0.25) / (2 * sqrt(r2)), 0, 1); let dd = nh * nh * (al * al - 1) + 1; sum += al * al / (PI * dd * dd) * (al / wide) * 0.25 * fresnel(max(dot(H, V), 0), mix(vec3f(0.04), s.albedo, s.metal)) * nl / (r2 + 0.05) * keep.z; }
  return sum * color * textureSampleLevel(areaMap, linearSampler, s.pixel * F.screen.zw, 0).r;
}
fn throughLight(s: Surface, V: vec3f) -> vec3f { // light that enters the far side and leaks out toward you
  if (s.through <= 0 || F.gi.x <= 0) { return vec3f(0); } let c = cascadeOf(s.world); let p = F.cascade[c] * vec4f(s.world - s.geoNormal * 0.01, 1); let uv = vec2f(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5); if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return vec3f(0); }
  var thick = 0.0; let size = vec2f(textureDimensions(shadowMap)); for (var i = 0; i < 4; i++) { thick += max(p.z - textureLoad(shadowMap, vec2i(clamp(uv + vec2f(f32(i % 2), f32(i / 2)) / size, vec2f(0), vec2f(0.9999)) * size), c, 0), 0) * 45; } // the shadow map tells us how much material the light crossed
  let glow = exp(-max(vec3f(thick), vec3f(0)) / (s.through * vec3f(1.6, 0.9, 0.6))); let behind = clamp(0.35 + 0.65 * dot(-V, F.sunDir.xyz), 0, 1);
  return s.albedo * s.albedo * glow * behind * F.sunColor.rgb * F.sunDir.w * F.gi.x * 1.4;
}
`;

SRC.bounce = /* wgsl */`// Bounced light. GI: 0 flat sky tint, 1 none, 2 baked lightmap + probes, 3 probes only, 4 ray traced per pixel
override GI: u32 = 0;
const ROOM_LO = vec3f(-29.8, 0, 13.3); const ROOM_HI = vec3f(-19.3, 3.8, 24.7); const MAP = 48u; const GRID = vec3u(8, 4, 8); const PROBES = 13824u;
fn texel(face: u32, p: vec2u) -> vec3f { let v = baked[(face * MAP + min(p.y, MAP - 1u)) * MAP + min(p.x, MAP - 1u)]; return v.rgb / max(v.a, 1); }
fn lightmap(face: u32, uv: vec2f) -> vec3f { let q = max(uv * f32(MAP) - 0.5, vec2f(0)); let i = vec2u(q); let f = fract(q); return mix(mix(texel(face, i), texel(face, i + vec2u(1, 0)), f.x), mix(texel(face, i + vec2u(0, 1)), texel(face, i + vec2u(1, 1)), f.x), f.y); }
fn probeLight(world: vec3f, N: vec3f) -> vec3f { // blend the eight nearest probes, each a tiny direction-aware summary
  let g = clamp((world - ROOM_LO) / (ROOM_HI - ROOM_LO) * vec3f(GRID) - 0.5, vec3f(0), vec3f(GRID) - 1.001); let i = vec3u(g); let f = fract(g); var sum = vec3f(0);
  for (var k = 0u; k < 8u; k++) { let o = vec3u(k & 1u, (k >> 1u) & 1u, k >> 2u); let c = i + o; let w3 = select(1 - f, f, o == vec3u(1)); let b = PROBES + (c.x + GRID.x * (c.y + GRID.y * c.z)) * 4u; let n = max(baked[b + 3u].x, 1);
    let sh = vec4f(1, N * 2 * 0.98); sum += w3.x * w3.y * w3.z * max(vec3f(dot(baked[b], sh), dot(baked[b + 1u], sh), dot(baked[b + 2u], sh)) / n, vec3f(0)); }
  return sum;
}
fn indirect(s: Surface, flat: vec3f) -> vec3f {
  if (GI == 1u) { return vec3f(0); } if (GI == 4u) { return textureSampleLevel(giMap, linearSampler, s.pixel * F.screen.zw, 0).rgb; } if (GI == 0u) { return flat; }
  let p = s.world; if (any(p < ROOM_LO - 0.12) || any(p > ROOM_HI + 0.12)) { return flat; } let q = clamp((p - ROOM_LO) / (ROOM_HI - ROOM_LO), vec3f(0), vec3f(1)); let n = s.geoNormal;
  if (GI == 2u) { // walls, floor and ceiling look themselves up in the baked map
    if (n.x > 0.9 && q.x < 0.01) { return lightmap(0u, q.zy); } if (n.x < -0.9 && q.x > 0.99) { return lightmap(1u, q.zy); } if (n.y > 0.9 && q.y < 0.02) { return lightmap(2u, q.xz); } if (n.y < -0.9 && q.y > 0.98) { return lightmap(3u, q.xz); } if (n.z > 0.9 && q.z < 0.01) { return lightmap(4u, q.xy); } if (n.z < -0.9 && q.z > 0.99) { return lightmap(5u, q.xy); }
  }
  return probeLight(p, s.normal);
}
`;

SRC.lights = /* wgsl */`// Which point lights touch this pixel? CLUSTERED looks them up; otherwise every light is tried.
override CLUSTERED: bool = false;
const CX = 16u; const CY = 9u; const CZ = 24u; const STEP = 128u;
fn clusterOf(uv: vec2f, depth: f32) -> u32 {
  let z = u32(clamp(log(max(depth, 0.3) / 0.3) / log(90.0 / 0.3) * f32(CZ), 0, f32(CZ) - 1));
  return (min(u32(uv.y * f32(CY)), CY - 1u) * CX + min(u32(uv.x * f32(CX)), CX - 1u) + z * CX * CY) * STEP;
}
fn oneLight(s: Surface, V: vec3f, i: u32) -> vec3f {
  let l = lights[i]; let d = l.pos.xyz - s.world; let r2 = dot(d, d); let R = l.pos.w;
  if (r2 > R * R) { return vec3f(0); }
  let w = 1 - (r2 * r2) / (R * R * R * R);                    // fades to exactly zero at the radius
  return brdf(s, V, d / sqrt(r2 + 1e-5)) * l.color.rgb * w * w / (r2 + 0.05);
}
fn pointLights(s: Surface, V: vec3f) -> vec3f {
  var sum = vec3f(0);
  if (CLUSTERED) {
    let c = clusterOf(s.pixel * F.screen.zw, viewDepth(s.depth)); let n = clusters[c];
    for (var k = 1u; k <= n; k++) { sum += oneLight(s, V, clusters[c + k]); }
  } else { for (var i = 0u; i < u32(F.misc.x); i++) { sum += oneLight(s, V, i); } }
  return sum;
}
fn flashlight(s: Surface, V: vec3f) -> vec3f {
  if (F.flashPos.w < 0.5) { return vec3f(0); }
  let d = F.flashPos.xyz - s.world; let r2 = dot(d, d); let L = d / sqrt(r2);
  let cone = smoothstep(0.90, 0.97, dot(-L, F.flashDir.xyz)) * select(1.0, spotVisible(0u, s.world, s.geoNormal), F.gi.w > 0.5);
  return brdf(s, V, L) * vec3f(1.0, 0.95, 0.85) * cone * 42 / (r2 + 1);
}
`;

SRC.shade = /* wgsl */`// Adds up every light. DEBUG replaces the result with one ingredient.
override DEBUG: u32 = 0;
override AO: bool = false;
override RAYS: u32 = 0;      // bit 1: ray traced reflections, bit 2: ray traced sun shadows
override PROBE: bool = false; // use the reflection probe in place of the sky
fn shade(s: Surface) -> vec3f {
  if (DEBUG == 9u) { return s.normal * 0.5 + 0.5; }
  if (DEBUG == 10u) { return s.albedo; }
  if (DEBUG == 11u) { return vec3f(s.rough); }
  if (DEBUG == 12u) { return vec3f(s.metal); }
  if (SHADING == 0u) { return s.albedo + s.albedo * min(s.glow, 1.0); }
  let V = normalize(F.camPos.xyz - s.world); let R = reflect(-V, s.normal);
  var ao = s.ao; if (AO) { ao *= textureSampleLevel(aoMap, linearSampler, s.pixel * F.screen.zw, 0).r; }
  let ray = textureLoad(rayMap, vec2i(s.pixel), 0);
  var vis = 1.0; if (dot(s.geoNormal, F.sunDir.xyz) > 0) { if ((RAYS & 2u) != 0u) { vis = ray.a; } else { vis = sunVisible(s.world, s.geoNormal, s.pixel); } } else { vis = 0.0; }
  let sun = brdf(s, V, F.sunDir.xyz) * F.sunColor.rgb * F.sunDir.w * PI * vis;
  // ambient: diffuse light from the sky above and the ground below, plus a blurry sky reflection
  let hemi = mix(vec3f(0.24, 0.22, 0.20), vec3f(0.55, 0.64, 0.78), s.normal.y * 0.5 + 0.5) * F.sunColor.w;
  let bounced = indirect(s, hemi); if (DEBUG == 17u) { return bounced; }
  var ambient = s.albedo * bounced * ao;
  var mirror = vec3f(0);
  if (SHADING == 3u) {
    let f0 = mix(vec3f(0.04), s.albedo, s.metal); let nv = max(dot(s.normal, V), 0); let fr = f0 + (max(vec3f(1 - s.rough), f0) - f0) * pow(1 - nv, 5);
    var env = sky(R, s.rough) * mix(1.0, ao, 0.8) * mix(0.55, 1.0, smoothstep(-0.1, 0.4, R.y));
    if (PROBE) { // a photo of the surroundings taken from one spot; box correction shifts it to fit the courtyard
      var d = R; if (F.gi.y > 0.5) { let a = (vec3f(14, 9, 30) - s.world) / R; let b = (vec3f(-17.5, 0, -30) - s.world) / R; let far = max(a, b); d = s.world + R * min(far.x, min(far.y, far.z)) - F.probe.xyz; }
      env = textureSampleLevel(probeMap, linearSampler, d, sqrt(s.rough) * 6).rgb * mix(1.0, ao, 0.8);
    }
    if (GI > 0u) { env = mix(env, bounced, clamp(s.rough * 2, 0, 1)); }
    if ((RAYS & 1u) != 0u && s.rough < 0.35) { env = mix(ray.rgb, env, smoothstep(0.2, 0.35, s.rough)); }
    mirror = env * fr * F.terms.z; ambient *= (1 - s.metal);
  }
  let points = pointLights(s, V) + lampLight(s, V) + tubeLight(s, V); let torch = flashlight(s, V); let leak = throughLight(s, V);
  if (DEBUG == 1u) { return ambient; } if (DEBUG == 2u) { return sun; } if (DEBUG == 3u) { return mirror; } if (DEBUG == 4u) { return points + torch; }
  if (DEBUG == 18u) { return leak; }
  if (DEBUG == 5u) { return mix(vec3f(0.3), array<vec3f, 4>(vec3f(0.9, 0.2, 0.15), vec3f(0.95, 0.75, 0.2), vec3f(0.2, 0.55, 0.9), vec3f(0.6, 0.6, 0.6))[cascadeOf(s.world)], 0.75) * (0.35 + 0.65 * vis * max(dot(s.normal, F.sunDir.xyz), 0.2)); }
  if (DEBUG == 6u) { var n = F.misc.x; if (CLUSTERED) { n = f32(clusters[clusterOf(s.pixel * F.screen.zw, viewDepth(s.depth))]); } return heat(n / 48) + s.albedo * 0.08; }
  if (DEBUG == 13u) { return vec3f(ao); }
  return ambient * F.terms.x + sun + mirror + points + torch + leak + s.albedo * s.glow;
}
`;

SRC.main = /* wgsl */`// Forward rendering: one draw produces the finished color.
@fragment fn fsMain(i: VOut) -> @location(0) vec4f {
  let s = surfaceOf(i);
  let dx = dpdx(i.uv) * materials[instances[i.id].info.x].a.y * 512; let dy = dpdy(i.uv) * materials[instances[i.id].info.x].a.y * 512;
  if (DEBUG == 7u) { let lod = 0.5 * log2(max(dot(dx, dx), dot(dy, dy))); return vec4f(s.albedo * 0.35 + 0.65 * heat(clamp(lod, 0, 8) / 8), 1); }
  if (DEBUG == 8u) { return vec4f(fract(i.uv), 0.25, 1); }
  if (DEBUG == 16u) { return vec4f(hashColor(i.tri) * (0.4 + 0.6 * max(dot(s.geoNormal, F.sunDir.xyz), 0)), 1); }   // color per cluster
  if (DEBUG == 14u) { return vec4f(hashColor(i.id * 7u + 3u), 1); }                       // color per object
  if (DEBUG == 15u) { return vec4f(vec3f(i.col.rgb) * 0.2 + 0.8 * hashColor(instances[i.id].info.w) , 1); }
  return vec4f(shade(s), 1);
}
struct SkyOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f };
@vertex fn vsSky(@builtin(vertex_index) i: u32) -> SkyOut { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return SkyOut(vec4f(p * 2 - 1, F.z.z, 1), vec2f(p.x, 1 - p.y)); }
@fragment fn fsSky(i: SkyOut) -> @location(0) vec4f {
  if (DEBUG != 0u) { return vec4f(0.03, 0.03, 0.035, 1); }
  return vec4f(sky(normalize(worldAt(i.uv, mix(0.5, F.z.z, 0.5)) - F.camPos.xyz), 0), 1);
}
`;

SRC.gbuffer = /* wgsl */`// Writes surface properties instead of colors. Lighting happens later, once per pixel.
struct Thin { @location(0) normal: vec4f, @location(1) velocity: vec4f };
struct Fat { @location(0) normal: vec4f, @location(1) velocity: vec4f, @location(2) albedo: vec4f };
fn velocityOf(i: VOut) -> vec2f { let a = i.now.xy / i.now.z; let b = i.before.xy / i.before.z; return (a - b) * vec2f(0.5, -0.5); } // in uv units
@fragment fn fsThin(i: VOut) -> Thin { let s = surfaceOf(i); return Thin(packNormal(s.normal, s.rough, s.metal), vec4f(velocityOf(i), 0, 1)); }
@fragment fn fsFat(i: VOut) -> Fat { let s = surfaceOf(i); return Fat(packNormal(s.normal, s.rough, s.metal), vec4f(velocityOf(i), 0, 1), vec4f(s.albedo, min(s.glow / 8, 1))); }
@fragment fn fsCount(i: VOut) -> @location(0) vec4f { return vec4f(1); }   // overdraw view: every shaded fragment adds one
`;

SRC.deferred = /* wgsl */`// Deferred rendering, part two: read the G-buffer back and light each pixel exactly once.
@group(3) @binding(0) var gNormal: texture_2d<f32>;
@group(3) @binding(1) var gAlbedo: texture_2d<f32>;
@group(3) @binding(2) var gDepth: texture_depth_2d;
@vertex fn vsFull(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return vec4f(p * 2 - 1, 0, 1); }
@fragment fn fsDeferred(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let px = vec2i(pos.xy); let d = textureLoad(gDepth, px, 0); let uv = pos.xy * F.screen.zw; let world = worldAt(uv, d);
  if (d == F.z.z) { if (DEBUG != 0u) { return vec4f(0.03, 0.03, 0.035, 1); } return vec4f(sky(normalize(worldAt(uv, mix(0.5, F.z.z, 0.5)) - F.camPos.xyz), 0), 1); }
  let g = textureLoad(gNormal, px, 0); let a = textureLoad(gAlbedo, px, 0);
  var s: Surface; s.albedo = a.rgb; s.glow = a.a * 8; s.normal = readNormal(g); s.geoNormal = s.normal; s.rough = g.z; s.metal = g.w; s.ao = 1; s.through = 0; s.world = world; s.pixel = pos.xy; s.depth = d;
  return vec4f(shade(s), 1);
}
`;

SRC.cluster = /* wgsl */`// Compute shader: cut the view into 16 x 9 x 24 boxes and list the lights that touch each one.
@group(1) @binding(0) var<storage, read> lights: array<Light>;
@group(1) @binding(1) var<storage, read_write> clusters: array<u32>;
@group(1) @binding(2) var<uniform> F: Frame;
const N = vec3u(16, 9, 24); const STEP = 128u;
fn slice(k: f32) -> f32 { return 0.3 * pow(90.0 / 0.3, k / f32(N.z)); }     // boxes get longer with distance
@compute @workgroup_size(4, 3, 4) fn main(@builtin(global_invocation_id) id: vec3u) {
  let near = select(slice(f32(id.z)), 0.0, id.z == 0u); let far = select(slice(f32(id.z) + 1), 1e4, id.z == N.z - 1u);
  let a = vec2f(id.xy) / vec2f(N.xy) * 2 - 1; let b = vec2f(id.xy + 1u) / vec2f(N.xy) * 2 - 1;
  let k = vec2f(1 / F.proj[0][0], 1 / F.proj[1][1]); let y0 = -b.y * k.y; let y1 = -a.y * k.y;
  let lo = vec3f(min(a.x * k.x * near, a.x * k.x * far), min(y0 * near, y0 * far), near);
  let hi = vec3f(max(b.x * k.x * near, b.x * k.x * far), max(y1 * near, y1 * far), far);
  let base = (id.z * N.x * N.y + id.y * N.x + id.x) * STEP; var n = 0u;
  for (var i = 0u; i < u32(F.misc.x); i++) {
    let v = (F.view * vec4f(lights[i].pos.xyz, 1)).xyz; let p = vec3f(v.xy, -v.z); let d = p - clamp(p, lo, hi); // nearest point on the box
    if (dot(d, d) < lights[i].pos.w * lights[i].pos.w && n < STEP - 1u) { n++; clusters[base + n] = i; }
  }
  clusters[base] = n;
}
`;

const FULL = /* wgsl */`struct FS { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> FS { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return FS(vec4f(p * 2 - 1, 0, 1), vec2f(p.x, 1 - p.y)); }
`;
SRC.full = FULL;
SRC.postcommon = /* wgsl */`@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<uniform> P: Pass;
@group(0) @binding(2) var samp: sampler;
`;

SRC.ssao = /* wgsl */`// Ambient occlusion from the depth buffer: sample a hemisphere, count how many points are buried.
@group(1) @binding(0) var depthTex: texture_depth_2d;
@group(1) @binding(1) var normalTex: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f {   // P.a: radius, samples, strength, bias
  let full = vec2i(i.uv * F.screen.xy); let d = textureLoad(depthTex, full, 0); if (d == F.z.z) { return vec4f(1); }
  let p = worldAt(i.uv, d); let n = readNormal(textureLoad(normalTex, full, 0)); let count = i32(P.a.y);
  let turn = hash(i.pos.xy + F.jitter.w * 5.588) * 2 * PI; var blocked = 0.0;
  let t = normalize(cross(n, select(vec3f(0, 1, 0), vec3f(1, 0, 0), abs(n.y) > 0.9))); let b = cross(n, t);
  for (var k = 0; k < count; k++) {
    let u = (f32(k) + 0.5) / f32(count); let a = turn + f32(k) * 2.39996; let z = 1 - u * 0.95; let r = sqrt(1 - z * z);
    let q = p + (t * cos(a) * r + b * sin(a) * r + n * z) * P.a.x * mix(0.1, 1.0, fract(u * 7.13 + 0.3) * fract(u * 7.13 + 0.3));
    let c = F.viewProj * vec4f(q, 1); let uv = vec2f(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5); if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { continue; }
    let seen = viewDepth(textureLoad(depthTex, vec2i(uv * F.screen.xy), 0));
    if (seen < c.w - P.a.w) { blocked += smoothstep(0, 1, P.a.x / max(c.w - seen, 1e-4)); }   // ignore things far in front
  }
  return vec4f(pow(clamp(1 - blocked / f32(count), 0, 1), P.a.z));
}
`;
SRC.ssaoblur = /* wgsl */`// 4x4 blur that refuses to cross depth edges. It hides the noise from using few samples.
@group(1) @binding(0) var depthTex: texture_depth_2d;
@group(1) @binding(1) var aoTex: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(aoTex)); let zc = viewDepth(textureLoad(depthTex, vec2i(i.uv * F.screen.xy), 0)); var sum = 0.0; var w = 0.0;
  for (var y = -2; y < 2; y++) { for (var x = -2; x < 2; x++) {
    let uv = clamp(i.uv + (vec2f(f32(x), f32(y)) + 0.5) / size, vec2f(0), vec2f(0.9999)); let z = viewDepth(textureLoad(depthTex, vec2i(uv * F.screen.xy), 0));
    let k = max(1e-4, 1 - abs(z - zc) / (0.03 * zc + 0.02)); sum += textureLoad(aoTex, vec2i(uv * size), 0).r * k; w += k; } }
  return vec4f(sum / w);
}
`;

SRC.ssr = /* wgsl */`// Screen-space reflections: walk along the reflected ray until it goes behind the depth buffer.
@group(1) @binding(0) var depthTex: texture_depth_2d;
@group(1) @binding(1) var normalTex: texture_2d<f32>;
@group(1) @binding(2) var colorTex: texture_2d<f32>;
@group(1) @binding(3) var probeMap: texture_cube<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f {   // P.a: steps, max distance, thickness, show misses
  let base = textureLoad(colorTex, vec2i(i.pos.xy), 0); let d = textureLoad(depthTex, vec2i(i.pos.xy), 0); if (d == F.z.z) { return base; }
  let g = textureLoad(normalTex, vec2i(i.pos.xy), 0); if (g.z > 0.35) { return base; }
  let p = worldAt(i.uv, d); let n = readNormal(g); let V = normalize(F.camPos.xyz - p); let R = reflect(-V, n);
  let steps = i32(P.a.x); let start = p + n * 0.03; var t0 = 0.0; var hit = -1.0; let noise = hash(i.pos.xy + F.jitter.w * 5.588);
  for (var k = 0; k < steps; k++) {
    let f = (f32(k) + noise) / f32(steps); let t1 = 0.05 + P.a.y * f * f; let c = F.viewProj * vec4f(start + R * t1, 1); let uv = vec2f(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
    if (c.w < 0.05 || any(uv < vec2f(0)) || any(uv > vec2f(1))) { break; }
    let gap = c.w - viewDepth(textureLoad(depthTex, vec2i(uv * F.screen.xy), 0));
    if (gap > 0 && gap < P.a.z + (t1 - t0)) { hit = t1; break; }
    t0 = t1;
  }
  let nv = max(dot(n, V), 0); let f0 = mix(0.04, 0.85, g.w); let fr = f0 + (max(1 - g.z, f0) - f0) * pow(1 - nv, 5);
  if (hit < 0) { if (P.a.w > 0.5) { return vec4f(mix(base.rgb, vec3f(1, 0, 0.7), 0.7), 1); } return base; }
  var a = t0; var b = hit;                        // refine the hit by halving the last step
  for (var k = 0; k < 6; k++) { let m = (a + b) / 2; let c = F.viewProj * vec4f(start + R * m, 1); let uv = vec2f(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5); if (c.w > viewDepth(textureLoad(depthTex, vec2i(uv * F.screen.xy), 0))) { b = m; } else { a = m; } }
  let c = F.viewProj * vec4f(start + R * b, 1); let uv = vec2f(c.x / c.w * 0.5 + 0.5, 0.5 - c.y / c.w * 0.5);
  let e = smoothstep(vec2f(0), vec2f(0.1), uv) * smoothstep(vec2f(0), vec2f(0.1), 1 - uv); let sure = e.x * e.y * (1 - smoothstep(0.2, 0.35, g.z)); // fade near screen edges
  var was = sky(R, g.z) * mix(0.55, 1.0, smoothstep(-0.1, 0.4, R.y));            // the fallback reflection already in the image
  if (P.b.x > 0.5) { var q = R; if (F.gi.y > 0.5) { let m = max((vec3f(14, 9, 30) - p) / R, (vec3f(-17.5, 0, -30) - p) / R); q = p + R * min(m.x, min(m.y, m.z)) - F.probe.xyz; } was = textureSampleLevel(probeMap, samp, q, sqrt(g.z) * 6).rgb; }
  return vec4f(max(base.rgb + (textureSampleLevel(colorTex, samp, uv, 0).rgb - was) * fr * sure, vec3f(0)), 1);
}
`;

SRC.particles = /* wgsl */`// Transparent quads: smoke, sparks and glass. The CPU sorts them; this expands and shades each one.
struct Quad { center: vec4f, right: vec4f, up: vec4f, color: vec4f };   // center.w: 0 smoke, 1 spark, 2 glass   right.w: random
@group(1) @binding(0) var<storage, read> quads: array<Quad>;
@group(1) @binding(1) var depthTex: texture_depth_2d;
struct Q { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) @interpolate(flat) id: u32, @location(2) w: f32 };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Q {
  let c = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(1, 1), vec2f(-1, -1), vec2f(1, 1), vec2f(-1, 1))[v]; let q = quads[i];
  let p = F.viewProj * vec4f(q.center.xyz + q.right.xyz * c.x + q.up.xyz * c.y, 1); return Q(p, c, i, p.w);
}
fn noise(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3 - 2 * f); let h = vec4f(hash(i * 17.3), hash((i + vec2f(1, 0)) * 17.3), hash((i + vec2f(0, 1)) * 17.3), hash((i + 1) * 17.3)); return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y); }
@fragment fn fs(q: Q) -> @location(0) vec4f {   // P.a: soft on, manual depth test, additive, count-only
  let Z = quads[q.id]; let kind = u32(Z.center.w); var a = Z.color.a; var c = Z.color.rgb;
  if (P.a.w > 0.5) { return vec4f(1, 0, 0, 1); }
  if (kind == 0u) {
    let r = length(q.uv); let n = noise(q.uv * 2.2 + Z.right.w * 40) * 0.6 + noise(q.uv * 5.1 + Z.right.w * 90) * 0.4;
    a *= smoothstep(1.0, 0.35, r + (n - 0.5) * 0.7); let top = 0.55 + 0.45 * smoothstep(-0.7, 0.8, normalize(Z.up.xyz + vec3f(0, 1e-4, 0)).y * q.uv.y + (n - 0.5));
    c *= top * (F.sunColor.rgb * F.sunDir.w * 0.35 + F.sunColor.w * vec3f(0.5, 0.56, 0.66));
  } else if (kind == 1u) { a *= smoothstep(1.0, 0.0, length(q.uv)); }
  else { let e = max(abs(q.uv.x), abs(q.uv.y)); a = select(a, 0.9, e > 0.96); }
  if (P.a.x > 0.5 || P.a.y > 0.5) {
    let full = vec2i(q.pos.xy * P.b.x); let there = viewDepth(textureLoad(depthTex, full, 0));
    if (P.a.y > 0.5 && there < q.w) { discard; }
    if (P.a.x > 0.5 && kind != 2u) { a *= clamp((there - q.w) / 0.5, 0, 1); }   // fade out where the quad meets a wall
  }
  if (a < 0.003) { discard; }
  if (kind == 1u || P.a.z > 0.5) { return vec4f(c * a, 0); }                     // adds light, blocks nothing
  return vec4f(c * a, a);                                                          // premultiplied "over"
}
`;
SRC.upsample = /* wgsl */`// Puts the half-resolution smoke layer on top of the full-resolution image.
@group(1) @binding(0) var layer: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { return textureSampleLevel(layer, samp, i.uv, 0); }
`;

SRC.taa = /* wgsl */`// Temporal anti-aliasing: follow each pixel back to where it was last frame and blend.
@group(1) @binding(0) var colorTex: texture_2d<f32>;
@group(1) @binding(1) var historyTex: texture_2d<f32>;
@group(1) @binding(2) var velocityTex: texture_2d<f32>;
@group(1) @binding(3) var depthTex: texture_depth_2d;
fn squash(c: vec3f) -> vec3f { return c / (1 + max(c.r, max(c.g, c.b))); }       // stops one bright pixel from winning
fn unsquash(c: vec3f) -> vec3f { return c / max(1 - max(c.r, max(c.g, c.b)), 1e-3); }
@fragment fn fs(i: FS) -> @location(0) vec4f {  // P.a: new-frame weight, use motion vectors, clamp history, history valid
  let at = i.uv * F.screen.xy; let base = vec2i(floor(at)); let last = vec2i(F.screen.xy) - 1;
  var lo = vec3f(1e9); var hi = vec3f(-1e9); var sum = vec3f(0); var wsum = 0.0; var near = base; var best = 1e9;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let p = clamp(base + vec2i(x, y), vec2i(0), last); let c = squash(max(textureLoad(colorTex, p, 0).rgb, vec3f(0)));
    let off = vec2f(p) + 0.5 - F.jitter.xy * F.screen.xy - at;                    // where that sample really was
    let w = exp(-2.2 * dot(off, off)); sum += c * w; wsum += w; lo = min(lo, c); hi = max(hi, c);
    let z = viewDepth(textureLoad(depthTex, p, 0)); if (z < best) { best = z; near = p; }
  } }
  let now = sum / wsum; if (P.a.w < 0.5) { return vec4f(unsquash(now), 1); }
  var v = vec2f(0);
  if (P.a.y > 0.5) { v = textureLoad(velocityTex, near, 0).xy; if (textureLoad(depthTex, near, 0) == F.z.z) { let w = worldAt(i.uv, mix(0.5, F.z.z, 0.999)); let q = F.prevViewProj * vec4f(w, 1); let c = F.cleanViewProj * vec4f(w, 1); v = (c.xy / c.w - q.xy / q.w) * vec2f(0.5, -0.5); } }
  let uv = i.uv - v; if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return vec4f(unsquash(now), 1); }
  var old = squash(max(textureSampleLevel(historyTex, samp, uv, 0).rgb, vec3f(0)));
  if (P.a.z > 0.5) { old = clamp(old, lo, hi); }                                    // history must look like something nearby
  return vec4f(unsquash(mix(old, now, P.a.x)), 1);
}
`;

SRC.bloom = /* wgsl */`// Bloom: keep bright pixels, shrink them again and again, then add the blurry versions back together.
@group(1) @binding(0) var src: texture_2d<f32>;
@fragment fn fsDown(i: FS) -> @location(0) vec4f { // P.a: threshold (first step only), first step
  let t = 1 / vec2f(textureDimensions(src)); var c = vec3f(0);
  for (var y = -1; y <= 1; y += 2) { for (var x = -1; x <= 1; x += 2) { let s = textureSampleLevel(src, samp, i.uv + vec2f(f32(x), f32(y)) * t, 0).rgb; c += min(s, vec3f(60)); } }
  c /= 4; if (P.a.y > 0.5) { let m = max(c.r, max(c.g, c.b)); c *= max(m - P.a.x, 0) / max(m, 1e-4); }
  return vec4f(c, 1);
}
@fragment fn fsUp(i: FS) -> @location(0) vec4f {
  let t = 1 / vec2f(textureDimensions(src)); var c = vec3f(0);
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { c += textureSampleLevel(src, samp, i.uv + vec2f(f32(x), f32(y)) * t, 0).rgb * f32((2 - abs(x)) * (2 - abs(y))); } }
  return vec4f(c / 16, 1);
}
`;

SRC.tonemap = /* wgsl */`// The last step: squeeze real light values into what a screen can show, then encode for sRGB.
@group(1) @binding(0) var colorTex: texture_2d<f32>;
@group(1) @binding(1) var bloomTex: texture_2d<f32>;
fn aces(x: vec3f) -> vec3f { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0), vec3f(1)); }
fn encode(c: vec3f) -> vec3f { return select(1.055 * pow(c, vec3f(1 / 2.4)) - 0.055, c * 12.92, c < vec3f(0.0031308)); }
@fragment fn fs(i: FS) -> @location(0) vec4f {   // P.a: curve, bloom strength, nearest upscale, debug colors
  var c: vec3f; if (P.a.z > 0.5) { c = textureLoad(colorTex, vec2i(i.uv * vec2f(textureDimensions(colorTex))), 0).rgb; } else { c = textureSampleLevel(colorTex, samp, i.uv, 0).rgb; }
  if (P.a.w > 0.5) { return vec4f(clamp(c, vec3f(0), vec3f(1)), 1); }
  c = (c + textureSampleLevel(bloomTex, samp, i.uv, 0).rgb * P.a.y) * F.terms.w;   // exposure
  if (P.a.x == 1) { c = c / (1 + c); }                                            // Reinhard
  if (P.a.x == 2) { c = aces(c * 0.62); }                                          // filmic curve
  c = clamp(c, vec3f(0), vec3f(1)); if (P.b.x < 0.5) { c = encode(c); }                // P.b: skip encoding, brightness levels, dither, noise changes every frame
  if (P.b.y > 1) { let at = i.pos.xy + P.b.w * F.jitter.w * 5.588; let n = vec3f(hash(at), hash(at + 31.7), hash(at + 77.3)) - 0.5; c = floor(c * (P.b.y - 1) + 0.5 + n * P.b.z) / (P.b.y - 1); }
  return vec4f(c, 1);
}
`;
SRC.fxaa = /* wgsl */`// Finds edges in the finished picture and blurs along them. Cheap, but it cannot invent detail.
@group(1) @binding(0) var src: texture_2d<f32>;
fn luma(uv: vec2f) -> f32 { return dot(textureSampleLevel(src, samp, uv, 0).rgb, vec3f(0.299, 0.587, 0.114)); }
@fragment fn fs(i: FS) -> @location(0) vec4f {
  let t = F.outSize.zw; let m = luma(i.uv); let nw = luma(i.uv - t); let ne = luma(i.uv + vec2f(t.x, -t.y)); let sw = luma(i.uv + vec2f(-t.x, t.y)); let se = luma(i.uv + t);
  let lo = min(m, min(min(nw, ne), min(sw, se))); let hi = max(m, max(max(nw, ne), max(sw, se)));
  let c = textureSampleLevel(src, samp, i.uv, 0); if (hi - lo < max(0.04, hi * 0.12)) { return c; }
  var d = vec2f(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); d = clamp(d / (min(abs(d.x), abs(d.y)) + max((nw + ne + sw + se) * 0.03, 0.008)), vec2f(-8), vec2f(8)) * t;
  let a = 0.5 * (textureSampleLevel(src, samp, i.uv + d * -0.1667, 0) + textureSampleLevel(src, samp, i.uv + d * 0.1667, 0));
  let b = a * 0.5 + 0.25 * (textureSampleLevel(src, samp, i.uv - d * 0.5, 0) + textureSampleLevel(src, samp, i.uv + d * 0.5, 0));
  let l = dot(b.rgb, vec3f(0.299, 0.587, 0.114)); return select(b, a, l < lo || l > hi);
}
`;

SRC.tracer = /* wgsl */`// Trace rays through a tree of boxes (a BVH). Every ray traced effect in the course shares this.
struct Node { lo: vec3f, first: u32, hi: vec3f, count: u32 };       // count 0 = inner node, children at first and first+1
struct Tri { a: vec3f, na: u32, e1: vec3f, nb: u32, e2: vec3f, nc: u32, uv0: vec2f, uv1: vec2f, uv2: vec2f, tint: u32, mat: u32 };
@group(1) @binding(0) var<storage, read> nodes: array<Node>;
@group(1) @binding(1) var<storage, read> tris: array<Tri>;
@group(1) @binding(2) var albedoMap: texture_2d_array<f32>;
@group(1) @binding(3) var<uniform> materials: array<Material, 64>;
var<private> boxTests: u32; var<private> triTests: u32;
struct Hit { t: f32, tri: u32, u: f32, v: f32 };
fn slab(n: Node, o: vec3f, inv: vec3f, t: f32) -> f32 {              // distance to the box, or 1e9
  boxTests++; let a = (n.lo - o) * inv; let b = (n.hi - o) * inv; let lo = min(a, b); let hi = max(a, b);
  let near = max(max(lo.x, lo.y), max(lo.z, 0)); let far = min(min(hi.x, hi.y), min(hi.z, t)); return select(1e9, near, near <= far);
}
fn trace(o: vec3f, d: vec3f, far: f32, any: bool) -> Hit {
  var best = Hit(far, 0xffffffffu, 0, 0); let inv = 1 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7)); var stack: array<u32, 40>; var sp = 0;
  stack[0] = 0u; sp = 1; if (P.a.y > 0) { stack[1] = u32(P.a.y); sp = 2; }       // two trees: the level, and the robots
  loop {
    if (sp == 0) { break; } sp--; let n = nodes[stack[sp]];
    if (slab(n, o, inv, best.t) >= 1e9) { continue; }
    if (n.count > 0u) {
      for (var k = n.first; k < n.first + n.count; k++) {               // Moller-Trumbore ray/triangle test
        triTests++; let T = tris[k]; let p = cross(d, T.e2); let det = dot(T.e1, p); if (abs(det) < 1e-9) { continue; }
        let s = (o - T.a) / det; let u = dot(s, p); if (u < 0 || u > 1) { continue; } let q = cross(s, T.e1); let v = dot(d, q); if (v < 0 || u + v > 1) { continue; }
        let t = dot(T.e2, q); if (t > 1e-3 && t < best.t) { best = Hit(t, k, u, v); if (any) { return best; } }
      }
    } else if (sp < 38) {                                                // visit the nearer child first
      let a = slab(nodes[n.first], o, inv, best.t); let b = slab(nodes[n.first + 1u], o, inv, best.t);
      if (a < b) { if (b < 1e9) { stack[sp] = n.first + 1u; sp++; } stack[sp] = n.first; sp++; }
      else { if (a < 1e9) { stack[sp] = n.first; sp++; } if (b < 1e9) { stack[sp] = n.first + 1u; sp++; } }
    }
  }
  return best;
}
fn unpackN(x: u32) -> vec3f { return octDecode(unpack2x16snorm(x)); }
fn isGun(d: f32) -> bool { return select((d < 0.1), (d > 0.9), (F.z.w > 0.5)); }   // the weapon lives in its own slice of depth, inside your body: start its rays in front of you
fn ahead() -> vec3f { return F.cullPos.xyz + F.cullFwd.xyz * 0.75; }
struct Lit { color: vec3f, pos: vec3f, n: vec3f, rough: f32, f0: f32, hit: bool };
fn look(o: vec3f, d: vec3f) -> Lit {                                    // color seen along one ray
  let h = trace(o, d, 200, false); if (h.tri == 0xffffffffu) { return Lit(sky(d, 0), o, d, 1, 0, false); }
  let T = tris[h.tri]; var n = normalize(unpackN(T.na) * (1 - h.u - h.v) + unpackN(T.nb) * h.u + unpackN(T.nc) * h.v); if (dot(n, d) > 0) { n = -n; }
  let m = materials[T.mat]; let uv = (T.uv0 * (1 - h.u - h.v) + T.uv1 * h.u + T.uv2 * h.v) * m.a.y; let tint = unpack4x8unorm(T.tint);
  let c = textureSampleLevel(albedoMap, samp, uv, u32(m.a.x), 2).rgb * tint.rgb; let p = o + d * h.t; let nl = max(dot(n, F.sunDir.xyz), 0); var vis = 0.0;
  if (nl > 0) { vis = select(0.0, 1.0, trace(p + n * 0.01, F.sunDir.xyz, 100, true).tri == 0xffffffffu); }
  let hemi = mix(vec3f(0.24, 0.22, 0.20), vec3f(0.55, 0.64, 0.78), n.y * 0.5 + 0.5) * F.sunColor.w;
  return Lit(c * (hemi + F.sunColor.rgb * F.sunDir.w * nl * vis + m.b.y + tint.a * 6) , p, n, m.a.z, mix(0.04, 0.8, m.a.w), true);
}
fn rnd(s: ptr<function, u32>) -> f32 { *s = *s * 747796405u + 2891336453u; let w = ((*s >> ((*s >> 28u) + 4u)) ^ *s) * 277803737u; return f32((w >> 22u) ^ w) / 4294967296.0; }
fn aroundNormal(n: vec3f, s: ptr<function, u32>) -> vec3f { let z = rnd(s) * 2 - 1; let a = rnd(s) * 2 * PI; let r = sqrt(max(1 - z * z, 0)); return normalize(n * 1.0001 + vec3f(r * cos(a), r * sin(a), z)); } // more rays where light counts more
fn path(o: vec3f, d: vec3f, first: i32, last: i32, s: ptr<function, u32>) -> vec3f { // follow light backward through several bounces
  var w = vec3f(1); var sum = vec3f(0); var ro = o; var rd = d;
  for (var b = 0; b <= last; b++) {
    let h = trace(ro, rd, 200, false); if (h.tri == 0xffffffffu) { if (b >= first) { sum += w * sky(rd, 1); } break; } if (b == last) { break; }
    let T = tris[h.tri]; var n = normalize(unpackN(T.na) * (1 - h.u - h.v) + unpackN(T.nb) * h.u + unpackN(T.nc) * h.v); if (dot(n, rd) > 0) { n = -n; } let m = materials[T.mat]; let tint = unpack4x8unorm(T.tint);
    let c = textureSampleLevel(albedoMap, samp, (T.uv0 * (1 - h.u - h.v) + T.uv1 * h.u + T.uv2 * h.v) * m.a.y, u32(m.a.x), 5).rgb * tint.rgb; w *= c; ro = ro + rd * h.t + n * 0.01;
    if (b + 1 >= first) { let nl = max(dot(n, F.sunDir.xyz), 0); var lit = vec3f(0); if (nl > 0 && F.sunDir.w > 0) { if (trace(ro, F.sunDir.xyz, 100, true).tri == 0xffffffffu) { lit = F.sunColor.rgb * F.sunDir.w * nl; } } sum += w * (lit + m.b.y + tint.a * 6); }
    rd = aroundNormal(n, s);
  }
  return sum;
}
`;

SRC.raytrace = /* wgsl */`// Compute shader: mirrors, sun shadows, or the whole picture, one ray at a time.
@group(2) @binding(0) var depthTex: texture_depth_2d;
@group(2) @binding(1) var normalTex: texture_2d<f32>;
@group(2) @binding(2) var result: texture_storage_2d<rgba16float, write>;
@group(2) @binding(3) var cost: texture_storage_2d<rgba16float, write>;
@group(2) @binding(4) var<storage, read_write> stats: array<atomic<u32>, 4>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) { // P.a: mode bits, robots root, bounces, step
  if (any(vec2f(id.xy) >= F.screen.xy)) { return; } let mode = u32(P.a.x); let uv = (vec2f(id.xy) + 0.5) * F.screen.zw; let d = textureLoad(depthTex, id.xy, 0); var out = vec4f(0, 0, 0, 1);
  if ((mode & 4u) != 0u) {                                              // no rasterizer at all: one ray per pixel
    var o = F.camPos.xyz; var dir = normalize(worldAt(uv, mix(0.5, F.z.z, 0.5)) - o); o += dir * 0.5; var w = vec3f(1); var c = vec3f(0);
    for (var b = 0; b <= i32(P.a.z); b++) { let l = look(o, dir); let fr = l.f0 + (1 - l.f0) * pow(1 - max(dot(l.n, -dir), 0), 5); let glossy = l.hit && l.rough < 0.2 && b < i32(P.a.z); c += w * l.color * select(1.0, 1 - fr, glossy); if (!glossy) { break; } w *= fr; dir = reflect(dir, l.n); o = l.pos + l.n * 0.01; }
    out = vec4f(c, 1);
  } else if (d != F.z.z) {
    let g = textureLoad(normalTex, id.xy, 0); let p = worldAt(uv, d); var n = readNormal(g); let V = normalize(F.camPos.xyz - p); var o = p + n * (0.004 + 0.002 * length(F.camPos.xyz - p)); if (isGun(d)) { o = ahead(); }
    if ((mode & 2u) != 0u && dot(n, F.sunDir.xyz) > 0) { out.a = select(0.0, 1.0, trace(o, F.sunDir.xyz, 100, true).tri == 0xffffffffu); }
    if ((mode & 1u) != 0u && g.z < 0.35) {
      var w = 1.0; var c = vec3f(0); var ro = o; var rd = reflect(-V, n);
      for (var b = 0; b < i32(P.a.z); b++) { let l = look(ro, rd); let again = l.hit && l.rough < 0.1 && l.f0 > 0.5 && b < i32(P.a.z) - 1; if (!again) { c += w * l.color; break; } w *= 0.8; rd = reflect(rd, l.n); ro = l.pos + l.n * 0.01; } // mirrors in mirrors
      out = vec4f(c, out.a);
    }
  }
  textureStore(result, id.xy, out); textureStore(cost, id.xy, vec4f(f32(boxTests), f32(triTests), 0, 1));
  if ((id.x & 3u) == 0u && (id.y & 3u) == 0u && boxTests > 0u) { atomicAdd(&stats[0], 1u); atomicAdd(&stats[1], boxTests); atomicAdd(&stats[2], triTests); }
}
`;
SRC.gi = /* wgsl */`// Compute shader: bounced light for every pixel, a few random rays at a time.
@group(2) @binding(0) var depthTex: texture_depth_2d;
@group(2) @binding(1) var normalTex: texture_2d<f32>;
@group(2) @binding(2) var result: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) { // P.a: job, robots root, rays, pixel step   P.b: first and last bounce
  let step = u32(P.a.w); let px = id.xy * step; if (any(vec2f(px) >= F.screen.xy)) { return; } let d = textureLoad(depthTex, px, 0); if (d == F.z.z) { textureStore(result, id.xy, vec4f(0, 0, 0, 1)); return; }
  let p = worldAt((vec2f(px) + 0.5) * F.screen.zw, d); let n = readNormal(textureLoad(normalTex, px, 0)); var o = p + n * (0.01 + 0.002 * distance(p, F.camPos.xyz)); if (isGun(d)) { o = ahead(); } var s = px.x * 1973u + px.y * 9277u + u32(F.jitter.z) * 26699u; var sum = vec3f(0); let rays = u32(P.a.z);
  for (var r = 0u; r < rays; r++) {
    if (P.a.x < 0.5) { sum += min(path(o, aroundNormal(n, &s), i32(P.b.x), i32(P.b.y), &s), vec3f(8)); }
    else { // area light: aim each ray at a different point on the tube, and count how many arrive
      let t = (f32(r) + rnd(&s)) / f32(rays); let a = rnd(&s) * 2 * PI; let z = rnd(&s) * 2 - 1; let q = mix(F.tubeA.xyz, F.tubeB.xyz, t) + vec3f(sqrt(1 - z * z) * cos(a), sqrt(1 - z * z) * sin(a), z) * F.tubeA.w; let v = q - o; let far = length(v);
      if (dot(v, n) > 0) { sum += vec3f(select(0.0, 1.0, trace(o, v / far, far - 0.02, true).tri == 0xffffffffu)); }
    }
  }
  textureStore(result, id.xy, vec4f(sum / f32(rays), 1));
}
`;
SRC.bake = /* wgsl */`// Compute shader: fill the lightmap and the light probes, adding a few rays per texel each frame.
@group(2) @binding(0) var<storage, read_write> store: array<vec4f>;
const LO = vec3f(-29.8, 0, 13.3); const HI = vec3f(-19.3, 3.8, 24.7);
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) { // P.a: probes only, robots root, rays, keep fraction   P.b: first and last bounce
  let i = id.x; var s = i * 9781u + u32(F.jitter.z) * 6271u; let rays = u32(P.a.z); let f = i32(P.b.x); let l = i32(P.b.y);
  if (i < 13824u) {
    if (P.a.x > 0.5) { return; } let face = i / 2304u; let uv = (vec2f(f32(i % 48u), f32((i / 48u) % 48u)) + 0.5) / 48; let side = f32(face & 1u); let axis = face / 2u; var q = vec3f(side, uv.y, uv.x); if (axis == 1u) { q = vec3f(uv.x, side, uv.y); } if (axis == 2u) { q = vec3f(uv, side); }
    var n = vec3f(0); n[axis] = 1 - 2 * side; let p = mix(LO, HI, q) + n * 0.02; var sum = vec3f(0); for (var r = 0u; r < rays; r++) { sum += min(path(p, aroundNormal(n, &s), f, l, &s), vec3f(12)); }
    store[i] = store[i] * P.a.w + vec4f(sum, f32(rays)); return;
  }
  let k = i - 13824u; if (k >= 256u) { return; } let c = vec3u(k % 8u, (k / 8u) % 4u, k / 32u); let p = mix(LO, HI, (vec3f(c) + 0.5) / vec3f(8, 4, 8)); var R = vec4f(0); var G = vec4f(0); var B = vec4f(0); let many = rays * 6u;
  for (var r = 0u; r < many; r++) { let z = rnd(&s) * 2 - 1; let a = rnd(&s) * 2 * PI; let d = vec3f(sqrt(1 - z * z) * vec2f(cos(a), sin(a)), z); let v = min(path(p, d, f, l, &s), vec3f(12)); let sh = vec4f(1, d); R += sh * v.r; G += sh * v.g; B += sh * v.b; }
  let at = 13824u + k * 4u; let keep = P.a.w; store[at] = store[at] * keep + R; store[at + 1u] = store[at + 1u] * keep + G; store[at + 2u] = store[at + 2u] * keep + B; store[at + 3u] = store[at + 3u] * keep + vec4f(f32(many));
}
`;
SRC.probe = /* wgsl */`// Compute shader: photograph the level in all six directions from one point.
@group(2) @binding(0) var faces: texture_storage_2d_array<rgba16float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let u = (vec2f(id.xy) + 0.5) / 128 * 2 - 1; let d = array<vec3f, 6>(vec3f(1, -u.y, -u.x), vec3f(-1, -u.y, u.x), vec3f(u.x, 1, u.y), vec3f(u.x, -1, -u.y), vec3f(u.x, -u.y, 1), vec3f(-u.x, -u.y, -1))[id.z];
  textureStore(faces, id.xy, id.z, vec4f(look(F.probe.xyz, normalize(d)).color, 1));
}
`;
SRC.settle = /* wgsl */`// Random rays are noisy. Reuse last frame's answer for the same surface and fold the new rays in.
@group(1) @binding(0) var fresh: texture_2d<f32>;
@group(1) @binding(1) var historyTex: texture_2d<f32>;
@group(1) @binding(2) var velocityTex: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { // P.a: history valid, most frames to remember
  let now = textureLoad(fresh, vec2i(i.pos.xy), 0).rgb; if (P.a.x < 0.5) { return vec4f(now, 1); }
  let v = textureSampleLevel(velocityTex, samp, i.uv, 0).xy; let uv = i.uv - v; if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return vec4f(now, 1); }
  let old = textureSampleLevel(historyTex, samp, uv, 0); let n = min(old.a + 1, select(P.a.y, min(P.a.y, 12.0), length(v) > 0.0008)); return vec4f(mix(old.rgb, now, 1 / n), n);
}
`;
SRC.smoothlight = /* wgsl */`// Blur the noise away, but only between pixels on the same surface.
@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var depthTex: texture_depth_2d;
@group(1) @binding(2) var normalTex: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { // P.a: step in pixels
  let size = vec2f(textureDimensions(src)); let at = vec2i(i.uv * F.screen.xy); let z = viewDepth(textureLoad(depthTex, at, 0)); let n = readNormal(textureLoad(normalTex, at, 0)); var sum = vec3f(0); var w = 0.0;
  for (var y = -2; y <= 2; y++) { for (var x = -2; x <= 2; x++) { let uv = clamp(i.uv + vec2f(f32(x), f32(y)) * P.a.x / size, vec2f(0), vec2f(0.9999)); let q = vec2i(uv * F.screen.xy); let zq = viewDepth(textureLoad(depthTex, q, 0)); let nq = readNormal(textureLoad(normalTex, q, 0));
    let k = exp(-f32(x * x + y * y) * 0.3) * pow(max(dot(n, nq), 0), 24) * exp(-abs(zq - z) / (0.02 * z + 0.02)) + 1e-5; sum += textureLoad(src, vec2i(uv * size), 0).rgb * k; w += k; } }
  return vec4f(sum / w, 1);
}
`;
SRC.fog = /* wgsl */`// Volumetric light: walk along the view ray and ask at every step whether light reaches that bit of air.
@group(1) @binding(0) var depthTex: texture_depth_2d;
@group(1) @binding(1) var shadowMap: texture_depth_2d_array;
@group(1) @binding(2) var spotMap: texture_depth_2d_array;
@group(1) @binding(3) var cmpS: sampler_comparison;
@group(1) @binding(4) var<storage, read> lamps: array<vec4f>;    // position and reach, then color
override CASCADES: u32 = 3;
override SUN: bool = true;        // each part of the job can be taken out
override SUN_SHADOW: bool = true;
override SKYLIGHT: bool = true;
override TORCH: bool = true;
override LAMPS: bool = false;
override FORWARD: bool = true;
override HIDE: bool = true;
override WISPS: bool = false;
override CLOUDS: bool = false;
override LOOK: u32 = 0;           // 1 how thick, 2 how much sun, 3 how much gets through, 4 the steps
fn sunAt(p: vec3f) -> f32 { let d = dot(p - F.cullPos.xyz, F.cullFwd.xyz); var c = 0u; for (var i = 0u; i < CASCADES - 1u; i++) { if (d > F.splits[i]) { c = i + 1u; } } let q = F.cascade[c] * vec4f(p, 1); let uv = vec2f(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5); if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return 1; } return textureSampleCompareLevel(shadowMap, cmpS, uv, c, q.z - 0.0004); }
fn torchAt(p: vec3f) -> f32 { if (F.flashPos.w < 0.5) { return 0; } let d = F.flashPos.xyz - p; let r2 = dot(d, d); let cone = smoothstep(0.90, 0.97, dot(-d / sqrt(r2), F.flashDir.xyz)); if (cone <= 0) { return 0; } var vis = 1.0; if (F.gi.w > 0.5) { let q = F.spot[0] * vec4f(p, 1); vis = textureSampleCompareLevel(spotMap, cmpS, vec2f(q.x / q.w * 0.5 + 0.5, 0.5 - q.y / q.w * 0.5), 0, q.z / q.w - 0.0003); } return cone * vis * 14 / (r2 + 1.5); }
fn phase(c: f32, g: f32) -> f32 { return (1 - g * g) / (4 * PI * pow(1 + g * g - 2 * g * c, 1.5)); }       // air scatters mostly forward
fn h3(p: vec3f) -> f32 { var q = fract(p * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
fn puff(p: vec3f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3 - 2 * f); let e = vec2f(0, 1); return mix(mix(mix(h3(i), h3(i + e.yxx), u.x), mix(h3(i + e.xyx), h3(i + e.yyx), u.x), u.y), mix(mix(h3(i + e.xxy), h3(i + e.yxy), u.x), mix(h3(i + e.xyy), h3(i + 1), u.x), u.y), u.z); }
fn wisps(p: vec3f) -> f32 { let q = p / F.air[0].w + vec3f(F.camPos.w * F.air[1].y, 0, F.camPos.w * F.air[1].y * 0.4); return puff(q) * 0.65 + puff(q * 2.7 + 9) * 0.35; }
fn density(p: vec3f) -> f32 {
  var thick = F.fog.x * (0.35 + 0.65 * exp(-max(p.y, 0) * F.air[0].y)) * select(1.0, 5.0, F.fog.w >= 0);
  if (WISPS) { thick *= mix(1.0, pow(wisps(p), 3) * 6, F.air[0].z); }
  if (CLOUDS) { for (var k = 0; k < i32(F.air[1].x); k++) { let c = F.air[2 + k]; let d = length(p - c.xyz) / c.w; if (d < 1) { let n = puff((p - c.xyz) * 2.2 / max(c.w, 0.4) + f32(k) * 7 + F.camPos.w * 0.15); thick += smoothstep(1.0, 0.45, d + (n - 0.5) * 0.7) * 2.6; } } }
  return thick;
}
fn lampAir(p: vec3f, ray: vec3f) -> vec3f { var sum = vec3f(0); for (var k = 0; k < i32(F.air[1].z); k++) { let l = lamps[k * 2]; let d = l.xyz - p; let r2 = dot(d, d); let w = max(1 - r2 / (l.w * l.w), 0); sum += lamps[k * 2 + 1].rgb * w * w / (r2 + 0.08); } return sum * 0.05; }
@fragment fn fs(i: FS) -> @location(0) vec4f {
  let d = textureLoad(depthTex, vec2i(i.uv * F.screen.xy), 0); let world = worldAt(i.uv, select(d, mix(0.5, F.z.z, 0.98), d == F.z.z)); var ray = world - F.camPos.xyz; let whole = length(ray); ray /= whole; let far = min(select(whole, 60.0, d == F.z.z), 60.0);
  let steps = i32(F.fog.y); let noise = select(0.5, hash(i.pos.xy + F.jitter.w * 5.588), P.a.x > 0.5); var clear = 1.0; var light = vec3f(0); let toward = select(1 / (4 * PI), phase(dot(ray, F.sunDir.xyz), F.fog.z), FORWARD); var before = 0.0; var thickest = 0.0; var sunny = 0.0; var band = vec3f(0); var ran = 0.0;
  for (var k = 0; k < steps; k++) {
    let t1 = far * pow((f32(k) + 1) / f32(steps), F.air[0].x); let dt = t1 - before; let t = before + dt * noise; before = t1; let p = F.camPos.xyz + ray * t; if (F.fog.w >= 0 && abs(t - F.fog.w) > 0.6) { continue; }
    let thick = density(p); let lost = exp(-thick * dt); var sunlit = 0.0; var air = vec3f(0);
    if (SUN) { sunlit = 1.0; if (SUN_SHADOW) { sunlit = sunAt(p); } air += F.sunColor.rgb * F.sunDir.w * sunlit * toward * 5; }
    if (SKYLIGHT) { air += F.sunColor.w * vec3f(0.5, 0.58, 0.7) * 0.22; }
    if (TORCH) { air += vec3f(1, 0.95, 0.85) * torchAt(p) * phase(dot(ray, -normalize(F.flashPos.xyz - p + 1e-4)) * -1, 0.3) * 6; }
    if (LAMPS) { air += lampAir(p, ray); }
    let glow = air;
    light += clear * (1 - lost) * glow; if (HIDE) { clear *= lost; }
    if (LOOK > 0u) { thickest += thick * dt; sunny += sunlit; ran += 1; band = 0.3 + 0.6 * vec3f(f32(k % 2), f32(k % 3) / 2, 1 - f32(k % 2)); }
  }
  if (LOOK == 1u) { return vec4f(vec3f(1 - exp(-thickest)) * vec3f(1.0, 0.72, 0.4), 1); }
  if (LOOK == 2u) { return vec4f(vec3f(sunny / max(ran, 1)) * vec3f(1.0, 0.9, 0.6), 1); }
  if (LOOK == 3u) { return vec4f(vec3f(clear), 1); }
  if (LOOK == 4u) { return vec4f(band, 1); }
  return vec4f(light, 1 - clear);
}
`;
const SHOWFN = /* wgsl */`fn show(v: vec4f, z: f32) -> vec3f {
  switch (u32(P.a.x)) {
    case 1u: { let c = max(v.rgb, vec3f(0)) * F.terms.w; return pow(clamp(c, vec3f(0), vec3f(1)), vec3f(1 / 2.2)); }
    case 2u: { if (z == F.z.z) { return vec3f(0.55, 0.62, 0.7); } return vec3f(1 - pow(clamp(viewDepth(z) / 45, 0, 1), 0.45)); }
    case 3u: { return vec3f(z); }
    case 4u: { return readNormal(v) * 0.5 + 0.5; }
    case 5u: { return vec3f(0.5 + v.x * 12, 0.5 + v.y * 12, 0.5); }
    case 6u: { return vec3f(v.r); }
    case 7u: { return heat(v.r / P.a.y); }
    case 8u: { return vec3f(v.b); }
    case 9u: { return heat((v.r + v.g) / P.a.y); }
    case 10u: { if (v.r <= 0) { return vec3f(0.05); } return vec3f(0.35, 0.75, 1) * (0.2 + 0.8 * exp(-0.12 * v.r)) * (0.7 + 0.3 * abs(fract(v.r * 5) * 2 - 1)); } // meters to the water, with rings
    default: { return v.rgb; }
  }
}
`;
SRC.show = SHOWFN + /* wgsl */`// Draws any intermediate texture to the screen.
@group(1) @binding(0) var t: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(show(textureLoad(t, vec2i(i.uv * vec2f(textureDimensions(t))), 0), 0), 1); }
`;
SRC.showDepth = SHOWFN + /* wgsl */`@group(1) @binding(0) var t: texture_depth_2d;
@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(show(vec4f(0), textureLoad(t, vec2i(i.uv * vec2f(textureDimensions(t))), 0)), 1); }
`;
SRC.showShadow = SHOWFN + /* wgsl */`@group(1) @binding(0) var t: texture_depth_2d_array;
@fragment fn fs(i: FS) -> @location(0) vec4f {   // each cascade's map, side by side and square
  let n = u32(P.a.y); let aspect = F.outSize.x / F.outSize.y; let cols = select(2.0, 1.0, n == 1u); let rows = select(2.0, 1.0, n <= 2u); let cell = min(aspect / cols, 1 / rows) * 0.94;
  let q = (vec2f(i.uv.x * aspect, i.uv.y) - vec2f(aspect - cols * cell, 1 - rows * cell) / 2) / cell; let c = floor(q); let k = u32(c.y * cols + c.x);
  if (any(q < vec2f(0)) || q.x >= cols || q.y >= rows || k >= n) { return vec4f(0.06, 0.06, 0.07, 1); } let f = fract(q); if (any(f < vec2f(0.01)) || any(f > vec2f(0.99))) { return vec4f(0.06, 0.06, 0.07, 1); }
  let z = textureLoad(t, vec2i(f * vec2f(textureDimensions(t))), k, 0); return vec4f(vec3f(select(0.3 + (1 - z) * 0.9, 0.1, z == 1)), 1);
}
`;
SRC.present = /* wgsl */`// Splits the screen between "off" (left) and "on" (right).
@group(1) @binding(0) var left: texture_2d<f32>;
@group(1) @binding(1) var right: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f {   // P.a: split position, divider half width in uv, mode, dim
  let l = textureSampleLevel(left, samp, i.uv, 0); let r = textureSampleLevel(right, samp, i.uv, 0);
  if (P.a.z > 0.5) { return vec4f(heat(length(l.rgb - r.rgb) * 3), 1); }          // difference view
  if (abs(i.uv.x - P.a.x) < P.a.y) { return vec4f(1); }
  return select(l, r, i.uv.x > P.a.x);
}
`;
SRC.lines = /* wgsl */`// Debug lines: camera frustums, bounding boxes, rays. Faint where something is in front.
@group(1) @binding(0) var depthTex: texture_depth_2d;
struct LV { @builtin(position) pos: vec4f, @location(0) color: vec4f };
@vertex fn vs(@location(0) p: vec3f, @location(1) c: vec4f) -> LV { return LV(F.cleanViewProj * vec4f(p, 1), c); }
@fragment fn fs(i: LV) -> @location(0) vec4f {
  let d = textureLoad(depthTex, vec2i(i.pos.xy * F.outSize.zw * F.screen.xy), 0); let hidden = viewDepth(d) < viewDepth(i.pos.z) - 0.02 && d != F.z.z;
  return vec4f(i.color.rgb, i.color.a * select(1.0, 0.28, hidden));
}
`;
SRC.occlusion = /* wgsl */`// Draws invisible boxes and asks the GPU whether any pixel of each would have shown.
@vertex fn vs(@builtin(vertex_index) v: u32, @location(0) lo: vec3f, @location(1) hi: vec3f) -> @builtin(position) vec4f {
  let k = array<u32, 36>(0,2,1,1,2,3, 4,5,6,5,7,6, 0,1,4,1,5,4, 2,6,3,3,6,7, 0,4,2,2,4,6, 1,3,5,3,7,5)[v];
  return F.cleanViewProj * vec4f(select(lo, hi, vec3<bool>((k & 1u) != 0u, (k & 2u) != 0u, (k & 4u) != 0u)), 1);
}
`;
SRC.remix = /* wgsl */`// Playground: play with the finished picture. Every effect here is a few lines of arithmetic.
@group(1) @binding(0) var src: texture_2d<f32>;
@group(1) @binding(1) var depthTex: texture_depth_2d;
fn far(uv: vec2f) -> f32 { return viewDepth(textureLoad(depthTex, vec2i(clamp(uv, vec2f(0), vec2f(0.999)) * F.screen.xy), 0)); }
@fragment fn fs(i: FS) -> @location(0) vec4f { // P.a: pixel size, color steps, mirrors, outline   P.b: old TV, heat camera, hue, waves
  var uv = i.uv; let aspect = F.outSize.x / F.outSize.y; let t = F.camPos.w;
  if (P.b.w > 0) { uv += vec2f(sin(uv.y * 18 + t * 2), cos(uv.x * 14 + t * 1.6)) * 0.012 * P.b.w; }
  if (P.a.z > 1) { // kaleidoscope: fold the angle around the center
    var q = (uv - 0.5) * vec2f(aspect, 1); let seg = PI / P.a.z; var a = atan2(q.y, q.x); a = abs((a + 100 * seg) % (2 * seg) - seg); q = vec2f(cos(a), sin(a)) * length(q); uv = abs(fract((q / vec2f(aspect, 1) + 0.5) * 0.5) * 2 - 1); uv = 1 - uv;
  }
  if (P.b.x > 0) { let q = uv * 2 - 1; uv = (q * (1 + 0.10 * P.b.x * dot(q.yx, q.yx))) * 0.5 + 0.5; if (any(uv < vec2f(0)) || any(uv > vec2f(1))) { return vec4f(0, 0, 0, 1); } }
  if (P.a.x > 1) { let g = F.outSize.xy / P.a.x; uv = (floor(uv * g) + 0.5) / g; }
  var c = textureSampleLevel(src, samp, uv, 0).rgb;
  if (P.b.x > 0) { let s = 0.0025 * P.b.x; c = vec3f(textureSampleLevel(src, samp, uv + vec2f(s, 0), 0).r, c.g, textureSampleLevel(src, samp, uv - vec2f(s, 0), 0).b); c *= 1 - 0.25 * P.b.x * (0.5 + 0.5 * sin(uv.y * F.outSize.y * 1.6)); }
  if (P.b.y > 0) { let l = dot(c, vec3f(0.299, 0.587, 0.114)); c = mix(c, clamp(abs(fract(vec3f(0.72 - l * 0.72) + vec3f(0, 0.667, 0.333)) * 6 - 3) - 1, vec3f(0), vec3f(1)), P.b.y); }
  if (P.b.z > 0) { let a = P.b.z * 2 * PI; let k = vec3f(0.57735); c = clamp(c * cos(a) + cross(k, c) * sin(a) + k * dot(k, c) * (1 - cos(a)), vec3f(0), vec3f(1)); }
  if (P.a.y > 1) { c = floor(c * P.a.y + 0.5) / P.a.y; }
  if (P.a.w > 0) { let e = max(vec2f(1.5) / F.outSize.xy, 1 / F.screen.xy); let z = far(uv); let d = abs(far(uv + vec2f(e.x, 0)) + far(uv - vec2f(e.x, 0)) - 2 * z) + abs(far(uv + vec2f(0, e.y)) + far(uv - vec2f(0, e.y)) - 2 * z); c = mix(c, vec3f(0.02), smoothstep(0.02, 0.06, d / z) * P.a.w); }
  return vec4f(c, 1);
}
`;
SRC.reduce = /* wgsl */`// Adds up a texture so the CPU can read one number back.
@group(1) @binding(0) var a: texture_2d<f32>;
@group(1) @binding(1) var b: texture_2d<f32>;
@group(1) @binding(2) var<storage, read_write> sums: array<atomic<u32>, 4>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(a); if (any(id.xy >= size)) { return; }
  if (P.a.x > 1.5) { if ((id.x & 3u) == 0u && (id.y & 3u) == 0u) { let l = dot(textureLoad(a, id.xy, 0).rgb, vec3f(0.2126, 0.7152, 0.0722)); atomicAdd(&sums[0], u32((clamp(log2(max(l, 1e-4)), -10, 6) + 10) * 256)); atomicAdd(&sums[1], 1u); } return; } // average brightness, in stops
  if (P.a.x < 0.5) { atomicAdd(&sums[0], u32(textureLoad(a, id.xy, 0).r + 0.5)); atomicAdd(&sums[1], 1u); return; } // overdraw
  if (any(id.xy * 8u + 7u >= size)) { return; }                                  // image match: compare 8x8 blocks
  var ma = 0.0; var mb = 0.0; var va = 0.0; var vb = 0.0; var cov = 0.0; let k = vec3f(0.299, 0.587, 0.114);
  for (var y = 0u; y < 8u; y++) { for (var x = 0u; x < 8u; x++) { let p = id.xy * 8u + vec2u(x, y); let u = dot(textureLoad(a, p, 0).rgb, k); let v = dot(textureLoad(b, p, 0).rgb, k); ma += u; mb += v; va += u * u; vb += v * v; cov += u * v; } }
  ma /= 64; mb /= 64; va = va / 64 - ma * ma; vb = vb / 64 - mb * mb; cov = cov / 64 - ma * mb;
  let ssim = (2 * ma * mb + 0.0001) * (2 * cov + 0.0009) / ((ma * ma + mb * mb + 0.0001) * (va + vb + 0.0009));
  atomicAdd(&sums[0], u32(clamp(ssim, 0, 1) * 4096)); atomicAdd(&sums[1], 1u);
}
`;
SRC.mip = /* wgsl */`@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@fragment fn fs(i: FS) -> @location(0) vec4f { return textureSampleLevel(src, samp, i.uv, 0); }
`;
SRC.texgen = /* wgsl */`// Paints every texture in the level from math: a height field becomes color, normals and roughness.
@group(0) @binding(0) var colorOut: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(1) var normalOut: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(2) var ormOut: texture_storage_2d_array<rgba8unorm, write>;
fn h2(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn vn(p: vec2f, w: f32) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3 - 2 * f); let a = (i % w + w) % w; let b = (i + 1) % w; return mix(mix(h2(a), h2(vec2f(b.x, a.y)), u.x), mix(h2(vec2f(a.x, b.y)), h2(b), u.x), u.y); }
fn fbm(p: vec2f, f0: f32) -> f32 { var s = 0.0; var a = 0.5; var f = f0; for (var i = 0; i < 5; i++) { s += a * vn(p * f, f); a *= 0.5; f *= 2; } return s; }
fn groove(x: f32, w: f32) -> f32 { return smoothstep(0, w, min(fract(x), 1 - fract(x))); }
struct Tex { h: f32, c: vec3f, r: f32, m: f32 };
fn tex(uv: vec2f, k: u32) -> Tex {
  let n = fbm(uv, 4); let g = fbm(uv + 0.37, 32);
  switch (k) {
    case 0u: { let j = groove(uv.x, 0.008) * groove(uv.y, 0.008); let c = 0.42 + n * 0.22 + (g - 0.5) * 0.12; return Tex(j * 0.5 + g * 0.10 + n * 0.1, vec3f(c, c * 0.985, c * 0.95) * mix(0.55, 1.0, j), 0.52 + g * 0.2, 0); }        // poured concrete
    case 1u: { let row = floor(uv.y * 8); let x = uv.x * 4 + 0.5 * (row % 2); let j = groove(x, 0.035) * groove(uv.y * 8, 0.07); let t = h2(vec2f(floor(x) % 4, row)); let c = mix(vec3f(0.5, 0.49, 0.47), mix(vec3f(0.62, 0.60, 0.57), vec3f(0.74, 0.72, 0.68), t), j); return Tex(j + g * 0.12, c * (0.85 + g * 0.3), 0.55 + 0.1 * (1 - j), 0); } // block wall
    case 2u: { let e = min(min(uv.x, 1 - uv.x), min(uv.y, 1 - uv.y)); let frame = smoothstep(0.10, 0.085, e); let dg = smoothstep(0.06, 0.045, abs(uv.x - uv.y)); let pl = groove(uv.y * 5, 0.05); let hgt = max(max(frame, dg) , 0.45 * pl); let scratch = smoothstep(0.62, 0.7, g); return Tex(hgt + g * 0.05, mix(vec3f(0.82), vec3f(0.5), scratch * 0.5) * (0.75 + 0.25 * n) * mix(0.8, 1.0, max(frame, dg)), 0.38 + 0.25 * scratch, 0); } // crate
    case 3u: { let p = uv * 8; let a = abs(fract(p.x + p.y) - 0.5) + 1.8 * abs(fract(p.x - p.y) - 0.5) ; let alt = (floor(p.x + p.y) + floor(p.x - p.y)) % 2; let b = smoothstep(0.34, 0.24, a); return Tex(b * 0.5 + g * 0.03, vec3f(0.62 + 0.1 * n), 0.32 + g * 0.2, 1); }              // tread plate
    case 4u: { let c = (floor(uv.x * 8) + floor(uv.y * 8)) % 2; let j = groove(uv.x * 8, 0.02) * groove(uv.y * 8, 0.02); return Tex(j, mix(vec3f(0.12), vec3f(0.78), c) * (0.9 + 0.2 * g), 0.3 + 0.1 * g, 0); }                                          // checker tiles
    case 5u: { return Tex(0.5 + 0.02 * g, vec3f(0.92), 0.6, 1); }                                                                                                               // smooth paint
    case 6u: { let s = smoothstep(0.47, 0.5, abs(fract((uv.x + uv.y) * 4) - 0.5) + 0.23); let w = smoothstep(0.58, 0.68, g); return Tex(0.5 + g * 0.05, mix(mix(vec3f(0.85, 0.09, 0.05), vec3f(0.88), s), vec3f(0.35), w * 0.4), 0.45 + 0.2 * w, 0); } // red and white stripes
    default: { let u = fract(uv * 24) - 0.5; let d = smoothstep(0.35, 0.2, length(u)); return Tex(d, vec3f(0.5 + 0.1 * g), 0.62, 0); }                                         // rubber grip
  }
}
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let N = f32(textureDimensions(colorOut).x); let uv = (vec2f(id.xy) + 0.5) / N; let t = tex(uv, id.z); let e = 1 / N;
  let dx = tex(fract(uv + vec2f(e, 0)), id.z).h - tex(fract(uv - vec2f(e, 0) + 1), id.z).h; let dy = tex(fract(uv + vec2f(0, e)), id.z).h - tex(fract(uv - vec2f(0, e) + 1), id.z).h;
  let n = normalize(vec3f(-dx * 2.2, dy * 2.2, 1)); let cav = clamp(0.55 + t.h * 0.6, 0, 1);
  textureStore(colorOut, id.xy, id.z, vec4f(pow(clamp(t.c, vec3f(0), vec3f(1)), vec3f(1.15)), 1)); textureStore(normalOut, id.xy, id.z, vec4f(n * 0.5 + 0.5, 1)); textureStore(ormOut, id.xy, id.z, vec4f(cav, t.r, t.m, 1));
}
`;
SRC.glowadd = /* wgsl */`// Free play: lays the glow over the picture as a step of its own, for when the tone curve does not come right after it.
@group(1) @binding(0) var layer: texture_2d<f32>;
@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(textureSampleLevel(layer, samp, i.uv, 0).rgb * P.a.x, 0); }
`;
SRC.sheet = /* wgsl */`// Free play: the pictures of all stages as big sheets that stand in the arena. P.a: place in the atlas, P.b: opacity, kind, crosshair
@group(1) @binding(0) var atlas: texture_2d<f32>;
struct SheetOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) k: u32) -> SheetOut {
  let q = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[k];
  if (P.b.y > 1.5) { return SheetOut(vec4f(q * 2 - 1, 0, 1), q); } return SheetOut(P.vp * vec4f(q.x - 0.5, 0.5 - q.y, 0, 1), q);
}
@fragment fn fs(i: SheetOut) -> @location(0) vec4f {
  if (P.b.y > 1.5) { return vec4f(0.02, 0.025, 0.024, 1) * P.b.x; }
  let half = 0.5 / vec2f(textureDimensions(atlas)); let c = textureSampleLevel(atlas, samp, clamp(P.a.xy + i.uv * P.a.zw, P.a.xy + half, P.a.xy + P.a.zw - half), 0).rgb;
  let e = min(i.uv, 1 - i.uv) * vec2f(1.7778, 1); let rim = step(min(e.x, e.y), 0.008); let edge = select(vec3f(0.55), vec3f(1, 0.54, 0.24), P.b.y > 0.5);
  return vec4f(mix(c, edge, rim), 1) * P.b.x;
}
`;
SRC.glass = /* wgsl */`// Free play: a flat thing in the arena that shows a picture. P.a: kind, fade, two lenses, hidden parts still show   P.b: part of the picture
@group(1) @binding(0) var pic: texture_2d<f32>;
@group(1) @binding(1) var depthTex: texture_depth_2d;
struct GlassOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) k: u32) -> GlassOut {
  let q = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1))[k]; return GlassOut(P.vp * vec4f(q.x - 0.5, 0.5 - q.y, 0, 1), q);
}
@fragment fn fs(i: GlassOut) -> @location(0) vec4f {
  let at = i.pos.xy * F.outSize.zw; let d = textureLoad(depthTex, vec2i(at * F.screen.xy), 0); let wall = select(viewDepth(d), 1e9, d == F.z.z);
  if (wall < viewDepth(i.pos.z) - 0.015 && P.a.w < 0.5) { discard; }
  if (P.a.x < 0.5) {   // a lens: show the other picture at exactly the same place on the screen
    let r = length(i.uv - 0.5) * 2; if (r > 1) { discard; }
    if (P.a.z > 0.5) { // only where the line of sight also goes through the second lens
      let h = P.c * vec4f(at.x * 2 - 1, 1 - at.y * 2, 1, 0); if (h.z <= 0 || length(h.xy / h.z) > 0.5 || wall < 1 / h.z - 0.015) { discard; }
    }
    return vec4f(textureSampleLevel(pic, samp, at, 0).rgb * (1 - 0.35 * smoothstep(0.93, 1.0, r)), 1);
  }
  let c = textureSampleLevel(pic, samp, P.b.xy + i.uv * P.b.zw, 0).rgb; return vec4f(c, 1) * P.a.y;
}
`;

SRC.water = /* wgsl */`// Free play: water made of balls. First draw only their distances, then blur those into a skin, then light the skin.
@group(1) @binding(0) var<storage, read> balls: array<vec4f>;   // place, and how fast it is
@group(1) @binding(1) var sceneDepth: texture_depth_2d;
@group(1) @binding(0) var distTex: texture_2d<f32>;             // meters to the water, 0 = no water
@group(1) @binding(1) var thickTex: texture_2d<f32>;
@group(1) @binding(2) var colorTex: texture_2d<f32>;
@group(1) @binding(3) var depthTex: texture_depth_2d;
struct Dot { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) far: f32 };
@vertex fn vsDots(@builtin(vertex_index) k: u32, @builtin(instance_index) n: u32) -> Dot {   // P.a: size of a ball, full size / size of this picture
  let q = array<vec2f, 6>(vec2f(-1, -1), vec2f(1, -1), vec2f(-1, 1), vec2f(-1, 1), vec2f(1, -1), vec2f(1, 1))[k];
  let p = F.view * vec4f(balls[n].xyz, 1); return Dot(F.proj * vec4f(p.xy + q * P.a.x, p.z, 1), q, -p.z);
}
struct Near { @location(0) dist: vec4f, @builtin(frag_depth) z: f32 };
fn wallAt(pos: vec2f) -> f32 { let d = textureLoad(sceneDepth, vec2i(pos * P.a.y), 0); return select(viewDepth(d), 1e9, d == F.z.z); }
@fragment fn fsDots(i: Dot) -> Near {        // a flat square that pretends to be a ball
  let r2 = dot(i.uv, i.uv); if (r2 > 1) { discard; }
  let d = i.far - sqrt(1 - r2) * P.a.x; if (d < 0.06 || d > wallAt(i.pos.xy)) { discard; }
  return Near(vec4f(d, 0, 0, 1), F.proj[3][2] / d - F.proj[2][2]);
}
@fragment fn fsThick(i: Dot) -> @location(0) vec4f {   // every ball adds the length of the way through it
  let r2 = dot(i.uv, i.uv); if (r2 > 1 || i.far > wallAt(i.pos.xy)) { discard; } return vec4f(sqrt(1 - r2) * P.a.x * 0.7, 0, 0, 0);
}
@fragment fn fsBlur(i: FS) -> @location(0) vec4f {     // P.a: direction, pixels for one meter at a distance of one meter
  let at = vec2i(i.pos.xy); let d = textureLoad(distTex, at, 0).r; if (d <= 0) { return vec4f(0); }
  let size = vec2i(textureDimensions(distTex)); let reach = clamp(P.a.z * 0.085 / d, 2, 36); let hop = max(1, reach / 9); var sum = d; var all = 1.0;
  for (var s = -1; s <= 1; s += 2) { for (var k = 1; k <= 9; k++) {
    let o = f32(k) * hop; if (o > reach) { break; } let p = at + vec2i(round(P.a.xy * o)) * s; if (any(p < vec2i(0)) || any(p >= size)) { break; }
    let e = textureLoad(distTex, p, 0).r; if (e <= 0) { continue; } let far = (e - d) / 0.07; let w = exp(-2.5 * (o / reach) * (o / reach) - far * far); sum += e * w; all += w;
  } }
  return vec4f(sum / all, 0, 0, 1);
}
fn skinAt(p: vec2i) -> vec3f { let d = textureLoad(distTex, p, 0).r; if (d <= 0) { return vec3f(1e9); } return worldAt((vec2f(p) + 0.5) * F.screen.zw, F.proj[3][2] / d - F.proj[2][2]); }
@fragment fn fsShow(i: FS) -> @location(0) vec4f {     // P.a: see-through, bending, mirror, color
  let under = textureSampleLevel(colorTex, samp, i.uv, 0); let at = vec2i(i.uv * F.screen.xy); let d = textureLoad(distTex, at, 0).r; if (d <= 0) { return under; }
  // which way does the skin face? Compare the place of this pixel with its neighbors
  let p = skinAt(at); let r = skinAt(at + vec2i(1, 0)) - p; let l = p - skinAt(at - vec2i(1, 0)); let u = skinAt(at - vec2i(0, 1)) - p; let b = p - skinAt(at + vec2i(0, 1));
  let dx = select(l, r, dot(r, r) < dot(l, l)); let dy = select(b, u, dot(u, u) < dot(b, b)); let V = normalize(F.camPos.xyz - p);
  var N = normalize(cross(dx, dy)); if (dot(dx, dx) > 1 || dot(dy, dy) > 1) { N = V; } if (dot(N, V) < 0) { N = -N; }
  let deep = textureSampleLevel(thickTex, samp, i.uv, 0).r; let sun = F.sunDir.xyz; let tint = vec3f(0.08, 0.34, 0.5); var c: vec3f;
  if (P.a.x > 0.5) {
    let side = (F.view * vec4f(N, 0)).xy * vec2f(1, -1); var q = i.uv + side * P.a.y * min(deep, 0.5) * 0.35 / d; q = clamp(q, vec2f(0.001), vec2f(0.999));
    let z = textureLoad(depthTex, vec2i(q * F.screen.xy), 0); if (z != F.z.z && viewDepth(z) < d) { q = i.uv; }   // do not bend things into view that stand in front
    c = textureSampleLevel(colorTex, samp, q, 0).rgb * exp(-deep * P.a.w * vec3f(4.2, 1.2, 0.7));                  // red light gets lost first
    c += tint * 0.25 * (1 - exp(-deep * P.a.w)) * (F.sunDir.w * 0.3 * max(sun.y, 0) + F.sunColor.w);
  } else { c = tint * (F.sunColor.rgb * F.sunDir.w * max(dot(N, sun), 0) + F.sunColor.w * (0.35 + 0.3 * N.y)); }
  if (P.a.z > 0.5) { let R = reflect(-V, N); let k = 0.02 + 0.98 * pow(1 - clamp(dot(N, V), 0, 1), 5); c = mix(c, min(sky(R, 0.02), vec3f(12)), k); }
  return vec4f(c, under.a);
}
`;

export const ORIGINAL = { ...SRC };

// Which modules make up each program.
export const PROGRAMS = {
  geo: ['common', 'warp', 'vertex', 'material', 'gbuffer'], shadow: ['common', 'warp', 'vertex'], pull: ['common', 'warp', 'vertex', 'pull'],
  main: ['common', 'sky', 'warp', 'vertex', 'material', 'brdf', 'shadows', 'lamps', 'bounce', 'lights', 'shade', 'main'],
  mainc: ['common', 'sky', 'warp', 'vertex', 'clusterdraw', 'material', 'brdf', 'shadows', 'lamps', 'bounce', 'lights', 'shade', 'main'],
  deferred: ['common', 'sky', 'warp', 'vertex', 'material', 'brdf', 'shadows', 'lamps', 'bounce', 'lights', 'shade', 'deferred'],
};
// Post passes see only the structs from "common" plus their own bindings.
export const TRACED = ['raytrace', 'gi', 'bake', 'probe'];
export const POST = [...TRACED, 'settle', 'smoothlight', 'fog', 'gpucull', 'pyramid', 'fill', 'ssao', 'ssaoblur', 'ssr', 'particles', 'upsample', 'taa', 'bloom', 'tonemap', 'fxaa', 'remix', 'water', 'show', 'showDepth', 'showShadow', 'present', 'lines', 'occlusion', 'reduce', 'glowadd', 'sheet', 'glass'];
const stripBindings = s => s.split('\n').filter(l => !l.startsWith('@group')).join('\n');
// Free play: places in the shaders where the learner can plug in a few lines of code. `at` finds the line, `put` wraps it in a call.
// `pre` and `post` surround the learner's lines, so they can use simple names such as color and place.
const K = i => `let A = F.knob[${i}].x; let B = F.knob[${i}].y; let C = F.knob[${i}].z; let D = F.knob[${i}].w; let time = F.camPos.w; `;
export const HOOKPOINTS = {
  bend: { mod: 'vertex', at: /warp\((\(I\.\w+ \* \w\)\.xyz), (F\.fun\.\w)\)/g, put: 'hookBend(warp($1, $2), $2, I.info.y)', args: 'place0: vec3f, now: f32, flags: u32', out: 'vec3f', in: 'place0', pre: 'if ((flags & 1u) != 0u) { return place0; } var place = place0; let eye = F.cullPos.xyz; ', time: 'now', post: 'return place;' },
  paint: { mod: 'material', at: /s\.world = i\.world; s\.pixel = i\.clip\.xy; s\.depth = i\.clip\.z;\n  return s;/, put: 's.world = i.world; s.pixel = i.clip.xy; s.depth = i.clip.z;\n  return hookPaint(s, i.uv);', args: 's0: Surface, uv: vec2f', out: 'Surface', in: 's0', pre: 'var s = s0; var color = s.albedo; var rough = s.rough; var metal = s.metal; var glow = s.glow; var normal = s.normal; let place = s.world; ', post: 's.albedo = color; s.rough = clamp(rough, 0.02, 1); s.metal = metal; s.glow = glow; s.normal = normalize(normal); return s;' },
  facing: { mod: 'brdf', at: /let nl = (max\([^;]+\));/, put: 'let nl = hookFacing($1, s);', args: 'facing0: f32, s: Surface', out: 'f32', in: 'facing0', pre: 'var facing = facing0; let place = s.world; ', post: 'return facing;' },
  shadow: { mod: 'shade', at: /vis = (sunVisible\(s\.world, s\.geoNormal, s\.pixel\));/, put: 'vis = hookShadow($1, s);', args: 'lit0: f32, s: Surface', out: 'f32', in: 'lit0', pre: 'var lit = lit0; let place = s.world; ', post: 'return lit;' },
  mix: { mod: 'shade', at: /return (ambient \* F\.terms\.x[^;]+);/, put: 'return hookMix($1, ambient * F.terms.x, sun, mirror, points + torch, s);', args: 'color0: vec3f, sky_light: vec3f, sun: vec3f, mirror: vec3f, lamps: vec3f, s: Surface', out: 'vec3f', in: 'color0', pre: 'var color = color0; let place = s.world; let normal = s.normal; let paint = s.albedo; let far = length(place - F.camPos.xyz); ', post: 'return color;' },
  sky: { mod: 'sky', at: /return c \* F\.sunColor\.w;/, put: 'return hookSky(c * F.sunColor.w, d);', args: 'color0: vec3f, dir: vec3f', out: 'vec3f', in: 'color0', pre: 'var color = color0; let sun = F.sunDir.xyz; ', post: 'return color;' },
  creases: { mod: 'ssao', at: /return vec4f\((pow\(clamp[^;]+\))\);/, put: 'return vec4f(hookCreases($1, p));', args: 'open0: f32, place: vec3f', out: 'f32', in: 'open0', pre: 'var open = open0; ', post: 'return open;' },
  air: { mod: 'fog', at: /let thick = ([^;]+);/, put: 'let thick = hookAir($1, p);', args: 'thick0: f32, place: vec3f', out: 'f32', in: 'thick0', pre: 'var thick = thick0; ', post: 'return max(thick, 0);' },
  glow: { mod: 'fog', at: /let glow = ([^;]+);/, put: 'let glow = hookGlow($1, p, t, sunlit);', args: 'color0: vec3f, place: vec3f, far: f32, sunlit: f32', out: 'vec3f', in: 'color0', pre: 'var color = color0; ', post: 'return color;' },
  smoke: { mod: 'particles', at: /if \(a < 0\.003\) \{ discard; \}/, put: 'if (kind == 0u) { let h = hookSmoke(c, a, q.uv); c = h.rgb; a = h.a; }\n  if (a < 0.003) { discard; }', args: 'color0: vec3f, alpha0: f32, uv: vec2f', out: 'vec4f', in: 'vec4f(color0, alpha0)', pre: 'var color = color0; var alpha = alpha0; ', post: 'return vec4f(color, clamp(alpha, 0, 1));' },
  bright: { mod: 'bloom', at: /return vec4f\(c, 1\);\n\}\n@fragment fn fsUp/, put: 'if (P.a.y > 0.5) { c = hookBright(c, i.uv); } return vec4f(c, 1);\n}\n@fragment fn fsUp', args: 'color0: vec3f, uv: vec2f', out: 'vec3f', in: 'color0', pre: 'var color = color0; ', post: 'return max(color, vec3f(0));' },
  curve: { mod: 'tonemap', at: /c = clamp\(c, vec3f\(0\), vec3f\(1\)\); if \(P\.b\.x/, put: 'c = hookCurve(c, i.uv); c = clamp(c, vec3f(0), vec3f(1)); if (P.b.x', args: 'color0: vec3f, uv: vec2f', out: 'vec3f', in: 'color0', pre: 'var color = color0; ', post: 'return color;' },
  last: { mod: 'remix', at: /return vec4f\(c, 1\);\n\}\n$/, put: 'return vec4f(hookLast(c, i.uv), 1);\n}\nfn look(uv: vec2f) -> vec3f { return textureSampleLevel(src, samp, uv, 0).rgb; }\n', args: 'color0: vec3f, uv: vec2f', out: 'vec3f', in: 'color0', pre: 'var color = color0; let pixel = 1 / F.outSize.xy; let wide = F.outSize.x / F.outSize.y; ', post: 'return color;' },
};
Object.keys(HOOKPOINTS).forEach((k, i) => { HOOKPOINTS[k].n = i; HOOKPOINTS[k].fn = 'hook' + k[0].toUpperCase() + k.slice(1); });
export const HOOKS = {}; // name -> the lines that are plugged in right now
const KIT = `override HOOKED: bool = true;
fn hk1(p: vec3f) -> f32 { var q = fract(p * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
fn blobs(p: vec3f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3 - 2 * f); let e = vec2f(0, 1); return mix(mix(mix(hk1(i), hk1(i + e.yxx), u.x), mix(hk1(i + e.xyx), hk1(i + e.yyx), u.x), u.y), mix(mix(hk1(i + e.xxy), hk1(i + e.yxy), u.x), mix(hk1(i + e.xyy), hk1(i + 1), u.x), u.y), u.z); }
fn rainbow(t: f32) -> vec3f { return 0.5 + 0.5 * cos(6.28318 * (t + vec3f(0, 0.33, 0.67))); }
fn gray(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
`;
const hookFn = k => { const h = HOOKPOINTS[k]; return `fn ${h.fn}(${h.args}) -> ${h.out} { if (!HOOKED) { return ${h.in}; } ${K(h.n).replace('F.camPos.w', h.time || 'F.camPos.w')}${h.pre}\n${HOOKS[k]}\n${h.post} }\n`; };
export const hookFits = k => { const h = HOOKPOINTS[k]; h.at.lastIndex = 0; return h.at.test(SRC[h.mod]); }; // false if someone edited that line away
// ---------- free play: your own passes ----------
export const OWN = {}; // own1 to own4 -> the learner's lines
const OWNKIT = `@group(1) @binding(0) var inPicture: texture_2d<f32>;
@group(1) @binding(1) var inBefore: texture_2d<f32>;
@group(1) @binding(2) var inDepth: texture_depth_2d;
@group(1) @binding(3) var inNormal: texture_2d<f32>;
@group(1) @binding(4) var inMotion: texture_2d<f32>;
@group(1) @binding(5) var inGlow: texture_2d<f32>;
@group(1) @binding(6) var inFog: texture_2d<f32>;
@group(1) @binding(7) var inCorners: texture_2d<f32>;
fn picture(uv: vec2f) -> vec3f { return textureSampleLevel(inPicture, samp, uv, 0).rgb; }
fn before(uv: vec2f) -> vec3f { return textureSampleLevel(inBefore, samp, uv, 0).rgb; }
fn rawDepth(uv: vec2f) -> f32 { return textureLoad(inDepth, vec2i(clamp(uv, vec2f(0), vec2f(0.9999)) * vec2f(textureDimensions(inDepth))), 0); }
fn far(uv: vec2f) -> f32 { return viewDepth(rawDepth(uv)); }
fn place(uv: vec2f) -> vec3f { return worldAt(uv, rawDepth(uv)); }
fn normal(uv: vec2f) -> vec3f { return readNormal(textureLoad(inNormal, vec2i(clamp(uv, vec2f(0), vec2f(0.9999)) * vec2f(textureDimensions(inNormal))), 0)); }
fn moved(uv: vec2f) -> vec2f { return textureSampleLevel(inMotion, samp, uv, 0).rg; }
fn glow(uv: vec2f) -> vec3f { return textureSampleLevel(inGlow, samp, uv, 0).rgb; }
fn fog(uv: vec2f) -> vec4f { return textureSampleLevel(inFog, samp, uv, 0); }
fn corners(uv: vec2f) -> f32 { return textureSampleLevel(inCorners, samp, uv, 0).r; }
fn eye() -> vec3f { return F.camPos.xyz; }
@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(clamp(ownPass(i.uv), vec3f(0), vec3f(1000)), 1); }
`;
const ownFn = code => `fn ownPass(uv: vec2f) -> vec3f { var color = picture(uv); let A = P.b.x; let B = P.b.y; let C = P.b.z; let D = P.b.w; let time = F.camPos.w; let pixel = 1 / F.outSize.xy; let wide = F.outSize.x / F.outSize.y;\n${code}\nreturn color; }\n`;
// ---------- free play: cartridges of the shader gun. An object carries a number in its flags, and the number picks the lines ----------
export const SHOTS = {}; // 1 to 8 -> { shape, skin }, the learner's lines
export const INNER = { screens: false };
const SHAPE = /\(I\.(model|prev) \* (p|q)\)\.xyz, (F\.fun\.\w)\)/g, SKIN = /(s\.through = m\.b\.z; s\.glow = [^;]+;)/, SCREEN = /(s\.albedo = mix\(vec3f\(0\.6\)[^;]+;)/;
const sK = n => `let A = F.shot[${n - 1}].x; let B = F.shot[${n - 1}].y; let C = F.shot[${n - 1}].z; let D = F.shot[${n - 1}].w; `, shotsWith = k => Object.keys(SHOTS).filter(n => SHOTS[n][k]?.trim());
export const innerKeys = mod => mod === 'vertex' ? shotsWith('shape') : mod === 'material' ? shotsWith('skin') : [];
const SIZE = 'let size = vec3f(length(I.model[0].xyz), length(I.model[1].xyz), length(I.model[2].xyz));';
function inner(mod, text) { // returns the changed module and the extra parts behind it
  const parts = [], ns = innerKeys(mod); if (mod === 'material' && INNER.screens) { text = text.replace(SCREEN, '$1 let sx = dpdx(i.uv); let sy = dpdy(i.uv); if (m.a.x > 15.5) { s.albedo = screenPicture(i.uv, u32(m.a.x) - 16u, sx, sy) * i.col.rgb; }'); parts.push(['screens', `@group(2) @binding(14) var screenMap: texture_2d_array<f32>;\nfn screenPicture(uv: vec2f, n: u32, sx: vec2f, sy: vec2f) -> vec3f { if (n == 3u) { let q = floor(uv * vec2f(160, 90)); return vec3f(0.01 + 0.05 * fract(sin(dot(q, vec2f(12.9898, 78.233)) + floor(F.camPos.w * 20)) * 43758.5453)); } return textureSampleGrad(screenMap, linearSampler, uv, n, sx, sy).rgb * 0.085; }\n`]); }
  if (!ns.length) return [text, parts];
  if (mod === 'vertex') { text = text.replace(SHAPE, '(I.$1 * hookShape($2, $3, I)).xyz, $3)'); for (const n of ns) parts.push([`shot:${n}:shape`, `fn shape${n}(place0: vec3f, time: f32, middle: vec3f) -> vec3f { var place = place0; ${sK(n)}\n${SHOTS[n].shape}\nreturn place; }\n`]); parts.push(['shots', `fn hookShape(p: vec4f, now: f32, I: Instance) -> vec4f { let n = (I.info.y >> 8u) & 15u; if (n == 0u || !HOOKED) { return p; } ${SIZE} var q = p.xyz * size; switch n { ${ns.map(n => `case ${n}u: { q = shape${n}(q, now, I.model[3].xyz); }`).join(' ')} default: {} } return vec4f(q / size, 1); }\n`]); }
  else { text = text.replace(SKIN, '$1 s.world = i.world; s = hookSkin(s, i.uv, I);'); for (const n of ns) parts.push([`shot:${n}:skin`, `fn skin${n}(s0: Surface, uv: vec2f, place: vec3f, time: f32) -> Surface { var s = s0; var color = s.albedo; var rough = s.rough; var metal = s.metal; var glow = s.glow; var normal = s.normal; let world = s.world; ${sK(n)}\n${SHOTS[n].skin}\ns.albedo = color; s.rough = clamp(rough, 0.02, 1); s.metal = metal; s.glow = glow; s.normal = normalize(normal); return s; }\n`]); parts.push(['shots', `fn hookSkin(s: Surface, uv: vec2f, I: Instance) -> Surface { let n = (I.info.y >> 8u) & 15u; if (n == 0u || !HOOKED) { return s; } ${SIZE} let d = s.world - I.model[3].xyz; let place = vec3f(dot(d, I.model[0].xyz), dot(d, I.model[1].xyz), dot(d, I.model[2].xyz)) / size; switch n { ${ns.map(n => `case ${n}u: { return skin${n}(s, uv, place, F.camPos.w); }`).join(' ')} default: { return s; } } }\n`]); }
  return [text, parts];
}
export function compose(name, nonce = 0) { // returns {code, map: [{module, start}]} so error lines can be traced back to a module
  const parts = [], active = Object.keys(HOOKS); let kit = false; const needKit = () => { if (!kit) { kit = true; parts.push(['kit', KIT]); } };
  const add = (m, text) => { const mine = active.filter(k => HOOKPOINTS[k].mod === m); for (const k of mine) text = text.replace(HOOKPOINTS[k].at, HOOKPOINTS[k].put); const [t, more] = inner(m, text); parts.push([m, t]); if (mine.length || innerKeys(m).length) needKit(); for (const k of mine) parts.push(['hook:' + k, hookFn(k)]); parts.push(...more); };
  if (PROGRAMS[name]) for (const m of PROGRAMS[name]) add(m, SRC[m]);
  else if (name === 'cluster') { add('common', stripBindings(SRC.common).replace(/fn (viewDepth|worldAt)/g, 'fn _$1')); add('cluster', SRC.cluster); }
  else if (name === 'compress') add('compress', SRC.compress);
  else if (name === 'mip') { add('full', SRC.full); add('mip', SRC.mip); }
  else if (name === 'texgen') add('texgen', SRC.texgen);
  else if (OWN[name] !== undefined) { add('common', stripBindings(SRC.common)); add('postcommon', SRC.postcommon); add('full', SRC.full); parts.push(['ownkit', OWNKIT]); needKit(); parts.push(['own:' + name, ownFn(OWN[name])]); }
  else {
    add('common', stripBindings(SRC.common)); add('postcommon', SRC.postcommon);
    if (name === 'ssr' || name === 'water' || TRACED.includes(name)) add('sky', SRC.sky); if (TRACED.includes(name)) add('tracer', SRC.tracer);
    if (!['particles', 'lines', 'occlusion', 'reduce', 'gpucull', 'sheet', 'glass', ...TRACED].includes(name)) add('full', SRC.full);
    add(name, SRC[name]);
  }
  let line = 1; const map = []; let code = '';
  for (const [m, t] of parts) { map.push({ module: m, start: line }); const s = t.endsWith('\n') ? t : t + '\n'; code += s; line += s.split('\n').length - 1; }
  if (nonce) code = code.replace('52.9829189', (52.9829189 + nonce * 1e-4).toFixed(7)); // a harmless change that defeats shader caches
  return { code, map };
}
