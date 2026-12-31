// The small GLSL reader, checked without a graphics card. usage: node test/glsl.mjs
import * as G from '../js/shader/glsl.js';
let bad = 0; const eq = (n, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { bad++; console.log('FAIL', n, '\n  got ', JSON.stringify(a), '\n  want', JSON.stringify(b)); } };
const src = `float box(vec2 p, vec2 b) {
  vec2 q = abs(p) - b;
  return length(max(q, 0.)) + min(max(q.x, q.y), 0.);
}
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 p = (fragCoord - .5 * iResolution.xy) / iResolution.y;
  float d = box(p, vec2(.3, .2)), e = 1.;
  p.x *= 2.;
  if (d < 0.) e = .5; else e = .2;
  for (float i = 0.; i < 3.; i++) { d += .01 * i; }
  fragColor = vec4(vec3(d), 1);
}`;
const t = G.trace(src); eq('lines kept', t.code.split('\n').length, src.split('\n').length); eq('what each line works out', Object.entries(t.lines).map(([k, v]) => [k, v.name, v.type].join()), ['1,q,vec2', '2,answer,float', '5,p,vec2', '6,e,float', '7,p,vec2', '8,e,float', '9,d,float', '10,fragColor,vec4']);
if (process.argv[2]) console.log(t.code);
eq('switch', ['  d = 1.;', 'return d;', 'for (int i = 0; i < 3; i++) {', '}', '  if (a) b = c;', 'float f(vec2 p) {', '', '// hi', '  foo(p);'].map(G.canSwitch), [true, false, false, false, true, false, false, false, true]);
eq('off', G.live('  //off float d = length(p, 1.), e = 2.;\n  //off p *= 2.;'), 'float d = 0., e = 0.;\n'); eq('flip twice', G.flip(G.flip('  a = 1.;')), '  a = 1.;'); eq('clean', G.clean('a = 1.;\n  //off p *= 2.;\n  //off vec2 q = p;'), 'a = 1.;\n  vec2 q = vec2(0);');
eq('numbers', G.numbersIn('vec2 p = -.5 * uv2 - 3. + max(-2, 1e3); // 9').map(n => n.text), ['-.5', '3.', '-2']); eq('write', [G.show(.456, '.5'), G.show(2, '1.'), G.show(-.3, '.25'), G.show(3.6, '2'), G.show(1.2, '1.25')], ['0.5', '2.', '-0.3', '4', '1.2']);
eq('rename', G.rename('float a = a1 + a; // a', 'a', 'dist'), 'float dist = a1 + dist; // a');
const P = (l, s) => G.plain(l, s)[0]; eq('semicolon', [P("ERROR: 0:2: 'float' : syntax error", 'float a = 1.\nfloat b = 2.;').line, P("ERROR: 0:2: 'float' : syntax error", 'float a = 1.\nfloat b = 2.;').fix], [0, 'float a = 1.;']); eq('int', P("ERROR: 0:1: '*' : wrong operand types - no operation '*' exists that takes a left-hand operand of type 'const int' and a right operand of type 'highp float' (or there is no acceptable conversion)", 'float a = 2 * b;').fix, 'float a = 2. * b;'); eq('typo', P("ERROR: 0:1: 'lenght' : undeclared identifier", 'float a = lenght(b);').fix, 'float a = length(b);');
eq('endless', [G.endless('a;\nfor(;;) {}'), G.endless('for (int i = 0; i < 3; i++) {}'), G.endless('// while(true)\nx;')], [1, -1, -1]);
console.log(bad ? bad + ' wrong' : 'all right');
