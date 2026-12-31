# Instructions for agents working on 3D Academy

3D Academy teaches 3D graphics to people who learn by tinkering. Before you change anything a learner can see, read the guide that fits:

- **Designing or changing a lesson, lab, or challenge:** read [docs/LESSONS.md](docs/LESSONS.md) and [docs/PROSE.md](docs/PROSE.md) first.
- **Changing any text on the screen, code comments in the shaders, or the README:** read [docs/PROSE.md](docs/PROSE.md) first.

The short version:

1. **Play first, explain second, math last.** The learner changes something before they read about it.
2. **Add and subtract.** Let the learner take each part away and see what it was for.
3. **Show the machinery.** Show the steps inside, and not only the finished picture.
4. **Start from everyday life.** Use a comparison that works like the real thing. Give the technical name after it.
5. **Write simple sentences.** One idea each. American spelling. No riddles, slogans, fragments, or em dashes.

## Rules for the code

- It is plain JavaScript, WebGPU, and WebGL2. There is no build step, and there are no libraries. Keep it that way.
- The course is made for desktop screens. It has a light and a dark mode, and both must be easy to read.
- Never rename lesson ids or the names of saved settings, even if they use British spelling. Saved progress depends on them.
- `js/engine-src.js` is made from `src/engine.html`. Edit the HTML file, then run `node tools/pack-engine.mjs`.
- [README.md](README.md) says what each file does and which tests to run.
