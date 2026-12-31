// Visual maker: a pixel recipe built from blocks. Generates one shader that can stop after any step,
// so every card can show the picture so far, and a probe can report the numbers at any pixel.
import { PRIMLIB, sdfLines, START } from './fields.js';
const mine = () => window.app?.sdf || window.ui?.store.get('gr.sdf', null) || START();
const K = (k, label, min, max, step, def) => ({ k, label, min, max, step, def });
// kind: place (changes where we look), shape (makes a number 0..1), bend (changes that number), paint (makes color)
export const BLOCKS = {
  zoom: { kind: 'place', name: 'Zoom', say: 'Look closer or farther away.', p: [K('a', 'Amount', .2, 8, .05, 2), K('b', 'Breathe', 0, 1, .02, 0)], code: a => `p *= ${a[0]} * (1 + ${a[1]} * 0.6 * sin(t));` },
  drift: { kind: 'place', name: 'Drift', say: 'Slide the whole picture along.', p: [K('a', 'Sideways', -2, 2, .05, .3), K('b', 'Up', -2, 2, .05, 0)], code: a => `p += vec2f(${a[0]}, ${a[1]}) * t;` },
  spin: { kind: 'place', name: 'Spin', say: 'Turn around the center.', p: [K('a', 'Speed', -3, 3, .05, .4), K('b', 'Start angle', 0, 6.28, .02, 0)], code: a => `p = turn(p, t * ${a[0]} + ${a[1]});` },
  swirl: { kind: 'place', name: 'Swirl', say: 'Turns more the farther you are from the center.', p: [K('a', 'Amount', -8, 8, .1, 2)], code: a => `p = turn(p, length(p) * ${a[0]});` },
  repeat: { kind: 'place', name: 'Repeat', say: 'Cuts space into tiles. Every tile shows the same thing.', p: [K('a', 'Tile size', .2, 3, .05, 1)], code: a => `p = (fract(p / ${a[0]} + 0.5) - 0.5) * ${a[0]};` },
  mirrors: { kind: 'place', name: 'Mirrors', say: 'Fold space like a kaleidoscope.', p: [K('a', 'Slices', 1, 16, 1, 6)], code: a => `p = fold(p, ${a[0]});` },
  wobble: { kind: 'place', name: 'Wobble', say: 'Push space sideways in waves.', p: [K('a', 'Strength', 0, 1.5, .02, .3), K('b', 'Waves', .5, 12, .1, 3), K('c', 'Speed', 0, 5, .05, 1)], code: a => `p += ${a[0]} * vec2f(sin(p.y * ${a[1]} + t * ${a[2]}), cos(p.x * ${a[1]} + t * ${a[2]}));` },
  melt: { kind: 'place', name: 'Melt', say: 'Pushes space around with soft random hills.', p: [K('a', 'Strength', 0, 3, .05, 1), K('b', 'Size', .3, 6, .05, 1.5), K('c', 'Speed', 0, 2, .02, .3)], code: a => `p += ${a[0]} * (vec2f(cloud(p * ${a[1]} + t * ${a[2]}), cloud(p * ${a[1]} + 9.2 - t * ${a[2]})) - 0.5);` },
  tunnel: { kind: 'place', name: 'Tunnel', say: 'Wrap the picture around you, so the center is far away.', p: [K('a', 'Speed', -3, 3, .05, .6), K('b', 'Twist', -4, 4, .1, 0)], code: a => `p = vec2f(atan2(p.y, p.x) / 3.14159 * 3, 0.6 / max(length(p), 0.02) + t * ${a[0]}); p.x += p.y * ${a[1]} * 0.3;` },
  circle: { kind: 'shape', name: 'Circle', say: 'White inside, black outside.', p: [K('a', 'Size', .05, 2, .01, .5), K('b', 'Softness', .005, 1, .005, .05)], code: a => `n = smoothstep(${a[0]} + ${a[1]}, ${a[0]} - ${a[1]}, length(p));` },
  rings: { kind: 'shape', name: 'Rings', say: 'Ripples spreading from the center.', p: [K('a', 'How many', 1, 30, .5, 8), K('b', 'Speed', -6, 6, .1, 1)], code: a => `n = 0.5 + 0.5 * sin(length(p) * ${a[0]} * 3.14 - t * ${a[1]});` },
  stripes: { kind: 'shape', name: 'Stripes', say: 'Waves going across.', p: [K('a', 'How many', 1, 30, .5, 6), K('b', 'Speed', -6, 6, .1, 1)], code: a => `n = 0.5 + 0.5 * sin(p.x * ${a[0]} * 3.14 + t * ${a[1]});` },
  clouds: { kind: 'shape', name: 'Clouds', say: 'Soft random blobs at several sizes.', p: [K('a', 'Size', .3, 10, .1, 2), K('b', 'Speed', 0, 2, .02, .2)], code: a => `n = cloud(p * ${a[0]} + vec2f(t * ${a[1]}, 0));` },
  flower: { kind: 'shape', name: 'Flower', say: 'A circle whose edge waves in and out.', p: [K('a', 'Petals', 2, 16, 1, 5), K('b', 'Size', .1, 1.5, .01, .6), K('c', 'Petal depth', 0, 1, .02, .4)], code: a => `n = smoothstep(0.05, -0.05, length(p) - ${a[1]} * (1 - ${a[2]} * 0.5 + ${a[2]} * 0.5 * cos(atan2(p.y, p.x) * ${a[0]})));` },
  heart: { kind: 'shape', name: 'Heart', say: 'A heart.', p: [K('a', 'Size', .2, 2, .02, .8), K('b', 'Beat', 0, 1, .02, .3)], code: a => `n = heart(p / (${a[0]} * (1 + ${a[1]} * 0.25 * pow(0.5 + 0.5 * sin(t * 5), 4))));` },
  checks: { kind: 'shape', name: 'Checks', say: 'A chessboard.', p: [K('a', 'How many', 1, 20, .5, 4)], code: a => `n = f32((i32(floor(p.x * ${a[0]})) + i32(floor(p.y * ${a[0]}))) & 1);` },
  plasma: { kind: 'shape', name: 'Plasma', say: 'Several waves added together.', p: [K('a', 'Detail', .5, 8, .1, 2), K('b', 'Speed', 0, 4, .05, 1)], code: a => `n = 0.5 + 0.125 * (sin(p.x * ${a[0]} * 2 + t * ${a[1]}) + sin(p.y * ${a[0]} * 1.7 - t * ${a[1]}) + sin((p.x + p.y) * ${a[0]} * 1.3 + t * ${a[1]} * 0.7) + sin(length(p) * ${a[0]} * 3 - t * ${a[1]} * 1.3));` },
  sculpture: { kind: 'shape', name: 'My sculpture', say: 'The shape you built in "Drawing without triangles", drawn from its distance formula.', p: [K('a', 'Spin', -3, 3, .05, .5), K('b', 'Size', .3, 2.5, .02, 1), K('c', 'Tilt', -1.5, 1.5, .02, .35)], code: a => `n = sculpt(p / ${a[1]}, t * ${a[0]} + 0.6, ${a[2]});` },
  flow: { kind: 'bend', name: 'Flow', say: 'Make the brightness climb and wrap around, forever.', p: [K('a', 'Speed', -2, 2, .02, .3), K('b', 'Repeats', 1, 8, 1, 2)], code: a => `v = 0.5 + 0.5 * cos((v * ${a[1]} - t * ${a[0]}) * 6.283);` },
  sharpen: { kind: 'bend', name: 'Cut out', say: 'Everything brighter than the level turns white. The rest turns black.', p: [K('a', 'Level', 0, 1, .01, .5), K('b', 'Softness', .002, .5, .002, .03)], code: a => `v = smoothstep(${a[0]} - ${a[1]}, ${a[0]} + ${a[1]}, v);` },
  glow: { kind: 'bend', name: 'Neon edges', say: 'Glow brightest where the value crosses the middle.', p: [K('a', 'Width', .005, .3, .005, .05)], code: a => `v = min(${a[0]} / max(abs(v - 0.5), 0.004), 3);` },
  steps: { kind: 'bend', name: 'Steps', say: 'Round the brightness to a few flat levels.', p: [K('a', 'Levels', 2, 12, 1, 4)], code: a => `v = floor(v * ${a[0]}) / (${a[0]} - 1);` },
  invert: { kind: 'bend', name: 'Invert', say: 'Swap bright and dark.', p: [], code: () => `v = 1 - v;` },
  palette: { kind: 'paint', name: 'Rainbow palette', say: 'Turn brightness into a sweep of colors.', p: [K('a', 'Starting color', 0, 1, .01, .55), K('b', 'Color range', 0, 2, .02, .5), K('c', 'Cycle speed', 0, 1, .01, .05)], code: a => `c = rainbow(${a[0]} + v * ${a[1]} + t * ${a[2]}) * clamp(v * 1.3 + 0.05, 0, 3);` },
  duo: { kind: 'paint', name: 'Two colors', say: 'Dark parts get one color, bright parts the other.', p: [K('a', 'Dark color', 0, 1, .01, .65), K('b', 'Bright color', 0, 1, .01, .06), K('c', 'Dark strength', 0, 1, .01, .25)], code: a => `c = mix(rainbow(${a[0]}) * ${a[2]}, rainbow(${a[1]}), v);` },
  fire: { kind: 'paint', name: 'Fire', say: 'Black, red, yellow, white, like hot metal.', p: [K('a', 'Heat', .3, 3, .02, 1.1)], code: a => `c = clamp(vec3f(v * ${a[0]} * 2.6, v * ${a[0]} * 2.6 - 1, v * ${a[0]} * 3.2 - 2.2), vec3f(0), vec3f(1));` },
  edges: { kind: 'paint', name: 'Dark corners', say: 'Fade the picture out toward the edges.', p: [K('a', 'Amount', 0, 2, .02, .7)], code: a => `c *= clamp(1.15 - length(start) * ${a[0]} * 0.6, 0, 1);` },
  stars: { kind: 'paint', name: 'Sparkle', say: 'Sprinkle twinkling dots on top.', p: [K('a', 'How many', 5, 60, 1, 24), K('b', 'Brightness', 0, 2, .02, 1)], code: a => `c += sparkle(start * ${a[0]}, t) * ${a[1]};` },
};
export const KINDS = { place: ['Bend space', 'Changes where each pixel looks'], shape: ['Make a shape', 'Gives each pixel a brightness'], bend: ['Change the shape', 'Reworks that brightness'], paint: ['Add color', 'Turns brightness into color'] };
export const GUIDES = [
  { name: 'Neon tunnel', steps: [['checks', { a: 2 }, 'Start with something simple that you know, a checkerboard. Each pixel asks whether it is on a white square or a black one.'], ['tunnel', { a: .6 }, 'Now bend the space before the checkerboard is drawn. The board never changes. Each pixel just looks at a different spot on it.', 0], ['wobble', { a: .15, b: 3, c: 1 }, 'Bend the space that goes into the tunnel, and the walls start to breathe.', 0], ['palette', { a: .8, b: .3, c: .1 }, 'Brightness turns into color. Drag "Starting color" to find one you like.'], ['edges', { a: .5 }, 'Darken the corners to draw the eye to the middle. That is a real shader, and you built it.']] },
  { name: 'Lava lamp', steps: [['clouds', { a: 1.2, b: .15 }, 'Clouds are soft random blobs. You can start almost anything that looks natural this way.'], ['melt', { a: 1.4, b: 1.2, c: .2 }, 'Bend space with more clouds. Marble and smoke are often made from clouds that bend other clouds.', 0], ['sharpen', { a: .5, b: .12 }, 'Cut the clouds at a level. The soft hills turn into blobs with an edge.'], ['duo', { a: .8, b: .04, c: .3 }, 'Pick one color for the liquid and one for the wax.']] },
  { name: 'Kaleidoscope flower', steps: [['flower', { a: 5, b: .7, c: .6 }, 'This flower is a circle whose size depends on the angle.'], ['repeat', { a: 1 }, 'Repeat the space, and one flower turns into a field of flowers.', 0], ['spin', { a: .3 }, 'Spin space before repeating it, so the field turns.', 0], ['mirrors', { a: 8 }, 'Fold everything into eight mirrored slices.', 0], ['palette', { a: .9, b: .4, c: .08 }, 'Color it in.'], ['stars', { a: 26, b: .8 }, 'And a little sparkle.']] },
];
const B = (type, o = {}) => ({ type, ...o });
export const RECIPES = [
  { name: 'Ripple pool', blocks: [B('melt', { a: .5, b: 1.2, c: .3 }), B('rings', { a: 6, b: 2 }), B('palette', { a: .47, b: .15, c: 0 }), B('edges')] },
  { name: 'Neon city', blocks: [B('zoom', { a: 1.5 }), B('drift', { a: .3, b: .1 }), B('repeat', { a: 1 }), B('circle', { a: .3, b: .4 }), B('glow', { a: .06 }), B('palette', { a: .75, b: .5, c: .1 })] },
  { name: 'Marble', blocks: [B('melt', { a: 2.4, b: .9, c: .06 }), B('stripes', { a: 3, b: .3 }), B('duo', { a: .6, b: .1, c: .15 })] },
  { name: 'Campfire', blocks: [B('drift', { a: 0, b: -1.2 }), B('melt', { a: 1.2, b: 1.6, c: .5 }), B('clouds', { a: 1.8, b: 0 }), B('fire', { a: 1.5 }), B('edges', { a: 1 })] },
  { name: 'Stained glass', blocks: [B('mirrors', { a: 6 }), B('swirl', { a: 1.5 }), B('plasma', { a: 3, b: .8 }), B('steps', { a: 6 }), B('palette', { a: .1, b: .9, c: .04 })] },
  { name: 'Hyperspace', blocks: [B('tunnel', { a: 1.4, b: 1 }), B('stripes', { a: 4, b: 0 }), B('glow', { a: .08 }), B('palette', { a: .6, b: .3, c: .15 })] },
  { name: 'Heartbeat', blocks: [B('heart', { a: 1, b: .8 }), B('palette', { a: .97, b: .06, c: 0 }), B('stars', { a: 18, b: .7 })] },
  { name: 'Topographic map', blocks: [B('zoom', { a: 1.3 }), B('clouds', { a: 1.4, b: .1 }), B('flow', { a: .08, b: 7 }), B('sharpen', { a: .9, b: .06 }), B('duo', { a: .4, b: .15, c: .3 })] },
];
const LIB = /* wgsl */`struct Knobs { time: f32, aspect: f32, stop: f32, mode: f32, probe: vec2f, size: vec2f, k: array<vec4f, 32> };
@group(0) @binding(0) var<uniform> U: Knobs;
struct FS { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> FS { let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); return FS(vec4f(p * 2 - 1, 0, 1), vec2f(p.x, 1 - p.y)); }
fn turn(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
fn fold(p: vec2f, n: f32) -> vec2f { let s = 3.14159 / n; let a = abs((atan2(p.y, p.x) + 6.28318 * 4) % (2 * s) - s); return vec2f(cos(a), sin(a)) * length(p); }
fn dice(p: vec2f) -> f32 { var q = fract(vec3f(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hills(p: vec2f) -> f32 { let i = floor(p); let f = fract(p); let u = f * f * (3 - 2 * f); return mix(mix(dice(i), dice(i + vec2f(1, 0)), u.x), mix(dice(i + vec2f(0, 1)), dice(i + 1), u.x), u.y); }
fn cloud(p: vec2f) -> f32 { return clamp((hills(p) * 0.55 + hills(p * 2.1 + 3) * 0.28 + hills(p * 4.3 + 7) * 0.17 - 0.15) * 1.4, 0, 1); }
fn heart(q: vec2f) -> f32 { let p = vec2f(abs(q.x), q.y + 0.12); let a = p.x / 0.62; let y = p.y / 0.62 - 0.55 * pow(a, 0.66); return smoothstep(0.04, -0.04, a * a + y * y - 1); }
fn rainbow(x: f32) -> vec3f { return 0.5 + 0.5 * cos(6.28318 * (x + vec3f(0, 0.67, 0.33))); }
fn sparkle(p: vec2f, t: f32) -> f32 { let i = floor(p); let r = dice(i); let c = fract(p) - 0.5 - (vec2f(dice(i + 3), dice(i + 7)) - 0.5) * 0.6; return step(0.8, r) * smoothstep(0.12, 0.0, length(c)) * (0.5 + 0.5 * sin(t * (2 + r * 5) + r * 40)); }
struct Dot { p: vec2f, v: f32, c: vec3f };
`;
const SCULPT = () => PRIMLIB + `fn mine(p0: vec3f) -> f32 { var p = p0; ${sdfLines(mine()).join(' ')} return d; }
fn sculpt(q: vec2f, spin: f32, tilt: f32) -> f32 { let f = -vec3f(sin(spin) * cos(tilt), sin(tilt), cos(spin) * cos(tilt)); let r = vec3f(cos(spin), 0, -sin(spin)); let u = cross(r, f); let o = -f * 4.2; let d = normalize(f * 2.1 + r * q.x + u * q.y); var t = 1.5; for (var i = 0; i < 70; i++) { let m = mine(o + d * t); if (m < 0.002) { let p = o + d * t; let e = vec2f(1, -1) * 0.001; let n = normalize(e.xyy * mine(p + e.xyy) + e.yyx * mine(p + e.yyx) + e.yxy * mine(p + e.yxy) + e.xxx * mine(p + e.xxx)); return 0.22 + 0.78 * max(dot(n, normalize(-f * 0.5 + r * 0.6 + u * 0.8)), 0); } t += m; if (t > 8) { break; } } return 0; }
`;
const TAIL = /* wgsl */`
fn picture(kind: u32, d: Dot) -> vec3f { // what a card shows: a grid for space, gray for brightness, or the color itself
  if (kind == 0u) { let g = abs(fract(d.p * 2 + 0.5) - 0.5) / fwidth(d.p * 2 + 1e-5); let ax = abs(d.p) / fwidth(d.p + 1e-5); let line = 1 - min(min(g.x, g.y), 1); let main = 1 - min(min(ax.x, ax.y) / 1.5, 1); return mix(mix(vec3f(0.5 + 0.35 * clamp(d.p, vec2f(-1), vec2f(1)), 0.55), vec3f(0.95), line * 0.7), vec3f(1, 0.2, 0.12), main); }
  if (kind == 1u) { return vec3f(clamp(d.v, 0, 1)); } return clamp(d.c, vec3f(0), vec3f(1));
}
@fragment fn fs(i: FS) -> @location(0) vec4f { let s = (i.uv * 2 - 1) * vec2f(U.aspect, -1); return vec4f(picture(u32(U.mode), recipe(s, U.stop)), 1); }
@fragment fn fsProbe(i: FS) -> @location(0) vec4f { let d = recipe(U.probe, floor(i.pos.x)); if (i.pos.y < 1) { return vec4f(d.p, d.v, 0); } return vec4f(d.c, 1); }
`;
export class Maker {
  constructor(g) { this.g = g; this.d = g.device; this.fmt = navigator.gpu.getPreferredCanvasFormat(); this.blocks = []; this.canv = new Map(); this.time = 0; this.speed = 1; this.probe = null; this.probeOut = null; this.ver = 0; this.ubufs = []; this.compiled = null; }
  make(type, o = {}) { const def = BLOCKS[type]; return { type, id: 'b' + (++this.ver) + Math.random().toString(36).slice(2, 6), on: o.on !== false, ...Object.fromEntries(def.p.map(q => [q.k, o[q.k] ?? q.def])) }; }
  load(list) { this.blocks = list.map(b => this.make(b.type, b)); this.dirty = true; }
  get live() { return this.blocks.filter(b => b.on); }
  lines(numbers) { // one line of shader per block; numbers = write the values in, for reading
    let shapes = 0; return this.live.map((b, i) => { const def = BLOCKS[b.type], a = def.p.map((q, k) => numbers ? String(+(+b[q.k]).toFixed(3)) : `U.k[${i}].${'xyzw'[k]}`), body = def.code(a); if (def.kind !== 'shape') return body; return shapes++ ? `${body} v = max(v, n);` : `${body} v = n;`; });
  }
  source(numbers) { let painted = false; return `fn recipe(start: vec2f, stop: f32) -> Dot {\n  var p = start; var v = 0.0; var c = vec3f(0); var n = 0.0; let t = U.time;\n${this.lines(numbers).map((l, i) => { const k = BLOCKS[this.live[i].type].kind; if (k === 'paint') painted = true; return `  ${l}${painted ? '' : ' c = vec3f(v);'}${numbers ? '' : ` if (stop == ${i}.0) { return Dot(p, v, c); }`}`; }).join('\n')}\n  return Dot(p, v, c);\n}`; }
  async compile() {
    this.dirty = false; const own = this.live.some(b => b.type === 'sculpture'), key = this.live.map(b => b.type).join() + (own ? JSON.stringify(mine()) : ''); if (key === this.key) return; this.key = key; const code = LIB + (own ? SCULPT() : '') + this.source() + TAIL, m = this.d.createShaderModule({ code, label: 'visual maker' }), info = await m.getCompilationInfo(), bad = info.messages.find(x => x.type === 'error'); if (bad) { this.error = bad.message; console.error(bad.message); return; } this.error = null;
    const layout = this.d.createPipelineLayout({ bindGroupLayouts: [this.g.layout('u')] }), mk = (format, entryPoint = 'fs') => this.d.createRenderPipelineAsync({ layout, vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint, targets: [{ format }] }, primitive: { topology: 'triangle-list' } });
    const [screen, tex, probe] = await Promise.all([mk(this.fmt), mk('rgba8unorm-srgb'), mk('rgba32float', 'fsProbe')]); if (this.key === key) this.compiled = { key, screen, tex, probe, n: this.live.length, kinds: this.live.map(b => ({ place: 0, shape: 1, bend: 1, paint: 2 })[BLOCKS[b.type].kind]) };
  }
  ctx(canvas) { let c = this.canv.get(canvas); if (!c) { c = canvas.getContext('webgpu'); c.configure({ device: this.d, format: this.fmt, alphaMode: 'opaque' }); this.canv.set(canvas, c); } return c; }
  knobs(slot, aspect, stop, mode) {
    const f = new Float32Array(8 + 128); f.set([this.time, aspect, stop, mode, ...(this.probe || [0, 0]), 0, 0]); this.live.forEach((b, i) => BLOCKS[b.type].p.forEach((q, k) => { f[8 + i * 4 + k] = b[q.k]; })); const u = this.ubufs[slot] ||= { b: this.g.buf(544, GPUBufferUsage.UNIFORM), g: null }; u.g ||= this.g.bind('u', u.b); this.d.queue.writeBuffer(u.b, 0, f); return u.g;
  }
  draw(dt, big, thumbs, arena) { // big: main canvas, thumbs: [canvas per live block], arena: {renderer} to show it on the wall screen
    this.time += dt * this.speed; if (this.dirty) this.compile(); const C = this.compiled; if (!C || (C.key !== this.key && !this.error)) return; const enc = this.d.createCommandEncoder(), last = Math.max(0, C.n - 1), mode = C.n ? Math.max(1, C.kinds.includes(2) ? 2 : 1) : 1; let s = 0;
    const pass = (view, pipe, group) => { const r = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(pipe); r.setBindGroup(0, group); r.draw(3); r.end(); };
    if (big && big.width) pass(this.ctx(big).getCurrentTexture().createView(), C.screen, this.knobs(s++, big.width / big.height, 99, mode));
    thumbs.slice(0, C.n).forEach((c, i) => { if (c && c.isConnected) pass(this.ctx(c).getCurrentTexture().createView(), C.screen, this.knobs(s++, c.width / c.height, i, C.kinds[i])); });
    if (arena) { const t = arena.maps[0]; this.wall ||= t.createView({ dimension: '2d', baseMipLevel: 0, mipLevelCount: 1, baseArrayLayer: 8, arrayLayerCount: 1 }); pass(this.wall, C.tex, this.knobs(s++, 1, 99, mode)); arena.mipLayer(enc, t, 8); }
    let read = null; if (this.probe && C.n && !this.reading) { this.pt ||= this.g.tex(32, 2, 'rgba32float', GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC); pass(this.pt.createView(), C.probe, this.knobs(s++, 1, 0, 0)); const b = read = this.d.createBuffer({ size: 1024, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }); enc.copyTextureToBuffer({ texture: this.pt }, { buffer: b, bytesPerRow: 512 }, [32, 2]); this.reading = true; }
    this.d.queue.submit([enc.finish()]); if (read) read.mapAsync(1).then(() => { const f = new Float32Array(read.getMappedRange().slice(0)); read.destroy(); this.reading = false; this.probeOut = Array.from({ length: C.n }, (_, i) => ({ p: [f[i * 4], f[i * 4 + 1]], v: f[i * 4 + 2], c: [f[128 + i * 4], f[129 + i * 4], f[130 + i * 4]] })); }).catch(() => { this.reading = false; });
  }
  hints() { // plain-language help when a recipe cannot work
    const L = this.live.map(b => BLOCKS[b.type]), out = [], firstShape = L.findIndex(b => b.kind === 'shape'), lastShape = L.findLastIndex(b => b.kind === 'shape'), paint = L.findIndex(b => b.kind === 'paint' && !['Dark corners', 'Sparkle'].includes(b.name)); if (!L.length) return ['Your recipe is empty. Add a shape to get your first picture.']; if (firstShape < 0) out.push('No shape yet, so there is nothing to see. Add one from "Make a shape".');
    L.forEach((b, i) => { if (b.kind === 'place' && lastShape >= 0 && i > lastShape) out.push(`"${b.name}" comes after the last shape, so it bends space too late. Move it up.`); if (b.kind === 'bend' && firstShape >= 0 && i < firstShape) out.push(`"${b.name}" runs before there is any shape. Move it down.`); if (b.kind === 'bend' && paint >= 0 && i > paint) out.push(`"${b.name}" runs after the color was chosen. Move it above "${L[paint].name}".`); }); if (firstShape >= 0 && paint < 0) out.push('It is black and white for now. Add color when you like the shape.'); return out;
  }
  async contrast() { // draws a tiny copy and returns how far apart its darkest and brightest values are, 0 to 255
    await this.compile(); for (let i = 0; i < 1500 && !this.error && this.compiled?.key !== this.key; i++) await new Promise(r => setTimeout(r, 20)); if (this.error || !this.compiled) return 0;
    const t = this.g.tex(64, 36, 'rgba8unorm-srgb', 17), b = this.d.createBuffer({ size: 256 * 36, usage: 9 }), enc = this.d.createCommandEncoder(), r = enc.beginRenderPass({ colorAttachments: [{ view: t.createView(), loadOp: 'clear', storeOp: 'store' }] }); r.setPipeline(this.compiled.tex); r.setBindGroup(0, this.knobs(63, 16 / 9, 99, 2)); r.draw(3); r.end();
    enc.copyTextureToBuffer({ texture: t }, { buffer: b, bytesPerRow: 256 }, [64, 36]); this.d.queue.submit([enc.finish()]); await b.mapAsync(1); const px = new Uint8Array(b.getMappedRange()); const lo = [255, 255, 255], hi = [0, 0, 0]; for (let i = 0; i < px.length; i++) { const c = i % 4; if (c < 3) { lo[c] = Math.min(lo[c], px[i]); hi[c] = Math.max(hi[c], px[i]); } } b.destroy(); t.destroy(); return Math.max(...hi.map((h, c) => h - lo[c]));
  }
  surprise() { const pick = k => { const a = Object.keys(BLOCKS).filter(t => BLOCKS[t].kind === k); return a[Math.floor(Math.random() * a.length)]; }, rnd = t => { const o = { type: t }; for (const q of BLOCKS[t].p) { const m = q.def, w = (q.max - q.min) * .22; o[q.k] = Math.min(q.max, Math.max(q.min, Math.round((m + (Math.random() * 2 - 1) * w) / q.step) * q.step)); } return o; }; const n = 1 + Math.floor(Math.random() * 3), l = []; for (let i = 0; i < n; i++) l.push(rnd(pick('place'))); l.push(rnd(pick('shape'))); if (Math.random() < .5) l.push(rnd(pick('bend'))); l.push(rnd(['palette', 'palette', 'duo', 'fire'][Math.floor(Math.random() * 4)])); if (Math.random() < .3) l.push(rnd('edges')); this.load(l); }
}
