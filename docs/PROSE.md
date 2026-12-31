# Prose guide

This guide covers every word a learner can see: lessons, labs, buttons, hints, quiz answers, error messages, the glossary, code comments in the shaders, and the README.

Graphics is hard enough. The sentences should never be the hard part.

**The test:** read the text out loud once, at normal speed, to someone who has never opened a graphics program. If you have to stop, go back, or explain a sentence, rewrite it.

## 1. Start with something from everyday life

Begin with a thing the reader has seen, held, or done. Then connect it to the machine. Give the technical name last.

1. **The picture.** "Imagine a wall of sticky notes, one for each pixel."
2. **How it works, in that picture.** "Each note holds the distance to the nearest thing drawn there so far."
3. **The name.** "This wall of notes is called the depth buffer."

Rules for a good comparison:

- **It must work like the real thing.** The parts of the comparison should match the parts of the machine, and they should break in the same way. A comparison that only sounds nice is decoration, so cut it.
- **Use one comparison for each idea.** Do not switch from kitchens to rivers halfway through.
- **Use objects and actions.** Dishes, foil, sticky notes, and tape measures work well. "Harmony", "a dance", and "a symphony" do not.
- **Say where it stops working** if a learner could be misled by it.

### Comparisons the course already uses

Use these again when the same idea comes back. Do not invent a second one for the same thing.

| Idea | Picture |
|---|---|
| CPU, GPU, draw call | A waiter, a kitchen, and one order |
| Triangles | A paper model made of flat pieces |
| Camera | A camera bolted to the floor, while the crew moves the film set |
| Depth buffer | A wall of sticky notes, each with a distance on it |
| Diffuse light | A sheet of paper that you tilt under a lamp |
| Roughness | Foil that is smooth or crumpled |
| Shadow map | A picture taken from the position of the sun |
| Bottleneck | One person washes the dishes and another dries them |
| Inside the graphics card | A car factory where one team can hold up the others |
| Memory bandwidth | A narrow road between a warehouse and a factory |
| A shader | People in a stadium who each hold up one colored card |
| Distance to a shape | Walking near a lake in fog, with a phone that says how far away the shore is |
| Ray marching | A dark room, and a friend who calls out the distance to the nearest thing |
| Light that bounces | A stone that falls into a pond, and a ring that comes back from the edge |
| Detail at any distance | A map that you unfold step by step |
| Too few samples | Wagon wheels in old movies that seem to turn backward |
| Balance on a chip | A small restaurant with stoves, a pantry, and one door for deliveries |
| Training a network | A child who learns to finish a jigsaw puzzle with missing pieces |
| Pasting into a photo | A sticker on a photo of a table |
| Rules that repeat | Folding a sheet of paper again and again |
| Why the sky is blue | Ping-pong balls and bowling balls that roll through a field of bottles |
| Waves on water | A net of rubber bands |
| Light that bends in glass | A shopping cart that rolls from the sidewalk onto grass at an angle |
| Light inside milk or skin | Crossing a crowded room with your eyes closed |
| Gravity and light | A thrown ball, thrown faster and faster |
| Doors to other places | A picture frame with live video from another room |
| A pinhole camera | Many drinking straws that point through one small hole |
| Packed pictures and films | A suitcase that is too small |
| A screen | A mosaic |
| What the brain does with a shadow | A kitchen scale that subtracts the bowl |
| Seeing with two eyes | A finger in front of your nose |
| A chain of passes | A train whose cars you can take out or swap |

## 2. Write simple sentences

- **Put one idea in each sentence.** Aim for about 10 words. Stop and split at 20.
- **Say who does what.** "The GPU checks the note" is better than "the note is checked".
- **Use the normal word order.** Do not turn a sentence around for effect.
- **Do not make the reader guess what "it", "this", or "they" means.** If there are two possible answers, repeat the noun.
- **Use the short, common word.** Write "use", "show", "faster", and "about".
- **Use the same word for the same thing every time.** A pixel is always a pixel. Changing words for variety makes people think you mean something new.
- **Explain a term the first time it appears,** in the same sentence or the next one.
- **Talk to the reader as "you".** Tell them what to do, where to look, and what it means.

## 3. Things to avoid

These habits make text sound clever and hard to read. AI-written text is full of them.

