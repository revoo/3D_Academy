// Free play: one frame in slow motion. The engine stops in the middle of the frame, and every picture goes a little further than the last
// one. Objects appear one triangle after another, and screen passes sweep down like a blind. You can walk around the unfinished frame.
import { clamp } from '../math.js';
import { el, esc, msf, num } from '../ui.js';
import { PASSES, groupOf, inks } from './passes.js';
const { min, max, round, abs, sqrt, ceil } = Math;
export class Slow {
  constructor(desk) { Object.assign(this, { desk, a: desk.app, on: false, play: true, dir: 1, len: 30, real: false, at: { key: '', f: 0 }, segs: [], hold: 0 }); }
  open() {
    const a = this.a, D = this.desk; if (this.on) return; document.exitPointerLock?.(); D.tape.close(); D.sheets.close(); this.was = { show: a.show }; a.show = 'on'; const E = a.r.timer.ema.B || {}; this.ms = {}; this.total = 0; for (const k in E) if (!E[k].debug) { this.ms[k] = E[k].ms; this.total += E[k].ms; } Object.assign(this, { on: true, play: true, dir: 1, hold: 0, u: 0, seen: false, last: performance.now() }); this.read(); a.step = .001; this.bar(); D.did('slow'); D.compare();
  }
  close() { const a = this.a; if (!this.on) return; this.on = false; a.step = null; a.r.views.B.histOK = false; if (this.was.show !== 'on') a.show = this.was.show; this.box?.remove(); this.edge?.remove(); this.box = this.edge = null; this.desk.compare(); }
  toggle() { if (this.on) this.close(); else this.open(); }
  // ---------- the frame as a row of passes ----------
  read() {
    const E = this.a.r.views.B.events, S = [], seen = {}, out = this.a.B.yank; E.forEach((e, i) => { let s = S.at(-1); if (!s || s.name !== e.pass) { const k = seen[e.pass] = (seen[e.pass] || 0) + 1; S.push(s = { key: e.pass + k, name: e.pass, first: i, n: 0, out: out.includes(e.pass) }); } s.n++; }); if (!S.length) return; const count = {}; for (const s of S) count[s.name] = (count[s.name] || 0) + s.n;
    let sum = 0; for (const s of S) { s.ms = (this.ms[s.name] || 0) * s.n / count[s.name]; s.w = s.out ? 0 : this.real ? max(this.total * .002, s.ms) : .7 + min(2.4, sqrt(s.n - 1) * .3); sum += s.w; } let u = 0; for (const s of S) { s.u = u; s.w /= sum || 1; u += s.w; } this.segs = S;
  }
  where(u) { const S = this.segs; u = clamp(u, 0, 1); for (const s of S) if (s.w && u <= s.u + s.w + 1e-9) return { key: s.key, f: clamp((u - s.u) / s.w, 0, 1) }; const l = S.findLast(s => s.w); return { key: l?.key || '', f: 1 }; }
  seg() { return this.segs.find(s => s.key === this.at.key) || this.segs.find(s => s.w) || this.segs[0]; }
  // walking changes how many objects are drawn, so the place is kept as "this pass, this far", and not as a number of draw calls
  frame() {
    const now = performance.now(), dt = min(.25, (now - this.last) / 1000); this.last = now; this.read(); if (!this.segs.length) return; const s0 = this.seg(); this.u = s0.u + this.at.f * s0.w;
    if (this.play) { if (this.hold > 0) { this.hold -= dt; if (this.hold <= 0) this.u = this.dir > 0 ? 0 : 1; } else { this.u += this.dir * dt / this.len; if (this.u >= 1 || this.u <= 0) { this.u = clamp(this.u, 0, 1); this.hold = this.dir > 0 ? max(1.6, this.len * .06) : .6; if (this.dir > 0) this.desk.did('slowend'); } } }
    this.at = this.where(this.u); const s = this.seg(); this.a.step = max(.001, s.first + this.at.f * s.n); this.a.B.view !== 'final' && this.a.ui.set('view', 'final', true);
  }
  one(d) { // one order further or back
    this.play = false; this.hold = 0; const E = this.a.r.views.B.events, Y = this.a.B.yank; let n = d > 0 ? Math.floor(this.a.step + 1e-4) + 1 : ceil(this.a.step - 1e-4) - 1; while (n > 1 && n < E.length && Y.includes(E[n - 1]?.pass)) n += d; n = clamp(n, 1, E.length); const s = this.segs.find(q => n > q.first && n <= q.first + q.n); if (s) this.at = { key: s.key, f: (n - s.first) / s.n }; }
  skip(d) { const L = this.segs.filter(s => s.w), i = L.indexOf(this.seg()), s = L[d < 0 && this.at.f > .15 ? i : clamp(i + d, 0, L.length - 1)]; if (s) { this.at = { key: s.key, f: 0 }; this.hold = 0; } }
  // ---------- the strip ----------
  bar() {
    const b = this.box = el(`<div class="strip" id="fp-slow"><p class="cap"></p><div class="track"><canvas aria-hidden="true"></canvas><input type="range" min="0" max="1000" step=".5" value="0" aria-label="Place in the frame"></div><div class="row2"><button data-play class="act">Stop</button><button data-dir>Backward</button><div class="chips"><button data-skip="-1" title="Last pass">◂◂</button><button data-one="-1" title="One order back">◂</button><button data-one="1" title="One order further">▸</button><button data-skip="1" title="Next pass">▸▸</button></div><div class="chips sp">${[[10, '10 s'], [30, '30 s'], [120, '2 min']].map(([s, n]) => `<button data-len="${s}">${n}</button>`).join('')}</div><label class="tick"><input type="checkbox" ${this.real ? 'checked' : ''}> Real proportions</label><output></output><button data-close>Close</button></div></div>`), r = b.querySelector('input[type=range]');
    this.edge = el('<div id="fp-edge" hidden></div>'); document.getElementById('stage').append(this.edge); r.oninput = () => { this.play = false; this.hold = 0; this.at = this.where(r.value / 1000); }; b.querySelector('.tick input').onchange = e => { this.real = e.target.checked; this.read(); };
    b.onclick = e => { const d = e.target.closest('button')?.dataset; if (!d) return; if ('play' in d) { this.play = !this.play; if (this.play && !this.hold && this.u >= 1 && this.dir > 0) this.at = this.where(0); } if ('dir' in d) { this.dir *= -1; this.hold = 0; this.play = true; this.desk.did('slowback'); } if (d.len) this.len = +d.len; if (d.one) this.one(+d.one); if (d.skip) this.skip(+d.skip); if ('close' in d) this.close(); else this.paint(); }; this.desk.low.append(b); this.paint();
  }
  paint() {
    const b = this.box; if (!b || !this.segs.length) return; const s = this.seg(), v = this.a.r.views.B, e = v.at, f = this.at.f, P = PASSES.find(p => p.names.includes(s.name)), r = b.querySelector('input[type=range]'), put = (q, t) => { const x = b.querySelector(q); if (x.innerHTML !== t) x.innerHTML = t; };
    if (document.activeElement !== r || this.play) r.value = this.u * 1000; r.style.setProperty('--at', this.u * 100 + '%'); put('[data-play]', this.play ? 'Stop' : 'Go on'); b.querySelector('[data-dir]').textContent = this.dir > 0 ? 'Backward' : 'Forward'; b.querySelectorAll('[data-len]').forEach(q => q.setAttribute('aria-pressed', +q.dataset.len === this.len));
    const i = s.first + f * s.n, end = this.u >= 1, k = i - ceil(i) + 1, part = e?.grow && /×/.test(e.label) ? `${max(1, round(k * +e.label.split('× ')[1]))} of ${e.label.split('× ')[1]} × ${esc(e.label.split(' ×')[0])}` : esc(e?.label || ''); put('.cap', end ? '<b>The frame is finished</b> Now the screen gets it, and the next frame begins.' : `<b style="--g:var(--g-${groupOf(s.name)})"><i></i>${esc(P?.name || s.name)}</b> <span>${esc(P?.say.split('. ')[0] || 'A small helper step')}.</span><em>${part}${e?.tris > 2 ? `, ${num(e.tris)} triangles` : ''}</em>`);
    const done = this.segs.reduce((q, z) => q + (z === s ? z.ms * f : z.u < s.u && !z.out ? z.ms : 0), 0); put('output', this.total ? `${msf(done)} of ${msf(this.total)} ms, slowed down ${num(round(this.len * 1000 / this.total / 100) * 100 || round(this.len * 1000 / this.total))}×` : '');
    const w = !end && e && !e.grow && v.wipe; this.edge.hidden = !w; if (w) this.edge.style.top = w.k * 100 + '%';
    const c = b.querySelector('canvas'), d = min(devicePixelRatio || 1, 2), W = round(c.clientWidth * d), H = round(c.clientHeight * d); if (!W) return; if (c.width !== W) c.width = W; if (c.height !== H) c.height = H; const x = c.getContext('2d'), ink = inks(c); x.clearRect(0, 0, W, H); for (const q of this.segs) { const l = q.u * W, n = q.w * W, past = clamp((this.u - q.u) / (q.w || 1), 0, 1); x.fillStyle = ink(`--g-${groupOf(q.name)}`); x.globalAlpha = .32; x.fillRect(l, 0, max(0, n - 1.5 * d), H); x.globalAlpha = 1; x.fillRect(l, 0, max(0, n - 1.5 * d) * past, H); }
  }
}
