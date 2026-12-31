# Lesson design guide

This guide is about how to build a lesson. For the words themselves, read [PROSE.md](PROSE.md).

## Who this is for

The learner is a tinkerer. They want to know what happens behind the machinery. They learn by touching things, taking them apart, and seeing what changes. They do not enjoy long equations.

So the course works like a workbench. The learner opens the machine, pulls out a part, and sees what stops working. That is how they find out what the part was for.

**In one line: let them play with it first, explain it second, and write the math last.**

## The order of a lesson

| Step | What the learner does | Where it lives |
|---|---|---|
| 1. See it | Notices something odd on the screen | `problem`, first lab |
| 2. Look inside | Opens the machine and watches the parts work | A lab with a view, a stepper, or "follow one pixel" |
| 3. Pull on it | Adds, removes, and overdoes things | Controls, "Break it", "Ask your own question" |
| 4. Get a feel | Guesses what will happen, then finds out | `predict`, the cost guess, `challenge` |
| 5. Formula | Sees the idea they already know, written down | `FORMAL` in `js/path.js` |
| 6. Write it | Writes the missing line of code | `EXERCISES` in `js/exercises.js` |

Every lesson page has the same order. The lab comes before the explanation, on purpose. Do not explain the trick in the opening line.

## Rules for designing a lab

### 1. The first minute is hands-on

The learner should be able to change something before reading more than two sentences. If a lab needs a page of text first, the lab is not finished.

### 2. Add and subtract

This is the main way to teach here. For every part of the system, ask: **what does the picture look like without it?**

- Give each effect an off switch, and show both versions side by side.
- Let the learner build the picture one part at a time.
- Let them take out one line of code, or one piece of a formula, and see what goes wrong.
- Let them turn a slider much too far. Extreme values show what a setting really does.

Taking a part away must change something the learner can see or measure. If nothing changes, choose a better scene.

### 3. Show the machinery

Do not only show the result. Show the steps in between: the shadow map, the depth values, the number of times each pixel was painted, the picture that each line of code makes.

- Prefer real data from the running program. Use a drawing only when the real thing cannot be shown.
- Slow things down. Let the learner step through one triangle, one pixel, or one draw call.
- If you simulate something, say so on the screen.

### 4. Let them guess first

Ask for a guess before showing the answer. A wrong guess is useful, because it makes the learner curious. Explain why the right answer is right, and why the wrong one was tempting. Never punish a wrong guess.

### 5. Show the price

Nothing is free on a graphics card. Show how long the effect takes and what it costs in memory. Let the learner find the point where it looks good enough and is still cheap.

### 6. Break it on purpose

Show how the effect fails, and make the failure easy to recognize. Shimmering, light leaks, and ghost trails are fingerprints. A learner who has caused a bug will know it when they see it in a real game.

### 7. End with something to win

A challenge needs a goal, not a recipe. The program must be able to check it. There should be more than one way to reach it when that is possible.

### 8. Leave the door open

Every experiment needs a way back: "Put it back", undo, or reset. People only try wild things when nothing can be ruined.

## Comparisons are part of the design

Choose the everyday picture **before** you build the lab. A good one tells you what to build. If the depth buffer is a wall of sticky notes, the lab should let the learner read the notes.

The comparison, the lab, and the formula should all describe the same thing. Use the same names in each. The list of comparisons in use is in [PROSE.md](PROSE.md).

## Math comes last

Do not hide the math, and do not be afraid of it. It comes at the end, as a short way to write down something the learner has already seen.

- Never open a lesson with a formula. Never make one necessary to finish a lab.
- Before showing a formula, make sure that the learner has moved every part of it by hand.
- Name the pieces in words first: `brightness = color × how much it faces the light`.
- Let the learner click each piece to see what it does and what happens without it.
- Prefer a picture, a graph that moves, or a handle to drag. Use symbols when they are the shortest way to say it.
- Use real numbers from the scene. "3 m away, so 1/9 of the light" says more than "inverse square falloff".
- Skip proofs. If the learner wants to know why, give them another experiment.

