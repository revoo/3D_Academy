// Free play: lenses. Inside its ring, a lens shows the arena as another set of settings would draw it. The engine really draws the arena
// once more for every lens, but only the pixels inside the ring. Where two lenses overlap, their changes are added together.
import { View } from '../renderer.js';
import { v3, m4, clamp } from '../math.js';
import { el, esc } from '../ui.js';
import { quat } from './body.js';
const { min, max, hypot } = Math, P0 = 'u dyn samp', MAX = 5;
const own = n => ({ name: `Your pass ${n}`, say: 'Only this lens uses the pass that you wrote.', own: 'own' + n });
export const LENSES = [
  { name: 'Triangles', say: 'It draws the edges of all triangles. Look at the knot, and then at a crate.', S: { wire: 'overlay' } },
  { name: 'Distances', say: 'Near is bright, and far is dark. Most effects read this picture.', S: { view: 'depth' } },
  { name: 'Directions', say: 'The color tells you which way a surface faces.', S: { view: 'normal' } },
  { name: 'No shadows', say: 'The same arena, but nobody asks the shadow maps.', S: { shadows: false, rtShadow: false, spotShadows: false, lampShadows: false } },
  { name: 'Paint only', say: 'The color of each surface before any light falls on it.', S: { view: 'albedo' } },
  { name: 'Clear air', say: 'Fog and smoke are gone.', yank: ['Fog march', 'Smoke and glass'] },
  { name: 'Layers of paint', say: 'The brighter a spot is, the more often it was painted.', S: { view: 'overdraw' } },
  { name: 'Motion', say: 'Gray stands still. Any other color moves.', S: { view: 'velocity' } },
  { name: 'Lamps per pixel', say: 'It counts the lamps that each pixel has to ask.', S: { view: 'lightcount' } },
  { name: 'Flat', say: 'The small bumps are gone. They were only painted on.', S: { normalMap: false } },
  { name: 'Texture sizes', say: 'Each color stands for one size of the texture. Far away, a smaller copy is enough.', S: { view: 'mips' } },
  { name: 'Heat', say: 'Dark is cold, and bright is hot. It only looks at the finished colors.', S: { thermal: 1 } },
  { name: 'Before', say: 'It shows the version that you marked as "before".', before: true },
  own(1), own(2), own(3), own(4),
];
export class Lenses {
  constructor(desk) { Object.assign(this, { desk, a: desk.app, drawn: 0 }); }
  list() { return this.desk.toys.list.filter(t => t.K.lens && !t.away); }
  can(k) { const q = LENSES[k]; return !!q && (!q.own || !!this.a.r.own[q.own]?.on) && (!q.before || !!this.desk.before); }
  hides(k) { return this.list().some(t => LENSES[t.val - 1]?.own === k); } // a pass inside a lens does not run in the big picture
  patch(S, k) { const q = LENSES[k], a = this.a; if (!q) return S; if (q.before) return { ...S, ...a.off, view: 'final' }; if (q.own) { const o = S.order.length ? S.order : ['ssr', 'fog', 'smoke', 'taa', 'bloom', 'tone', 'fxaa', 'fun']; return { ...S, order: o.includes(q.own) ? o : this.desk.mine.order.includes(q.own) ? this.desk.mine.order : [...o, q.own], lensOwn: [...(S.lensOwn || []), q.own] }; } return { ...S, ...q.S, yank: q.yank ? [...S.yank, ...q.yank] : S.yank }; }
  model(t) { const b = t.b, k = t.size * .965; return new Float32Array([...v3.mul(b.R[0], k), 0, ...v3.mul(b.R[1], k), 0, ...b.R[2], 0, ...b.p, 1]); }
  rect(M) { // the part of the screen that the ring covers
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, behind = 0; for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, x = Math.cos(a) * .52, y = Math.sin(a) * .52, w = M[3] * x + M[7] * y + M[15]; if (w < .05) { behind++; continue; } const u = ((M[0] * x + M[4] * y + M[12]) / w + 1) / 2, v = (1 - (M[1] * x + M[5] * y + M[13]) / w) / 2; x0 = min(x0, u); x1 = max(x1, u); y0 = min(y0, v); y1 = max(y1, v); } if (behind === 16) return null; if (behind) return [0, 0, 1, 1]; const e = .03, r = [max(0, x0 - e), max(0, y0 - e), min(1, x1 + e), min(1, y1 + e)]; return r[2] > r[0] && r[3] > r[1] ? r : null;
  }
  static back(M) { // from a place on the screen back to a place on the lens
    const a = M[0], b = M[4], c = M[12], d = M[1], e = M[5], f = M[13], g = M[3], h = M[7], i = M[15], A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C; if (Math.abs(D) < 1e-9) return null; const k = 1 / D; return new Float32Array([A * k, B * k, C * k, 0, (c * h - b * i) * k, (a * i - c * g) * k, (b * g - a * h) * k, 0, (b * f - c * e) * k, (c * d - a * f) * k, (a * e - b * d) * k, 0, 0, 0, 0, 1]);
  }
  carry() { // a lens that you carry stays in front of your eye
    for (const t of this.list()) if (t.carry) { const a = this.a, c = a.camera(), f = c.fwd, yaw = Math.atan2(-f[0], -f[2]), p = Math.asin(clamp(f[1], -1, 1)), b = t.b; b.frozen = true; b.v = [0, 0, 0]; b.q = quat.norm(quat.mul(quat.yaw(yaw), [Math.sin(p / 2), 0, 0, Math.cos(p / 2)])); b.R = quat.axes(b.q); b.p = v3.add(v3.mad(c.eye, f, t.size * 1.25), v3.mul(b.R[0], (t.slot || 0) * t.size * .55)); t.dirty = true; }
  }
  draw(enc, cam, cull, ow, oh) {
    const a = this.a, r = a.r, B = r.views.B, L = this.list().filter(t => this.can(t.val - 1)); this.drawn = 0; if (!L.length || a.show === 'off' && a.step == null || this.desk.numbers.weighing || !B.outE || !B.clean) return;
    const jobs = L.map(t => { const M = m4.mul(B.clean, this.model(t)); return { t, M, k: [t.val - 1], rect: this.rect(M), d: v3.dist(cam.eye, t.b.p) }; }).filter(j => j.rect).sort((x, y) => y.d - x.d), n = jobs.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const f = jobs[i], q = jobs[j], R = [max(f.rect[0], q.rect[0]), max(f.rect[1], q.rect[1]), min(f.rect[2], q.rect[2]), min(f.rect[3], q.rect[3])], H = Lenses.back(f.M); if (R[2] > R[0] && R[3] > R[1] && H && f.t.val !== q.t.val) jobs.push({ t: q.t, M: q.M, H, k: [f.t.val - 1, q.t.val - 1], rect: R }); }
    const todo = jobs.slice(0, MAX), timer = r.timer, S0 = { ...a.B, gpu: false, occlusion: false, autoExposure: false, exposure: a.B.exposure * (a.B.autoExposure ? B.auto || 1 : 1) }; r.lenses ||= []; r.timer = { mark: () => timer.mark('B', 'Lenses') };
    try { todo.forEach((j, i) => { const v = r.lenses[i] ||= Object.assign(r.ready(new View('L' + i)), { lens: true }), key = j.k.join(), before = j.k.some(k => LENSES[k].before); if (v.key !== key) { v.key = key; v.histOK = false; } v.rect = j.rect; j.v = v; r.render(enc, v, j.k.reduce((S, k) => this.patch(S, k), S0), cam, cull, before && a.Woff ? { ...a.W, ...a.Woff } : a.W, ow, oh); }); } finally { r.timer = timer; }
    const p = r.pipe('glass', { groups: [P0, 'tex depth'], t: ['rgba8unorm'] }), q = enc.beginRenderPass({ colorAttachments: [{ view: B.outE.view, loadOp: 'load', storeOp: 'store' }], timestampWrites: timer.mark('B', 'Lenses') }); q.setPipeline(p); for (const j of todo) { q.setBindGroup(0, r.bind(P0, B.frame, r.pslotRes, r.clampS), [r.slot(j.M, [0, 1, j.H ? 1 : 0, 0], [0, 0, 1, 1], j.H)]); q.setBindGroup(1, r.bind('tex depth', j.v.outE.view, B.depthE.view)); q.draw(6); } q.end(); this.drawn = todo.length; if (todo.some(j => j.H)) this.desk.did('stack');
  }
  // ---------- the panel of one lens ----------
  panel(t, redraw) {
    const x = el(`<div><p class="lsay"></p><div class="chips lens">${LENSES.map((q, k) => q.own && !this.a.r.own[q.own] ? '' : `<button data-v="${k + 1}" aria-pressed="${t.val === k + 1}">${esc(q.name)}</button>`).join('')}</div><div class="row"><button data-carry aria-pressed="${!!t.carry}">${t.carry ? 'Put it down here' : 'Carry it with me'}</button></div></div>`), say = () => { const q = LENSES[t.val - 1]; x.querySelector('.lsay').textContent = q.before && !this.desk.before ? 'First press Mark as "before" at the top. Then change something.' : q.say; }; say();
    x.onclick = e => { const d = e.target.closest('button')?.dataset; if (!d) return; e.stopPropagation(); if (d.v) { const o = t.val; t.val = +d.v; this.desk.act(`Lens: ${LENSES[t.val - 1].name}`, () => { t.val = o; redraw(); }); redraw(); } if ('carry' in d) { t.carry = !t.carry; if (t.carry) { const n = this.list().filter(q => q.carry && q !== t).length; t.slot = n ? n % 2 ? 1 : -1 : 0; } redraw(); } }; return x;
  }
}
