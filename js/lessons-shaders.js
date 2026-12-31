// Part 6: shaders from zero. Hands first, then code with a picture beside every line, then small jobs of your own. Nothing from the other parts is needed.
import { LESSONS, PARTS, R, T, P } from './lessons.js';
const PART = PARTS.push('Shaders from zero') - 1, X = (k, label, a, b, s, u, fmt) => ({ ...R('X.' + k, label, a, b, s, u), fmt }), won = (a, set) => Object.keys(a.ui.store.get('gr.sh', {})).filter(k => k.startsWith(set + '/')).length;
const L = (id, title, o) => LESSONS.push({ id, part: PART, title, base: {}, shaders: true, ...o }), lab = (name, widget, o = {}) => ({ name, widget, bench: 'sketch', ...o }), code = (name, text, sk, o = {}) => lab(name, 'sketch', { text, sk, desk: true, ...o }), pair = { off: {}, desk: true, buttons: ['Target', 'Yours'], sides: ['the target', 'yours'] }, jobs = (set, text) => lab('Your turn', 'jobs', { text, sk: { jobs: set }, ...pair });
const TURNTEXT = 'The left side is the target, the right side is yours. Change the code until both are the same.';
L('sh-pixel', 'You are one pixel', {
  problem: 'A shader has never seen a picture. It only ever sees one pixel.',
  idea: 'You write one rule. The graphics card hands it to every pixel at once: two million little workers who cannot talk to each other. All that each of them knows is its own address. The picture is what you get when everybody follows the rule. So the question is never "how do I draw a circle?" It is "if I were this pixel, how would I know my colour?"',
  predict: { q: 'Every pixel gets exactly the same program. How can they end up with different colours?', a: ['The card gives each of them its own colour', 'Each one is told where it is, and the rule uses that', 'They look at what their neighbours did'], ok: 1, why: 'The address is the only thing that differs. Everything you will ever see in a shader grows out of it.' },
  labs: [
    lab('Be the pixel', 'bepixel', { text: 'Sixteen across, nine up. One of them is you. You get the rule and your address, nothing else.' }),
    lab('Which rule was it?', 'whichrule', { text: 'Now the other way round: here is the picture, find the rule.' }),
    code('The rule as code', 'This is a whole shader. Beside each line you see what that line works out, for all pixels at once. Move over the big picture and watch the numbers.', { code: 'first', tries: [
      { do: 'Point at the small picture beside `vec2 uv`. It shows large.', see: 'Red grows to the right, green grows upward. This is the address of every pixel, painted as a colour. Everything starts from this line.', when: c => c.looked(/vec2 uv/) },
      { do: 'Take out the line `vec2 uv` with the blue dot in front of it.', see: 'Without an address, everybody believes they are in the bottom left corner. So everybody has the same colour. The address is the only thing that makes pixels different.', when: c => c.off(/vec2 uv/) },
      { do: 'Put it back. In the line `float shade`, change `uv.x` to `uv.y`.', see: 'Across became up. .x is the first of the two numbers, .y is the second.', when: c => /shade = uv\.y/.test(c.code) },
      { do: 'In the line `vec3 col`, replace one of the three `shade` with `1.`', see: 'Three numbers: red, green, blue. One of them is now full everywhere, so the picture has a tint.', when: c => /vec3\([^)]*\b1\./.test(c.code) && /shade/.test(c.code.split('vec3 col')[1] || '') },
      { do: 'Make `shade` bigger than 1 on purpose: write `uv.x * 3.`', see: 'White starts after a third of the way. The screen cannot show more than 1, but the number goes on. In the small picture, gold means "above 1".', when: c => /uv\.[xy]\s*\*\s*[2-9]/.test(c.code) }] }),
    jobs('pixel', TURNTEXT + ' Only one or two lines ever need to change.')],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'pixel') >= 3, hint: 'Pick a pixel in the target, read its address, and ask what it should answer. The hints go from a nudge to the full line.' } });
