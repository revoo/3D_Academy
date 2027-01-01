// The level, the robots, the player's gun, smoke, lights. Everything the renderer draws is an "item".
import { v3, m4, rng, clamp } from './math.js';
import { Meshes, poseRobot } from './geometry.js';
import { TriSoup, buildBVH } from './bvh.js';
export const TOYS = 400, CAP = 8192, MAXBOTS = 2400, BAKED = 64, JN = 11, INST = 40;
const BONE0 = BAKED * JN, SLOTS = MAXBOTS + 2;
export const BONES_TOTAL = BONE0 + 2 * SLOTS * JN;
// materials: [texture layer, uv scale, roughness, metalness], [normal strength, glow]
export const MAT = {}; export const MATS = [];
const mat = (name, layer, uv, rough, metal, nrm = 1, glow = 0, through = 0) => { MAT[name] = MATS.length; MATS.push([layer, uv, rough, metal, nrm, glow, through, 0]); };
mat('concrete', 0, 1, 1, 0); mat('blocks', 1, 1, 1, 0); mat('crate', 2, 1, 1, 0); mat('tread plate', 3, 1, 1, 1); mat('checker', 4, 1, 1, 0, .6);
mat('paint', 5, 1, .55, 0, .2); mat('stripes', 6, 1, 1, 0); mat('rubber', 7, 1, 1, 0); mat('gunmetal', 5, 1, .3, 1, .1); mat('mirror', 5, 1, .02, 1, 0); mat('glow', 5, 1, 1, 0, 0, 5); mat('robot shell', 5, 1, .36, 0, .1); mat('bronze', 5, 1, .3, 1, .1); mat('hole', 7, 1, 1, 0, 0); mat('screen', 8, 1, .6, 0, 0, .9);
for (let i = 0; i < 5; i++) { mat('plastic ball ' + i, 5, 1, .05 + i * .22, 0, 0); mat('metal ball ' + i, 5, 1, .05 + i * .22, 1, 0); }

