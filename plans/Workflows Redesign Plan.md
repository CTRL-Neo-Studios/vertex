# UX17: Workflows you can read

Written 1 Jan 2027. **Status: agreed and [built](#7-results-and-limits-1-jan-2027); waits for your eye, and for `@type32/workflows` 0.2.0.** Follows [the redesign](UI%20Redesign%20Plan.md) and its [rules](UI%20Redesign%20Plan.md#2-the-rules), and the
[Node Engine Spec](Node%20Engine%20Spec.md), whose engine and file format stay as they are.

**A workflow opens as a page of plain sentences that you write like a note. The canvas with its wires stays, one click away, and gets quieter.**

**Try it first:** open [the working mockup](assets/workflows/mockup.html) in a browser. Press Preview. Click the "File › name" chip. Press "Add a step",
then type and press Enter. Switch to Canvas. The strip above the window has four workflows, day and night, a small window, and today's editor.
It is a drawing: it knows 14 kinds of step, not all 30, and no real files.

| Today | Proposed |
| --- | --- |
| [Your own workflow](assets/workflows/now.webp) | [The same one](assets/workflows/steps.webp) |
| [In a 900 × 600 window](assets/workflows/now-small.webp) | [The same](assets/workflows/steps-small.webp) |
| [Something is missing](assets/workflows/now-problem.webp) | [The same](assets/workflows/unfinished.webp) |
| Result in a panel at the side | [Result beside each step, changes listed](assets/workflows/preview.webp) |
| [Canvas, with both panels shut](assets/workflows/now-shut.webp) | [Canvas](assets/workflows/canvas.webp) |

## 1. What was found

Measured on 1 Jan 2027 with the package's current sources, Vertex's real steps and the one workflow in your Test workspace (ask for a file, move it to
the trash, say so), fitted to the window.

| Found | Cause |
| --- | --- |
| The two panels cover 62% of the width in a large window and **95% in a 900 × 600 one**, where nothing of the workflow shows | Nodes (288 px) and Inspector (320 px) float over the canvas, both open from the start |
| Between the panels, its text is **2.8 px tall**. With both shut, 9 px | Six boxes in a row are 1,300 px wide before any zoom |
| Saying "The file “Glass beach” is now deleted." takes 2 extra boxes and 4 wires | Text with a value in it has to be joined from parts |
| The list of steps is the loudest thing on screen | 13 bright round icons, and a bright tile on every row |
| A new step is red at once: `E_REQUIRED_INPUT n7.name needs a value` | The engine's own messages, with its codes and internal ids |
| Words like `fs`, `vertex.Folder`, `arg1`, `auto` | The language's internal names, shown as they are |
| The same field twice on one box | Once in the sentence, once as a row for the wire |
| You miss a run's result if the Inspector is shut | It's shown only there |
| Wires can't be made from the keyboard | Read from the code. Nor can a screen reader follow them |
| Vertex repaints the package from outside, by guessing at its class names | It has no setting for the room a header takes, nor for its lines |

**Of 74 steps, only 30 do something. 43 just work out a value** (a name, a sum, a list), and one starts the workflow. Today all 74 are boxes in one list.
In a sentence, those 43 are words.

**Your file already reads as sentences.** A small trial turned real workflow files into steps without changing them. Yours, 6 boxes and 7 wires, came out as:

> On Run · Pick a file · Trash [file] · Show [The file "[Name of [file]]" is now deleted.]

So did the spec's example, which has a loop, and one that asks yes or no. One shape can't: a wire that leaves a branch and joins the path after it.

## 2. What it becomes

- **Steps** is a page in the column and type of a note. Each step is one sentence. What you typed has a field's tone; a value from an earlier step is a chip with its name.
  Pointing at a chip lights the step it comes from.
- **Adding:** "Add a step", or Enter on a step, opens a list you can type in. A step that needs a file takes the nearest one before it by itself.
- **Values:** clicking a chip or a gap lists what earlier steps gave (File, File › name, File › folder), then ways to find or work out one.
  In a text you type, and put values between the words.
- **Inside a loop or a question,** steps are indented, with the dotted guide that Files has.
- **A step's rarer settings** show under it while it's selected.
- **Missing something** isn't an error while you build. Run goes to the first gap and says "Choose a name first." A step moved above what it needs says "File comes later".
- **Run and Preview** sit at the top right, where a note has its tools. The step running now glows. Results show beside each step, and one line below counts the changes, with Show and Undo.
- **Canvas** is the same workflow as cards. One plain card with one sentence, colour only in its icon and in the wires that carry a value.
  No side panels. One bar at the bottom: Add a step, Comment, Tidy up, zoom.

**What can't be shown as steps** opens on the canvas, with one line saying why. Cards not connected to anything are named at the end of the steps, with a link to them.
Comments and group frames show on the canvas only; Steps never removes them.

## 3. The parts

Each can be looked at by itself. UX17.0 comes first because everything rests on it.

**UX17.0, the same file both ways.** Reading a workflow as steps, and every edit a step page can make, as edits to the file that exists today.
In the package (`core`), for any language, not just Vertex's. Opening a file never writes to it, so a trusted workflow stays trusted.

**UX17.1, the Steps page.** Everything in section 2 but running. By keyboard alone too: arrows between steps, ⌥ and arrows to move one, Enter to add, Delete, ⌘Z.
All 43 values can be chosen, also one inside another. Nested deeper than two, a chip shows its short name and opens as a sentence of its own.

**UX17.2, running.** Run, Preview, Stop, results, Undo. Pausing and going step by step move into a menu beside Run. Every problem you can cause gets a sentence,
in English and Chinese, without codes or ids. The prompts that ask you, and the one asking for trust, get the same words.

**UX17.3, the canvas.** Cards, wires, the bar, and Tidy up, which lays the cards out in order. Steps added on the page get a place on the canvas that way.
It looks and zooms as canvas files do.

**UX17.4, the rest.** Variables, your own blocks (each opens as a page of steps), Chinese, the plugin guide for authors who add steps, [smoke cases](../SMOKE.md) 25–36,
and a session with VoiceOver.

## 4. Decisions

The first three need you. "Agreed" takes the left column.

| ID | Proposed | The other way, and what it costs |
| --- | --- | --- |
| UX17.D1 | **Two views of one file:** Steps and Canvas | Only tidy the canvas (UX17.2 and 3). Less work, but text with a value still takes wires, and small windows stay hard. Or only Steps: then some workflows can't be shown at all |
| UX17.D2 | **A workflow opens as Steps**, or as what you last chose | Opens as the canvas. Better if you think in boxes |
| UX17.D3 | **Colour only in icons and wires** | Keep the tinted headers and bright list you chose on 1 Nov, after Scratch. Friendlier to some, but it breaks "the note is the loudest thing" |
| UX17.D4 | No panels. The list of steps opens where you add one; settings are on the step | Keep them, shut at first. Helps those who like to browse or drag in steps |
| UX17.D5 | "Dry run" is called **Preview** | Keep the name. It's the programmers' word |
| UX17.D6 | Sentences are reworded: "Trash {file}" becomes "Move {file} to the trash", "On Run" becomes "When you run it" | Keep them. Nobody has to relearn, but they read as commands, not sentences |
| UX17.D7 | The file format doesn't change | Saving names for values ("call it Draft") would read better, but older versions couldn't open the file |

## 5. Order and checks

UX17.0 → 17.1 → 17.2 → 17.3 → 17.4. Each ends with pictures beside today's, and isn't done until you have looked at it.

| Phase | Done when |
| --- | --- |
| UX17.0 | Your file and every example in the tests read as steps, or say why not. Opening changes no byte. A thousand random edits (add, move, delete, set) leave a file the engine accepts, and undo returns the first |
| UX17.1 | Your workflow, one with a loop and one with a question are built from nothing by keyboard alone, in the app. Each of the 74 steps and values can be added. At 900 × 600 nothing is cut off |
| UX17.2 | Preview touches no file. Run, Stop halfway, Undo and a step that fails each say what happened, in both languages. No code or id is on screen |
| UX17.3 | A change in one view shows in the other. Tidy up never covers a card with another. 200 cards move as smoothly as today |
| UX17.4 | The smoke cases pass. With VoiceOver you can hear, change and run a workflow |

**Risks**
- **Values inside values** are the hard part, and the mockup shows only four kinds. If they read badly in UX17.1, I'll show you before going on.
- **Two views can drift apart.** That's why there is one file and one set of edits, tested at random in UX17.0.
- The package's two panels go away, so it needs a new version from you (0.2.0), and Vertex has to move to it in the same step.

**Only you can check:** whether the sentences sound right, and whether you still miss the panels after a day.

## 6. Left out

- **New steps, and new ways to start** (every morning, when a note changes). Worth a plan of its own; this one only changes how it looks and is used.
- **Writing a workflow with AI.** Easier once it is sentences.
- **Snapping blocks together,** as Scratch does. Steps give the same order without moving pieces.
- **Names for values,** see UX17.D7.

## 7. Results and limits, 1 Jan 2027

All five parts are built. Pictures from the real app, in a scratch workspace:
[Yours, built by keys alone](assets/workflows/built-built.webp) · [Adding a step](assets/workflows/built-add.webp) · [Putting in a value](assets/workflows/built-values.webp) ·
[Picking a file](assets/workflows/built-pick.webp) · [A loop with a question](assets/workflows/built-steps.webp) · [The same at 900 × 600](assets/workflows/built-small.webp) ·
[As a canvas](assets/workflows/built-canvas.webp) · [Preview](assets/workflows/built-preview.webp) · [First run](assets/workflows/built-trust.webp) · [After a run](assets/workflows/built-ran.webp) ·
[Step by step](assets/workflows/built-stepping.webp) · [A step that fails](assets/workflows/built-fault.webp) · [Chinese](assets/workflows/built-chinese.webp) ·
by day, [steps](assets/workflows/built-day.webp) and [canvas](assets/workflows/built-canvas-day.webp).

**Checked in the app** (`UX_LOCAL="../workflows" node scripts/ux1/run.mjs --record --workflows`): your workflow built from nothing by keyboard alone; a loop with a question, both ways,
with nothing cut off at 900 × 600 and not a byte written by looking; Preview leaves every file as it was; a run asks first, makes the same 5 changes, and Undo puts every file back;
a run stopped halfway says "Made 1 change" and undoes it; a step that fails says why on the step and below, in English and Chinese, without codes. Every icon shows.

**Checked in a browser** with Vertex's real steps: 73 of the 74 can be added from Steps or chosen as a value. Moving by the grip and by keys, copying, blocks, variables, values inside values.
A letter typed among 150 steps shows within 50 ms; a card among 200 moves in 20 ms (a development build).

**Different from the plan**
- "One after another" (Sequence) is offered on the canvas only. Steps already come one after another.
- A value inside a value shows its own sentence once. Deeper, and inside a text, it's a chip with its name, and its fields are in its menu.
- On the canvas the cards still have a row per input, for the wire. What's typed is only in the sentence.
- Steps added on the page, or after Tidy up, are laid out each time; their places are stored once you drag one.

**Found on the way, and fixed**
- In every *built* app, icons that Vertex doesn't use itself were missing: most of the workflow steps', and a community plugin's. The loader looked in the wrong folder; development hid it.
- A property of a note couldn't be compared with typed text ("status of Note = done").

**Not done or not checked**
- **VoiceOver.** Steps are a list, each has its sentence as its name, and fields and buttons have names, but nobody has listened to it.
- Workflows by hand on Windows and Linux.
- A property can't be compared as a number ("rating > 3"): it may be text. That was so before, too.
- The Chinese sentences are mine. Someone who reads it daily should.

**You need to** publish `@type32/workflows` 0.2.0, then `bun install` here. Until then Vertex can't open a `.workflow` file, as its viewer uses the new version.
