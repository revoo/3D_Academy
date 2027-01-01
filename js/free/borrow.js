// Free play: borrow another machine. It times two things on this card: how fast it computes, and how fast it reads and writes memory.
// Then it stretches every pass by what the other machine is slower at. It is an estimate, and the page says so.
import { el, esc, msf, num } from '../ui.js';
import { PASSES, groupOf } from './passes.js';
import { KNOBS } from './tuner.js';
const { max, min, round } = Math, MB = 1048576;
// billions of operations in a second, gigabytes in a second, gigabytes of memory, usual picture size. All from public data sheets, rounded
export const MACHINES = [
  { id: 'x360', name: 'Xbox 360', year: 2005, math: 240, mem: 22, room: .5, shared: 1, px: [1280, 720] },
  { id: 'laptop', name: 'Cheap laptop', year: 2018, math: 400, mem: 30, room: 8, shared: 1, px: [1920, 1080], like: 'built-in graphics, like an Intel UHD 620' },
  { id: 'switch', name: 'Nintendo Switch', year: 2017, math: 390, mem: 26, room: 4, shared: 1, px: [1600, 900], like: 'in its dock' },
  { id: 'phone', name: 'A cheap phone', year: 2021, math: 250, mem: 17, room: 4, shared: 1, px: [1600, 720] },
  { id: 'flag', name: 'An expensive phone', year: 2023, math: 2000, mem: 65, room: 8, shared: 1, px: [2340, 1080] },
  { id: 'ps4', name: 'PlayStation 4', year: 2013, math: 1840, mem: 176, room: 8, shared: 1, px: [1920, 1080] },
  { id: 'deck', name: 'Steam Deck', year: 2022, math: 1600, mem: 88, room: 16, shared: 1, px: [1280, 800] },
  { id: 'ps5', name: 'PlayStation 5', year: 2020, math: 10300, mem: 448, room: 16, shared: 1, px: [2560, 1440] },
  { id: 'big', name: 'RTX 4090', year: 2022, math: 82600, mem: 1000, room: 24, px: [3840, 2160] },
  { id: 'mine', name: 'Build your own', math: 1000, mem: 50, room: 8, px: [1920, 1080] },
];
// how much of a pass is computing, and how much is waiting for memory. These shares are educated guesses
const THINK = { clusters: .8, shadow: .35, spot: .35, depth: .35, ao: .5, ray: .6, gi: .6, main: .65, cams: .6, lens: .6, water: .45, ssr: .45, fog: .75, smoke: .3, swarm: .6, taa: .4, bloom: .25, tone: .45, fxaa: .5, fun: .55 };
const SIZED = id => !['clusters', 'shadow', 'spot', 'cams', 'swarm'].includes(id), OF = {}; for (const p of PASSES) for (const n of p.names) OF[n] = p;
// which knobs help which pass
const HELP = { fog: ['fogHalf', 'fogSteps'], ao: ['aoHalf', 'aoSamples', 'ssao'], main: ['shadowFilter', 'clustered', 'filter', 'scale'], shadow: ['cascades', 'shadowRes'], ssr: ['ssrSteps', 'ssr'], gi: ['giHalf', 'gi'], ray: ['rtReflect'], smoke: ['halfSmoke'], bloom: ['bloom'] };
const MATH = k => `@group(0) @binding(0) var<storage, read_write> o: array<vec4f>; @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) { var a = vec4f(f32(g.x & 255u)) * 0.001 + 0.5; var b = a * 1.3 + 0.1; var c = a + 0.7; var d = b * 0.9; for (var i = 0u; i < ${k}u; i++) { a = a * b + c; b = b * 0.5 + d; c = c * a + 0.3; d = d * 0.25 + b; a = clamp(a, vec4f(-2), vec4f(2)); c = clamp(c, vec4f(-2), vec4f(2)); } o[g.x & 1023u] = a + b + c + d; }`;
const COPY = `@group(0) @binding(0) var<storage, read> a: array<vec4f>; @group(0) @binding(1) var<storage, read_write> o: array<vec4f>; @compute @workgroup_size(256) fn main(@builtin(global_invocation_id) g: vec3u, @builtin(num_workgroups) n: vec3u) { let i = (g.y * 65535u * 256u + g.x); if (i < arrayLength(&a)) { o[i] = a[i] + 1; } }`;
export class Borrow {
  constructor(desk) { Object.assign(this, { desk, a: desk.app, who: 'switch', here: null, usual: false, feel: false, off: new Set(), own: { math: 1000, mem: 50 } }); this.mach = MACHINES.map(m => ({ ...m })); }
  get m() { const m = this.mach.find(x => x.id === this.who); return m.id === 'mine' ? { ...m, ...this.own } : m; }
  // ---------- two small races on this card ----------
  async time(run) { const q = this.a.r.d.queue, t0 = performance.now(); run(); await q.onSubmittedWorkDone(); return performance.now() - t0; }
  async measure() {
    if (this.here) return this.here; const a = this.a, d = a.r.d, quick = a.quick, goal = quick ? 6 : 22; a.hold = true; const made = []; let out = null;
    try {
      await d.queue.onSubmittedWorkDone(); const pipe = code => d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code }), entryPoint: 'main' } }), buf = n => { const b = d.createBuffer({ size: n, usage: 128 }); made.push(b); return b; };
      const go = (p, bufs, x, n) => () => { const e = d.createCommandEncoder(), c = e.beginComputePass(); c.setPipeline(p); c.setBindGroup(0, d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: bufs.map((buffer, binding) => ({ binding, resource: { buffer } })) })); for (let i = 0; i < n; i++) c.dispatchWorkgroups(x); c.end(); d.queue.submit([e.finish()]); };
      // the same work again and again, until it takes long enough to measure. Half the work is subtracted, so that the cost of starting does not count
      const race = async f => { let n = 1, t = 0; await this.time(f(1)); for (let i = 0; i < 16; i++) { t = await this.time(f(n)); if (t > goal || n > 4e4) break; n *= t < goal / 6 ? 4 : 2; } n = max(2, n); let best = 1e9; for (let i = 0; i < 3; i++) best = min(best, await this.time(f(n)) - await this.time(f(n >> 1))); return (n - (n >> 1)) / max(best, .02) * 1000; }; // rounds in a second
      const small = buf(16384), groups = quick ? 16 : 1024, loops = quick ? 32 : 256, pm = pipe(MATH(loops)), math = await race(n => go(pm, [small], groups, n)) * groups * 64 * loops * 32 / 1e9; // 4 steps with a multiplication and an addition on 4 numbers
      const size = quick ? 4 * MB : 64 * MB, A = buf(size), B = buf(size), pc = pipe(COPY), mem = await race(n => go(pc, [A, B], size / 4096, n)) * size * 2 / 1e9; out = { math, mem };
    } finally { for (const b of made) b.destroy(); a.hold = false; } return this.here = out;
  }
  // ---------- the estimate ----------
  rows(m = this.m) {
    const a = this.a, h = this.here, E = a.r.timer.ema.B || {}, by = new Map(), grow = this.usual ? m.px[0] * m.px[1] / max(1, a.canvas.width * a.canvas.height) : 1; if (!h) return []; for (const n of a.r.timer.order.B || []) { const e = E[n]; if (!e || e.debug) continue; const p = OF[n], id = p?.id || 'rest'; by.set(id, (by.get(id) || 0) + e.ms); }
    return [...by].map(([id, ms]) => { const p = PASSES.find(x => x.id === id), k = THINK[id] ?? .5, up = (k * h.math / m.math + (1 - k) * h.mem / m.mem) * (SIZED(id) ? grow : 1); return { id, name: p?.name || 'Everything else', g: p?.group || groupOf(id), here: ms, there: ms * up, up, what: k * h.math / m.math > (1 - k) * h.mem / m.mem ? 'computing' : 'memory' }; }).filter(r => r.here > .001).sort((p, q) => q.there - p.there);
  }
  sum(m) { return this.rows(m).filter(r => !this.off.has(r.id)).reduce((s, r) => s + r.there, 0); }
  room() { const M = this.desk.memory; M.read(); const k = this.usual ? this.m.px[0] * this.m.px[1] / max(1, this.a.canvas.width * this.a.canvas.height) : 1; return M.list.reduce((s, q) => s + q.sum * (q.K.screen ? k : 1), 0); }
  // ---------- the part of the tab ----------
  build(x) {
    const s = this.box = el('<section class="borrow"><h3>Borrow another machine</h3><div class="in"></div></section>'); x.append(s); this.draw();
    s.onclick = async e => { const d = e.target.closest('button')?.dataset; if (!d) return; if ('race' in d) { const b = e.target; b.disabled = true; b.textContent = 'Measuring your card...'; try { await this.measure(); this.desk.did('borrow'); } catch { this.desk.ui.toast('This card did not finish the test.'); } this.draw(); } if (d.m) { this.who = d.m; this.cap(); this.draw(); this.did ||= new Set(); this.did.add(d.m); } if ('usual' in d) { this.usual = !this.usual; this.draw(); } if ('feel' in d) { this.feel = !this.feel; this.cap(); this.draw(); } if (d.off) { if (this.off.has(d.off)) this.off.delete(d.off); else this.off.add(d.off); this.draw(); } if (d.knob) { const k = KNOBS.find(q => q.id === d.knob), o = k?.go(this.a.B, this.a); if (o) { this.desk.patch({ ...o }, typeof k.say === 'function' ? k.say(o) : k.say); this.desk.did('port'); } } };
    s.oninput = e => { const k = e.target.dataset.k; if (!k) return; this.own[k] = round(10 ** +e.target.value); e.target.previousElementSibling.textContent = this.unit(k, this.own[k]); this.tick(true); };
  }
  unit(k, v) { return k === 'math' ? v >= 1000 ? `${(v / 1000).toFixed(v < 1e4 ? 1 : 0)} trillion sums/s` : `${num(round(v))} billion sums/s` : `${v < 10 ? v.toFixed(1) : num(round(v))} GB/s`; }
  draw() {
    const b = this.box?.querySelector('.in'); if (!b) return; if (!this.here) { b.innerHTML = '<p>How would this frame run on a phone, or on an old console? First, two short races show how fast your own card is. Then the frame is stretched to fit the other machine.</p><button class="act" data-race>Race my card</button>'; return; }
    const m = this.m, h = this.here; b.innerHTML = `<div class="chips ms">${this.mach.map(q => `<button data-m="${q.id}" aria-pressed="${q.id === this.who}">${q.name}<small></small></button>`).join('')}</div><p class="like">${m.year ? `${esc(m.name)}, ${m.year}${m.like ? `, ${m.like}` : ''}.` : 'Drag both speeds and see which passes react.'}</p>
      ${m.id === 'mine' ? ['math', 'mem'].map(k => `<label class="sp">${k === 'math' ? 'Computing' : 'Memory'}<output>${this.unit(k, m[k])}</output><input type="range" data-k="${k}" aria-label="${k === 'math' ? 'Computing' : 'Memory'}" min="${k === 'math' ? 1 : 0}" max="${k === 'math' ? 5 : 3.2}" step=".01" value="${Math.log10(m[k])}"></label>`).join('') : ''}
      <table class="two"><tr><th></th><th>Your card</th><th>${m.id === 'mine' ? 'Your machine' : esc(m.name)}</th></tr><tr><td>Computing</td><td>${this.unit('math', h.math)}</td><td data-v="math"></td></tr><tr><td>Memory</td><td>${this.unit('mem', h.mem)}</td><td data-v="mem"></td></tr><tr><td>This frame</td><td data-v="here"></td><td data-v="there"></td></tr><tr><td>Room for pictures</td><td data-v="used"></td><td data-v="room"></td></tr></table>
      <p class="big" role="status"></p><div class="bb"></div><div class="tog"><button data-usual aria-pressed="${this.usual}">At its usual picture size (${m.px.join(' × ')})</button><button data-feel aria-pressed="${this.feel}">Feel it</button></div><p class="tip2"></p><p class="fine">This is an estimate. Nobody can run another machine inside a browser. It knows two speeds of each machine, and it guesses how much of a pass is computing. A real port also has to fit the small, fast memory of phones and old consoles.</p>`; this.sig = ''; this.tick(true);
  }
  cap() { const a = this.a, f = 1000 / max(.01, this.sum()); a.cap = this.feel ? max(1, min(f, 240)) : 0; }
  tick(now) {
    const b = this.box; if (!b?.isConnected || !this.here) return; if (!now && performance.now() - (this.at || 0) < 500) return; this.at = performance.now(); const m = this.m, R = this.rows(), on = R.filter(r => !this.off.has(r.id)), there = on.reduce((s, r) => s + r.there, 0), here = R.reduce((s, r) => s + r.here, 0), lim = 1000 / this.desk.goal, put = (q, t) => { const e = b.querySelector(q); if (e && e.innerHTML !== t) e.innerHTML = t; }, used = this.room();
    put('[data-v=math]', this.unit('math', m.math)); put('[data-v=mem]', this.unit('mem', m.mem)); put('[data-v=here]', `${msf(here)} ms`); put('[data-v=there]', `<b>${msf(there)} ms</b>`); put('[data-v=used]', `${num(round(used / MB))} MB used`); put('[data-v=room]', `${used > m.room * 1024 * MB * (m.shared ? .6 : 1) ? '<b class="bad">too small</b>' : 'fits'}: ${m.room < 1 ? `${m.room * 1024} MB` : `${m.room} GB`}${m.shared ? ', shared with the game' : ''}`);
    const f = 1000 / max(there, .001), worst = on[0]; put('.big', R.length ? `About <b>${f < 10 ? f.toFixed(1) : num(round(f))} FPS</b>. ${there <= lim ? `It reaches ${this.desk.goal}.` : `It misses ${this.desk.goal}.`}${worst ? `<br>The most expensive part there: <b>${esc(worst.name)}</b>. Most of that time goes to ${worst.what === 'memory' ? 'waiting for memory' : 'computing'}.` : ''}` : 'Waiting for the first times...');
    const top = max(.001, ...R.map(r => r.there)), sig = R.map(r => r.id).join() + [...this.off].join(); if (sig !== this.sig) { this.sig = sig; b.querySelector('.bb').innerHTML = R.map(r => `<div class="b1" data-r="${r.id}"><button data-off="${r.id}" aria-pressed="${!this.off.has(r.id)}" title="Leave it out of the estimate">${esc(r.name)}</button><span class="bar"><i style="background:var(--g-${r.g})"></i><u></u></span><span class="n"></span></div>`).join(''); }
    for (const r of R) { const e = b.querySelector(`[data-r="${r.id}"]`); if (!e) continue; e.querySelector('i').style.width = r.there / top * 100 + '%'; e.querySelector('u').style.left = min(100, r.here / top * 100) + '%'; e.querySelector('.n').textContent = `${msf(r.there)} ms`; e.title = `${msf(r.here)} ms here, ${r.up >= 1 ? `${r.up < 10 ? r.up.toFixed(1) : num(round(r.up))} times slower there` : `${(1 / r.up) < 10 ? (1 / r.up).toFixed(1) : num(round(1 / r.up))} times faster there`}`; }
    for (const q of this.mach) { const e = b.querySelector(`[data-m="${q.id}"] small`); if (e) { const t = this.sum(q.id === 'mine' ? { ...q, ...this.own } : q), g = 1000 / max(t, .001); e.textContent = `${g < 10 ? g.toFixed(1) : num(round(g))} FPS`; } }
    const S = this.a.B, K = worst && (HELP[worst.id] || ['scale']).map(id => KNOBS.find(k => k.id === id)).map(k => [k, k?.go(S, this.a)]).find(k => k[1]), real = this.a.fps; put('.tip2', `${this.feel ? f > real * 1.1 ? 'Your computer is slower than this machine, so you cannot feel the difference. ' : `You now see ${f < 10 ? f.toFixed(1) : num(round(f))} frames in a second. ` : ''}${K && there > lim ? `To help it there: ${esc((typeof K[0].say === 'function' ? K[0].say(K[1]) : K[0].say).toLowerCase())}. <button data-knob="${K[0].id}">Do it</button>` : ''}`); if (this.feel) this.cap();
  }
  stop() { this.feel = false; this.a.cap = 0; }
}
