# 3D Academy

Learn how 3D graphics work by playing with them. You walk around in a small game arena. When you wonder how something works, you can take it apart, change it, and see what breaks.

There are 82 lessons. Most of them start with an experiment. The explanation comes after it, with an everyday picture to hold on to. The math comes last, and you can skip it.

If you have never seen a shader, start with Part 6, "Shaders from zero". You do not need the other parts for it. Part 7, "Follow the light", follows one ray from the sun into your head. You can start with it as well.

## Run it

You need Node.js and a browser with WebGPU, such as a recent version of Chrome or Edge.

```bash
npm start
```

Then open http://localhost:8080.

The course is written in plain JavaScript and WebGPU. It has no build step and does not depend on any libraries.

## Guides

- [Lesson design guide](docs/LESSONS.md): how to build a lesson that people can play with
- [Prose guide](docs/PROSE.md): how to write text that is easy to read
- [Instructions for agents](AGENTS.md): what an AI agent should read before it changes the course

## What is in each file

| File | What it holds |
|---|---|
| `js/lessons.js` | The curriculum: text, labs, camera spots, challenges, playground experiments |
| `js/shaders.js` | Every WGSL program, in small modules the in-page editor can change |
| `js/renderer.js` | The frame, pass by pass. Start at `render()` |
| `js/settings.js` | Every switch the renderer understands |
| `js/scene.js`, `js/geometry.js`, `js/bvh.js` | The level, models and robots, and the ray tracing tree |
| `js/app.js` | Input, cameras, pixel gun, overlays, frame loop |
| `js/ui.js`, `js/widgets.js` | Lesson panel, timing panel, instruments |
| `js/hud.js` | The list of keys over the picture (H) and the optional stats (I): FPS, slowest pictures, graph, GPU and CPU time, and more. To add a stat, add one line to `STATS` |
| `js/decor.js` | The decoration: a glowing figure per lesson, the six solids, sparks, the opening. Freezes during play and measurements |
| `js/maker.js` | The block-based visual maker |
| `js/lessons-new.js` | Lessons 9, 12, 19, 25 and the clinic, plus the worked-example and write-it tabs added to every lesson. Lesson numbers in text are written `{id}` |
| `js/bench.js`, `js/benches.js`, `js/fields.js` | The second stage: experiments that replace the arena for one lab (`bench: 'name'`, settings in `x`, the "off" side in `xoff`) |
| `js/swarm.js` | Sparks, smoke and the flock in the arena, moved by compute shaders |
| `js/exercises.js` | Write-it-yourself shaders, judged by the picture they draw |
| `js/predict.js` | Guess the cost, and the calibration chart. Only ratios are stored |
| `js/clinic.js` | Broken-frame clinic: patients, tests, suspects, fixes |
| `js/follow.js` | Worked examples that follow one vertex or pixel |
| `js/atlas.js` | Map of ideas and the glossary, from one list |
| `js/lessons-more.js` | The hands-on lessons: grab the math, engine room, ask it yourself, build an engine, black boxes, recreate a look, your own things |
| `js/taps.js`, `js/machine.js` | The engine room: the frame as a board of parts, and faults on the pipes between them |
| `js/hood.js` | Any pixel, back to the code that made it, with numbers you can drag |
| `js/hands.js`, `js/boxes.js` | Math with handles, and mystery effects to identify |
| `js/questions.js` | Any slider against any measurement, with a sketched guess first |
| `js/builder.js` | An engine from a black screen, one part at a time |
| `js/sabotage.js`, `js/looks.js`, `js/yours.js` | Endless random faults, styles to match, and a photo or model of your own |
| `js/path.js` | The six steps of every lesson (see it, look inside, pull on it, get a feel, formula, write it), the formulas, and what works for this learner |
| `js/charts.js`, `js/labwidgets.js` | Line chart, sweeps, magnifier and the other instruments of the new labs |

A lab is two settings objects, `off` and `on`. To add one, append to a lesson's `labs` and list its `controls`.

The look lives in `css/app.css`: the colors, light and dark, are the variables at the top.

Checks (Node, Playwright and its Chromium): `node test/features.cjs`, `test/lessons.cjs`, `test/stress.cjs break|wild|tools`, `test/play.cjs`, `test/maker.cjs <dir>`, `test/contrast.cjs` (text contrast in light and dark), `test/page.cjs out.png 1440x900 shadows 0 dark` (a screenshot), `test/figures.cjs out.png` (every lesson figure). Animations are off in tests unless `MOTION=1`. The first two accept `part/parts`, a screenshot folder and a comma-separated list. They use a software GPU, so they check correctness, not speed.

