// Column-major 4x4 matrices in Float32Array(16), right-handed, Y up, clip z in 0..1.
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const RAD = Math.PI / 180;

export function rng(seed) { // mulberry32: the same seed always builds the same level
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const m4 = {
  id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b, o = new Float32Array(16)) {
    for (let c = 0; c < 4; c++) {
      const x = b[c * 4], y = b[c * 4 + 1], z = b[c * 4 + 2], w = b[c * 4 + 3];
      o[c * 4] = a[0] * x + a[4] * y + a[8] * z + a[12] * w;
      o[c * 4 + 1] = a[1] * x + a[5] * y + a[9] * z + a[13] * w;
      o[c * 4 + 2] = a[2] * x + a[6] * y + a[10] * z + a[14] * w;
      o[c * 4 + 3] = a[3] * x + a[7] * y + a[11] * z + a[15] * w;
    }
    return o;
  },
  // reversed = near maps to 1 and far to 0, which spreads float precision evenly
  persp(fovy, aspect, near, far, reversed) {
    const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
    o[0] = f / aspect; o[5] = f; o[11] = -1;
    if (reversed) { o[10] = near / (far - near); o[14] = near * far / (far - near); }
    else { o[10] = far / (near - far); o[14] = near * far / (near - far); }
    return o;
  },
  ortho(l, r, b, t, n, f) {
    const o = new Float32Array(16);
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = 1 / (n - f);
    o[12] = (l + r) / (l - r); o[13] = (b + t) / (b - t); o[14] = n / (n - f); o[15] = 1;
    return o;
  },
  view(eye, fwd, up = [0, 1, 0]) {
    const z = v3.mul(v3.norm(fwd), -1), x = v3.norm(v3.cross(up, z)), y = v3.cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -v3.dot(x, eye), -v3.dot(y, eye), -v3.dot(z, eye), 1]);
  },
  trs(p, yaw = 0, s = 1, pitch = 0, roll = 0) {
    const sx = s.length ? s[0] : s, sy = s.length ? s[1] : s, sz = s.length ? s[2] : s;
    const cy = Math.cos(yaw), sn = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
    // R = Ry * Rx * Rz
    return new Float32Array([
      (cy * cr + sn * sp * sr) * sx, cp * sr * sx, (-sn * cr + cy * sp * sr) * sx, 0,
      (-cy * sr + sn * sp * cr) * sy, cp * cr * sy, (sn * sr + cy * sp * cr) * sy, 0,
      sn * cp * sz, -sp * sz, cy * cp * sz, 0, p[0], p[1], p[2], 1]);
  },
  rotX: a => m4.trs([0, 0, 0], 0, 1, a), rotY: a => m4.trs([0, 0, 0], a), rotZ: a => m4.trs([0, 0, 0], 0, 1, 0, a),
  move: (x, y, z) => { const o = m4.id(); o[12] = x; o[13] = y; o[14] = z; return o; },
  inv(m) {
    const o = new Float32Array(16), [a, b, c, d, e, f, g, h, i, j, k, l, n, p, q, r] = m;
    const b0 = a * f - b * e, b1 = a * g - c * e, b2 = a * h - d * e, b3 = b * g - c * f, b4 = b * h - d * f, b5 = c * h - d * g;
    const b6 = i * p - j * n, b7 = i * q - k * n, b8 = i * r - l * n, b9 = j * q - k * p, ba = j * r - l * p, bb = k * r - l * q;
    const t = 1 / (b0 * bb - b1 * ba + b2 * b9 + b3 * b8 - b4 * b7 + b5 * b6);
    o[0] = (f * bb - g * ba + h * b9) * t; o[1] = (c * ba - b * bb - d * b9) * t; o[2] = (p * b5 - q * b4 + r * b3) * t; o[3] = (k * b4 - j * b5 - l * b3) * t;
    o[4] = (g * b8 - e * bb - h * b7) * t; o[5] = (a * bb - c * b8 + d * b7) * t; o[6] = (q * b2 - n * b5 - r * b1) * t; o[7] = (i * b5 - k * b2 + l * b1) * t;
    o[8] = (e * ba - f * b8 + h * b6) * t; o[9] = (b * b8 - a * ba - d * b6) * t; o[10] = (n * b4 - p * b2 + r * b0) * t; o[11] = (j * b2 - i * b4 - l * b0) * t;
    o[12] = (f * b7 - e * b9 - g * b6) * t; o[13] = (a * b9 - b * b7 + c * b6) * t; o[14] = (p * b1 - n * b3 - q * b0) * t; o[15] = (i * b3 - j * b1 + k * b0) * t;
    return o;
  },
  pt(m, p) { // transform a point, returns [x, y, z, w]
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]];
  },
  proj(m, p) { const q = m4.pt(m, p); return [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; },
  dir: (m, d) => [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]],
};

// Six planes [nx,ny,nz,d] pulled out of a view-projection matrix (Gribb-Hartmann).
export function frustumPlanes(m) {
  const row = i => [m[i], m[4 + i], m[8 + i], m[12 + i]], [x, y, z, w] = [0, 1, 2, 3].map(row);
  const mk = (a, b, s) => { const p = a.map((v, i) => v + s * b[i]), l = Math.hypot(p[0], p[1], p[2]) || 1; return p.map(v => v / l); };
  return [mk(w, x, 1), mk(w, x, -1), mk(w, y, 1), mk(w, y, -1), mk(z, [0, 0, 0, 0], 1), mk(w, z, -1)];
}
export function sphereVisible(planes, c, r) {
  for (const p of planes) if (p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] < -r) return false;
  return true;
}
