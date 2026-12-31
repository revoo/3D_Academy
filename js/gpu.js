// Thin layer over WebGPU: device, timestamp timing per pass, bind group helpers.
export const BU = globalThis.GPUBufferUsage, TU = globalThis.GPUTextureUsage;
const MAXQ = 512;
export async function initGPU(onError) {
  if (!navigator.gpu) throw new Error('no-webgpu');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('no-adapter');
  const has = f => adapter.features.has(f);
  const want = ['timestamp-query', 'texture-compression-bc', 'rg11b10ufloat-renderable'].filter(has), lim = {};
  lim.maxStorageBuffersPerShaderStage = Math.min(10, adapter.limits.maxStorageBuffersPerShaderStage);
  const device = await adapter.requestDevice({ requiredFeatures: want, requiredLimits: lim });
  device.addEventListener('uncapturederror', e => onError(e.error.message));
  device.lost.then(i => { if (i.reason !== 'destroyed') onError('GPU device lost: ' + i.message); });
  const g = { adapter, device, q: device.queue, timing: has('timestamp-query'), bc: has('texture-compression-bc'), r11: has('rg11b10ufloat-renderable'), info: adapter.info || {} };
  g.buf = (size, usage, label) => device.createBuffer({ size: Math.max(16, Math.ceil(size / 4) * 4), usage: usage | BU.COPY_DST, label });
  g.bufOf = (data, usage, label) => { const b = g.buf(data.byteLength, usage, label); device.queue.writeBuffer(b, 0, data); return b; };
  g.tex = (w, h, format, usage, o = {}) => device.createTexture({ size: [Math.max(1, w), Math.max(1, h), o.layers || 1], format, usage, mipLevelCount: o.mips || 1, label: o.label, viewFormats: o.viewFormats || [] });
  // layout spec: one word per binding, e.g. 'u dyn tex utex depth samp cmp ro rw out:rgba16float'
  const VIS = 7, C = GPUShaderStage.COMPUTE, F = GPUShaderStage.FRAGMENT;
  const kinds = {
    u: { buffer: { type: 'uniform' } }, dyn: { buffer: { type: 'uniform', hasDynamicOffset: true } }, ro: { buffer: { type: 'read-only-storage' } }, vro: { buffer: { type: 'read-only-storage' }, visibility: 1 }, fro: { buffer: { type: 'read-only-storage' }, visibility: F }, cube: { texture: { sampleType: 'float', viewDimension: 'cube' } }, rw: { buffer: { type: 'storage' }, visibility: C | F },
    tex: { texture: { sampleType: 'float' } }, utex: { texture: { sampleType: 'unfilterable-float' } }, arr: { texture: { sampleType: 'float', viewDimension: '2d-array' } },
    depth: { texture: { sampleType: 'depth' } }, darr: { texture: { sampleType: 'depth', viewDimension: '2d-array' } }, samp: { sampler: {} }, cmp: { sampler: { type: 'comparison' } },
  };
  const cache = new Map();
  g.layout = spec => {
    if (!cache.has(spec)) cache.set(spec, device.createBindGroupLayout({ label: spec, entries: spec.split(' ').map((k, binding) => k.startsWith('out') ? { binding, visibility: C, storageTexture: { format: k.split(':')[1], access: 'write-only', viewDimension: k.startsWith('outarr') ? '2d-array' : '2d' } } : { binding, visibility: VIS, ...kinds[k] }) }));
    return cache.get(spec);
  };
  g.bind = (spec, ...res) => device.createBindGroup({ layout: g.layout(spec), entries: res.map((r, binding) => ({ binding, resource: r instanceof GPUBuffer ? { buffer: r } : r })) });
  return g;
}

// GPU timing. Each pass writes a start and an end timestamp; results arrive a few frames later.
export class Timer {
  constructor(g) {
    this.g = g; this.on = g.timing; this.passes = []; this.ema = {}; this.span = {}; this.order = {}; this.samples = 0; this.listeners = [];
    if (!this.on) return;
    this.qs = g.device.createQuerySet({ type: 'timestamp', count: MAXQ });
    this.res = g.device.createBuffer({ size: MAXQ * 8, usage: BU.QUERY_RESOLVE | BU.COPY_SRC });
    this.ring = [0, 1, 2, 3].map(() => ({ b: g.device.createBuffer({ size: MAXQ * 8, usage: BU.MAP_READ | BU.COPY_DST }), busy: false }));
  }
  begin() { this.passes = []; }
  // returns the timestampWrites descriptor for one pass; view is 'A' or 'B'
  mark(view, name, debug) {
    if (!this.on || this.passes.length * 2 + 2 > MAXQ) return undefined;
    const i = this.passes.length * 2; this.passes.push({ view, name, debug });
    return { querySet: this.qs, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 };
  }
  resolve(enc) {
    if (!this.on || !this.passes.length) return null;
    const r = this.ring.find(x => !x.busy); if (!r) return null;
    const n = this.passes.length * 2; enc.resolveQuerySet(this.qs, 0, n, this.res, 0); enc.copyBufferToBuffer(this.res, 0, r.b, 0, n * 8);
    r.busy = true; const passes = this.passes;
    return () => r.b.mapAsync(GPUMapMode.READ, 0, n * 8).then(() => {
      const t = new BigUint64Array(r.b.getMappedRange(0, n * 8).slice(0)); r.b.unmap(); r.busy = false; this.take(passes, t);
    }).catch(() => { r.busy = false; });
  }
  take(passes, t) {
    const now = {}, tot = {};
    passes.forEach((p, i) => {
      const ms = Number(t[i * 2 + 1] - t[i * 2]) / 1e6; if (!(ms >= 0 && ms < 5000)) return;
      const v = now[p.view] ||= {}; (v[p.name] ||= { ms: 0, debug: p.debug }).ms += ms;
      if (!p.debug) tot[p.view] = (tot[p.view] || 0) + ms;
    });
    this.samples++;
    for (const view in now) {
      const e = this.ema[view] ||= {}; this.order[view] = Object.keys(now[view]);
      for (const k in e) if (!now[view][k]) delete e[k];
      for (const k in now[view]) { const x = now[view][k]; e[k] = e[k] ? { ms: e[k].ms + (x.ms - e[k].ms) * .06, debug: x.debug } : { ...x }; }
      const s = this.span[view]; this.span[view] = s === undefined ? tot[view] || 0 : s + ((tot[view] || 0) - s) * .06;
      for (const f of this.listeners) f(view, tot[view] || 0, now[view]);
    }
  }
  reset(view) { if (view) { delete this.ema[view]; delete this.span[view]; } else { this.ema = {}; this.span = {}; } }
}
