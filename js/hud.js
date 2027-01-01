// Two things that lie over the picture and can be put away: the list of keys (H) and the stats (I).
import { el, esc, num, msf } from './ui.js';
import { v3 } from './math.js';
const $ = id => document.getElementById(id), { max, min, round, ceil } = Math;
// ---------- the keys. The first part is what is printed, the second part is what lights up when you press it ----------
const MOVE = [['W A S D', 'w a s d', 'Move'], ['Shift', 'shift', 'Run'], ['Space', ' ', 'Jump']];
const COMPARE = [['T', 't', 'Effect off and on'], ['X', 'x', 'Split the picture']], TIME = [['P', 'p', 'Pause'], ['R', 'r', 'Reset this lab']];
function keysFor(ui) {
  const a = ui.app, I = a.bench.inst, off = ui.lab?.off ? COMPARE : [];
  if (ui.L.maker && !$('art').hidden || ui.L.shaders) return null;
  if (a.bench.on) { const w = a.bench.walker, k = I?.keys || (w ? w.fly ? 'fly' : 'walk' : ''); if (!k) return null;
    return [['Move', [...(k === 'forward' ? [['W', 'w', 'Walk forward']] : MOVE.slice(0, 2)), ...(k === 'fly' ? [['E Q', 'e q', 'Up and down']] : []), ['Drag', '', 'Look around']]], ['Test', [...off, ...TIME]]]; }
  if (ui.desk?.on) return [['Move', [...MOVE.slice(0, 3), ['V', 'v', 'Your body from behind'], ['C', 'c', 'Fly']]], ['Tools', [['4 5 6 7', '4 5 6 7', 'Hand, place, paint, remove'], ['8 9 0', '8 9 0', 'Connect, wire, shader gun'], ['1 2 3', '1 2 3', 'Rifle, pixel gun, ask a pixel'], ['E', 'e', 'Press a button toy'], ['Right drag', '', 'Look around'], ['Right click', '', 'Freeze a toy'], ['Wheel', '', 'Nearer or farther'], ['B', 'b', 'Blast'], ['Z', 'z', 'Undo']]], ['Test', [...(ui.desk.before ? COMPARE : []), ...TIME.filter(q => q[0] !== 'R'), ['R', 'r', 'Rewind'], ['O', 'o', 'Explode the frame'], ['M', 'm', 'Slow motion'], ['N', 'n', 'Memory room'], ['Tab', 'tab', 'Hide the desk']]]];
  const free = a.camMode === 'free', gun = a.tool === 'rifle';
  return [['Move', [...MOVE.slice(0, free ? 1 : 3), ...(free ? [['E Q', 'e q', 'Up and down']] : []), ['Mouse', '', 'Look'], ['Esc', '', 'Free the mouse'], ['V', 'v', 'First or third person'], ['C', 'c', free ? 'Back to your body' : 'Leave your body']]],
    ['Use', [['Click', '', gun ? 'Shoot' : 'Look into a pixel'], ['G', 'g', 'Smoke grenade'], ['F', 'f', 'Flashlight'], ['1 2 3', '1 2 3', 'Rifle, pixel gun, hood']]],
    ['Test', [...off, ...TIME, ['[ ]', '[ ]', 'Step through draw calls']]]];
}
// ---------- the stats: name, meaning, and how to get the number. Nothing is shown if a reading makes no sense here ----------
const slow = t => { const n = max(1, ceil(t.length * .01)), w = [...t].sort((a, b) => b - a).slice(0, n); return w.reduce((s, x) => s + x, 0) / n; };
const mid = t => [...t].sort((a, b) => a - b)[t.length >> 1] || 0;
export const STATS = {
  fps: ['FPS', 'Pictures you got in the last second', q => round(q.a.fps)],
  low: ['1% low', 'FPS of your slowest pictures. If it is far below the FPS, you feel stutter.', q => q.t.length > 20 ? round(1000 / slow(q.t)) : '–'],
  graph: ['Graph', 'One bar for each picture. The line marks 60 FPS.'],
  frame: ['Frame time', 'Time from one picture to the next', q => `${msf(1000 / max(q.a.fps, .01))} ms`],
  late: ['Late pictures', 'How many of the last 240 pictures took much longer than usual', q => q.t.filter(x => x > q.mid * 1.7 && x > 12).length],
  gpu: ['GPU time', 'Time the graphics card works on one picture', q => q.gpu === undefined ? '–' : `${msf(q.gpu)} ms`],
  could: ['GPU could do', 'FPS if only the graphics card set the pace', q => q.gpu ? `${num(1000 / q.gpu)} FPS` : '–'],
  busy: ['GPU busy', 'Share of the time in which the graphics card works', q => q.gpu === undefined ? '–' : `${min(100, round(q.gpu * q.a.fps / 10))}%`],
  cpu: ['CPU time', 'Time the processor needs to prepare one picture', q => `${msf(q.a.cpu)} ms`],
  held: ['Held back by', 'What decides your FPS right now', q => { const f = 1000 / max(q.a.fps, .01); return q.a.cap ? 'the FPS limit' : q.gpu === undefined ? '–' : q.gpu > f * .8 ? 'the GPU' : q.a.cpu > f * .8 ? 'the CPU' : 'the screen'; }],
  draws: ['Draw calls', 'Orders sent to the graphics card for one picture', q => q.arena ? num(q.S.draws || 0) : null],
  tris: ['Triangles', 'Triangles sent for one picture', q => q.arena ? num((q.S.tris || 0) + (q.v.S?.gpu && q.v.gpuInfo ? q.v.gpuInfo.kept * 64 : 0)) : null],
  size: ['Picture size', 'Pixels that are really drawn', q => q.a.bench.on ? `${q.a.bench.w || 0} × ${q.a.bench.h || 0}` : `${q.v.w || 0} × ${q.v.h || 0}`],
  place: ['Position', 'Where you stand in the arena, in meters', q => q.arena ? q.eye.map(x => x.toFixed(1)).join(', ') : null],
  speed: ['Speed', 'How fast you move', q => q.arena ? `${q.speed.toFixed(1)} m/s` : null],
  card: ['Graphics card', 'What the browser tells about it', q => [q.a.g.info.vendor, q.a.g.info.architecture].filter(Boolean).join(' ') || 'not told'],
};
const FIRST = ['fps', 'low', 'graph', 'gpu', 'held'];
export class Hud {
  constructor(ui) {
    this.ui = ui; const S = ui.store, a = ui.app; this.keysOn = S.get('gr.keys', true); this.statsOn = S.get('gr.stats', false); this.pick = S.get('gr.statpick', FIRST).filter(k => STATS[k]); this.at = 0; this.speed = 0;
    this.k = el('<div id="keylist" hidden aria-label="Keys"></div>'); this.s = el('<div id="statbox" hidden><dl></dl><canvas hidden role="img" aria-label="Time of the last pictures"></canvas><button data-m aria-expanded="false">Choose</button><div class="menu" hidden></div></div>'); $('stage').append(this.k, this.s); new ResizeObserver(() => $('stage').style.setProperty('--kh', this.k.offsetHeight + 'px')).observe(this.k); this.drag();
    this.k.onclick = e => { if (e.target.closest('button')) this.keys(false); };
    this.s.querySelector('.menu').innerHTML = Object.entries(STATS).map(([k, [n, say]]) => `<label><input type="checkbox" data-k="${k}" ${this.pick.includes(k) ? 'checked' : ''}><span><b>${esc(n)}</b> ${esc(say)}</span></label>`).join('');
    this.s.querySelector('[data-m]').onclick = e => { const m = this.s.querySelector('.menu'); m.hidden = !m.hidden; e.target.textContent = m.hidden ? 'Choose' : 'Done'; e.target.setAttribute('aria-expanded', !m.hidden); };
    this.s.querySelector('.menu').onchange = e => { const k = e.target.dataset.k; this.pick = Object.keys(STATS).filter(q => q === k ? e.target.checked : this.pick.includes(q)); S.set('gr.statpick', this.pick); this.at = 0; };
    a.on('keys', () => { if (this.list) this.keys(!this.keysOn); }); a.on('stats', () => this.stats(!this.statsOn));
    const lit = (e, on) => { const k = e.key.toLowerCase(); for (const q of this.k.querySelectorAll('kbd')) if (q.dataset.k === k) q.classList.toggle('down', on); }; addEventListener('keydown', e => lit(e, true)); addEventListener('keyup', e => lit(e, false)); addEventListener('blur', () => this.k.querySelectorAll('.down').forEach(q => q.classList.remove('down')));
  }
  drag() { // the stats box can be moved out of the way, and it stays there
    const s = this.s, put = p => { if (!p) return; const b = $('stage').getBoundingClientRect(); s.style.right = `${max(6, min(p[0], b.width - 120))}px`; s.style.top = `${max(6, min(p[1], b.height - 60))}px`; }; let d = null, at = this.ui.store.get('gr.statpos', null); put(at);
    s.addEventListener('pointerdown', e => { if (e.target.closest('button,.menu')) return; const b = $('stage').getBoundingClientRect(), r = s.getBoundingClientRect(); d = [e.clientX, e.clientY, b.right - r.right, r.top - b.top]; s.setPointerCapture(e.pointerId); });
    s.addEventListener('pointermove', e => { if (d) put(at = [d[2] - e.clientX + d[0], d[3] + e.clientY - d[1]]); }); s.addEventListener('pointerup', () => { if (d) this.ui.store.set('gr.statpos', at); d = null; });
  }
  keys(on) { this.keysOn = on; this.ui.store.set('gr.keys', on); this.ui.bar(); }
  stats(on) { this.statsOn = on; this.at = 0; this.ui.store.set('gr.stats', on); this.ui.bar(); }
  buttons() { this.list = keysFor(this.ui); return `<span class="tog">${this.list ? `<button data-a="keys" aria-pressed="${this.keysOn}" title="Key H">Keys</button>` : ''}<button data-a="stats" aria-pressed="${this.statsOn}" title="Key I">Stats</button></span>`; }
  click(k) { if (k === 'keys') this.keys(!this.keysOn); else if (k === 'stats') this.stats(!this.statsOn); else return false; return true; }
  sync() { // after every change of lab, tool, or camera
    const L = this.list; this.k.hidden = !L || !this.keysOn; this.s.hidden = !this.statsOn; $('stage').classList.toggle('keyed', !this.k.hidden); if (this.k.hidden) return;
    const key = (t, ks) => { const K = ks === ' ' ? [' '] : ks.split(' '); return (ks && K.length > 1 ? t.split(' ') : [t]).map((c, i) => `<kbd ${ks ? `data-k="${esc(K[i] ?? '')}"` : ''}>${esc(c)}</kbd>`).join(''); };
    const html = L.map(([h, rows]) => `<dl aria-label="${h}">${rows.map(([t, ks, say]) => `<div><dt>${key(t, ks)}</dt><dd>${esc(say)}</dd></div>`).join('')}</dl>`).join('') + `<button>${key('H', 'h')} Hide</button>`; $('stage').classList.toggle('onbench', this.ui.app.bench.on); if (html !== this.html) this.k.innerHTML = this.html = html;
  }
  frame(now) {
    if (!this.statsOn) return; const a = this.ui.app, arena = !a.bench.on && !(this.ui.L.maker && !$('art').hidden), eye = arena ? a.camera().eye : null; if (eye && this.eye && now > this.when) { const v = v3.len(v3.sub(eye, this.eye)) * 1000 / (now - this.when); this.speed += (min(v, 60) - this.speed) * .15; } this.eye = eye && [...eye]; this.when = now;
    if (this.pick.includes('graph')) this.graph(a.times); if (now - this.at < 250) return; this.at = now;
    const one = a.show === 'off' ? 'A' : 'B', v = a.r.views[one], q = { a, arena, v, S: v.stats || {}, t: a.times, mid: mid(a.times), gpu: a.timer.span[one], eye, speed: this.speed }; this.s.querySelector('canvas').hidden = !this.pick.includes('graph');
    this.s.querySelector('dl').innerHTML = this.pick.map(k => { const [n, , f] = STATS[k], x = f?.(q); return x === undefined || x === null ? '' : `<div class="${k}"><dt>${n}</dt><dd>${esc(x)}</dd></div>`; }).join('');
  }
  graph(t) { const c = this.s.querySelector('canvas'), d = min(devicePixelRatio || 1, 2), W = round(c.clientWidth * d), H = round(c.clientHeight * d); if (!W) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const x = c.getContext('2d'), n = 120, L = t.slice(-n), top = max(34, ...L), m = mid(L); x.clearRect(0, 0, W, H); L.forEach((v, i) => { x.fillStyle = v > m * 1.7 && v > 12 ? '#ff8f84' : '#6fb0ff'; const h = max(1, v / top * H); x.fillRect((n - L.length + i) * W / n, H - h, max(1, W / n - d * .5), h); }); x.fillStyle = 'rgba(255,255,255,.75)'; x.fillRect(0, H - 16.7 / top * H, W, d); }
}
