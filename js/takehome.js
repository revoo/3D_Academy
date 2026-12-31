// Take your engine home: the parts you fitted, written out as one short file that runs by itself.
import SRC from './engine-src.js';
import { el, esc } from './ui.js';
import { burstAt } from './decor.js';
const SAY = { shadow: 'the level, seen from the sun', crease: 'dark corners', draw: 'the level itself', sky: 'the sky', smoke: 'see-through smoke', bloom: 'the glow around bright spots', tone: 'the tone curve', smooth: 'mixing with the last frames' }, CALL = { smooth: 'smoothing' };
const NAME = { camera: 'camera', depth: 'depth test', sun: 'sunlight', ambient: 'light from the sky', tex: 'textures', mips: 'smaller copies of textures', bumps: 'bumps', mats: 'materials', hdr: 'room above white', cull: 'skipping what is out of view', back: 'skipping back sides', inst: 'drawing copies together', draw: 'level', sky: 'sky', shadow: 'shadow map', crease: 'creases', smoke: 'smoke', bloom: 'glow', tone: 'tone curve', smooth: 'smoothing' };
export function engineFile(E) {
  const order = E.order.filter((k, i, a) => a.indexOf(k) === i), has = k => E.ups.includes(k) || order.includes(k), test = c => c.split(' ').every(w => w.split('|').some(q => q[0] === '!' ? !has(q.slice(1)) : has(q))), out = [], stack = [];
  const drawAt = order.indexOf('draw'), depthReady = k => has('depth') && order.indexOf(k) > drawAt && drawAt >= 0;
  const lines = SRC.split('\n'); for (const line of lines) {
    const m = line.match(/^\s*\/\/#(if|end)\b ?(.*)$/); if (m) { if (m[1] === 'if') stack.push(test(m[2])); else stack.pop(); continue; } if (stack.includes(false)) continue;
    if (line.includes('//#parts')) { out.push(`// Your parts: ${[...order, ...E.ups].map(k => NAME[k]).join(', ') || 'none yet'}.`); continue; }
    if (line.includes('//#info')) { out.push(line.replace('//#info', has('camera') ? 'Click, then look around with the mouse and walk with W A S D' : 'This engine has no camera yet')); continue; }
    if (line.includes('//#drawthings')) { out.push(line.replace('//#drawthings', [has('tex') ? 'picture.createView(), reader' : 'null, null', has('tex') && has('bumps') ? 'bumps.createView()' : 'null', has('shadow') && has('sun') ? 'shadowMap, nearer' : 'null, null', has('crease') && has('ambient') ? 'targets.crease.view, smooth' : 'null, null'].join(', '))); continue; }
    if (line.includes('//#skycompare')) { out.push(line.replace('//#skycompare', depthReady('sky') ? "'less-equal' // only where nothing is in front" : "'always'")); continue; }
    if (line.includes('//#smokecompare')) { out.push(line.replace('//#smokecompare', depthReady('smoke') ? "'less' // hidden behind anything nearer" : "'always'")); continue; }
    if (line.includes('//#frame')) { for (const k of order) out.push(`  ${CALL[k] || k}(enc); // ${SAY[k]}`); if (!has('draw')) out.push('  // the level is never drawn: your engine has no "draw the level" part'); continue; }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}
export const homeWidgets = {
  takehome(ui, x) {
    const a = ui.app, E = ui.store.get('gr.engine', null), empty = !E?.order?.length, src = empty ? null : engineFile(E), w = el('<div class="well home"></div>'); x.append(w); let save = null, gone = false;
    if (empty) { w.innerHTML = '<p>There is nothing to take home yet. Put some parts into your engine in the first lab, then come back.</p>'; return {}; }
    const lines = src.split('\n').length; w.innerHTML = `<p>Your engine as one file: <b>${lines} lines</b>, with a comment on every part. It holds only what you fitted, runs in the order you chose, and draws a small copy of the arena made of boxes.</p><div class="row"><button class="go" data-run>Run it here</button><button data-copy>Copy the file</button><button data-save hidden>Save the file</button></div><p class="say" role="status">Paste it into an empty file called engine.html and open it in Chrome or Edge.</p><div class="frameit" hidden></div><details><summary>Read it</summary><pre class="code" tabindex="0"></pre></details>`; const say = w.querySelector('.say'); w.querySelector('pre').textContent = src;
    const cl = globalThis.claude; if (cl?.use) cl.use('downloads').then(d => { if (d && !gone) { save = d; w.querySelector('[data-save]').hidden = false; } }).catch(() => {});
    w.onclick = async e => { const b = e.target.closest('button'), d = b?.dataset; if (!d) return;
      if ('run' in d) { const f = w.querySelector('.frameit'); if (!f.hidden) { f.hidden = true; f.innerHTML = ''; b.textContent = 'Run it here'; a.setPaused(false); return; } a.setPaused(true); f.hidden = false; const i = document.createElement('iframe'); i.title = 'Your engine'; const up = e => { if (e.source === i.contentWindow && e.data === 'engine up') { i.up = true; removeEventListener('message', up); } }; addEventListener('message', up); i.srcdoc = src.replace('requestAnimationFrame(frame);\n</script>', "requestAnimationFrame(frame); parent.postMessage('engine up', '*');\n</script>"); f.append(i); b.textContent = 'Stop it'; a.tookHome = true; setTimeout(() => { if (i.isConnected && !i.up) { f.hidden = true; f.innerHTML = ''; b.textContent = 'Run it here'; a.setPaused(false); say.textContent = 'This page cannot run it here. Save or copy the file and open it in Chrome or Edge.'; } }, 12000); }
      if ('copy' in d) { try { await navigator.clipboard.writeText(src); say.textContent = 'Copied. Paste it into an empty file called engine.html and open it in Chrome or Edge.'; a.tookHome = true; burstAt(b, 20, .9); } catch { const p = w.querySelector('pre'); w.querySelector('details').open = true; getSelection().selectAllChildren(p); say.textContent = 'Your browser did not allow copying. The file is selected below: press Ctrl+C or Cmd+C.'; } }
      if ('save' in d) { try { await save.save({ filename: 'engine.html', data: src }); say.textContent = 'Saved as engine.html. Open it in Chrome or Edge.'; a.tookHome = true; burstAt(b, 20, .9); } catch { say.textContent = 'It was not saved. You can copy it instead.'; } } };
    return { src, end() { gone = true; a.setPaused(false); } };
  },
};
