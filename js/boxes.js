// Black boxes: an effect with no name and two knobs with no labels. Feed it test pictures, turn the knobs, say what it does, then open it.
import { INK } from './bench.js';
import { el, esc } from './ui.js';
import { burstAt } from './decor.js';
const pick = a => a[Math.floor(Math.random() * a.length)], mixUp = a => a.map(v => [Math.random(), v]).sort((p, q) => p[0] - q[0]).map(v => v[1]);
export const INPUTS = { scene: 'A scene', dot: 'One white dot', edge: 'A sharp edge', ramp: 'Dark to light', lines: 'Lines and squares', bars: 'Pure colors', flat: 'Plain gray' };
const IN = /* wgsl */`fn box2(p: vec2f, c: vec2f, h: vec2f) -> f32 { let d = abs(p - c) - h; return max(d.x, d.y); }
@fragment fn fs(i: FS) -> @location(0) vec4f { let a = U[0].y; let p = (i.uv - 0.5) * vec2f(a, 1); let k = U[0].x; let e = U[0].z; var c = vec3f(0.5);
  if (k < 0.5) { c = mix(vec3f(0.78, 0.85, 0.92), vec3f(0.25, 0.45, 0.78), clamp(0.55 - p.y * 1.3, 0, 1)); c = mix(c, vec3f(1, 0.97, 0.80), smoothstep(e, -e, length(p - vec2f(0.42, -0.30)) - 0.075)); let hill = 0.06 + 0.05 * sin(p.x * 6.0) + 0.02 * sin(p.x * 17.0); c = select(c, mix(vec3f(0.18, 0.42, 0.25), vec3f(0.08, 0.22, 0.14), (p.y - hill) * 2.2), p.y > hill); let q = fract(p * vec2f(9, 16)); let brick = select(0.78, 1.0, q.x > 0.08 && q.y > 0.12); c = mix(c, vec3f(0.74, 0.40, 0.28) * brick, smoothstep(e, -e, box2(p, vec2f(-0.35, 0.05), vec2f(0.2, 0.17)))); c = mix(c, vec3f(0.24, 0.13, 0.12), smoothstep(e, -e, max(box2(p, vec2f(-0.35, -0.19), vec2f(0.25, 0.09)), abs(p.x + 0.35) - 0.25 - (p.y + 0.10) * 1.9))); c = mix(c, vec3f(1, 0.90, 0.55), smoothstep(e, -e, min(box2(p, vec2f(-0.43, 0.02), vec2f(0.035, 0.04)), box2(p, vec2f(-0.27, 0.02), vec2f(0.035, 0.04))))); let r = length(p - vec2f(0.22, 0.22)); let n = (p - vec2f(0.22, 0.22)) / 0.15; let z = sqrt(max(1 - dot(n, n), 0)); let l = clamp(dot(vec3f(n.x, -n.y, z), normalize(vec3f(0.5, 0.7, 0.5))), 0, 1); c = mix(c, vec3f(0.85, 0.12, 0.14) * (0.15 + l) + pow(l, 60.0) * 0.8, smoothstep(e, -e, r - 0.15)); let g = fract((p.x - 0.52) * 14); if (box2(p, vec2f(0.66, 0.10), vec2f(0.14, 0.12)) < 0) { c = select(vec3f(0.08), vec3f(0.95), g > 0.5); } }
  else if (k < 1.5) { c = vec3f(smoothstep(e, -e, length(p) - 0.03)); } else if (k < 2.5) { c = vec3f(select(0.12, 0.88, p.x > 0.0)); if (abs(p.y) > 0.38) { c = vec3f(select(0.12, 0.88, fract(p.x * 4) > 0.5)); } } else if (k < 3.5) { c = vec3f(i.uv.x); if (i.uv.y > 0.66) { c = vec3f(i.uv.x, i.uv.x * 0.35, 0); } else if (i.uv.y > 0.33) { c = vec3f(0, i.uv.x * 0.4, i.uv.x); } }
  else if (k < 4.5) { let q = p * 8; let g = abs(fract(q + 0.5) - 0.5); c = vec3f(select(0.10, 0.90, min(g.x, g.y) < 0.045)); if (i32(floor(q.x + 0.5)) == 0 && i32(floor(q.y + 0.5)) == 0) { c = vec3f(0.9, 0.3, 0.2); } } else if (k < 5.5) { let b = i32(floor(i.uv.x * 7)); let v = array<vec3f, 7>(vec3f(1), vec3f(1, 1, 0), vec3f(0, 1, 1), vec3f(0, 1, 0), vec3f(1, 0, 1), vec3f(1, 0, 0), vec3f(0, 0, 1)); c = v[clamp(b, 0, 6)] * select(1.0, 0.4, i.uv.y > 0.6); } return vec4f(c, 1); }`;