mat('yours', 9, 1, .8, 0, 0); mat('wax', 5, 1, .45, 0, .1, 0, .09); mat('jade', 5, 1, .2, 0, 0, 0, .07); mat('leaf', 5, 1, .6, 0, 0, 0, .05); mat('tube glass', 5, 1, 1, 0, 0, 3); for (let i = 1; i < 5; i++) mat('screen ' + i, 15 + i, 1, .3, 0, 0, 12); // pictures from the toy cameras. Number 4 is noise
export class Scene {
  constructor() {
    this.M = new Meshes(); this.items = []; this.solid = []; this.inst = new Float32Array(CAP * INST); this.instU = new Uint32Array(this.inst.buffer);
    this.bones = new Float32Array(BONES_TOTAL * 16); this.frame = 0; this.time = 0; this.cpu = { anim: 0, sim: 0, bvh: 0 };
    this.W = { bots: 8, lights: 0, lightRadius: 6, smoke: 0, smokeSize: 1, smokeAt: [0, .3, 6], glass: false, anim: 'baked', sunPitch: 48, sunYaw: 35, sun: 2.1, ambient: .8, speed: 1, disco: false, door: 1, lamp: false, area: false, tubeLen: .02, tubeRad: .12, tubeAt: [-1.8, 2.1, 4.6], tubePow: 26, probeAt: [6, 1.9, 2], lampAt: null };
    this.buildLevel(); this.dynStart = this.items.length; this.buildDynamic();
    for (let i = 0; i < BAKED; i++) poseRobot(i / BAKED * Math.PI * 2, this.bones, i * JN * 16);
    for (const it of this.items) { it.prev = it.model; this.write(it); }
    this.quads = []; this.puffs = []; this.sparks = []; this.flash = 0; this.shots = 0; this.kills = 0; this.nadeT = 0;
    this.lightData = new Float32Array(1100 * 8); this.nlights = 0;
  }
  item(name, lods, mt, model, o = {}) {
    const it = { idx: this.items.length, name, lods: Array.isArray(lods) ? lods : [lods], mat: MAT[mt], matName: mt, model, prev: model, tint: o.tint || [1, 1, 1], glow: o.glow || 0, flags: o.flags || 0, bone: 0, boneP: 0, on: o.on !== false, shadow: o.shadow !== false, group: o.group || 'level', c: [0, 0, 0], r: 1, lo: [0, 0, 0], hi: [0, 0, 0] };
    this.items.push(it); this.bounds(it); return it;
  }
  bounds(it) {
    const m = it.lods[0], c = m4.pt(it.model, v3.mul(v3.add(m.lo, m.hi), .5)), h = v3.mul(v3.sub(m.hi, m.lo), .5), M = it.model;
    const e = [0, 1, 2].map(i => Math.abs(M[i]) * h[0] + Math.abs(M[4 + i]) * h[1] + Math.abs(M[8 + i]) * h[2]), pad = it.flags & 2 ? .35 : 0;
    it.c = [c[0], c[1], c[2]]; it.lo = [c[0] - e[0] - pad, c[1] - e[1] - pad, c[2] - e[2] - pad]; it.hi = [c[0] + e[0] + pad, c[1] + e[1] + pad, c[2] + e[2] + pad]; it.r = Math.hypot(...e) + pad;
  }
  write(it) {
    const o = it.idx * INST; this.inst.set(it.model, o); this.inst.set(it.prev, o + 16); this.inst.set(it.tint, o + 32); this.inst[o + 35] = it.glow;
    this.instU[o + 36] = it.mat; this.instU[o + 37] = it.flags; this.instU[o + 38] = it.bone; this.instU[o + 39] = it.boneP;
  }
  block(name, c, s, mt, o = {}) { // an axis-aligned solid box whose texture tiles by real size
    this.item(name, this.M.box(s, o.uv || .25), mt, m4.move(...c), o); if (!o.ghost) this.solid.push({ lo: v3.sub(c, v3.mul(s, .5)), hi: v3.add(c, v3.mul(s, .5)) });
  }
  buildLevel() {
    const M = this.M, R = rng(7), red = [.86, .1, .06], blue = [.12, .26, .48], ink = [.1, .1, .11], white = [.95, .95, .95];
    this.block('floor west', [-16.5, -.5, 0], [27, 1, 60], 'concrete'); this.block('floor east', [16.5, -.5, 0], [27, 1, 60], 'concrete'); this.block('runway', [0, -.5, 0], [6, 1, 60], 'checker', { uv: .25 });
    this.block('parade ground', [0, -.5, -82], [120, 1, 104], 'concrete', { uv: .125 });
    this.block('wall south', [0, 2.5, 30.5], [60, 5, 1], 'blocks'); this.block('wall west', [-30.5, 2.5, 0], [1, 5, 60], 'blocks'); this.block('wall east', [30.5, 2.5, 0], [1, 5, 60], 'blocks');
    this.block('wall north-west', [-18, 2.5, -30.5], [24, 5, 1], 'blocks'); this.block('wall north-east', [18, 2.5, -30.5], [24, 5, 1], 'blocks'); this.block('gate beam', [0, 5.4, -30.5], [14, .8, 1.4], 'stripes', { uv: .5 });
    this.block('gate post left', [-6.4, 2.5, -30.5], [.8, 5, 1.4], 'stripes', { uv: .5 }); this.block('gate post right', [6.4, 2.5, -30.5], [.8, 5, 1.4], 'stripes', { uv: .5 });
    // warehouse with a store of heavy sculptures: 40 knots, hidden behind walls most of the time
    this.block('warehouse front', [18.5, 2.5, -10], [15, 5, .6], 'blocks'); this.block('warehouse side', [8, 2.5, -20.3], [.6, 5, 19.4], 'blocks'); this.block('warehouse roof', [18.8, 5.2, -20], [22.4, .4, 21], 'tread plate', { uv: .5 }); this.block('warehouse lintel', [28.2, 4, -10], [4.6, 2, .6], 'stripes', { uv: .5 });
    for (let i = 0; i < 40; i++) { const x = 10.5 + (i % 8) * 2.35, z = -13 - Math.floor(i / 8) * 3.7; this.item('plinth', M.box([.9, .8, .9]), 'paint', m4.move(x, .4, z), { tint: white, group: 'store' }); this.item('sculpture', [M.knot(0), M.knot(1), M.knot(2)], 'bronze', m4.trs([x, 1.55, z], i * .7, .72, i * .3), { tint: i % 3 ? [.95, .64, .38] : [.9, .9, .92], group: 'store' }); }
    // colonnade on the west side
    this.block('colonnade roof', [-22, 4.4, -4], [9, .4, 26], 'concrete'); for (let i = 0; i < 6; i++) { const z = -15.5 + i * 4.6; this.item('pillar', M.pillar(.42, 4.2), 'concrete', m4.move(-18.4, 2.1, z)); this.solid.push({ lo: [-18.8, 0, z - .4], hi: [-18, 4.2, z + .4] }); }
    // raised platform and stairs
    this.block('platform', [-12, 1, -24], [10, 2, 9], 'tread plate', { uv: .5 }); for (let i = 0; i < 6; i++) this.block('stair', [-12, .165 + i * .165, -17.1 - i * .4], [3.4, .33 + i * .33, .4], 'concrete'); this.block('platform rail', [-7.1, 2.5, -24], [.15, 1, 9], 'stripes', { uv: 1 });
    // crates: cover to shoot from
    const crate = (x, y, z, s, yaw, tint) => { this.item('crate', M.box([1, 1, 1]), 'crate', m4.trs([x, y + s / 2, z], yaw, s), { tint }); const e = s * .5 * (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw))); this.solid.push({ lo: [x - e, y, z - e], hi: [x + e, y + s, z + e] }); };
    crate(-5.4, 0, 3, 1.5, .1, red); crate(-6.9, 0, 3.3, 1.5, -.05, white); crate(-6, 1.5, 3.1, 1.2, .5, blue); crate(5.6, 0, -2, 1.6, .2, blue); crate(5.4, 1.6, -2.1, 1.1, -.3, white); crate(7.3, 0, -2.6, 1.4, 0, red);
    crate(-7, 0, -9, 1.6, .4, blue); crate(-8.6, 0, -8.2, 1.3, 0, red); crate(4.8, 0, 8, 1.3, .8, white); crate(4.9, 0, -14, 1.7, .1, red); crate(5.1, 1.7, -14, 1.2, .6, blue); crate(-4.6, 0, -19, 1.4, .3, white); crate(12, 0, 12, 1.8, .2, red); crate(13.9, 0, 12.4, 1.5, -.2, white); crate(12.8, 1.8, 12.1, 1.3, .7, blue); crate(-14, 0, 10, 1.6, .3, blue); crate(24, 0, 4, 1.7, .1, white); crate(24.2, 0, -4, 1.5, .5, red);
    for (let i = 0; i < 16; i++) { const g = [[8.8, 5.5], [-10, -3], [-15, -9], [26, 13]][i % 4], x = g[0] + (i >> 2) % 2 * .75 + R() * .2, z = g[1] + (i >> 3) * .8 + R() * .2; this.item('barrel', M.barrel(), i % 3 ? 'gunmetal' : 'stripes', m4.trs([x, .45, z], i), { tint: i % 3 === 1 ? [.5, .52, .55] : i % 3 === 2 ? red : white }); this.solid.push({ lo: [x - .32, 0, z - .32], hi: [x + .32, .9, z + .32] }); }
    // mirror: a panel of nearly perfect metal
    this.block('mirror frame', [14.2, 1.9, 1], [.25, 3.8, 7.4], 'paint', { tint: ink }); this.item('mirror', M.box([.06, 3.3, 6.8]), 'mirror', m4.move(14.05, 1.95, 1), { tint: [.96, .96, .97] });
    // roughness rack
    this.block('rack', [-12.5, .5, 14], [6, 1, 1], 'paint', { tint: ink }); this.block('rack shelf', [-12.5, 1.75, 14.3], [6, .08, .5], 'paint', { tint: ink, ghost: 1 });
    for (let i = 0; i < 5; i++) for (const [k, y] of [['plastic', 1.32], ['metal', 2.12]]) this.item(`${k} ball, roughness ${(.05 + i * .22).toFixed(2)}`, [M.sphere(0), M.sphere(1), M.sphere(2)], `${k} ball ${i}`, m4.trs([-14.5 + i, y, k === 'metal' ? 14.3 : 13.95], 0, .32), { tint: k === 'metal' ? [.96, .76, .36] : red });
    // targets painted 8 mm in front of the wall: they flicker when depth precision runs out
    for (let i = 0; i < 7; i++) { const x = -26 + i * 2.9, y = 2.4; [[1, red], [.72, white], [.44, red], [.16, white]].forEach(([r, c], k) => this.item('target ring', M.disc(1), 'paint', m4.trs([x, y, -29.99 + k * .004 + .004], 0, r), { tint: c, shadow: false, group: 'decal' })); }
    [[-6.2, 1.5, 3.77 + .3], [0, 0, 0]].slice(0, 0);
    for (let i = 0; i < 4; i++) this.item('sign', M.box([1.8, .9, .008], 0), 'stripes', m4.move(12 + i * 3.6, 2.7, -9.692), { shadow: false, group: 'decal' });
    // light-study room: one doorway, one red wall, one blue wall
    const X0 = -29.8, X1 = -19.3, Z0 = 13.3, Z1 = 24.7, H = 3.8; this.block('red wall', [(X0 + X1) / 2, H / 2, Z0 - .15], [X1 - X0 + .6, H, .3], 'paint', { tint: [.8, .05, .03] }); this.block('blue wall', [(X0 + X1) / 2, H / 2, Z1 + .15], [X1 - X0 + .6, H, .3], 'paint', { tint: [.05, .14, .6] }); this.block('back wall', [X0 - .1, H / 2, (Z0 + Z1) / 2], [.2, H, Z1 - Z0], 'paint', { tint: [.85, .85, .83] });
    this.block('front wall', [X1 + .15, H / 2, (Z0 + 17.6) / 2], [.3, H, 17.6 - Z0], 'paint', { tint: [.85, .85, .83] }); this.block('front wall', [X1 + .15, H / 2, (21 + Z1) / 2], [.3, H, Z1 - 21], 'paint', { tint: [.85, .85, .83] }); this.block('door lintel', [X1 + .15, 3.4, 19.3], [.3, .8, 3.4], 'paint', { tint: [.85, .85, .83] }); this.block('room roof', [(X0 + X1) / 2, H + .15, (Z0 + Z1) / 2], [X1 - X0 + .8, .3, Z1 - Z0 + .9], 'concrete');
    this.block('plinth', [-26, .5, 17], [1.1, 1, 1.1], 'paint', { tint: white }); this.item('sculpture', [M.knot(0), M.knot(1), M.knot(2)], 'paint', m4.trs([-26, 1.75, 17], .4, .75), { tint: white }); this.block('low block', [-24.2, .4, 22], [1.6, .8, 1.6], 'paint', { tint: white }); this.item('white ball', [M.sphere(0), M.sphere(1), M.sphere(2)], 'paint', m4.trs([-24.2, 1.3, 22], 0, .5), { tint: white });
    // backlit table: wax, jade and a leaf let light through
    this.block('table', [-5.6, .45, 13.4], [3.8, .9, .9], 'paint', { tint: ink }); this.item('wax ball', [M.sphere(0), M.sphere(1), M.sphere(2)], 'wax', m4.trs([-6.9, 1.2, 13.4], 0, .3), { tint: [.98, .72, .5] }); this.item('jade knot', [M.knot(0), M.knot(1), M.knot(2)], 'jade', m4.trs([-5.6, 1.36, 13.4], .2, .42), { tint: [.35, .85, .5] }); this.item('leaf', M.box([.62, .75, .012]), 'leaf', m4.trs([-4.3, 1.28, 13.4], .25, 1, 0, .3), { tint: [.45, .8, .15] });
    this.block('screen frame', [20, 2.7, 29.7], [8.4, 4.9, .4], 'paint', { tint: ink }); this.item('big screen', M.box([4.5, 4.5, .04]), 'screen', m4.trs([20, 2.7, 29.48], Math.PI), { shadow: false });
  }
  buildDynamic() {
    const M = this.M, blue = [.2, .36, .6], R = rng(21), bot = [M.robot(0), M.robot(1), M.robot(2)];
    const routes = [[[-1.8, -12], [-1.6, 2]], [[1.7, 1], [1.9, -16]], [[9.5, -5], [20, -5.5]], [[-12, -13], [-3.5, -13.5]], [[-10.5, 6], [-11.5, -2]], [[10, 3.5], [9.8, -7]], [[19, 9], [27, 9.5]], [[-24, 4], [-24.5, -12]], [[1, -28], [-1.5, -22]], [[-15.8, -12], [-15.6, 6]], [[17, 0], [21, 2]], [[2.6, 9], [-3, 8.5]]];
    this.bots = [];
    for (let i = 0; i < MAXBOTS; i++) {
      const it = this.item('robot', bot, 'robot shell', m4.id(), { flags: 2, tint: i % 5 === 3 ? [.9, .9, .92] : blue, group: 'robots' }), r = routes[i];
      const b = { it, i, phase: R() * 6.28, hp: 3, dead: 0, near: !!r, hurt: 0, yaw: 0, jump: true };
      if (r) { b.a = [r[0][0], 0, r[0][1]]; b.b = [r[1][0], 0, r[1][1]]; b.t = R(); b.dir = 1; b.pos = v3.lerp(b.a, b.b, b.t); }
      else { const k = i - routes.length, ring = Math.floor(k / 48); b.pos = [-47 + (k % 48) * 2 + (R() - .5) * .5, 0, -34 - ring * 1.95 + (R() - .5) * .5]; if (Math.abs(b.pos[0]) < 47.5) b.lane = b.pos[0]; b.yaw = Math.PI; b.v = 1.1 + R() * .25; }
      this.bots.push(b);
    }
    this.me = this.item('you', bot, 'robot shell', m4.id(), { flags: 2, tint: [.85, .12, .08], group: 'you', on: false });
    this.gunW = ['metal', 'grip'].map((k, i) => this.item('rifle ' + k, M.gun(k), i ? 'rubber' : 'gunmetal', m4.id(), { flags: 1, tint: i ? [.42, .42, .44] : [.5, .51, .54], shadow: false, group: 'weapon' }));
    this.gun3 = ['metal', 'grip'].map((k, i) => this.item('rifle ' + k, M.gun(k), i ? 'rubber' : 'gunmetal', m4.id(), { tint: i ? [.42, .42, .44] : [.5, .51, .54], group: 'you', on: false })); for (const it of [this.me, ...this.gun3]) it.body = true; // cameras in free play see you from outside
    this.holes = Array.from({ length: 80 }, () => this.item('bullet hole', M.disc(1), 'hole', m4.id(), { tint: [.12, .11, .1], shadow: false, group: 'decal', on: false })); this.holeN = 0; this.blobs = Array.from({ length: 40 }, () => this.item('spot shadow', M.disc(1), 'hole', m4.id(), { tint: [.16, .16, .17], shadow: false, group: 'decal', on: false }));
    this.orbs = Array.from({ length: 1024 }, (_, i) => { const h = (i * .381966) % 1, c = [0, .667, .333].map(o => clamp(Math.abs(((h + o) % 1) * 6 - 3) - 1, 0, 1) * .85 + .15); return { it: this.item('light orb', M.sphere(2), 'glow', m4.id(), { tint: c, shadow: false, group: 'orbs', on: false }), c, x: R(), z: R(), s: .3 + R() * .7, y: .5 + R() * 2 }; });
    this.door = this.item('sliding door', M.box([.12, 3, 3.4]), 'gunmetal', m4.move(-19.6, 1.5, 19.3), { tint: [.55, .56, .6], group: 'door' }); this.doorBox = { lo: [0, 0, 0], hi: [0, 0, 0] }; this.solid.push(this.doorBox); this.doorAt = 1;
    this.bulb = this.item('lamp', M.sphere(1), 'glow', m4.id(), { tint: [1, .75, .45], shadow: false, on: false, group: 'lamp' }); this.tube = this.item('tube light', M.pillar(1, 1), 'tube glass', m4.id(), { tint: [1, .86, .7], shadow: false, on: false, group: 'lamp' });
    this.world = this.items.length;
    for (const k of ['wheel', 'nozzle', 'pad', 'toycam', 'tv', 'rod', 'ring', 'gremlin', 'bar', 'tray', 'tub', 'spout']) M[k](); // free play: parts for machines
    this.live = { cloth: [0, 1, 2].map(i => M.grid('cloth ' + i, 20, true, 2)), jelly: [0, 1, 2, 3, 4, 5, 6, 7].map(i => M.jelly('jelly ' + i, 9)), sand: [0, 1].map(i => M.grid('sand ' + i, 48, false, 3)) }; // free play: soft things
    this.toyAt = this.items.length; for (let i = 0; i < TOYS; i++) this.item('toy', M.box([1, 1, 1]), 'paint', m4.id(), { group: 'toy', on: false }); // free play: spare objects, switched on when you spawn something
  }
  slotBase(slot, half) { return BONE0 + (half * SLOTS + slot) * JN; }
  groundAt(x, z, y = 1) { let g = 0; for (const s of this.solid) if (x > s.lo[0] - .25 && x < s.hi[0] + .25 && z > s.lo[2] - .25 && z < s.hi[2] + .25 && s.hi[1] <= y + .45 && s.hi[1] > g) g = s.hi[1]; return this.toys ? Math.max(g, this.toys.fieldAt(x, z, y)) : g; }
  raySolid(o, d, far = 200) { // nearest wall or crate: returns {t, n}
    let best = { t: far, n: [0, 1, 0], hit: false };
    for (const s of this.solid) { let a = -1e9, b = 1e9, ax = 0; for (let k = 0; k < 3; k++) { const inv = 1 / (d[k] || 1e-9), x = (s.lo[k] - o[k]) * inv, y = (s.hi[k] - o[k]) * inv, n = Math.min(x, y); if (n > a) { a = n; ax = k; } b = Math.min(b, Math.max(x, y)); } if (a <= b && a > .01 && a < best.t) { const n = [0, 0, 0]; n[ax] = -Math.sign(d[ax]); best = { t: a, n, hit: true }; } }
    return best;
  }
  rayBots(o, d, far) { let best = null; const n = this.W.bots; for (let i = 0; i < n; i++) { const b = this.bots[i]; if (b.dead) continue; const p = b.pos, ex = p[0] - o[0], ez = p[2] - o[2], dl = d[0] * d[0] + d[2] * d[2]; if (dl < 1e-6) continue; const t = (ex * d[0] + ez * d[2]) / dl; if (t < 0 || t > far) continue; const x = o[0] + d[0] * t - p[0], z = o[2] + d[2] * t - p[2], y = o[1] + d[1] * t - p[1]; if (x * x + z * z < .11 && y > 0 && y < 1.85 && (!best || t < best.t)) best = { t, b, head: y > 1.52 }; } return best; }
  shoot(eye, dir, muzzle) {
    this.shots++; this.flash = 1; this.flashPos = muzzle; const w = this.raySolid(eye, dir), toy = this.toys?.shot(eye, dir, w.t), h = toy ? null : this.rayBots(eye, dir, w.t), t = toy ? toy.t : h ? h.t : w.t, at = v3.mad(eye, dir, t); let result = 'miss';
    this.lastHit = { at, n: h ? v3.mul(dir, -1) : w.n, hit: !!h || w.hit }; this.sparks.push({ a: muzzle, b: at, life: .07, max: .07, kind: 'tracer' });
    if (h) { h.b.hp -= h.head ? 3 : 1; h.b.hurt = 1; result = h.head ? 'head' : 'hit'; if (h.b.hp <= 0) { h.b.dead = .001; this.kills++; result = 'kill'; } }
    else if (toy) result = 'hit'; else if (w.hit) { const it = this.holes[this.holeN++ % this.holes.length], n = w.n, yaw = Math.atan2(n[0], n[2]), pitch = -Math.asin(clamp(n[1], -1, 1)); it.model = m4.trs(v3.mad(at, n, .006), yaw, .045, pitch); it.prev = it.model; it.on = true; this.bounds(it); this.write(it); this.holesDirty = true; }
    for (let i = 0; i < 9; i++) { const v = [Math.random() - .5, Math.random() - .2, Math.random() - .5]; this.sparks.push({ p: [...at], v: v3.mad(v3.mul(v, 4), h ? v3.mul(dir, -1) : w.n, 2), life: .25 + Math.random() * .3, max: .5, kind: 'spark' }); }
    return result;
  }
  throwSmoke(at) { this.nadeT = 9; this.nadeAt = at; }
  addPuff(at, k = 1) { const a = Math.random() * 6.28, s = Math.random(); this.puffs.push({ p: [at[0] + Math.cos(a) * s * .5, at[1] + .1, at[2] + Math.sin(a) * s * .5], v: [Math.cos(a) * .35, .45 + Math.random() * .4, Math.sin(a) * .35], age: 0, life: 3.5 + Math.random() * 2, size: (.7 + Math.random() * .6) * k, rot: Math.random() * 6, spin: (Math.random() - .5) * .6, seed: Math.random() }); }
  warmSmoke() { this.puffs = []; for (let i = 0; i < 120; i++) this.smokeStep(1 / 20); }
  smokeStep(dt) {
    const W = this.W, want = W.smoke / 4.5 * dt; this.pAcc = (this.pAcc || 0) + want; while (this.pAcc > 1) { this.pAcc--; if (this.puffs.length < 3000) this.addPuff(W.smokeAt, W.smokeSize); }
    if (this.nadeT > 0) { this.nadeT -= dt; if (Math.random() < dt * 28) this.addPuff(this.nadeAt, 1.4); }
    for (const p of this.puffs) { p.age += dt; p.p[0] += p.v[0] * dt; p.p[1] += p.v[1] * dt; p.p[2] += p.v[2] * dt; p.v[1] *= 1 - .25 * dt; p.rot += p.spin * dt; } this.puffs = this.puffs.filter(p => p.age < p.life);
  }
  step(dt, player, camMode) { // advance everything by dt seconds (0 = paused)
    const W = this.W, t0 = performance.now(); this.frame++; this.toys?.step(dt * W.speed, player); this.time += dt * W.speed; const d = dt * W.speed, half = this.frame & 1;
    const cpu = W.anim === 'cpu'; let anim = 0;
    for (let i = 0; i < MAXBOTS; i++) {
      const b = this.bots[i], it = b.it; if (i >= W.bots || this.noBots) { it.on = false; b.jump = true; continue; } it.on = true; it.prev = it.model;
      let moved = 0;
      if (b.dead) { b.dead += d; if (b.dead > 4) { b.dead = 0; b.hp = 3; b.jump = true; } }
      else if (b.near) { const len = v3.dist(b.a, b.b), v = 1.25 * d; b.t += b.dir * v / len; if (b.t > 1) { b.t = 1; b.dir = -1; } if (b.t < 0) { b.t = 0; b.dir = 1; } moved = v; b.pos = v3.lerp(b.a, b.b, b.t); const want = Math.atan2(-(b.b[0] - b.a[0]) * b.dir, -(b.b[2] - b.a[2]) * b.dir); let q = want - b.yaw; q = Math.atan2(Math.sin(q), Math.cos(q)); b.yaw += q * Math.min(1, d * 6); }
      else { b.pos[2] += b.v * d; moved = b.v * d; if (b.pos[2] > -33) { b.pos[2] -= 96; b.jump = true; } }
      b.phase += moved * 4.6; b.hurt = Math.max(0, b.hurt - dt * 5); const fall = b.dead ? Math.min(1, b.dead * 2.6) : 0;
      it.model = m4.trs([b.pos[0], fall * .16, b.pos[2]], b.yaw, 1, fall * fall * 1.5); if (b.jump) { it.prev = it.model; }
      it.glow = b.hurt * .8; const pb = it.bone;
      if (cpu) { const o = this.slotBase(i, half); const a0 = i % 64 === 0 ? performance.now() : 0; poseRobot(b.phase, this.bones, o * 16); if (a0) anim += performance.now() - a0; it.bone = o; }
      else it.bone = (Math.floor(((b.phase / 6.283185) % 1 + 1) % 1 * BAKED) % BAKED) * JN;
      it.boneP = b.jump || !dt ? it.bone : pb; b.jump = false;
      const h = it.r; it.c = [b.pos[0], .95, b.pos[2]]; it.r = 1.25; it.lo = [b.pos[0] - .7, -.05, b.pos[2] - .7]; it.hi = [b.pos[0] + .7, 1.95, b.pos[2] + .7]; if (fall) { it.lo = [b.pos[0] - 2, -.05, b.pos[2] - 2]; it.hi = [b.pos[0] + 2, 1.95, b.pos[2] + 2]; it.r = 2.3; }
      this.write(it);
    }
    for (let i = 0; i < this.blobs.length; i++) { const s = this.blobs[i], b = this.bots[i], on = !!W.blobs && i < W.bots && !this.noBots; if (!on && !s.on) continue; s.on = on; s.prev = s.model; s.model = m4.trs([b.pos[0], .012, b.pos[2]], 0, .46, -Math.PI / 2); this.bounds(s); this.write(s); }
    this.botHalf = half;
    // player body, gun in hand, gun in view
    const body = camMode !== 'first'; this.me.on = body; const o = this.slotBase(MAXBOTS, half); this.me.prev = this.me.model; this.me.boneP = this.me.bone || o; this.me.model = m4.trs(player.pos, player.yaw); const G = poseRobot(player.phase, this.bones, o * 16, clamp(player.speed / 4, 0, 1), 1); this.me.bone = o; this.bounds(this.me); this.write(this.me);
    const hand = m4.mul(this.me.model, m4.mul(G[6], m4.trs([0, -.3, -.02], -.1, 1, -2.15))); 
    this.gun3.forEach(g => { g.on = body; g.prev = g.model; g.model = hand; this.bounds(g); this.write(g); });
    this.gunW.forEach(g => { g.on = !body && !player.hideGun; g.prev = g.model; g.model = player.gunModel; g.c = player.eye; g.r = 1; this.write(g); });
    // door, swinging lamp, tube light
    this.doorAt += clamp(W.door - this.doorAt, -dt * 1.2, dt * 1.2); if (!dt) this.doorAt = W.door; const dz = 19.3 + this.doorAt * 3.45; this.door.prev = this.door.model; this.door.model = m4.move(-19.38, 1.5, dz); this.bounds(this.door); this.write(this.door); this.doorBox.lo = [-19.45, 0, dz - 1.7]; this.doorBox.hi = [-19.3, 3, dz + 1.7];
    this.bulb.on = W.lamp; const sw = Math.sin(this.time * .9) * .5; this.lampPos = W.lampAt ? [...W.lampAt] : [-13.2 + sw, 2.3 + Math.abs(sw) * .1, .5]; this.bulb.prev = this.bulb.model; this.bulb.model = m4.trs(this.lampPos, 0, .08); this.bounds(this.bulb); this.write(this.bulb);
    const tl = W.tubeLen / 2; this.tubeEnds = [[W.tubeAt[0] - tl, W.tubeAt[1], W.tubeAt[2]], [W.tubeAt[0] + tl, W.tubeAt[1], W.tubeAt[2]]]; this.tube.on = W.area; this.tube.prev = this.tube.model; this.tube.model = m4.trs(W.tubeAt, 0, [W.tubeRad, W.tubeLen + W.tubeRad * 1.4, W.tubeRad], 0, Math.PI / 2); this.bounds(this.tube); this.write(this.tube);
    // lights
    const L = this.lightData; let n = 0; const put = (p, r, c, k) => { L.set([...p, r, c[0] * k, c[1] * k, c[2] * k, 0], n++ * 8); }; this.toys?.lamps(put);
    for (let i = 0; i < this.orbs.length; i++) { const q = this.orbs[i], on = i < W.lights; if (!on && !q.it.on) continue; q.it.on = on; if (!on) continue; const a = this.time * q.s * .5 + i, p = [(q.x - .5) * 50 + Math.sin(a) * 3, q.y + Math.sin(a * 2.1) * .4, (q.z - .5) * 52 + Math.cos(a * .8) * 3]; const beat = W.disco ? .4 + 1.2 * Math.max(0, Math.sin(this.time * 6 + i)) : 1; q.it.prev = q.it.model; q.it.model = m4.trs(p, 0, .06); q.it.c = p; q.it.r = .06; q.it.lo = v3.sub(p, [.06, .06, .06]); q.it.hi = v3.add(p, [.06, .06, .06]); this.write(q.it); put(p, W.lightRadius, q.c, 5 * beat); }
    if (this.flash > .02) { put(this.flashPos, 9, [1, .72, .4], 28 * this.flash); } this.flash *= Math.exp(-dt * 26); this.nlights = n;
    // smoke, sparks, glass -> quads, unsorted
    if (d) this.smokeStep(d); for (const s of this.sparks) { s.life -= dt; if (s.v) { s.v[1] -= 12 * dt; s.p = v3.mad(s.p, s.v, dt); } } this.sparks = this.sparks.filter(s => s.life > 0);
    this.cpu.sim += (performance.now() - t0 - this.cpu.sim) * .05; this.cpu.anim += (anim * 64 - this.cpu.anim) * .05;
  }
  buildQuads(right, up, eye) {
    const q = []; const add = (c, kind, r, u, seed, col, a) => q.push({ c, kind, r, u, seed, col, a, d: v3.dist(c, eye) });
    for (const p of this.puffs) { const k = p.age / p.life, s = p.size * (.5 + k * 1.1), ca = Math.cos(p.rot) * s, sa = Math.sin(p.rot) * s; add(p.p, 0, v3.mad(v3.mul(right, ca), up, sa), v3.mad(v3.mul(up, ca), right, -sa), p.seed, [.86, .86, .88], .5 * Math.min(1, k * 8) * (1 - k * k)); }
    this.toys?.panes(add); for (const s of this.sparks) { const k = s.life / s.max; if (s.kind === 'tracer') { const ax = v3.sub(s.b, s.a), mid = v3.lerp(s.a, s.b, .5), side = v3.norm(v3.cross(ax, v3.sub(mid, eye))); add(mid, 1, v3.mul(side, .02), v3.mul(ax, .5), 0, [9, 5, 2.4], k); } else { const v = v3.mul(s.v, .012), side = v3.mul(v3.norm(v3.cross(v, v3.sub(s.p, eye))), .012); add(s.p, 1, side, v, 0, [14, 7, 2.5], k); } }
    if (this.flash > .15 && this.flashPos) add(this.flashPos, 1, v3.mul(right, .16 * this.flash), v3.mul(up, .16 * this.flash), 0, [30, 17, 7], this.flash);
    if (this.W.glass) [[-1.2, 7.4, [.9, .1, .06]], [0, 6.2, [.95, .95, .95]], [1.2, 5, [.08, .25, .75]]].forEach(([x, z, c]) => add([x, 1.5, z], 2, [1.1, 0, 0], [0, 1.4, 0], 0, c, .45));
    return q;
  }
  staticBVH() { if (this._sb) return this._sb; const s = new TriSoup(60000); for (let i = 0; i < this.dynStart; i++) { const it = this.items[i]; if (it.group !== 'decal' && it.on) s.addMesh(it.lods[it.lods.length - 1], it.model, it.mat, it.tint); } return this._sb = buildBVH(s); }
  dynamicBVH(nodeBase, triBase) {
    const t0 = performance.now(), s = this._ds ||= new TriSoup(14000); s.n = 0; const near = this.bots.slice(0, Math.min(12, this.W.bots)).map(b => b.it); const me = this.me.on || !this.hideMe; if (me) { near.push(this.me); for (const g of this.gun3) s.addMesh(g.lods[0], g.model, g.mat, g.tint); }
    s.addMesh(this.door.lods[0], this.door.model, this.door.mat, this.door.tint); for (const it of near) s.addMesh(it.lods[2], it.model, it.mat, it.tint, { data: this.bones, base: it.bone }); this.toys?.soup(s); const b = buildBVH(s, nodeBase, triBase, 4); this.cpu.bvh += (performance.now() - t0 - this.cpu.bvh) * .1; return b;
  }
}
