// Free play: the fog pass, taken apart. Every stage has a switch, and the graph follows one real ray, from your eye through the middle of the picture.
import { el, esc } from '../ui.js';
import { v3 } from '../math.js';
import { R, T, P, inks } from './passes.js';
const { min, max, exp, pow, round } = Math;
// key: the switch. say: what the stage does. out: what you should look for without it
export const STAGES = [
  { n: 'Walk into the picture', say: 'The ray cannot be everywhere. It stops a few times on its way and looks around. Between two stops it guesses.', out: '', set: [R('fogSteps', 'Stops', 2, 96, 1), R('airSpread', 'Crowd them near you', .6, 3, .1), T('fogNoise', 'Shift them a little for each pixel')] },
  { n: 'Ask how thick the air is', say: 'Thick air hides more and shines more. Here it gets thinner with height, like morning mist.', set: [R('fog', 'Thickness', 0, .4, .005), R('airFall', 'Thinner with height', 0, 2, .02), R('airWisps', 'Uneven, like smoke', 0, 1, .05), R('airWispSize', 'Size of the wisps', .5, 10, .1, ' m'), R('airWind', 'Wind', 0, 1.5, .02)] },
  { n: 'Ask if the sun gets there', key: 'airShadow', say: 'At every stop, it asks the shadow map. Air in the shade stays dark. That is all a shaft of light is.', out: 'The shafts are gone. All air is equally bright, even behind walls.' },
  { n: 'Let the sun light the air', key: 'airSun', say: 'Dust in the air catches the light and sends some of it to your eye.', out: 'Only the sky lights the air now. The fog looks gray.' },
  { n: 'Send light onward', key: 'airForward', say: 'Dust does not spread light evenly. Most of it keeps going in nearly the same direction. So fog is brightest when you look toward the sun.', out: 'Look at the sun, and then away from it. The fog is equally bright now.', set: [R('fogForward', 'How much goes onward', -.9, .95, .05)] },
  { n: 'Add light from the sky', key: 'airSky', say: 'A little blue light comes from everywhere. It fills the shade.', out: 'Fog in the shade turns black, like smoke in a cave.' },
  { n: 'Add light from lamps', key: 'airLamps', say: 'Up to 12 lamps shine into the air around them. Place a lamp from the toy shelf and look at its halo.', out: '' },
  { n: 'Hide what is behind', key: 'airHide', say: 'Every piece of air swallows some of the light that comes from farther away.', out: 'The fog only adds light. It hides nothing, so it looks like a ghost.' },
  { n: 'Lay it over the picture', say: 'Fog is soft, so half the size is enough. The result is stretched and laid over the picture like a sheet of tinted glass.', set: [T('fogHalf', 'Compute it at half size')] },
];
export const LOOKS = { off: 'Finished', thick: 'Thickness', sun: 'Where the sun gets in', clear: 'What still gets through', steps: 'The stops' };
export class Air {
  constructor(desk) { this.desk = desk; this.a = desk.app; }
  build(x) {
    const ui = this.desk.ui; this.x = x; x.innerHTML = `<h3>One ray, from your eye forward</h3><canvas class="ray" role="img" aria-label="Air along the ray through the middle of the picture"></canvas><p class="tip" role="status"></p><div class="looks"></div><ol class="stages"></ol><div class="row"><button class="act" data-cloud>Drop a fog cloud</button><button data-low>Low sun</button><button data-night>Night with a flashlight</button></div>`;
    x.querySelector('.looks').append(ui.controls([P('airLook', 'Show me', LOOKS)])); const ol = x.querySelector('.stages');
    STAGES.forEach((s, i) => { const li = el(`<li><div class="sh"><b>${esc(s.n)}</b></div><p>${esc(s.say)}</p></li>`); if (s.key) li.querySelector('.sh').append(this.lever(s, li)); if (s.set) li.append(ui.controls(s.set)); ol.append(li); });
    x.querySelector('.row').onclick = e => { const d = e.target.closest('button')?.dataset; if (!d) return; const D = this.desk; if ('cloud' in d) { const c = this.a.camera(), t = D.toys.make('cloud', v3.mad(c.eye, c.fwd, 5)); if (t) D.act('Fog cloud added', () => D.toys.drop(t)); } if ('low' in d) D.patch({ 'W.sunPitch': 14, 'W.sun': 3, fog: max(this.a.B.fog, .06), shadows: true }, 'Low sun'); if ('night' in d) D.patch({ 'W.sun': 0, 'W.ambient': .04, fog: .12, flashlight: true, spotShadows: true }, 'Night with a flashlight'); };
  }
  lever(s, li) { const ui = this.desk.ui, e = el(`<label class="lever"><input type="checkbox" role="switch" aria-label="${esc(s.n)}"></label>`), i = e.firstElementChild, p = li.querySelector('p'); i.onchange = () => ui.set(s.key, i.checked); const set = () => { const on = !!this.a.B[s.key]; i.checked = on; li.classList.toggle('no', !on); p.textContent = !on && s.out ? s.out : s.say; }; ui.live.push({ e, set }); set(); return e; }
  // the same sums as the shader, done once for the ray in the middle
  walk() {
    const a = this.a, B = a.B, W = a.W, s = a.scene, c = a.camera(), sun = a.r.views.B.sun || [0, 1, 0], N = B.fogSteps, C = this.desk.toys.clouds(), hit = s.raySolid(c.eye, c.fwd, 60), g = c.fwd[1] < 0 ? -c.eye[1] / c.fwd[1] : 60, far = min(hit.t, g, 60), cos = v3.dot(c.fwd, sun), f = B.fogForward, toward = B.airForward ? (1 - f * f) / (12.566 * pow(1 + f * f - 2 * f * cos, 1.5)) : 1 / 12.566, out = []; let before = 0, clear = 1, light = 0;
    for (let k = 0; k < N; k++) { const t1 = far * pow((k + 1) / N, B.airSpread), dt = t1 - before, t = before + dt / 2, p = v3.mad(c.eye, c.fwd, t); let thick = B.fog * (.35 + .65 * exp(-max(p[1], 0) * B.airFall)); for (const q of C) { const d = v3.dist(p, q) / q[3]; if (d < 1) thick += (1 - max(0, min(1, (d - .45) / .55))) * 2.6; } const lit = !B.airShadow || !B.shadows || !s.raySolid(p, sun, 80).hit, lost = exp(-thick * dt), glow = (B.airSun && lit ? W.sun * toward * 5 : 0) + (B.airSky ? W.ambient * .12 : 0); light += clear * (1 - lost) * glow; if (B.airHide) clear *= lost; out.push({ a: before, b: t1, thick, lit: lit && B.airSun, clear, light }); before = t1; }
    return { far, out };
  }
  tick() {
    const c = this.x?.querySelector('.ray'); if (!c?.isConnected) return; const d = min(devicePixelRatio || 1, 2), W = round(c.clientWidth * d), H = round(c.clientHeight * d); if (!W) return; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const x = c.getContext('2d'), css = getComputedStyle(c), v = inks(c), { far, out } = this.walk(), X = t => t / far * W, base = H - 16 * d, top = max(.08, ...out.map(o => o.thick)); x.clearRect(0, 0, W, H);
    for (const o of out) { const h = o.thick / top * (base - 14 * d) * .8; x.fillStyle = o.lit ? v('--sun') : v('--shade'); x.fillRect(X(o.a), base - h, max(1, X(o.b) - X(o.a) - d), h); } const line = (k, col, w) => { x.strokeStyle = col; x.lineWidth = w * d; x.beginPath(); x.moveTo(0, base - (k === 'clear' ? 1 : 0) * (base - 6 * d)); for (const o of out) x.lineTo(X(o.b), base - min(1, o[k]) * (base - 6 * d)); x.stroke(); }; line('clear', v('--ink'), 2); line('light', v('--act'), 2);
    x.fillStyle = v('--soft'); x.font = `${11 * d}px ${css.fontFamily}`; x.fillText('Your eye', 0, H - 3 * d); const s = `${far.toFixed(0)} m`; x.fillText(s, W - x.measureText(s).width, H - 3 * d);
    const e = out.at(-1); this.x.querySelector('.tip').innerHTML = this.a.B.fog > 0 || this.desk.toys.clouds().length ? `Each bar is one stop. Tall means thick air, and <b class="k1">yellow</b> means that the sun gets there. The <b class="k2">falling line</b> is the light that still gets through: ${round(e.clear * 100)}% at the end. The <b class="k3">orange line</b> is the light that the air adds.` : 'There is no fog yet. Raise the thickness below, or drop a fog cloud.';
  }
}
