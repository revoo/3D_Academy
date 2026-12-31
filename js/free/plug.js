// Free play: plugs the learner's lines into the shaders while the engine runs. If the lines do not compile, the last working version stays.
import { SRC, ORIGINAL, HOOKS, HOOKPOINTS, hookFits } from '../shaders.js';
export class Plugs {
  constructor(r) { this.r = r; this.busy = null; this.next = new Map(); this.tries = 0; }
  get on() { return Object.keys(HOOKS); }
  // one job at a time. If you type faster than the GPU compiles, only the newest version of each place is built
  queue(key, job) { return new Promise(done => { const old = this.next.get(key); old?.done({ skipped: true, bad: [] }); this.next.set(key, { job, done }); this.run(); }); }
  async run() { if (this.busy) return; const e = this.next.entries().next().value; if (!e) return; const [k, { job, done }] = e; this.next.delete(k); this.busy = k; const t = performance.now(); let out; try { out = await job(); } catch (x) { out = { bad: [{ line: 1, text: String(x.message || x) }] }; } this.busy = null; this.tries++; done({ ...out, ms: performance.now() - t }); this.run(); }
  flag() { this.r.hooks = this.on.length ? HOOKS : null; }
  hook(id, code) { // code: your lines, or null to unplug
    return this.queue('hook:' + id, async () => { const old = HOOKS[id], mod = HOOKPOINTS[id].mod; if (code && !hookFits(id)) return { bad: [{ line: 0, text: 'This place no longer exists, because the shader around it was edited.' }] }; if (code) HOOKS[id] = code; else delete HOOKS[id]; this.flag(); const bad = await this.r.recompileAll([mod]); if (bad.length) { if (old) HOOKS[id] = old; else delete HOOKS[id]; this.flag(); } return { bad: bad.map(b => ({ line: b.module === 'hook:' + id ? b.line - 1 : 0, text: b.text })) }; });
  }
  source(mod, text) { return this.queue('mod:' + mod, async () => { const old = SRC[mod]; SRC[mod] = text; const bad = await this.r.recompile(mod); if (bad.length) SRC[mod] = old; return { bad: bad.map(b => ({ line: b.module === mod ? b.line : 0, text: (b.module === mod ? '' : b.module + ': ') + b.text })) }; }); }
  get edited() { return Object.keys(ORIGINAL).filter(m => SRC[m] !== ORIGINAL[m]); }
  async clean(mods = this.edited, hooks = this.on) { if (!mods.length && !hooks.length) return; for (const h of hooks) delete HOOKS[h]; for (const m of mods) SRC[m] = ORIGINAL[m]; this.flag(); await this.queue('clean', async () => ({ bad: await this.r.recompileAll([...new Set([...mods.filter(m => m !== 'texgen'), ...hooks.map(h => HOOKPOINTS[h].mod)])]) })); if (mods.includes('texgen')) await this.source('texgen', ORIGINAL.texgen); }
}
