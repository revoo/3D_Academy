// Free play: toy cameras. A camera is one more point from which the whole arena is drawn. Its picture is kept and shown on a screen.
// The screen is part of the arena, so a camera can also see its own screen. It always sees the picture of the last frame.
import { View, SCREENS, SCW, SCH } from '../renderer.js';
import { INNER } from '../shaders.js';
import { v3 } from '../math.js';
export class Eyes {
  constructor(desk) { Object.assign(this, { desk, a: desk.app, drawn: 0 }); }
  get T() { return this.desk.toys; } cams() { return this.T.list.filter(t => t.K.eye && t.no); } tvs() { return this.T.list.filter(t => t.K.tv); }
  used() { const tv = this.tvs(); return this.cams().filter(c => tv.some(t => t.val === c.no)); } // nobody looks at the others, so they are not drawn
  view(t) { const b = t.b, f = v3.mul(b.R[2], -1); return { eye: v3.mad(v3.mad(b.p, f, .52 * t.size), b.R[1], -.14 * t.size), fwd: f, up: b.R[1] }; }
  settings(t) { const B = this.a.B, r = this.a.r, same = { ...B, fov: t.val || 60, aa: 'none', occlusion: false, gpu: false, swarm: 'none', autoExposure: false, exposure: B.exposure * (B.autoExposure ? r.views.B.auto || 1 : 1), tonemap: 'clamp', bloom: false, view: 'final', wire: 'off', order: [], yank: [], scale: 1, hog: 0, outline: 0, steps: 0, pixel: 0, mirrors: 0, tv: 0, thermal: 0, hue: 0, waves: 0, levels: 256 }; return B.camFull ? same : { ...same, ssao: false, ssr: false, rtReflect: false, rtShadow: false, gi: B.gi === 'traced' ? 'flat' : B.gi, prepass: false, path: 'forward', cascades: 1, shadowRes: Math.min(1024, B.shadowRes), shadowDist: 30, shadowFilter: 'pcf3', fogSteps: Math.min(12, B.fogSteps), halfSmoke: true }; }
  encode(enc) {
    const { r, a } = { r: this.a.r, a: this.a }, tv = this.tvs(); if (tv.length && !this.ready) { this.ready = true; this.desk.plugs.screens(true); } const list = this.used(); this.drawn = 0; if (!list.length || (a.step != null && !this.desk.slow.on) || this.desk.numbers.weighing && a.B.camEvery > 1) return;
    r.screens ||= (() => { const tex = r.g.tex(SCW, SCH, 'rgba8unorm-srgb', 0x10 | 0x04 | 0x02, { layers: SCREENS, mips: 6, label: 'screens' }); return { tex, view: tex.createView({ dimension: '2d-array' }) }; })();
    const timer = r.timer, every = Math.max(1, a.B.camEvery | 0), due = list.filter((c, i) => (r.frame + i) % every === 0); r.timer = { mark: () => timer.mark(a.show === 'off' ? 'A' : 'B', 'Toy cameras') };
    try { for (const t of due) { const v = r.cams[t.no] ||= Object.assign(r.ready(new View('C' + t.no)), { cam: true }), c = this.view(t); r.render(enc, v, this.settings(t), c, c, a.W, SCW, SCH); enc.copyTextureToTexture({ texture: v.outE.tex }, { texture: r.screens.tex, origin: [0, 0, t.no - 1] }, [SCW, SCH, 1]); r.mipLayer(enc, r.screens.tex, t.no - 1); this.drawn++; } } finally { r.timer = timer; }
    if (r.taps.peek === 2 && due[0]) r.taps.tile(enc, r.views.B, 'cam', r.cams[due[0].no].outE);
  }
  close() { this.ready = false; }
  frustum(a) { for (const t of this.cams()) { const c = this.view(t), on = this.desk.hands.hover?.toy === t || this.desk.one?.t === t; if (!on) continue; const k = Math.tan((t.val || 60) * Math.PI / 360), R = t.b.R, L = 2.2, p = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => v3.add(c.eye, v3.add(v3.mul(c.fwd, L), v3.add(v3.mul(R[0], x * k * L * SCW / SCH), v3.mul(R[1], y * k * L))))); p.forEach((q, i) => { a.line(c.eye, q, [1, .62, .2, .9]); a.line(q, p[(i + 1) % 4], [1, .62, .2, .9]); }); } }
}
export const eyesOn = () => INNER.screens;