In code, the same rule applies. Show what a line does to the picture. Then show the line.

## A worked example: designing a fog lesson

1. **Odd thing on the screen.** Far robots look exactly as sharp as near ones, so the arena feels like a small toy.
2. **Everyday picture.** You look through one sheet of tracing paper, then two, then ten. Every sheet hides a little more of what is behind it.
3. **First touch.** One slider adds sheets. The far robots fade first.
4. **Look inside.** Click a pixel and step through the sheets between your eye and the robot. See how much light is left after each one.
5. **Subtract.** Remove the light that the fog itself scatters. Now the fog only makes things darker, like smoke in a cave. This shows that fog does two jobs.
6. **Guess.** "You double the distance. Does twice as much light disappear?"
7. **Break it.** Use only four sheets, and the fog turns into visible slices.
8. **Price.** More sheets look smoother and take longer. Find the smallest number that still looks good.
9. **Challenge.** Hide the far wall, keep the near robot clear, and stay within the time limit.
10. **Formula.** `light left = (what one sheet lets through) ^ (number of sheets)`. The learner has already seen every part of it.
11. **Write it.** Fill in the one line that mixes the fog color with the scene.

## Signs that a lab needs more work

- The learner only watches, or only clicks "Next".
- The learner can finish it without looking at the picture.
- A slider changes nothing that you can see.
- The text explains what is about to happen, so there is nothing left to discover.
- The formula appears before the experiment.
- The comparison is never mentioned again after the first paragraph.
- It has more than about six controls. Split it into two labs.

## How to add a lesson

A lesson is one object. The best examples to copy are `depth` in `js/lessons.js`, and `sh-shapes` in `js/lessons-shaders.js` for a shader lesson.

| Field | What it holds |
|---|---|
| `id`, `part`, `title` | The id is saved with the learner's progress. Never change it later. |
| `problem` | The opening line |
| `idea` | The explanation, two paragraphs separated by `\n` |
| `predict` | `q` the question, `a` the answers, `ok` the right one (counting from 0), `why` the reason |
| `labs` | Each has a `name`, a `text`, the settings `off` and `on`, and `controls`. An optional `widget` adds a tool to the panel. |
| `breakIt` | A `text`, and a `patch` with the settings that cause the failure |
| `challenge` | A `text`, a `test` function that decides when it is won, and a `hint` |
| `shader` | The shader to open in the editor, and one thing to try in it |

A lesson also has parts in other files:

- `js/path.js`: its formula in `FORMAL`, with what each piece means and what happens without it
- `js/exercises.js`: its missing line of code
- `js/atlas.js`: its ideas on the map, and its words in the glossary
- `js/predict.js`: the explanation behind each cost guess
- `js/decor.js`: its figure in `FIGURES`
- `test/win.cjs`: how its challenge is won

`js/predict.js` finds a lab by its name, written as `lesson id/lab name`. If you rename a lab, change it there too. Search for the old name in `js` and `test`.

To mention another lesson, write its id in curly brackets, such as `{crowds}`. The course turns it into "lesson" and the number it has at that moment. This works in `problem`, in `idea`, and in the `text` of a lab.

## Checks to run

Replace `depth` with the id of your lesson, and `out` with a folder for pictures.

```bash
node test/names.mjs
```

```bash
node test/lessons.cjs 1/1 out depth
```

```bash
node test/win.cjs depth 1500 900
```

```bash
node test/prose.cjs out depth
```

Then look at the pictures yourself, in light and dark mode. Play the lesson from the start as if you knew nothing.

## Before you finish

- [ ] The learner can change something within the first minute.
- [ ] Every part can be taken away, and the difference is easy to see.
- [ ] The learner can look at the steps inside, and not only at the result.
- [ ] There is a guess before the answer.
- [ ] The cost is shown.
- [ ] The failure is shown, and it can be undone.
- [ ] One everyday comparison runs through the whole lesson.
- [ ] The math comes last, and the lesson works without it.
- [ ] The words follow [PROSE.md](PROSE.md).