L('sh-curves', 'A curve is a picture', {
  problem: 'Every edge, glow, stripe and fade on Shadertoy is one curve that somebody bent.',
  idea: 'Take a number that grows from left to right. Send it through a curve, and use what comes out as brightness. Where the curve is high the picture is bright, where it is low it is dark, and where it jumps there is an edge. There are only about six curves that everybody uses. Once your hands know them, you can read half of any shader.',
  predict: { q: 'A curve is flat at 0, then climbs gently to 1, then stays flat. What does the picture look like?', a: ['A thin bright line', 'Black, a soft change, then white', 'Stripes'], ok: 1, why: 'Flat means nothing changes. The climb is where black turns into white, and the steeper it is, the harder the edge.' },
  labs: [
    lab('Bend it', 'bender', { text: 'The curve below is the picture above. Draw into it.', x: { mode: 'across' }, controls: [P('X.mode', 'Use it', { across: 'From left to right', round: 'From the middle outward', around: 'Around the middle', hill: 'As a landscape' })] }),
    lab('Draw the picture', 'curvematch', { text: 'Which curve makes this strip?', x: { mode: 'across' } }),
    code('The six that everybody uses', 'Six curves, all fed with the same number. Switch on "Curve" at the top of the code, then point at a line to see its shape over the picture.', { code: 'curves', tries: [
      { do: 'Press `Curve`, then point at the lines one after another.', see: 'The curve is what the line works out, from the left edge to the right edge at the height of the cross. The small picture beside the line is the same curve, seen as brightness.', when: c => c.S.graph && c.looked(/hard|many|wave|fold/) },
      { do: 'In the line `float v = soft`, put `many` in place of `soft`.', see: 'fract climbs to 1, drops back to 0 and climbs again. One ramp became five. This is how things get repeated.', when: c => /v = many/.test(c.code) },
      { do: 'Drag the first number in `smoothstep(.3, .7, x)` until it is close to the second. Use `soft` for `v` again to see it large.', see: 'The closer the two edges, the harder the change. Everybody uses this to make clean edges.', when: c => { const m = /smoothstep\((-?[\d.]+), (-?[\d.]+), x\)/.exec(c.code); return m && Math.abs(m[1] - m[2]) < .12 && Math.abs(m[1] - m[2]) > 0; } },
      { do: 'Now drag it past the second number, so that they are swapped.', see: 'White turned into black. Swapped edges make it fall instead of climb. You will see that all the time, for example to fill the inside of a shape.', when: c => { const m = /smoothstep\((-?[\d.]+), (-?[\d.]+), x\)/.exec(c.code); return m && +m[1] > +m[2]; } },
      { do: 'Combine two: `float v = many * fall;`', see: 'Multiplying is like putting one see-through picture on top of the other. Dark in either of them is dark in the result.', when: c => /v = \w+ \* \w+/.test(c.code) }], words: ['step', 'smoothstep', 'fract', 'sin', 'abs', 'exp', 'pow', 'clamp'] }),
    jobs('curves', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'curves') >= 3, hint: 'Say what the curve has to do: jump, climb, start again, fold or wave. Each of those is one word.' } });
