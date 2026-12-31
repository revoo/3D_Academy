// Bounding volume hierarchy: a tree of boxes that lets a ray skip almost every triangle.
import { v3, m4 } from './math.js';
import { STRIDE } from './geometry.js';
export const TRI_WORDS = 20, NODE_WORDS = 8;
const packN = n => { // octahedral normal in two signed 16-bit numbers
  const s = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) || 1; let x = n[0] / s, y = n[1] / s;
  if (n[2] < 0) { const a = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1), b = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = a; y = b; }
  return ((Math.round(x * 32767) & 0xffff) | ((Math.round(y * 32767) & 0xffff) << 16)) >>> 0;
};
const b8 = x => Math.max(0, Math.min(255, Math.round(x * 255)));
export class TriSoup {
  constructor(cap) { this.f = new Float32Array(cap * TRI_WORDS); this.u = new Uint32Array(this.f.buffer); this.n = 0; this.cap = cap; }
  addMesh(mesh, model, mat, tint, bones, glow = 0) { // bones: optional {data, base}
    const { data, idx, nverts } = mesh, bytes = new Uint8Array(data.buffer), P = new Float32Array(nverts * 3), N = new Array(nverts);
    const s2 = [0, 4, 8].map(c => model[c] ** 2 + model[c + 1] ** 2 + model[c + 2] ** 2);
    for (let i = 0; i < nverts; i++) {
      const o = i * STRIDE; let p = [data[o], data[o + 1], data[o + 2]], n = [data[o + 3], data[o + 4], data[o + 5]];
      if (bones) { const j0 = bytes[(o + 13) * 4], j1 = bytes[(o + 13) * 4 + 1], w = bytes[(o + 14) * 4] / 255, B = j => bones.data.subarray((bones.base + j) * 16, (bones.base + j) * 16 + 16), a = m4.pt(B(j0), p), b = m4.pt(B(j1), p); p = v3.lerp(b, a, w); n = v3.lerp(m4.dir(B(j1), n), m4.dir(B(j0), n), w); }
      const q = m4.pt(model, p); P[i * 3] = q[0]; P[i * 3 + 1] = q[1]; P[i * 3 + 2] = q[2]; N[i] = packN(m4.dir(model, [n[0] / s2[0], n[1] / s2[1], n[2] / s2[2]]));
    }
    for (let k = 0; k < idx.length && this.n < this.cap; k += 3) {
      const [a, b, c] = [idx[k], idx[k + 1], idx[k + 2]], o = this.n++ * TRI_WORDS, f = this.f, u = this.u;
      for (let q = 0; q < 3; q++) { f[o + q] = P[a * 3 + q]; f[o + 4 + q] = P[b * 3 + q] - P[a * 3 + q]; f[o + 8 + q] = P[c * 3 + q] - P[a * 3 + q]; }
      u[o + 3] = N[a]; u[o + 7] = N[b]; u[o + 11] = N[c];
      [a, b, c].forEach((v, q) => { f[o + 12 + q * 2] = data[v * STRIDE + 6]; f[o + 13 + q * 2] = data[v * STRIDE + 7]; });
      const co = (a * STRIDE + 12) * 4; u[o + 18] = (b8(tint[0] * bytes[co] / 255) | b8(tint[1] * bytes[co + 1] / 255) << 8 | b8(tint[2] * bytes[co + 2] / 255) << 16 | b8(Math.min(1, bytes[co + 3] / 255 + glow / 6)) << 24) >>> 0; u[o + 19] = mat;
    }
  }
}
// Binned surface-area heuristic: try 12 split planes per axis, keep the cheapest. Offsets let two trees share buffers.
export function buildBVH(soup, nodeBase = 0, triBase = 0, leafSize = 4) {
  const n = soup.n, f = soup.f, lo = new Float32Array(n * 3), hi = new Float32Array(n * 3), ce = new Float32Array(n * 3), ord = new Uint32Array(n);
  for (let i = 0; i < n; i++) { ord[i] = i; const o = i * TRI_WORDS; for (let k = 0; k < 3; k++) { const a = f[o + k], b = a + f[o + 4 + k], c = a + f[o + 8 + k]; lo[i * 3 + k] = Math.min(a, b, c); hi[i * 3 + k] = Math.max(a, b, c); ce[i * 3 + k] = (lo[i * 3 + k] + hi[i * 3 + k]) / 2; } }
  const nodes = new Float32Array(Math.max(2, n * 2 + 2) * NODE_WORDS), nu = new Uint32Array(nodes.buffer); let used = 1, depth = 0; const BINS = 12;
  const area = b => { const x = b[3] - b[0], y = b[4] - b[1], z = b[5] - b[2]; return x < 0 ? 0 : x * y + y * z + z * x; }, empty = () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  const grow = (b, i) => { for (let k = 0; k < 3; k++) { if (lo[i * 3 + k] < b[k]) b[k] = lo[i * 3 + k]; if (hi[i * 3 + k] > b[k + 3]) b[k + 3] = hi[i * 3 + k]; } };
  const stack = [[0, 0, n, 1]];
  while (stack.length) {
    const [id, s, e, d] = stack.pop(), box = empty(); depth = Math.max(depth, d); for (let i = s; i < e; i++) grow(box, ord[i]);
    const o = id * NODE_WORDS; for (let k = 0; k < 3; k++) { nodes[o + k] = box[k]; nodes[o + 4 + k] = box[k + 3]; }
    let best = null; const count = e - s;
    if (count > leafSize && d < 36) {
      for (let ax = 0; ax < 3; ax++) {
        let a = 1e9, b = -1e9; for (let i = s; i < e; i++) { const c = ce[ord[i] * 3 + ax]; if (c < a) a = c; if (c > b) b = c; }
        if (b - a < 1e-6) continue; const k = BINS / (b - a) * .9999, bins = Array.from({ length: BINS }, () => ({ n: 0, b: empty() }));
        for (let i = s; i < e; i++) { const q = bins[((ce[ord[i] * 3 + ax] - a) * k) | 0]; q.n++; grow(q.b, ord[i]); }
        const R = []; let acc = empty(), cnt = 0; const join = (A, B) => { for (let q = 0; q < 3; q++) { A[q] = Math.min(A[q], B[q]); A[q + 3] = Math.max(A[q + 3], B[q + 3]); } };
        for (let q = BINS - 1; q > 0; q--) { join(acc, bins[q].b); cnt += bins[q].n; R[q] = [area(acc), cnt]; }
        acc = empty(); cnt = 0; for (let q = 0; q < BINS - 1; q++) { join(acc, bins[q].b); cnt += bins[q].n; const cost = area(acc) * cnt + R[q + 1][0] * R[q + 1][1]; if (cnt && R[q + 1][1] && (!best || cost < best.cost)) best = { cost, ax, at: q, a, k }; }
      }
      if (best && best.cost >= area(box) * (count - 1) && count <= 8) best = null;
    }
    if (!best) { nu[o + 3] = s + triBase; nu[o + 7] = count; continue; }
    let i = s, j = e - 1; while (i <= j) { if ((((ce[ord[i] * 3 + best.ax] - best.a) * best.k) | 0) <= best.at) i++; else { const t = ord[i]; ord[i] = ord[j]; ord[j--] = t; } }
    const c = used; used += 2; nu[o + 3] = c + nodeBase; nu[o + 7] = 0; stack.push([c + 1, i, e, d + 1], [c, s, i, d + 1]);
  }
  const tris = new Float32Array(n * TRI_WORDS); for (let i = 0; i < n; i++) tris.set(f.subarray(ord[i] * TRI_WORDS, (ord[i] + 1) * TRI_WORDS), i * TRI_WORDS);
  return { nodes: nodes.subarray(0, used * NODE_WORDS), tris, count: used, depth, ntris: n };
}
// The same walk the GPU does, but on the CPU with a diary, so a lesson can replay it step by step.
export function traceSteps(bvh, o, d) {
  const N = bvh.nodes, U = new Uint32Array(N.buffer, N.byteOffset, N.length), T = bvh.tris, steps = []; let best = 1e9, hit = -1; const stack = [[0, 0]];
  const slab = i => { const q = i * 8; let a = 0, b = best; for (let k = 0; k < 3; k++) { const inv = 1 / (Math.abs(d[k]) < 1e-7 ? 1e-7 : d[k]), x = (N[q + k] - o[k]) * inv, y = (N[q + 4 + k] - o[k]) * inv; a = Math.max(a, Math.min(x, y)); b = Math.min(b, Math.max(x, y)); } return a <= b ? a : Infinity; };
  while (stack.length) {
    const [i, depth] = stack.pop(), q = i * 8, box = [N[q], N[q + 1], N[q + 2], N[q + 4], N[q + 5], N[q + 6]], t = slab(i);
    if (t === Infinity) { steps.push({ kind: 'miss', box, depth }); continue; }
    const first = U[q + 3], count = U[q + 7];
    if (!count) { steps.push({ kind: 'enter', box, depth }); const a = slab(first), b = slab(first + 1); if (a < b) stack.push([first + 1, depth + 1], [first, depth + 1]); else stack.push([first, depth + 1], [first + 1, depth + 1]); continue; }
    const tris = [];
    for (let k = first; k < first + count; k++) {
      const w = k * TRI_WORDS, a = [T[w], T[w + 1], T[w + 2]], e1 = [T[w + 4], T[w + 5], T[w + 6]], e2 = [T[w + 8], T[w + 9], T[w + 10]]; tris.push([a, v3.add(a, e1), v3.add(a, e2)]);
      const p = v3.cross(d, e2), det = v3.dot(e1, p); if (Math.abs(det) < 1e-9) continue; const s = v3.mul(v3.sub(o, a), 1 / det), u = v3.dot(s, p), c = v3.cross(s, e1), v = v3.dot(d, c), h = v3.dot(e2, c); if (u >= 0 && v >= 0 && u + v <= 1 && h > 1e-3 && h < best) { best = h; hit = tris.length - 1; steps.lastHit = tris[hit]; }
    }
    steps.push({ kind: 'leaf', box, depth, tris, t: best });
  }
  steps.hitT = best; return steps;
}
