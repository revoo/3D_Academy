// Free play: gremlins. A small creature breaks one thing in the frame. You find out which pass it was, and then you shoot the gremlin. That
// repairs the damage. The creature uses the same settings and the same taps as everybody else, so every tool on the desk can find it.
import { v3 } from '../math.js';
import { el, esc, store } from '../ui.js';
import { BY, PASSES, pulled } from './passes.js';
import { quat } from './body.js';
const { max, random, hypot } = Math, pickOne = a => a[Math.floor(random() * a.length)];
// S: what it changes. tap: a picture that it swaps. is: the passes that count as the right answer. if: it needs these effects
export const MISCHIEF = [
  { id: 'bright', is: ['tone'], S: { exposure: 3.4 }, hint: 'Everything is wrong in the same way, near and far.', say: 'It turned the exposure up. The light in the arena was fine, but the last curve let too much of it through.' },
  { id: 'bands', is: ['tone'], S: { levels: 7 }, hint: 'Look at the sky. It should change smoothly.', say: 'The screen got only 7 levels of brightness. So a smooth sky breaks into steps.' },
  { id: 'dim', is: ['tone', 'main'], S: { linear: false }, hint: 'Compare the dark side of a crate with the bright side.', say: 'It mixed up two ways of writing down brightness. Light was added with the wrong numbers, so the dark parts came out far too dark.' },
  { id: 'inside', is: ['main', 'depth'], S: { flipNormal: true }, hint: 'Look closely at walls and crates. Where does the light in the small bumps come from?', say: 'It turned the bumps upside down. Dents look like hills now, because the light falls on the wrong side of them.' },
  { id: 'blocks', is: ['main'], S: { filter: 'nearest' }, if: S => S.tex && S.filter !== 'nearest', hint: 'Walk up to a wall. Then look far down the floor and move.', say: 'It switched off the mixing between neighboring dots of a texture. Near things look blocky, and far things flicker.' },
  { id: 'mush', is: ['main'], S: { mipBias: 4.5 }, if: S => S.tex, hint: 'Shapes are still sharp. Something on them is not.', say: 'It made the card read much smaller copies of every texture. They are meant for things far away.' },
  { id: 'nosky', is: ['main'], S: { ambientOn: 0 }, hint: 'Look at a place that the sun does not reach.', say: 'It took away the light from the sky. Now a shadow gets no light at all.' },
  { id: 'glare', is: ['main'], S: { specOn: 4 }, if: S => S.shading === 'pbr', hint: 'Walk around a crate. Does the bright part move with you?', say: 'It made every mirror light four times too strong. That part of the light moves when you move.' },
  { id: 'hover', is: ['shadow'], S: { shadowBias: .4, normalBias: 8 }, if: S => S.shadows, hint: 'Look at the place where a crate touches the floor.', say: 'It pushed the shadows away from their objects. Now everything seems to float.' },
  { id: 'rash', is: ['shadow'], S: { shadowBias: -.05, normalBias: 0 }, if: S => S.shadows, hint: 'Look at a surface in full sunlight.', say: 'Each dot of the shadow map covers a small patch. Without a safety margin, a surface throws shadows on itself.' },
  { id: 'coarse', is: ['shadow'], S: { shadowRes: 256, shadowFilter: 'hard' }, if: S => S.shadows && S.shadowRes > 512, hint: 'Follow the edge of a shadow with your eyes.', say: 'It shrank the shadow map to 256 × 256 dots. You can count the dots at the edges.' },
  { id: 'stuck', is: ['shadow'], tap: ['shadow', { mode: 'freeze' }], if: S => S.shadows, hint: 'Watch something that moves, and watch the floor beside it. Then walk a few steps.', say: 'It held on to one old shadow map. The world moved on, and the shadows did not.' },
  { id: 'dirt', is: ['ao'], S: { aoRadius: 2.6, aoStrength: 5 }, if: S => S.ssao, hint: 'Look at places where two things meet.', say: 'The search for corners reached almost 3 meters. So the floor beside a wall counts as a corner.' },
  { id: 'grain', is: ['ao'], S: { aoSamples: 2, aoBlur: false }, if: S => S.ssao, hint: 'Stand still. Something crawls in the soft shadows of the corners.', say: 'Two samples for each pixel are far too few. And the blur that hides the noise was gone.' },
  { id: 'white', is: ['ao'], tap: ['ao', { mode: 'noise' }], if: S => S.ssao, hint: 'The small screens in the rack tell the truth.', say: 'It put noise into the picture of the corners. The main pass believed it.' },
  { id: 'layers', is: ['fog'], S: { fogSteps: 3, fogNoise: false }, if: S => S.fog > .008, hint: 'Look at the air, and not at the walls.', say: 'The fog took only 3 big steps. So you can see where each step begins.' },
  { id: 'soup', is: ['fog'], S: { airHide: false, fogForward: .96 }, if: S => S.fog > .008, hint: 'Turn toward the sun. Then turn away from it.', say: 'The fog shines, but it does not hide anything anymore. And it throws all its light straight on.' },
  { id: 'dream', is: ['bloom'], S: { bloomThreshold: 0, bloomStrength: .55 }, if: S => S.bloom, hint: 'Edges are soft, and dark things next to bright ones are not dark anymore.', say: 'It told the glow that everything is bright. So the whole picture shines over itself.' },
  { id: 'late', is: ['bloom', 'tone'], S: { order: ['ssr', 'fog', 'smoke', 'taa', 'tone', 'fxaa', 'fun', 'bloom'], bloomStrength: .3, bloomThreshold: .2 }, if: S => S.bloom && !S.order.length, hint: 'Look at the order of the passes in the rack.', say: 'It moved the glow behind the tone curve. The curve could not squeeze the extra light, so it burned out.' },
  { id: 'trails', is: ['taa'], S: { clampHist: false, motion: false, blend: .04 }, if: S => S.aa === 'taa', hint: 'Look from side to side.', say: 'The smoothing kept old pictures and put them in the wrong place. Everything that moves pulls a trail.' },
  { id: 'shake', is: ['taa'], S: { blend: 1 }, if: S => S.aa === 'taa' && S.jitter, hint: 'Stand still and look at a thin edge.', say: 'The camera still shakes by less than a pixel. But the new picture was not mixed with old ones, so you see the shaking.' },
  { id: 'gone', is: ['depth', 'main'], S: { boundsScale: .25 }, if: S => S.frustum, hint: 'Look at the left and right edge of the screen while you turn.', say: 'It lied about the size of all objects. The engine thought they were out of view and skipped them too early.' },
  { id: 'blunt', is: ['depth', 'main'], S: { lodScale: 5 }, if: S => S.lod, hint: 'Look at round things. Count their corners.', say: 'It swapped in the simple models much too early. They are made for things far away.' },
  { id: 'greedy', is: ['fog'], S: { fogSteps: 96, fogHalf: false }, if: S => S.fog > .008 && S.fogHalf, slow: 1, hint: 'The picture looks fine. Look at the times.', say: 'The fog took 96 steps at full size. Almost nothing changed in the picture, but it costs many times more.' },
  { id: 'hungry', is: ['ao'], S: { aoSamples: 64, aoHalf: false }, if: S => S.ssao && S.aoHalf, slow: 1, hint: 'The picture looks fine. Look at the times.', say: 'The corners got 64 samples at full size. The blur makes 16 samples look almost the same.' },
  { id: 'huge', is: ['shadow'], S: { shadowRes: 4096, cascades: 4, shadowFilter: 'disc' }, if: S => S.shadows && S.shadowRes < 4096, slow: 1, hint: 'The picture looks fine. Look at the times.', say: 'Four shadow maps with 4096 × 4096 dots each. Your screen does not have enough pixels to show that.' },
];
const HOME = { S: { ssao: true, fog: .025, aa: 'taa', bloom: true }, W: { bots: 10, sunPitch: 38 }, toys: T => { for (const [x, y, z] of [[-1.6, .4, 7], [-.75, .4, 7.1], [-1.2, 1.2, 7]]) T.make('crate', [x, y, z]); T.make('knot', [1.6, .5, 7.4]); T.make('mirror', [.6, .45, 8.6]); T.make('ball', [2.6, .35, 8.4]); } };
export class Gremlin {
  constructor(desk) { Object.assign(this, { desk, a: desk.app, m: null, log: store.get('gr.gremlin', {}), score: 0 }); }
  get on() { return !!this.m; } hidesFault(k) { return this.m?.tap?.[0] === k && !this.named; }
  usable() { const a = this.a, S = a.B; return MISCHIEF.filter(m => (!m.if || m.if(S)) && !(m.S && Object.entries(m.S).every(([k, v]) => JSON.stringify(S[k]) === JSON.stringify(v))) && !(m.tap && a.r.taps.fault[m.tap[0]]) && m.is.some(id => this.desk.isOn(id) && !this.desk.isPulled(id))); }
  // ---------- a round ----------
  async start(id) {
    const D = this.desk, a = this.a; if (this.m) this.stop(); D.tape.close(); D.sheets.close(); D.slow.close(); D.memory.close(); if (D.numbers.weighing) return; if (this.usable().length < 12) { await D.begin({ name: 'The haunted workshop', ...HOME }); } a.setPaused(false); const U = this.usable(), fresh = U.filter(m => !this.log[m.id]), level = Object.keys(this.log).length; let L = fresh.length ? fresh : U; if (level < 4) L = L.filter(m => !m.slow); const m = id ? MISCHIEF.find(q => q.id === id) : pickOne(L.length ? L : U); if (!m) return;
    this.m = m; this.old = {}; for (const k in m.S || {}) this.old[k] = structuredClone(a.B[k]); Object.assign(a.B, structuredClone(m.S || {})); if (m.tap) a.r.taps.set(...m.tap); for (const v of Object.values(a.r.views)) v.histOK = false; Object.assign(this, { named: null, wrong: 0, hints: 0, peeked: false, t0: performance.now(), tries: new Set(), done: false });
    const e = a.camera(), f = v3.norm([e.fwd[0], 0, e.fwd[2]]), p = v3.mad([e.eye[0], .4, e.eye[2]], f, 4); this.t = D.toys.make('gremlin', p, { q: quat.yaw(a.player.yaw + Math.PI) }); if (this.t) { this.t.b.v = [0, 4, 0]; this.puff(p); } D.ui.sync(); this.bar(); D.did('hunt'); if (D.tab === 'dares') D.show('dares');
  }
  // the settings as they were before the gremlin came. Saving uses them, so the damage never gets into a saved scene
  clean(B) { if (!this.m || this.done) return; for (const k in this.old) if (JSON.stringify(B[k]) === JSON.stringify(this.m.S[k])) B[k] = this.old[k]; }
  repair() { const a = this.a, m = this.m; if (!m || this.done) return; for (const k in this.old) if (JSON.stringify(a.B[k]) === JSON.stringify(m.S[k])) a.B[k] = structuredClone(this.old[k]); if (m.tap) a.r.taps.set(m.tap[0], null); for (const v of Object.values(a.r.views)) v.histOK = false; this.done = true; this.desk.ui.sync(); this.desk.refresh(); }
  stop() { if (!this.m) return; this.peek(false); this.repair(); if (this.t) { this.desk.toys.drop(this.t); this.t = null; } this.m = null; this.box?.remove(); this.box = null; if (this.desk.tab === 'dares') this.desk.show('dares'); }
  puff(p) { const s = this.a.scene; for (let i = 0; i < 6; i++) s.addPuff(v3.add(p, [(random() - .5) * .4, random() * .4, (random() - .5) * .4]), .5); }
  fixed(byHand) {
    const m = this.m, D = this.desk; if (this.done) return; const s = max(1, 3 - this.wrong - this.hints - +this.peeked); this.stars = byHand ? 3 : s; this.byHand = byHand; this.repair(); this.log[m.id] = max(this.log[m.id] || 0, this.stars); store.set('gr.gremlin', this.log); this.score++; if (this.t) { this.puff(this.t.b.p); D.toys.drop(this.t); this.t = null; } this.bar(); D.did('caught'); if (!this.hints && !this.wrong && !this.peeked) D.did('clean'); if (D.tab === 'dares') D.show('dares');
  }
  // it was hit by a shot, or grabbed
  touch() {
    if (!this.m || this.done) return; if (this.named) { this.fixed(false); return; } this.dodge(); this.desk.ui.toast('Too quick! Find out which pass it broke. Then it cannot hide.');
  }
  dodge() { const t = this.t; if (!t) return; this.puff(t.b.p); const a = this.a, e = a.camera().eye; for (let i = 0; i < 20; i++) { const g = random() * 6.28, r = 3 + random() * 4, p = [e[0] + Math.cos(g) * r, .5, e[2] + Math.sin(g) * r], f = a.camera().fwd; if (v3.dot(v3.sub(p, e), f) < 1 && i < 15) continue; if (a.scene.solid.some(s => p[0] > s.lo[0] - .4 && p[0] < s.hi[0] + .4 && p[2] > s.lo[2] - .4 && p[2] < s.hi[2] + .4 && s.hi[1] > .1 && s.lo[1] < 1)) continue; t.b.p = p; t.b.v = [0, 3, 0]; t.b.wake(); this.puff(p); break; } }
  guess(id) {
    const m = this.m; if (!m || this.named || this.done) return; if (m.is.includes(id)) { this.named = id; const t = this.t; if (t) t.it.glow = 1.4; if (!t) { this.fixed(false); return; } } else { this.wrong++; this.tries.add(id); this.dodge(); } this.bar();
  }
  hint() { this.hints++; this.bar(); }
  peek(on) { // the healthy frame is drawn as the other side of "before and now"
    const a = this.a; if (on === !!this.pk) return; if (on) { this.pk = { off: a.off, Woff: a.Woff, show: a.show }; const B = { ...a.B, hooked: a.B.hooked && !!a.r.hooks }; this.clean(B); a.off = B; a.Woff = null; a.show = 'off'; this.peeked = true; } else { Object.assign(a, this.pk); this.pk = null; } }
  // ---------- every frame ----------
  early(dt) { // it hops around in front of you, and it keeps its distance
    const t = this.t; if (!t || !dt) return; const b = t.b, a = this.a, e = a.player.pos; b.quiet = 0; this.hop = (this.hop ?? .6) - dt; const up = b.R[1][1], flat = v3.sub(b.p, e); b.w = v3.mul(b.w, Math.exp(-dt * 5)); if (up < .9) { const ax = v3.cross(b.R[1], [0, 1, 0]); b.w = v3.add(b.w, v3.mul(ax, dt * 40)); } if (b.p[1] < -1 || hypot(flat[0], flat[2]) > 16) this.dodge();
    if (this.hop > 0 || b.touch < .5) return; this.hop = this.named ? .9 + random() * .6 : .35 + random() * 1.1; const d = hypot(flat[0], flat[2]) || 1, f = a.camera().fwd, want = v3.add([e[0], 0, e[2]], [f[0] * 5 + (random() - .5) * 6, 0, f[2] * 5 + (random() - .5) * 6]), g = d < 2 ? v3.mul(flat, 1 / d) : v3.norm(v3.sub([want[0], 0, want[2]], [b.p[0], 0, b.p[2]])), k = this.named ? 1 : 2.4; b.v = [g[0] * k, this.named ? 1.6 : 2.6 + random() * 1.6, g[2] * k]; const yaw = Math.atan2(-g[0], -g[2]), now = Math.atan2(b.R[2][0], b.R[2][2]); let q = yaw - now; q = Math.atan2(Math.sin(q), Math.cos(q)); b.w = [0, q * 2.2, 0];
  }
  tick() { // somebody put everything back with the sliders
    const m = this.m; if (!m || this.done) return; const a = this.a, B = a.B, back = Object.keys(this.old).every(k => JSON.stringify(B[k]) !== JSON.stringify(m.S[k])) && (!m.tap || !a.r.taps.fault[m.tap[0]]); if (back) this.fixed(true);
  }
  // ---------- the strip ----------
  choices() { const D = this.desk, a = this.a; return PASSES.filter(p => !p.hide?.(a.B, a) && D.isOn(p.id) && !pulled(p, a.B) && !p.own && !['cams', 'lens', 'clusters', 'swarm'].includes(p.id) || this.m.is.includes(p.id) && D.isOn(p.id)); }
  bar() {
    const m = this.m, D = this.desk; if (!this.box) { this.box = el('<div class="strip" id="fp-gremlin"></div>'); D.low.append(this.box); this.wire(); } const b = this.box, stars = n => `<span class="stars" aria-label="${n} of 3 stars">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
    b.innerHTML = this.done ? `<p class="cap"><b>${this.byHand ? 'You repaired it with your own hands' : 'Repaired'}</b>${stars(this.stars)}<span>${esc(m.say)}</span></p><div class="row2"><button data-next class="act">Next gremlin</button><button data-open="${m.is[0]}">Show me that pass</button><button data-stop>Enough</button></div>`
      : this.named ? `<p class="cap"><b>Right, it was "${esc(BY[this.named].name)}"</b><span>Now it cannot hide anymore. Shoot the gremlin with the rifle (key 1), or grab it with the hand (key 4).</span></p><div class="row2"><button data-gun class="act">Take the rifle</button><button data-stop>Give up</button></div>`
        : `<p class="cap"><b>A gremlin broke something</b><span>${this.hints ? esc(m.hint) : m.slow ? 'Which pass did it touch? Maybe you cannot see it.' : 'Which pass did it touch? Use any tool on the desk.'}${this.hints > 1 ? ` It is one of these: ${this.short().map(id => esc(BY[id].name)).join(', ')}.` : ''}</span></p><div class="row2 which">${this.choices().map(p => `<button data-g="${p.id}" ${this.tries.has(p.id) ? 'disabled' : ''}>${esc(p.name)}</button>`).join('')}</div><div class="row2"><button data-hint ${this.hints > 1 ? 'disabled' : ''}>${this.hints ? 'Another hint' : 'Hint'}</button><button data-peek>Hold to see the healthy picture</button><button data-stop>Give up</button></div>`;
  }
  short() { if (this.three) return this.three; const o = this.choices().map(p => p.id).filter(id => !this.m.is.includes(id) && !this.tries.has(id)); const L = [this.m.is[0]]; while (L.length < 3 && o.length) L.splice(Math.floor(random() * (L.length + 1)), 0, o.splice(Math.floor(random() * o.length), 1)[0]); return this.three = L; }
  wire() { const b = this.box; b.onclick = e => { const d = e.target.closest('button')?.dataset; if (!d) return; if (d.g) this.guess(d.g); if ('hint' in d) { this.three = null; this.hint(); } if ('gun' in d) { this.a.setTool('rifle'); document.getElementById('view').focus(); } if ('stop' in d) this.stop(); if ('next' in d) this.start(); if (d.open) { this.desk.sel = d.open; this.desk.show('pass'); } }; const pk = b; pk.addEventListener('pointerdown', e => { if (e.target.closest('[data-peek]')) { this.peek(true); const up = () => { this.peek(false); removeEventListener('pointerup', up); }; addEventListener('pointerup', up); } }); b.addEventListener('keydown', e => { if (e.target.closest('[data-peek]') && e.key === ' ') { e.preventDefault(); this.peek(true); } }); b.addEventListener('keyup', e => { if (e.target.closest('[data-peek]')) this.peek(false); }); }
  get caught() { return Object.keys(this.log).length; }
}