Newer checks: `test/new.cjs <dir> <ids>` (labs with a bench), `test/exercises.cjs` (answers pass, mistakes are recognized), `test/clinic.cjs <dir> 0 18` (broken against cured), `test/follow.cjs <dir>` (sums against real pixels), `test/win.cjs <ids>` (every challenge can be won), `test/hud.cjs` (keys and stats).

For the hands-on lessons: `test/machine.cjs`, `test/cogs.cjs`, `test/hood.cjs`, `test/ask.cjs`, `test/formulas.cjs`, `test/boxsheet.cjs`, `test/builder.cjs`, `test/builder2.cjs`, `test/faults.cjs`, `test/workshop.cjs sab|looks|photo|model <prefix>`. Each file starts with how to run it.

### Bigger labs

| File | What it holds |
| --- | --- |
| `js/mini.js`, `js/set.js` | A small renderer for bench scenes: meshes, sun shadows, fog, walking robots, and the film set used by the cheating lessons |
| `js/chipsim.js`, `js/chip.js` | Inside the graphics card: a simulated factory you walk through, its jams, and the same questions asked of the real GPU |
| `js/cheats.js`, `js/faketime.js` | The art of cheating: fakes in the scenery, and fakes in time |
| `js/land.js`, `js/fabric.js`, `js/motion.js`, `js/splats.js` | Landscapes and water, cloth and hair, animation, Gaussian splats |
| `js/history.js` | Invent it yourself: eleven problems with the machine of their year. Costs are rough and rounded on purpose |
| `js/wires.js` | The wiring board: one graph, shown as blocks and as code. `parse` and `toCode` turn one into the other, `shader` makes the WGSL |
| `src/engine.html`, `tools/pack-engine.mjs`, `js/engine-src.js`, `js/takehome.js` | The engine that can be taken home. Edit `src/engine.html`, run the tool, and `engineFile` cuts out the parts that were not fitted |
| `js/detective.js` | Frame detective: a photo with hidden settings (or your own), marks, measurements, theories |
| `js/coach.js` | Next for you: rules that turn answers, predictions and cost guesses into a suggestion with a reason |
| `js/partner.js` | The lab partner. Uses the page's `sample` capability and stays hidden without it |

Checks: `test/chip.cjs`, `test/cheats.cjs`, `test/cheattime.cjs`, `test/newworlds.cjs`, `test/history.cjs`, `test/wires.cjs`, `test/takehome.cjs`, `test/detective.cjs`, `test/partner.cjs`. The first line of each says how to use it.

### Eight big experiments

| File | What it holds |
| --- | --- |
| `js/lessons-big.js` | The eight lessons. This file is loaded last, so it also fills in the lesson numbers |
| `js/room.js`, `js/slowlight.js` | A small room that rays bounce around in, and light slowed down until you can watch it |
| `js/zoom.js` | The fall from space to a pebble: four things that break, and four repairs |
| `js/robot.js` | Teach the robot. Uses the page's `sample` capability. A rule only counts if the robot can quote the learner's own words for it |
| `js/hear.js` | Sound made of dots and pictures made of dots, with the same mistakes and repairs |
| `js/silicon.js` | Design your own graphics card. The model is small and simplified on purpose |
| `js/tinynet.js`, `js/tinyai.js`, `js/tinytrained.js` | A network with about 2,500 numbers that learns to clean grainy pictures, the lab around it, and one that is already trained |
| `js/fakeit.js` | A toy pasted into a photo, with nine clues that have their own switches |
| `js/sticks.js`, `js/grow.js` | A renderer for thousands of simple parts, and worlds that grow from rules |

Checks: `test/robot.cjs` (with a stand-in for Claude), `test/new.cjs <dir> <ids>`, `test/win.cjs <ids>`, `test/exercises.cjs [from] [to]`.

### The light train (Part 7)

Twelve stations between the sun and your brain. Most of them work on one shared picture, a terrace in the evening sun.

| File | What it holds |
| --- | --- |
| `js/lessons-light.js` | The 12 lessons. A lesson with a `stop` gets a place on the line map |
| `js/light/world.js` | The terrace, as light and as a finished picture. It is drawn once and kept until the camera moves |
| `js/light/all.js` | Puts all benches and widgets together, and draws the line map |
| `js/light/sky.js`, `js/light/pond.js`, `js/light/glass.js`, `js/light/milk.js` | Air on several planets, waves and caustics, glass, gems and soap, and things that light gets lost in |
| `js/light/bent.js`, `js/light/doors.js` | Black holes and hot roads, and doors to other places |
| `js/light/lens.js`, `js/light/suitcase.js`, `js/light/screen.js` | A camera, how pictures and films are packed, and the lamps of a screen |
| `js/light/eye.js`, `js/light/twoeyes.js` | Illusions, and one picture for each eye |
| `js/light/ride.js` | The whole train: eleven small programs in a row that can be uncoupled, swapped, and broken |