| Avoid | Example | Write this |
|---|---|---|
| Riddles and paradoxes | "The fastest pixel is the one you never draw." | "The GPU saves time when it can skip a hidden pixel." |
| "Not X, but Y" | "It's not a picture. It's a promise." | Say what it is. |
| Sentence fragments for drama | "One texture. Sixteen reads. No blur." | "The GPU reads the texture sixteen times, so the floor stays sharp." |
| Em dashes and stacked colons | "Light — all of it — bounces." | Use a period and start a new sentence. |
| Slogans at the end of a paragraph | "That is the whole game." | Stop when the explanation is done. |
| Lists of three for rhythm | "Fast, elegant, and powerful." | Keep only the words that carry information. |
| Hype | "magic", "elegant", "powerful", "seamless" | Say what it does. |
| Filler | "simply", "just", "of course", "it's worth noting" | Delete it. |
| Compressed notes | "mix(what is there, what is new, where)." | "mix needs three things. What is there now, what is new, and where the new color goes." |
| Praise that tells the reader nothing | "Great job, you nailed it!" | "It runs. The disc now has a soft edge." |

Never tell the reader that something is "easy" or "obvious". If they are stuck, those words hurt.

## 4. Spelling and punctuation

- Use American spelling: color, gray, center, meter, neighbor, math, recognize, toward.
- Use the comma before "and" in a list: "light, shadow, and fog".
- Write numbers the way people say them. Add a size that people know: "4 mm apart", "about two million pixels".
- Put names of buttons and labs in double quotes, exactly as they appear on the screen.

**Some names in the code keep British spelling.** Examples are the lesson ids `colour` and `sh-colour`, and the setting `grey`. Saved progress and links depend on them, so do not rename them. Never run a spelling replacement over code. It has already broken an HTML attribute once: `aria-labelledby` is spelled with two l's.

## 5. How long texts should be

These are the sizes in the course today, counted in words.

| Text | Field | Usual | Most |
|---|---|---|---|
| Opening line | `problem` | 18 | 25 |
| Main explanation | `idea` | 95, in two paragraphs | 120 |
| Lab text | `labs[].text` | 27 | 60 |
| Why the answer is right | `predict.why` | 28 | 50 |
| Challenge hint | `challenge.hint` | 20 | 35 |

In `idea`, the first paragraph is the everyday picture. The second one connects it to the machine and gives the name. Separate them with `\n`.

## 6. What each kind of text must do

**Opening line.** Point at something odd that the learner can see on the screen. "Walk down the checkered runway. The tiles in the distance crawl and sparkle."

**Lab text.** Say what to do, where to look, and what it means. "Walk while you compare. The left side sparkles. The right side stays calm, but the floor in the distance is blurry."

**Buttons and labels.** Use plain names that say what will happen. "Swap sooner" is better than "LOD bias".

**Wrong answers.** Say what the learner's version does, then give one step to try. Never only say that it is wrong.

**Hints.** Say where to look or what to try. Only the last hint may give the answer away.

**Errors.** Say what happened in plain words, then what to do about it.

**Code comments.** Say what the line does to the picture. "Squash the distance, so the edge gets sharp."

## 7. Before and after

**Depth buffer, before**

> Next to the picture, the GPU keeps a depth buffer: for each pixel, how far away the nearest thing is so far. A new pixel is thrown away if something nearer is already there. Work spent on a pixel that gets covered later is called overdraw, and it is wasted.

It is correct. But the name comes first, the reader has nothing to picture, and every sentence is packed.

**After**

> Imagine a wall of sticky notes, one for each pixel. Each note holds one number: the distance to the nearest thing drawn there so far. When a new triangle wants to color a pixel, the GPU checks the note first. If the new triangle is closer, it gets the pixel and its distance goes on the note. If it is farther away, it is thrown out.
>
> This wall of notes is called the depth buffer. It always gives the right picture. But sometimes the GPU paints a robot and then paints a wall over it. The work on the robot was wasted. That waste is called overdraw.

It is longer, and it is faster to read.

**A hint, before**

> Say what the curve has to do: jump, climb, start again, fold or wave. Each of those is one word.

**After**

> First say what the curve has to do. Does it jump, climb, start again, fold, or wave? There is one word in the code for each of those.

## 8. Check before you finish

- [ ] The explanation starts with something from everyday life.
- [ ] The comparison works like the real thing.
- [ ] Every technical name comes after the thing it names.
- [ ] Every sentence has one idea, and says who does what.
- [ ] There are no riddles, slogans, fragments, or em dashes.
- [ ] The names in quotes match the screen exactly.
- [ ] You read it out loud once without stopping.
