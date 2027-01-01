// Every switch the renderer understands. "A" and "B" are two copies of this object that differ by one idea.
export const BASE = {
  scale: 1, fov: 75, gunFov: 55, near: .05, far: 300, hideGun: false, upscale: 'linear',
  wire: 'off', cullBack: true, frustum: true, occlusion: false, sort: 'front', prepass: false, depthTest: true, depthFormat: 'depth32float', reversed: true,
  tex: true, filter: 'aniso', mipBias: 0, normalMap: true, normalStrength: 1, shading: 'pbr', ambientOn: 1, diffuseOn: 1, specOn: 1, rough: -1, metal: -1, wet: 0,
  flashlight: false, shadows: true, shadowRes: 2048, cascades: 3, shadowFilter: 'pcf3', shadowBias: .04, normalBias: 1.2, shadowSoft: 1, shadowDist: 55,
  hdr: true, exposure: 1, tonemap: 'filmic', bloom: true, bloomStrength: .06, bloomThreshold: 1,
  instancing: true, lod: true, lodScale: 1, path: 'forward', clustered: true,
  sortAlpha: true, soft: true, halfSmoke: false, additive: false, smokeDepthWrite: false,
  ssao: false, aoRadius: .6, aoSamples: 16, aoStrength: 1.4, aoBlur: true, aoHalf: true, ssr: false, ssrSteps: 32, ssrDist: 25, ssrThick: .4, ssrMiss: false,
  aa: 'none', jitter: true, motion: true, clampHist: true, blend: .1, rtReflect: false, rtShadow: false, rtPrimary: false, rtBounces: 1,
  warp: 'none', warpAmt: 1, pixel: 0, steps: 0, mirrors: 0, outline: 0, tv: 0, thermal: 0, hue: 0, waves: 0,
  gpu: false, gpuFrustum: true, gpuCone: true, gpuHiz: true, texFormat: 'full', texDrop: 0, smallVerts: false, gbuffer: 'normal', hdrFormat: 'rgba16float', hog: 0,
  gi: 'flat', giRays: 1, giHalf: true, giFrom: 0, giTo: 2, giSmooth: true, probeLive: false, through: 1, probe: false, probeBox: true,
  spotShadows: false, lampShadows: false, lampRes: 1024, sunSize: .5, areaShadow: 'none', areaRays: 4, areaSmooth: true,
  fog: 0, fogSteps: 32, fogForward: .5, fogSlice: -1, fogHalf: true, fogNoise: true, autoExposure: false, adaptSpeed: 1.5,
  linear: true, levels: 256, dither: false, ditherLive: false, flipNormal: false, boundsScale: 1, swarm: 'none', swarmN: 20000, swarmBounce: .6, swarmHit: true,
  noDraw: false, noSky: false, skyAt: '', noCamera: false, // only for the engine builder
  yank: [], order: [], camEvery: 1, camFull: false, hooked: true, airSpread: 1.4, airFall: .28, airWisps: 0, airWispSize: 3, airWind: .12, airSun: true, airShadow: true, airSky: true, airLamps: false, airForward: true, airHide: true, airLook: 'off', // free play
  waterBlur: 2, waterClear: true, waterBend: 1, waterShine: true, waterColor: 1, // free play: the steps that turn balls into water
  view: 'final',
};
export const SHADER_VIEWS = { ambient: 1, sunlight: 2, reflection: 3, lamps: 4, cascades: 5, lightcount: 6, mips: 7, uv: 8, normal: 9, albedo: 10, rough: 11, metal: 12, cavity: 13, objects: 14, joints: 15, clusters: 16, indirect: 17, through: 18 };
export const VIEWS = {
  final: 'Finished picture', wire: 'Triangle edges', tris: 'Color per triangle', objects: 'Color per object', uv: 'Texture coordinates', depth: 'Depth buffer', overdraw: 'Overdraw (work per pixel)', normal: 'Normals', albedo: 'Base color', rough: 'Roughness', metal: 'Metalness', mips: 'Mip level',
  ambient: 'Ambient light only', sunlight: 'Sunlight only', reflection: 'Reflections only', lamps: 'Lamps only', cascades: 'Shadow cascades', shadowmap: 'Shadow map', lightcount: 'Lights tested per pixel', bloom: 'Bloom layer', joints: 'Joint weights (by robot)', ao: 'Ambient occlusion', velocity: 'Motion vectors', rtcost: 'Ray cost', clusters: 'Color per cluster', indirect: 'Bounced light only', through: 'Light through materials', lampmap: 'Lamp shadow maps', area: 'Area light shadow', fog: 'Fog light only',
};