L('sh-shapes', 'Shapes from distance', {
  problem: 'There is no command for a circle. There is only "how far am I from the edge?"',
  idea: 'Let every pixel measure how far it is from the edge of a shape: above 0 outside, below 0 inside, and exactly 0 on the edge. That one number is worth more than the shape itself. Cut it at 0 and you have the shape. Cut it further out and the shape is fatter. Take the smaller of two and you have both shapes. Divide by it and it glows.',
  predict: { q: 'You have the distance to a disc. You take away .1 from it, everywhere. What happens to the disc?', a: ['It moves', 'It grows by .1 on every side', 'It gets darker'], ok: 1, why: 'Everyone who was .1 away now believes they are on the edge. So the edge has moved out to them.' },
  labs: [
    lab('Everyone measures', 'measurer', { text: 'The ring around your pointer just touches the nearest edge. That is the number this pixel knows. Drag the disc, then add a second shape.', x: { view: 'rings', cut: 0, soft: 0, two: false, op: 'min' }, controls: [P('X.view', 'Show', { rings: 'Rings of equal distance', far: 'The distance as brightness', shape: 'The finished shape' }), X('cut', 'Where to cut', -.18, .3, .005), X('soft', 'Softness of the edge', 0, .2, .005), T('X.two', 'A second shape'), P('X.op', 'Put them together', { min: 'Nearest one', max: 'Only the overlap', cut: 'Cut the box out', melt: 'Melt' })] }),
    code('A disc in code', 'Go down the small pictures: first the distance, then the edge, then the colour.', { code: 'disc', tries: [
      { do: 'Point at the small picture beside `d -= .3` and move over the big one.', see: 'Red is below 0: inside. Black to white is above 0: outside. The edge of the disc is where red meets black.', when: c => c.looked(/d -= /) },
      { do: 'Drag the `.3` in that line.', see: 'The radius. You are only deciding at which distance the edge should be.', when: c => { const n = c.num(/d -= (\.?[\d.]+)/); return n && Math.abs(n - .3) > .04; } },
      { do: 'Take out the line `d -= .3`.', see: 'Without it, the only pixel at distance 0 is the one in the middle. A disc with no size.', when: c => c.off(/d -= /) },
      { do: 'Put it back. Change `length(p)` to `length(p * vec2(1., 2.))`.', see: 'A disc is only round because across and up count the same. Now up counts double, so the edge is reached sooner.', when: c => /length\(p\s*\*\s*vec2/.test(c.code) },
      { do: 'Add a line under `d -= .3`: write `d = abs(d) - .03;`', see: 'A ring. abs folds the inside onto the outside, so now you are asking "how far from the line?" instead of "how far from the disc?"', when: c => /d = abs\(d\) - /.test(c.code) }] }),
    code('Join, cut, melt', 'Two distances go into one line, and one comes out. That line decides what they are to each other.', { code: 'combine', tries: [
      { do: 'Change `min(ball, block)` to `max(ball, block)`.', see: 'Only the part that is inside both of them survives.', when: c => /max\(ball, block\)/.test(c.code) },
      { do: 'Now put a minus in front of one: `max(ball, -block)`.', see: 'A minus swaps inside and outside. So this keeps what is in the ball and not in the block. That is a cut.', when: c => /max\((-ball, block|ball, -block)\)/.test(c.code) },
      { do: 'Use the function above: `melt(ball, block, .2)`, and drag the last number.', see: 'Where both are about equally near, it gives in a little, and the shapes reach for each other. The number says from how far away.', when: c => /melt\(ball, block, /.test(c.code) },
      { do: 'Take out the line with the rings.', see: 'The rings were only there for you. Many people leave such a line in while they build, and take it out at the end.', when: c => c.off(/col \+= \.08/) }] }),
    jobs('shapes', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'shapes') >= 3, hint: 'Two words do nearly everything here: abs makes an outline, max with a minus makes a cut.' } });
L('sh-space', 'Bend the paper, not the shape', {
  problem: 'You never move the shape. You lie to the pixels about where they are.',
  idea: 'The shape stays where it is, on a sheet of paper. Before a pixel looks at the paper, you change its address. Add something, and everybody looks further right. Start the address again every few steps, and everybody looks at the same small square: a thousand copies, and only one was drawn. It feels backwards at first, because the picture always goes the other way.',
  predict: { q: 'You multiply every address by 2 before drawing. What happens to the shape?', a: ['It gets twice as big', 'It gets half as big', 'It is drawn twice'], ok: 1, why: 'The pixel at the edge of the screen now looks twice as far out. So more paper fits on the screen, and everything on it looks smaller.' },
  labs: [
    lab('Where does it look?', 'bends', { text: 'The rocket on the left never changes. The gold grid shows where the pixels on the right are looking.' }),
    code('Folding in code', 'One arrow is drawn, once. Everything else happens in the first four lines.', { code: 'space', tries: [
      { do: 'Take out the line with `fract`.', see: 'One big arrow, off in a corner. There was never more than one.', when: c => c.off(/p = fract/) },
      { do: 'Put it back and take out `p = turn` instead.', see: 'You turned the paper before cutting it into tiles, so the whole wallpaper was tilted. Without the turn, the tiles are straight.', when: c => c.off(/p = turn/) },
      { do: 'Put it back. Now move the `p = turn` line below the `fract` line (cut it and paste it).', see: 'Now each tile turns inside itself, and the rows are straight. The order of two lines decides who gets turned: the wallpaper or the arrow.', when: c => c.code.indexOf('p = fract') >= 0 && c.code.indexOf('p = turn') > c.code.indexOf('p = fract') },
      { do: 'Leave it down there. Let every tile turn by its own amount: change the number in `turn(p, .4)` to `tile.x`.', see: '`tile` is a whole number that everybody in the same tile agrees on. That is how copies become individuals.', when: c => /turn\(p, [^)]*tile/.test(c.code) },
      { do: 'Add `+ iTime` to it.', see: 'A wall of clock hands. Still one arrow.', when: c => /turn\(p, [^)]*iTime/.test(c.code) }] }),
    jobs('space', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'space') >= 3, hint: 'The line that is missing always comes before the shape is measured.' } });
L('sh-colour', 'Colour is mixing', {
  problem: 'Good-looking shaders rarely pick colours. They mix two, or let three waves do it.',
  idea: 'A colour is three numbers, so you can calculate with it. A mask is a number from 0 to 1 that says "how much of the new one here?" Mix with a mask, and you have painted a layer. Do that from far to near and you have a landscape. And if you want a whole palette, give red, green and blue one wave each and start them at different moments.',
  predict: { q: 'You paint a sun and then a hill. The sun should set behind the hill. What decides that?', a: ['The colour of the hill', 'The order of the two lines', 'The size of the sun'], ok: 1, why: 'Every mix covers what is there already. Whoever comes last is in front.' },
  labs: [
    lab('Paint in layers', 'layerlist', { text: 'Four layers, one after the other. Below the picture you see each of them alone. The checked part is see-through.', x: { how: 'mix' }, controls: [P('X.how', 'Lay them', { mix: 'Like paint: cover', add: 'Like light: add' })] }),
    lab('Three waves', 'wavepal', { text: 'Every point on the strip gets its red, green and blue from three waves. Drag them.', x: { fr: 1, fg: 1, fb: 1, on: 'rings' }, controls: [P('X.on', 'Paint it on', { rings: 'Rings', bands: 'Bands', plasma: 'Plasma' }), X('fr', 'Speed of the red wave', .5, 3, .5), X('fg', 'Speed of the green wave', .5, 3, .5), X('fb', 'Speed of the blue wave', .5, 3, .5)] }),
    code('Layers in code', 'Each layer is two lines: a mask, and a mix.', { code: 'layers', tries: [
      { do: 'Point at the small pictures of `sun` and `hill`, then at the `mix` line below each.', see: 'The mask is only black and white: where. The mix line puts the colour in: what.', when: c => c.looked(/float sun/) && c.looked(/float hill/) },
      { do: 'Take out the `mix` line of the hill.', see: 'The mask is still being worked out, but nobody uses it. The sun is whole again, because nothing covers it.', when: c => c.off(/col = mix\(col, vec3\(\.12/) },
      { do: 'Put it back. In the sun line, drag `.12` down to about `.05`.', see: 'Two edges far apart make a soft change. The sun has become a glow.', when: c => { const m = /smoothstep\((\.?[\d.]+), (\.?[\d.]+), length/.exec(c.code); return m && m[1] - m[2] > .04; } },
      { do: 'Replace the sun’s `mix` with `col += vec3(1., .92, .7) * sun;`', see: 'Adding is light: whatever is behind shines through and gets brighter. Mixing is paint: it covers.', when: c => /col \+= vec3\([^)]*\) \* sun/.test(c.code) }] }),
    code('A palette in one line', 'Three starting moments, and the rest is a wave.', { code: 'palette', tries: [
      { do: 'Press `Curve` and point at the line `vec3 col`.', see: 'Three waves, one per colour. Where they are far apart the picture is colourful. Where they meet it is grey.', when: c => c.S.graph && c.looked(/vec3 col/) },
      { do: 'Drag the three numbers in `start` until two of them are the same.', see: 'Two colours now always move together, so only two kinds of colour are left. Calm palettes are made like this.', when: c => { const m = /start = vec3\((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/.exec(c.code); return m && (Math.abs(m[1] - m[2]) < .03 || Math.abs(m[2] - m[3]) < .03 || Math.abs(m[1] - m[3]) < .03); } },
      { do: 'Change `length(p) * 2.` to `atan(p.y, p.x)`.', see: 'The palette goes around now. It does not care what you feed it: distance, direction, noise or time.', when: c => /v = atan/.test(c.code) }] }),
    jobs('colour', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'colour') >= 3, hint: 'mix(what is there, what is new, where).' } });
L('sh-motion', 'Time is just another number', {
  problem: 'Nothing in a shader moves. Sixty times a second, everything is drawn again with a slightly bigger number.',
  idea: 'Every pixel is told the time, and it is the same for all of them. Put that number anywhere, and that thing changes. Raw time only grows, so it is bent first, with the same few curves as before: fract starts it again, a wave lets it sway, a fold makes it bounce. The mouse is no different: two more numbers that everybody gets.',
  predict: { q: 'You write "ball position = time". What do you see?', a: ['The ball glides across and is gone forever', 'It moves back and forth', 'It stays in the middle'], ok: 0, why: 'Time only ever grows. To see the ball again you have to bend time into something that comes back.' },
  labs: [
    lab('Bend time', 'moves', { text: 'One ball, one number from 0 to 1. Drag in the lower half to move through time by hand.' }),
    code('Time in code', 'The slider above the code is time. Drag it. The numbers beside the lines follow.', { code: 'time', tries: [
      { do: 'Drag the time slider back and forth.', see: 'The shader does not remember anything. Give it a time, and it draws that moment. That is why you can go backwards.', when: () => document.querySelector('#desk .time input') === document.activeElement },
      { do: 'Take out the line `float t = iTime`.', see: 'Time stands still at 0. This one line drives everything.', when: c => c.off(/float t = /) },
      { do: 'Put it back and change it to `iTime * .3`.', see: 'Slow motion, everywhere at once. Good shaders have one line like this, so you can set the pace in one place.', when: c => /t = iTime \* \.[1-6]/.test(c.code) },
      { do: 'Take `abs` away from the ball: write `.3 * cos(t * 2.)`.', see: 'The bounce was a wave with its lower half folded up. Without the fold, the ball sinks through the floor.', when: c => /\.3 \* cos\(t/.test(c.code) },
      { do: 'Let the size breathe: change `- .08` to `- .08 - .03 * sin(t * 5.)`.', see: 'Any number can move. A middle, plus a small wave.', when: c => /- \.08 [-+] \.\d+ \* sin/.test(c.code) }] }),
    code('Follow the hand', 'Press and drag in the picture. The word iMouse holds where you did it.', { code: 'mouse', tries: [
      { do: 'Drag across the picture.', see: 'Each dot measures how far it is from your hand and decides its own size. Nobody moves the dots.', when: c => (c.S.used || 0) > 0 },
      { do: 'Point at the small picture beside `float lamp`, then drag again.', see: 'One soft hill of light that follows you. Everything after it just uses that number.', when: c => c.looked(/float lamp/) },
      { do: 'Drag the first `.03` in the `lamp` line up to about `.2`.', see: 'A stronger lamp reaches further. Its middle goes above 1, but the dots cannot grow out of their tiles.', when: c => c.num(/lamp = ([\d.]+)/) > .1 },
      { do: 'Turn it around: write `float dotSize = .45 - .4 * lamp;`', see: 'The dots shrink away from you now. Same measurement, opposite answer.', when: c => /dotSize = \.\d+ - /.test(c.code) }] }),
    jobs('motion', TURNTEXT + ' Drag the time slider to compare other moments.')],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'motion') >= 3, hint: 'Middle, plus size, times a wave of time.' } });
L('sh-noise', 'Clouds from dice', {
  problem: 'A shader has no random numbers. So people roll dice that always land the same way.',
  idea: 'Real chance would flicker, because every picture is drawn from nothing. What you want is a number that looks random but is always the same for the same place. Roll once per tile, slide gently from corner to corner, then add the same again at half the size and half the strength. That is a cloud. It is also fire, marble, mountains and dirt, depending on what you do with it next.',
  predict: { q: 'You add the same soft pattern again, half the size and half as strong, five times. What does it look like?', a: ['Grey mush', 'A cloud, with small detail on big shapes', 'Stripes'], ok: 1, why: 'Clouds, coasts and mountains have big shapes with smaller shapes on them, and smaller ones on those. Halving again and again copies exactly that.' },
  labs: [
    lab('Build a cloud', 'dicesteps', { text: 'Then turn things off again and see which part did what.', x: { size: 5, many: 5, gain: .5, gentle: true, push: 2, drift: .2, tiles: true, sky: false }, controls: [X('size', 'Tiles from bottom to top', 2, 14, .5), X('many', 'How many layers', 1, 8, 1), X('gain', 'Strength of each finer layer', .2, .9, .02), T('X.gentle', 'Gentle slide in every layer'), X('push', 'How far it bends itself', 0, 5, .1), X('drift', 'Wind', 0, 1.5, .05), T('X.tiles', 'Show the tiles'), T('X.sky', 'Paint it as a sky')] }),
    code('The recipe in code', 'Three small functions, each built on the one above.', { code: 'noise', words: ['fract', 'floor', 'mix'], tries: [
      { do: 'Compare the small pictures of `rough`, `soft` and `full`.', see: 'Dice, sliding dice, and five layers of sliding dice.', when: c => c.looked(/float rough/) && c.looked(/float soft/) && c.looked(/float full/) },
      { do: 'Write `float v = soft`, then take out the line `f = f * f * (3. - 2. * f)`.', see: 'Now it slides in straight lines, and you can see the edges of the tiles. This one line hides them.', when: c => /v = soft/.test(c.code) && c.off(/f = f \* f/) },
      { do: 'Put it back, and use `full` again. In `cloud`, drag `strength *= .5` up to about `.8`.', see: 'The fine layers are nearly as loud as the big ones. Rough, like sand or television snow.', when: c => c.num(/strength \*= ([\d.]+)/) > .7 },
      { do: 'Change `i < 5` to `i < 1`, then drag it up one by one.', see: 'You are watching detail arrive. After about six, the new layers are smaller than a pixel, and only cost time.', when: c => /i < 1\b/.test(c.code) },
      { do: 'Let it bend itself: write `float full = cloud(q + 2. * cloud(q));`', see: 'Smoke. A cloud that was pushed around by a cloud. This is one of the best-loved tricks there is.', when: c => /cloud\(q \+ .*cloud\(/.test(c.code) }] }),
    code('Four faces of one cloud', 'The noise is the same in all four. Only what happens afterwards is different.', { pick: { Sky: 'sky', Fire: 'fire', Marble: 'marble', 'A map': 'map' }, tries: [
      { do: 'In "Sky", drag the first number of `smoothstep(.45, .75, v)`.', see: 'From a clear day to overcast. You only move the height at which a cloud begins.', when: c => { const n = c.num(/cover = smoothstep\(([\d.]+)/); return n && Math.abs(n - .45) > .06; } },
      { do: 'In "Fire", take out the line that starts with `float heat`.', see: 'The cloud was always there. This line makes it colder the higher it gets, and that is what turns it into a flame.', when: c => c.off(/float heat/) },
      { do: 'In "Marble", change `v * 12.` to `v * 0.`', see: 'Straight stripes. The noise was never the marble, it only pushed the stripes around.', when: c => /v \* 0\.?\)/.test(c.code) },
      { do: 'In "A map", drag the `12.` in the line `float line`.', see: 'How many height lines the map has. fract again: the same trick that made stripes and tiles.', when: c => { const n = c.num(/fract\(v \* ([\d.]+)\)/); return n && Math.abs(n - 12) > 2; } }] }),
    jobs('noise', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'noise') >= 3, hint: 'floor picks the tile. dice, smoothDice and cloud are ready for you above mainImage.' } });
L('sh-depth', 'From a disc to a world', {
  problem: 'The screen is flat, and your eye wants to be fooled. It takes one number to fool it.',
  idea: 'A disc becomes a ball as soon as every pixel asks two more questions: "how far does the ball bulge toward me here?" and "so which way does it face?" The second answer meets the light, and there is your shading. For whole worlds, each pixel sends out a feeler: ask how far the nearest thing is, go exactly that far, ask again. When the answer is almost nothing, you have touched something.',
  predict: { q: 'A feeler asks "how far is the nearest thing?" and the answer is 3. How far may it safely jump?', a: ['Exactly 3', 'As far as it likes', 'A tiny bit, to be careful'], ok: 0, why: 'Nothing at all is closer than 3, in any direction. So 3 is safe, and more is not. Big jumps in empty space, tiny ones near a surface.' },
  labs: [
    lab('Blow it up', 'ballsteps', { text: 'Move over the ball in every step. From step four, drag the light.', x: { sun: 1, polish: 40, shine: .8 }, controls: [X('sun', 'Strength of the light', 0, 2, .05), X('polish', 'How polished', 2, 300, 2), X('shine', 'Strength of the shine', 0, 2, .05)] }),
    code('The ball in code', 'The same five steps, one line each.', { code: 'ball', tries: [
      { do: 'Go down the small pictures from `flat1` to `ball`.', see: 'Distance, bulge, direction, light, shine. Every line uses the one before it.', when: c => ['flat1 =', 'float z', 'vec3 facing', 'float light'].filter(k => c.looked(new RegExp(k))).length >= 3 },
      { do: 'Take out the line `float z`.', see: 'It does not bulge any more, so every pixel faces sideways, away from the middle. A cone with a sharp tip, or a hole. Your eye cannot decide.', when: c => c.off(/float z/) },
      { do: 'Put it back. Drag the first `.6` in `sun` until it is negative.', see: 'The light walks to the other side. You never touched the ball.', when: c => /sun = normalize\(vec3\(-/.test(c.code) },
      { do: 'Make the sun walk by itself: write `sin(iTime)` as the first number in `sun`.', see: 'This is a day on a planet, in one word.', when: c => /sun = normalize\(vec3\([^,]*iTime/.test(c.code) },
      { do: 'Roughen it: under `facing`, add `facing = normalize(facing + .2 * sin(facing * 40.));`', see: 'The ball is still perfectly smooth. Only the direction it says it faces was changed. Games fake nearly all small bumps like this.', when: c => /facing = normalize\(facing \+/.test(c.code) }] }),
    code('Feel your way into a world', 'This is how most 3D pictures on Shadertoy work. The function called world answers one question: how far is the nearest thing from here?', { code: 'march', tries: [
      { do: 'Drag `i < 90` down to about 8, then slowly up again.', see: 'With few steps the feelers do not arrive, and the far world is missing. Those that skim past the ball need the most.', when: c => c.num(/i < (\d+)/) <= 15 },
      { do: 'Point at the small picture beside `far += safe`.', see: 'How far each pixel had to go. White is far away. This is a depth picture, and it came for free.', when: c => c.looked(/far \+= safe/) },
      { do: 'Take out the last `col = mix(...)` line.', see: 'The far floor turns into noise and the horizon is hard. The fog is there to hide exactly that.', when: c => c.off(/col = mix\(col, vec3\(\.55/) },
      { do: 'In `world`, change `min(floor1, ball)` to `max(floor1, -ball)` and look at the floor.', see: 'The ball now cuts a bowl out of the floor whenever it dips low enough. The same cut as in "Shapes from distance", in 3D.', when: c => /max\(floor1, -ball\)/.test(c.code) },
      { do: 'Put `min` back. Add `q.xz = mod(q.xz + 1.5, 3.) - 1.5;` as the first line of `world`.', see: 'An endless hall of balls, and the picture is hardly slower. You folded space, so there is still only one.', when: c => /q\.xz = mod/.test(c.code) }] }),
    jobs('depth', TURNTEXT)],
  challenge: { text: 'Finish three of the four jobs in "Your turn".', test: a => won(a, 'depth') >= 3, hint: 'The first two need dot and pow. The last two only change the function called world.' } });
L('sh-memory', 'Shaders that remember', {
  problem: 'Every picture starts from nothing. Unless you hand it the one before.',
  idea: 'Draw into a second picture that nobody sees, and let the next round read it. Now a pixel can ask "what was I a moment ago?" and "what were my neighbours?" That is enough for paint, trails, ripples, spreading fire, and patterns that look alive. On Shadertoy this second picture is called Buffer A. Here it is called Memory.',
  predict: { q: 'Every pixel keeps 97% of what it was. What happens to a moving dot?', a: ['It leaves a trail that fades', 'It gets slower', 'Nothing, 97% is almost everything'], ok: 0, why: 'After one second, 60 pictures later, only a sixth of it is left. Small losses add up, and that is the fade.' },
  labs: [
    code('Paint that fades', 'The code of "Memory" runs first. Drag in the picture to paint with your hand.', { code: 'trail', tab: 'memory', memory: true, tries: [
      { do: 'Drag in the picture.', see: 'You paint, and it fades. The shader adds a dot and forgets a little, 60 times a second.', when: c => (c.S.used || 0) > 0 },
      { do: 'Take out the line `col *= .97`.', see: 'It never forgets. Everything you ever painted stays.', when: c => c.off(/col \*= /) },
      { do: 'Put it back and drag `.97` to `.8`, and then to `.995`.', see: 'Tiny changes near 1 make a huge difference, because the number is used again in every picture.', when: c => { const n = c.num(/col \*= ([\d.]+)/); return n && (n < .9 || n > .985); } },
      { do: 'Read a little to the side: in the first line, change `ivec2(fragCoord)` to `ivec2(fragCoord) + ivec2(0, 2)`.', see: 'Everybody copies the pixel two above, so the paint runs down. In every picture, a little further.', when: c => /ivec2\(fragCoord\) [+-] ivec2/.test(c.all.memory) }] }),
    code('A grid that lives', 'Every cell counts its eight neighbours. Two or three friends: it lives on. Exactly three: a new one is born. Everything else is what follows from that.', { code: 'life', tab: 'memory', memory: true, tries: [
      { do: 'Paint into it.', see: 'Most of what you paint dies at once, because it is too crowded. At the edges, something always starts.', when: c => (c.S.used || 0) > 0 },
      { do: 'Change `now == 0 && friends == 3` to `friends == 2`.', see: 'One number, and a quiet garden explodes. Rules this small can be a world of their own.', when: c => /now == 0 && friends == 2/.test(c.all.memory) },
      { do: 'Press `Undo`, then `Start again`. Change `iFrame % 6` to `iFrame % 30`.', see: 'Slow enough to check it by hand. Pick a cell, count its friends, say what will happen, and watch.', when: c => { const n = c.num(/iFrame % (\d+)/); return n >= 15; } }] }),
    code('Coral', 'Two substances. One is food, the other eats it, multiplies and dies. Every pixel only looks at its four neighbours. Give it half a minute.', { code: 'crystal', tab: 'memory', memory: true, steps: 8, tries: [
      { do: 'Paint some eaters into the empty part.', see: 'They multiply at the edge, where there is still food, and starve in the middle. So they spread as lines.', when: c => (c.S.used || 0) > 0 },
      { do: 'Drag `feed` to about `.03` and `die` to about `.062`, then press `Start again` and paint a little.', see: 'Spots that split, like cells under a microscope. The same rule, two other numbers.', when: c => { const f = c.num(/feed = ([\d.]+)/), k = c.num(/die = ([\d.]+)/); return Math.abs(f - .03) < .004 && Math.abs(k - .062) < .002; } },
      { do: 'Take out the line that starts with `float meal`.', see: 'Nobody eats, nobody multiplies. It fades away to nothing.', when: c => c.off(/float meal/) }] }),
    jobs('memory', TURNTEXT + ' Both jobs happen in "Memory".')],
  challenge: { text: 'Finish both jobs in "Your turn".', test: a => won(a, 'memory') >= 2, hint: 'In the first one, look at what old is multiplied by. In the second, count how many neighbours are really used.' } });
L('sh-read', 'Reading a stranger’s shader', {
  problem: 'Shadertoy is full of beautiful pictures made of unreadable code. You read them with a screwdriver.',
  idea: 'Nobody reads a dense shader from top to bottom and understands it. People take a line out and look at what is missing. They turn a number and see what grows. They put a value on the screen and look at it. Then they give it a proper name and go on to the next line. You have all of these tools under your fingers here.',
  predict: { q: 'You find a shader with 30 lines and no notes. What is the best first move?', a: ['Read it from the first line', 'Take lines out, one at a time, and look', 'Look for a formula you know'], ok: 1, why: 'Every line that is missing tells you what it was for. Ten minutes of that beats an hour of staring.' },
  labs: [
    lab('What was it for?', 'strangers', { text: 'Four shaders without a single note. Work out what the lines do.', desk: true }),
    lab('Give the names back', 'nameless', { text: 'The picture beside a line tells you more than its name does.', desk: true })],
  challenge: { text: 'Read two of the four shaders completely, and give all six names back.', test: a => won(a, 'read') >= 2 && won(a, 'names') >= 1, hint: 'Take a line out and compare. A line that changes the shape sits early, a line that only changes the colour sits late.' } });
L('sh-ladder', 'Twenty pictures', {
  problem: 'Twenty pictures. The first one needs one line from you, the last one needs all of them.',
  idea: 'Copying a picture is the fastest way to learn, as long as you write it yourself. At first only a line is missing. Then only the steps are given. Then only the measurements. At the end there is a picture and an empty page, and that is what every shader starts with.',
  labs: [lab('The ladder', 'ladder', { text: 'Start anywhere. Move over the picture to read its colours, and switch on the ruler to measure.', ...pair })],
  challenge: { text: 'Finish ten pictures, and at least two of them from number 11 on.', test: a => { const w = a.ui.store.get('gr.sh', {}), late = ['neon-sign', 'beams', 'rain', 'clouds-passing', 'lava', 'a-real-ball', 'eclipse', 'city-at-night', 'sun-over-the-sea', 'a-world-of-your-own'].filter(k => w['ladder/' + k]).length; return won(a, 'ladder') >= 10 && late >= 2; }, hint: 'Build it in layers: first only the shape in white, then the colour, then the movement.' } });
L('sh-guess', 'Which line was it?', {
  problem: 'I change one line and tell you nothing. You only see what became of the picture.',
  idea: 'If you can say which line a fault comes from, you understand the shader. Do not guess right away. Your side is a copy you may break: take out the line you suspect, or turn its numbers, and see if you get the same fault.',
  labs: [lab('Find the line', 'guessline', { text: '', off: {}, desk: true, buttons: ['Changed', 'Yours'], sides: ['after my change', 'yours'] })],
  challenge: { text: 'Find five lines.', test: a => (a.sh9 || 0) >= 5, hint: 'Say what is wrong first: the place, the shape, the colour or the speed. Lines for the place come first, lines for the colour come last.' } });
L('sh-repair', 'Broken shaders', {
  problem: 'Fourteen shaders that somebody nearly got right. Everyone who writes shaders has made all fourteen mistakes.',
  idea: 'Go down the small pictures from the top. As long as they look sensible, the fault is further down. The first one that looks wrong is your line, or the one right above it. If the red bar shows up, the shader does not even start, and the bar names the line.',
  labs: [lab('The workshop', 'repairs', { text: 'On the left is how it should look.', ...pair })],
  challenge: { text: 'Repair eight of them.', test: a => won(a, 'repair') >= 8, hint: 'For the first three, just read the red bar. After that, follow the small pictures from top to bottom.' } });
L('sh-blank', 'A blank page', {
  problem: 'No target, no hints. An empty page and every tool you have.',
  idea: 'Start with p and one shape. When it is there, bend the space in front of it, or feed its distance into a palette, or let one number move. If you do not know what to make, make something ugly and turn its numbers until something surprises you. Most good shaders were an accident that somebody noticed.',
  labs: [lab('Your sketches', 'blankpage', { text: '', desk: true })],
  challenge: { text: 'Write a sketch with at least eight steps that moves, and save it.', test: a => a.shSaved && (a.shBlank || 0) >= 8 && /iTime|iFrame/.test(JSON.stringify(a.ui.widget?.desk?.src || '')), hint: 'Shape, repeat, palette, one wave of time, darker corners: that already is eight.' } });