Checks: `node test/names.mjs`, `test/win.cjs sky,pond,glass`, `test/exercises.cjs [from] [to]`.

### Free play

The whole engine on a workbench. It has its own look and takes over the window. Everything lives in `js/free/`, and the style is in `css/free.css`.

| File | What it holds |
| --- | --- |
| `js/free/desk.js` | The desk: top bar, toy shelf, rack, tabs, undo, saving, and before and now |
| `js/free/passes.js` | One entry for each pass: its switch, its settings, and what to look for when it is pulled out. The rack and "Weigh everything" read this table |
| `js/free/toys.js`, `js/free/body.js` | Toys and tools, and the small physics engine that moves them |
| `js/free/hookbook.js`, `js/free/plug.js`, `js/free/code.js` | Examples for the 13 hooks, the part that plugs code into the running engine, and the Shaders tab. The places where hooks attach are in `HOOKPOINTS` in `js/shaders.js` |
| `js/free/air.js` | The fog pass, stage by stage |
| `js/free/numbers.js` | The timeline, a receipt for every change, and the scale |
| `js/free/extras.js` | Ready-made scenes and dares |
| `js/free/ownpass.js`, `js/free/pad.js` | Passes you write yourself, the order of the frame, and the small code editor they share with the shader gun |
| `js/free/joints.js`, `js/free/one.js` | Ropes, springs, glue, hinges, and motors, and the small panel of the toy you picked |
| `js/free/eyes.js` | Toy cameras and the screens that show their pictures |
| `js/free/shots.js` | The shader gun: eight cartridges, each for single objects |
| `js/free/links.js` | Wires: what can drive, what can be driven, and the cables on the screen |
| `js/free/tape.js` | The last ten seconds, and the race between before and now on the same motion |
| `js/free/sheets.js` | The exploded frame: every pass as a sheet in the arena |
| `js/free/slow.js` | One frame in slow motion. It uses `view.limit`, which may be a fraction, so a step can be half done |
| `js/free/lens.js` | Lenses: the arena drawn once more with other settings, but only inside a ring |
| `js/free/asks.js` | Ask a pixel: every question of one pixel as lines in the arena |
| `js/free/memory.js` | The memory room: everything the card keeps, as towers with the right size |
| `js/free/gremlin.js`, `js/free/tuner.js` | The two games: find the damage, and beat the robot that makes things fast |
| `js/free/soft.js` | Cloth, jelly, and sand. Their meshes are written anew in every frame, into places that `js/scene.js` keeps free in the vertex buffer |
| `js/free/water.js` | Water: the physics of the balls, and the passes that turn them into a surface (`SRC.water` in `js/shaders.js`) |
| `js/free/borrow.js` | An estimate of this frame on another machine, made from two measured speeds and guessed shares |

The last passes run in the order of the setting `order`. An empty list means the usual order, `CHAIN` in `js/renderer.js`.

If you change a shader line that a hook replaces, also change its pattern in `HOOKPOINTS`. Check: `node test/free.cjs toys|passes|hooks|air|numbers|scenes|dares|own|machines|gun|wires|tape|sheets|slow|lens|ask|memory|gremlin|tuner|soft|water|borrow|look`.

### Shaders from zero (Part 6)

GLSL as on Shadertoy, run by one hidden WebGL2 canvas whose picture is copied into the WebGPU bench. Every assignment also stores its value, so one traced program gives the small picture beside every line.

| File | What it holds |
| --- | --- |
| `js/lessons-shaders.js` | The 14 lessons. Lab fields: `sk` (what is drawn), `desk` (show the code), `sides`, `buttons` |
| `js/shader/glsl.js` | Reading GLSL: tokens, tracing, taking lines out, numbers to drag, compiler messages in plain words |
| `js/shader/gl.js` | The WebGL2 engine, sketches with an optional memory, and the comparison of two pictures |
| `js/shader/stage.js`, `js/shader/desk.js` | The bench and the code desk under the picture |
| `js/shader/toys.js` | The labs without code: be the pixel, bend the paper, layers, clouds, the ball |
| `js/shader/labs.js` | The panels on the right |
| `js/shader/sketches.js`, `js/shader/gallery.js`, `js/shader/words.js` | The shaders, small jobs, the ladder of twenty, repairs, strangers, and the word list |

Checks: `node test/glsl.mjs`, `test/shaders.cjs <dir> [ids] [dark]`, `test/shadertries.cjs tries|jobs k/n`, `test/shaderplay.cjs 1-5 [dir]` (plays and wins every challenge with real clicks).