// t(uv) reads the picture that goes in; a and b are the two knobs, 0 to 1
export const FXS = [
  { id: 'blur', name: 'Blur', knobs: ['How far it spreads', 'Sideways only, or all round'], start: [.45, .9], tell: 'One dot turns into a soft disc, and an edge turns into a slope.', code: `var sum = vec3f(0); var total = 0.0;
for (var y = -4; y <= 4; y++) { for (var x = -4; x <= 4; x++) {
  let far = vec2f(f32(x), f32(y) * b); let w = exp(-dot(far, far) * 0.12);
  sum += t(uv + far * a * 0.012 * shape) * w; total += w; } }
return sum / total;` },
  { id: 'sharpen', name: 'Sharpen', knobs: ['Strength', 'How far away it looks'], start: [.6, .3], tell: 'Next to an edge, the bright side gets a brighter line and the dark side a darker one. Your eye sees that as sharp.', code: `let r = (0.5 + b * 5) * px; let c = t(uv);
let around = (t(uv + vec2f(r.x, 0)) + t(uv - vec2f(r.x, 0)) + t(uv + vec2f(0, r.y)) + t(uv - vec2f(0, r.y))) / 4;
return c + (c - around) * a * 5;` },
  { id: 'steps', name: 'Fewer shades', knobs: ['Number of shades', 'Noise before rounding'], start: [.3, .1], tell: 'The dark to light picture turns into a staircase.', code: `let n = floor(2 + a * 12); let noise = (rnd2(uv / px) - 0.5) * b;
return floor(t(uv) * n + 0.5 + noise) / n;` },
  { id: 'contrast', name: 'Contrast', knobs: ['Strength', 'The shade that stays put'], start: [.75, .5], tell: 'Plain gray hardly moves, while the ends of the ramp are pushed apart.', code: `let k = pow(2, a * 4 - 2); let still = 0.15 + b * 0.7;
return (t(uv) - still) * k + still;` },
  { id: 'edges', name: 'Find edges', knobs: ['Strength', 'Ignore small changes'], start: [.7, .1], tell: 'Plain gray turns black, because nothing changes from pixel to pixel. Only the places where neighbors are different light up.', code: `let dx = t(uv + vec2f(px.x, 0)) - t(uv - vec2f(px.x, 0));
let dy = t(uv + vec2f(0, px.y)) - t(uv - vec2f(0, px.y));
let change = length(dx) + length(dy);
return vec3f(max(change - b * 0.6, 0) * (0.3 + a * 2));` },
  { id: 'pixelate', name: 'Bigger pixels', knobs: ['Width of a block', 'Height of a block'], start: [.4, .4], tell: 'Every pixel in a block shows the color from the middle of that block. Nothing is averaged, so thin lines vanish.', code: `let block = (1 + vec2f(a, b) * 40) * px * scale;
return t((floor(uv / block) + 0.5) * block);` },
  { id: 'split', name: 'Color split', knobs: ['Distance', 'Direction'], start: [.4, .1], tell: 'One white dot turns into three. They are red, green, and blue, and each is read from a different place.', code: `let turn = b * 6.283; let d = vec2f(cos(turn), sin(turn) * shape.y / shape.x) * a * 0.05;
return vec3f(t(uv + d).r, t(uv).g, t(uv - d).b);` },
  { id: 'waves', name: 'Ripple', knobs: ['Height of the waves', 'Number of waves'], start: [.45, .4], tell: 'The colors never change. Only the place they are read from does. You can see it best in straight lines.', code: `let n = 4 + b * 60;
return t(uv + vec2f(sin(uv.y * n + time * 2), cos(uv.x * n)) * a * 0.03);` },
  { id: 'glow', name: 'Glow', knobs: ['How bright before it glows', 'How far it spreads'], start: [.55, .35], tell: 'The dot keeps its hard center and gets a soft ring of light. A blur would have lost the center.', code: `var sum = vec3f(0);
for (var k = 0; k < 48; k++) { let far = sqrt(f32(k) + 0.5) / 6.93; let turn = f32(k) * 2.4;
  let c = t(uv + vec2f(cos(turn), sin(turn)) * far * (0.01 + b * 0.12) * shape);
  sum += max(c - a, vec3f(0)) * (1 - far); }
return t(uv) + sum / 5;` },
  { id: 'bulge', name: 'Lens', knobs: ['Strength, in or out', 'Size of the lens'], start: [.9, .6], tell: 'You see it in the grid right away. Lines bend around the middle and stay straight at the edge.', code: `let p = (uv - 0.5) / shape; let r = length(p) / (0.15 + b * 0.55);
let pull = select(1.0, mix(1, pow(max(r, 0.001), a * 2 - 1), 1 - r), r < 1);
return t(0.5 + p * pull * shape);` },
  { id: 'hue', name: 'Turn the colors', knobs: ['Around the color wheel', 'Amount of color'], start: [.3, .5], tell: 'Grays never change, no matter what you do. Only pure colors change.', code: `let c = t(uv); let gray = dot(c, vec3f(0.30, 0.59, 0.11)); let turn = a * 6.283;
let k = vec3f(0.57735); let v = c - gray; // turn the color part around the gray line
return gray + (v * cos(turn) + cross(k, v) * sin(turn) + k * dot(k, v) * (1 - cos(turn))) * b * 2;` },
  { id: 'dark', name: 'Dark corners', knobs: ['Size of the bright part', 'Softness of the rim'], start: [.35, .4], tell: 'Plain gray shows it best. The effect depends on where a pixel is and not on its color.', code: `let far = length((uv - 0.5) * 2);
return t(uv) * (1 - smoothstep(a * 1.4, a * 1.4 + 0.02 + b * 1.2, far));` },
  { id: 'grain', name: 'Film grain', knobs: ['Amount', 'Size of a grain'], start: [.4, .2], tell: 'It is different in every frame, and you can see it even on plain gray.', code: `let spot = floor(uv / px / (1 + b * 8));
let noise = rnd2(spot + floor(time * 24) * 7.3) - 0.5;
return t(uv) + noise * a * 0.6;` },
  { id: 'dots', name: 'Newspaper dots', knobs: ['Size of a dot', 'Turn of the pattern'], start: [.35, .5], tell: 'Only black and white come out. The shades have turned into dots of different sizes. Newspapers print gray like that.', code: `let c = dot(t(uv), vec3f(0.30, 0.59, 0.11)); let size = (3 + a * 14) * scale;
let p = spin2(uv / px / size, b * 1.571) * 3.1416;
return vec3f(smoothstep(-0.15, 0.15, c * 2 - 1 + sin(p.x) * sin(p.y)));` },
];
const HEADF = 'fn t(uv: vec2f) -> vec3f { return textureSampleLevel(src, smp, uv, 0).rgb; }', WRAP = (f, n) => `fn ${n}(uv: vec2f, a: f32, b: f32) -> vec3f { let px = 1 / U[0].xy; let shape = vec2f(1, U[0].x / U[0].y); let time = U[0].z; let scale = U[0].w;\n${f.code}\n}`;
const SRCS = f => `@group(0) @binding(1) var src: texture_2d<f32>; @group(0) @binding(2) var smp: sampler;\n${HEADF}\n${WRAP(f, 'effect')}\n@fragment fn fs(i: FS) -> @location(0) vec4f { return vec4f(clamp(effect(i.uv, U[1].x, U[1].y), vec3f(0), vec3f(1)), 1); }`;
const ST = app => app.boxS ||= { a: null, b: null, open: false };
export const boxBench = {
  blackbox(b) {
    const st = ST(b.app); return { st, draw(enc, s, o, out) { const i = b.tex('in' + s, b.w, b.h, 'rgba8unorm'), asp = b.w / b.h; b.fx(enc, s, s === 'A' ? 'Picture in' : null, i, IN, [Object.keys(INPUTS).indexOf(o.input), asp, 1.5 / b.h, 0]); const smp = b.smp ||= b.d.createSampler({ magFilter: 'linear', minFilter: 'linear' }), U = (p, q) => [b.w, b.h, b.t, b.w / b.k.clientWidth || 1, p, q, 0, 0];
        if (s === 'A' || !st.a) return void b.fx(enc, s, null, out, '@group(0) @binding(1) var src: texture_2d<f32>; @fragment fn fs(i: FS) -> @location(0) vec4f { return textureLoad(src, vec2i(i.pos.xy), 0); }', [0], 'u tex', [i.view]); const mid = st.b ? b.tex('mid', b.w, b.h, 'rgba8unorm') : out; b.fx(enc, s, st.open ? st.a.name : 'The box', mid, SRCS(st.a), U(o.k1, o.k2), 'u tex samp', [i.view, smp]); if (st.b) b.fx(enc, s, st.open ? st.b.name : 'Second box', out, SRCS(st.b), U(o.k3 ?? st.b.start[0], o.k4 ?? st.b.start[1]), 'u tex samp', [mid.view, smp]); },
      stats: () => [['Picture in', INPUTS[b.app.X.input]], ['Boxes opened', b.app.boxes || 0]] };
  },
};
const other = (f, n) => mixUp(FXS.filter(x => x !== f)).slice(0, n);
export const boxWidgets = {
  box(ui, x) {
    const a = ui.app, st = ST(a), twin = !!ui.lab.twin, w = el('<div class="well box"></div>'); x.append(w); a.boxes = ui.store.get('gr.boxes', 0); a.clean = ui.store.get('gr.boxclean', 0); let said = {}, wrong = 0, recent = [], opts;
    const deal = () => { let f; do f = pick(FXS); while (recent.includes(f)); recent = [...recent, f].slice(-7); st.a = f; st.b = twin ? pick(FXS.filter(g => g !== f && !(f.id === 'dots' || f.id === 'edges') || (g !== f && g.id === 'glow'))) : null; st.open = false; said = {}; wrong = 0; const r = v => Math.round((.25 + Math.random() * .5) * 20) / 20; a.X.k1 = f.start[0]; a.X.k2 = f.start[1]; if (st.b) { a.X.k3 = st.b.start[0]; a.X.k4 = st.b.start[1]; } a.X.input = 'scene'; const names = twin ? mixUp([st.a, st.b, ...other(st.a, 5).filter(g => g !== st.b).slice(0, 4)]) : mixUp([f, ...other(f, 5)]), mine = f.knobs, decoy = other(f, 3).flatMap(g => g.knobs).filter(k => !mine.includes(k)).slice(0, 2); opts = { names: names.map(g => [g.id, g.name]), k: mixUp([...new Set([...mine, ...decoy])]) }; ui.sync(); draw(); };
    const row = (key, title, list) => `<div class="ask"><p><b>${title}</b></p><div class="chips">${list.map(([v, t]) => `<button data-q="${key}" data-v="${esc(v)}" class="${said[key]?.v === v ? said[key].ok ? 'yes' : 'no' : ''}" ${said[key]?.ok ? 'disabled' : ''}>${esc(t)}</button>`).join('')}</div></div>`;
    const right = () => twin ? { n: st.a.id, m: st.b.id } : { n: st.a.id, p: st.a.knobs[0], q: st.a.knobs[1] };
    const draw = () => { const R = right(), done = Object.keys(R).every(k => said[k]?.ok); if (done && !st.open) { st.open = true; a.boxes++; ui.store.set('gr.boxes', a.boxes); if (!wrong) { a.clean++; ui.store.set('gr.boxclean', a.clean); } burstAt(w, 40, 1.2); }
      const ks = opts.k.map(t => [t, t]); w.innerHTML = st.open ? `<h3>${esc(st.a.name)}${st.b ? ', then ' + esc(st.b.name.toLowerCase()) : ''}</h3><p>${wrong ? `Opened after ${wrong} wrong guess${wrong > 1 ? 'es' : ''}.` : 'Opened without a wrong guess.'} ${esc(st.a.tell)}</p><p>This is everything that was inside. <code>t(uv)</code> reads the picture, and a and b are your two knobs.</p><pre class="inside">${esc(st.a.code)}</pre>${st.b ? `<p>${esc(st.b.tell)}</p><pre class="inside">${esc(st.b.code)}</pre>` : ''}<div class="row"><button class="go" data-n>Another box</button></div>` : `${twin ? row('n', 'What happens first?', opts.names) + row('m', 'And then?', opts.names) : row('n', 'What does it do?', opts.names) + (said.n?.ok ? row('p', 'What is knob 1?', ks) + row('q', 'What is knob 2?', ks) : '')}<div class="row"><button data-h>Which picture should I feed it?</button><button data-n>Another box</button></div><p class="say" role="status"></p>`; };
    w.onclick = e => { const b = e.target.closest('button'), d = b?.dataset; if (!d) return; if ('n' in d) return deal(); if ('h' in d) { w.querySelector('.say').textContent = HINT[a.X.input] || ''; return; } if (d.q) { const ok = right()[d.q] === d.v; said[d.q] = { v: d.v, ok }; if (!ok) wrong++; draw(); if (!ok) w.querySelector('.say').textContent = d.q === 'n' || d.q === 'm' ? 'No. What would that do to a single white dot? Feed it one and compare.' : 'No. Turn only that knob, all the way down and then all the way up.'; } };
    deal(); return { deal, get right() { return right(); }, end() { st.open = false; } };
  },
};
const HINT = { scene: 'A scene shows you everything at once, so it is hard to say what changed. Try one white dot. The box does the same thing to every single pixel.', dot: 'If the dot moved, split, or spread, the box reads neighboring pixels. If only its brightness changed, try "Dark to light" next.', edge: 'Look right next to the edge. Is it softer, or is there an extra line?', ramp: 'The ramp shows how each shade changes. If you see steps, the box rounds. If the ends move apart, it adds contrast.', lines: 'If lines bend, positions have changed. If lines vanish, pixels are being skipped.', bars: 'If the colors change but the white bar stays white, the box only works on color.', flat: 'Plain gray should come out as plain gray. If it does not, the box adds something, or it uses the position of the pixel.' };
