# Vertex UI redesign

Written 29 Dec 2026. **Status: UX11 to UX13 done; you liked UX12 and the new mockups (30 Dec). The Theme page, UX8's palette, UX14 and [UX7's shortcuts](#15-ux7-shortcuts-results-and-limits-30-dec-2026) are built; you said they look good. [Any line can still go](#14-ux14-results-and-every-line-that-remains-30-dec-2026). Now: UX15. Two versions of it were too slow; [the replan](#7-ux15-motion-pass) is built, [with its timings](#16-ux15-results-and-limits-30-dec-2026), and waits for you to try it.** Replaces the look
delivered by UX3 and UX5 in [UI and UX Improvement Plan](UI%20and%20UX%20Improvement%20Plan.md). UX7–UX10 there wait for this.

**Vertex should look like the software you pointed at: calm tones instead of lines, edges that dissolve instead of
cutting text, one highlight that always tells the truth.** Nothing you can do today goes away.

**Try it first:** open [the working mockup](assets/redesign/mockup.html) in a browser. Scroll it, drag its scrollbars,
switch and close tabs, ⌘-click files, shut both sidebars. The strip above the window switches screen, night/day and the two choices made.
It is a drawing with synthetic notes, not Vertex.

| Now | Proposed |
| --- | --- |
| [Workspace](assets/redesign/now-workspace.webp) | [Night](assets/redesign/workspace-night.webp) · [Day, two files picked](assets/redesign/workspace-day.webp) · [Both sidebars shut](assets/redesign/closed-night.webp) |
| [Settings](assets/redesign/now-settings.webp) | [Plugins](assets/redesign/settings-night.webp) |
| [Theme](assets/redesign/now-theme.webp) | [Theme](assets/redesign/theme-night.webp) · [Just picked](assets/redesign/theme-picked.webp) · [Editing one](assets/redesign/theme-edit.webp) |
| [Home](assets/redesign/now-home.webp) | [Home](assets/redesign/home-night.webp) |
| Palette: plain list, notes and commands only | [Palette](assets/redesign/palette-night.webp) · [A plugin's widget](assets/redesign/palette-widget.webp) |

## 1. What was found

The references and the border rules were given in December. The last plan called them "inspiration only", so nothing was
held to them. Its checks proved that things worked and hardly looked at them, and mostly on a tidy nine-note sample in day mode.

Measured 29 Dec 2026 on macOS in the real app, night, violet, 11 tabs, 31 notes, with the system set to always show
scroll bars, as on this Mac (`node scripts/ux1/run.mjs --record --look`). Causes were read from the code.

| What you saw | Measured | Cause |
| --- | --- | --- |
| Text cut off above the status bar and under the header | The note has more above and below, and fades at neither end | The redesign put the header and status in their own rows and dropped the gradient that lay over the text |
| Tabs, file tree and Settings cut off | Tabs: both ends. Tree: bottom and right. Settings: both columns, both ends | `useScrollFade` leaves the bottom out unless asked, can't fade sideways, and only a few panels use it. The two Settings fades were deleted |
| Middle scrollbar won't drag | It ignores the pointer (`pointer-events: none`) | Already so before the redesign, and never noticed |
| Files highlights the wrong file | *The night ferry* open: its row has no fill. *Letters home*, clicked earlier, keeps the violet one | The redesign moved the accent from the open file to the last row clicked, which doesn't follow tabs |
| Highlight's outline cut on the right | Seen in the capture | A row is as wide as the longest name, so its right end is out of view |
| Curled lines in Settings | 9 on Plugins, 11 once scrolled | Dividers drawn on rows with rounded corners |
| Other lines in Settings | 4 separators in the list, 1 between the columns | Nuxt UI's default separators and a drawn splitter |
| Thick grey scrollbars | 17 px, both Settings columns | The rule that hides system scrollbars sits in Home's page, so other windows may never load it |

## 2. The rules

These come from your notes, `prism/docs/ctrl-neo-visual-identity.md` and the nine screenshots. Every phase is checked against them.

| Rule | In Vertex | From |
| --- | --- | --- |
| **Tone separates, lines don't** | Sidebars share one tone and the content is another. No line between regions, under headers or around groups | "Like a knife cut"; OpenCode, Obsidian |
| **A line has to earn its place** | Tables, fields, quotes in a note, and anything floating: dialogs, menus, palette. Delete it; if nothing is lost, it was lazy | Identity, section 05 |
| **Edges dissolve** | Whatever continues past an edge fades there, on each side it continues, and only then. Nothing shows at rest | "Without screaming"; ompi, Raycast |
| **One fill, one meaning** | Accent: open now. Grey: selected. Fainter grey: under the pointer. No outlines, except the keyboard focus ring | Obsidian's open file |
| **One scrollbar** | Slim, no track, shown when the pointer is over the area or it is moving. Always draggable | OpenCode |
| **The note is the loudest thing** | Tabs are plain grey words; only the open one has a pill. Tools stay grey until touched | "Must not grab the attention from the middle panel" |
| **Kept as you chose** | B's raised page and soft shadow, one seamless surface with both sidebars shut, top-left buttons outlined only when selected, draggable, with their configurable grid | Your UX1 choice |

Themes keep control of colours, type, corners and spacing. The rules hold in every theme.

## 3. UX11: Repairs

Everything you reported, in today's layout, before any restyling.

- **Fades.** The note, tab strip, tree, side panels, both Settings columns, Home and long names. Opening, closing,
  resizing and filtering update them, not only scrolling.
- **Scrollbars.** One style in every window. The note's scrollbar gets a 12 px target and can be dragged.
- **Files.** The open file always has the accent row, whichever way it was opened: tab, link, palette, back, restart.
  The tree opens its folders and scrolls only if the row is out of view. A plugin tab has no file, so no row is marked. Selecting several
  files stays grey and separate. The fill ends at the visible edge even when long names scroll sideways.
- **Tabs.** The open tab never rests under a fade, including after the window is resized.
- **Curled lines** go, with the separators and splitter line in Settings.

**How.** `useScrollFade` covers both ends by default, so existing panels and plugins get it without a change, and can fade a
row sideways. The note is *not* faded that way: a mask would clip the editor's own popups, so a gradient with a light blur lies over the
text at each end and lets the pointer through. The scrollbar style moves to the shared stylesheet.

## 4. UX12: The workspace

- **Sidebars** stay lighter than the note at night, as today (decision 1). Day stays white on light grey.
- **Tabs** are centred while they fit, then scroll. The close button lies over the fading end of the name, so
  tabs that aren't touched leave no hole. Today that reserved space is why gaps between tabs look uneven.
- **Files.** Names and icons in one quiet size. Extension tags become plain grey text instead of filled boxes; both tag settings stay.
- **Right side.** The view buttons lose their outlines; the selected one gets a grey fill.
- **Word count** is plain text over the fade, without a box or dividers. Always, on hover and hidden still work.
- **Split panes and the bottom panel** are separated by a gap. The line appears only while the pointer is on it or dragging.

States to draw and check: no tabs, one tab, 24 tabs, unsaved, failed save, read-only, sidebar as a labelled list, vertical tab rail,
two editors side by side, a 720 px window.

## 5. UX13: Settings and Theme

- **Shell.** The same two tones as the workspace. The list has small grey group names and space between them. The page is centred and at
  most 720 px wide. Tables and the CSS editor may use the full width.
- **Groups.** The title and its help sit above, and the rows share one softly filled, rounded card. This replaces the
  filled title bar. Between rows: a faint straight line that stops short of the card's edges (decision 2).
- **Controls.** Menus and buttons in rows are filled, not outlined. Text fields keep a visible edge.
- **Plugins.** The checkbox takes the icon's place on hover, on keyboard focus, and in every row once one is ticked.
- **Theme: a remake** (asked for on 29 Dec, after the restyled cards still looked cramped). Three small pictures can't show what a theme
  feels like, a click opened a form without saying where you were, and nothing said how to pick one.
  - **One large preview** at the top: sidebar, tabs and a note with a heading, a link and code, in the theme's own type, tones and layout.
    Under it, themes are plain buttons with their name. Pointing at one shows it in the preview; leaving puts yours back.
  - **A click picks it, everywhere, at once.** A line says so, says which of your changes were kept, and has **Undo**. This replaces the mixing form.
  - **Your changes** (accent, fonts) have a group of their own, stay on top of any theme, and can be reset together. One switch turns
    that off, so a theme arrives exactly as its author made it.
  - **Editing is a page**, reached by the pencil, headed "Theme / Manuscript" with a way back, Cancel and Save. Only its preview changes
    until you save, and saving an official theme makes a copy.
  - Adding (file, repository) sits after the last theme. Snippets, CSS and export stay under Advanced. Contrast checks, package
    trust, workspace overrides, recovery and "Use Stock Appearance" keep their behaviour.

`SettingsSection` and `SettingsRow` change once, so every core and plugin settings page follows. Search, scope, deep links,
resets and the narrow list/page view don't change.

## 6. UX14: Everything else

- **Home:** two tones without the line. Same actions and lists.
- **Panel and view headers** in Chat, Git, Bases, Canvas, Workflows and Image: the line under each is replaced by the fade.
  Git's commit box stays at the bottom with changes fading beneath it.
- **Dialogs and menus** keep their outline and shadow. Lines inside go unless they separate a dangerous action.
- **Cards and callouts:** boxes inside boxes lose the inner outline. Base tables keep their grid.
- **Navigator:** the same rows, scrollbars and fades, in its own repository.
- **Plugin guide:** fades, scrollbars and row states as published behaviour, for authors.

UX7 follows. UX8's palette was brought forward and is built ([section 13](#13-the-palette-results-and-limits-30-dec-2026)). Its behaviour is in the [older plan](UI%20and%20UX%20Improvement%20Plan.md#ux8-the-workspace-palette). Its look and two
additions, from the palettes you showed on 29 Dec (ompi's and Raycast's), are in the mockup:

- **One field, then kinds:** All, Notes, Text, Commands, Settings, Chats, switched with Tab. A menu in the field sets where: this workspace, this note or every
  open workspace (the last one with UX9). Rows show their folder or their keys at the end, and results fade under the bar that says what Enter does.
- **Widgets.** A plugin can answer a query with a small card above the results: a sum, a note's word count, a unit, today's tasks. It says when it
  applies, then draws a plain two-part card or its own component. It runs only with its plugin, is dropped if slow or broken, never
  takes Enter from a result unless picked, and can be turned off. Try "12*(4+3)" and "words in night" in the mockup.
- Commands and shortcuts plugins already register keep working.

**Later, not scheduled: Writer's Tools.** It already is its own core plugin and supplies the word count, but its panel is a stub: "Analyze text" does nothing.
To design as its own plan: what a writer wants to see about a text (repetition, sentence length, dialogue share, pace). Its word count is a good first widget.

## 7. UX15: Motion pass

Replanned, agreed and built 30 Dec 2026. The [first study](assets/ux15/study.html) and both versions built from it are rejected: too slow, too noticeable.

**What you do shows its result at once. Only what you open makes room, in 80 ms, and only what you hold moves with your hand.**

**Your two rules, for Vertex and for every theme:**

1. **Never at a constant speed.** What moves starts fast and slows down. Themes can't choose constant speed any more.
2. **Never longer than 300 ms.** That's the most a theme can ask for; it was 400. Vertex's own stays at 80.

Neither is about a spinner, which says that work goes on, or a tick that just stands there.

### What was found

Timed in the built app on this Mac (60 frames a second), from the click until nothing on screen changes any more. Median of 3 runs.
"Replanned" is the same app with the times below set by hand, so it can be reached.

| Action | Second version, ms | Replanned, ms |
| --- | --- | --- |
| Settings: another page | 360 | 38 |
| Go to a tab, long note | 312 | 85 |
| Close a tab | 187 | 89 |
| Open a file | 170 | 79 |
| Day or night | 167 | 42 |
| Go to a tab | 153 | 87 |
| Reading mode | 136 | 65 |
| Fold a section | 119 | 19 |
| Open Properties | 116 | 102 |
| Unfold a section | 101 | 86 |
| Open a sidebar | 97 | 88 |
| Open a folder | 94 | 78 |
| Close a menu, a dialog, a sidebar or a folder | 85 | 19 |
| Open a dialog | 85 | 33 |
| Open a menu | 72 | 41 |

- **The app is already fast; the motion was the wait.** Without any, most actions are finished in 14 to 52 ms, 1 to 3 frames.
- **Colours were the slowest, and I missed them twice.** Every button, link and row fades its colour for 150 ms: Tailwind's default. My shorter time was set,
  but the editor package brings a second copy of Tailwind that sets 150 ms again after it. So it ignored the theme, and reduced motion too.
- Where one such element lies in another, the fades run one after the other. That is probably why Settings and the long note take 300 ms and more.
- Inside notes, the callout's arrow turns for 300 ms and the editor's small buttons fade for 200 ms. That's written in the editor package, where I hadn't looked.
- I checked the times I had written, not the time you wait. And they started from a studio guideline of 140–240 ms: far too long for something you do all day.

### The test every movement has to pass

From the two guides you sent:

| Principle | What it means here |
| --- | --- |
| Motion must orient, confirm, or show what changed ([Figma](https://help.figma.com/hc/en-us/articles/41237382040983-Motion-design-fundamentals-Why-motion-matters)). It is behaviour, not ornament ([Toptal](https://www.toptal.com/designers/ux/motion-design-principles)) | If you'd understand the result without it, it goes |
| After a click you have to pause and watch; under your hand the answer is immediate (Toptal: real-time or not) | Dragging moves. A click shows its result |
| Working motion is quicker than expressive motion ([Figma](https://help.figma.com/hc/en-us/articles/41238756222615-Motion-design-fundamentals-Timing)) | One time for everything: 80 ms, 5 frames |
| What arrives starts fast and slows down ([Figma](https://help.figma.com/hc/en-us/articles/41238219562007-Motion-design-fundamentals-Easing)) | The sidebar's curve stays: about two thirds of the way after the first frame |

Staggering, overshoot, zoom, parallax and depth are left out: they're for presenting something, not for working in it.
Figma also wants motion to be noticed. You don't, and that wins.

### What moves, and what doesn't

| Surface | What happens |
| --- | --- |
| Opening a sidebar, the bottom panel, a folder, a folded section or Properties | What's beside or below makes room, 80 ms. New things come from somewhere, so you keep your place |
| Closing any of them | At once. There is nothing left to follow |
| Dragging a tab or a panel button | The others part, 80 ms. Dropped, it's simply there |
| Resizing | Follows your hand, as today |
| Tabs: go to, open, close | At once |
| Menus, dialogs, palette, tooltips, tab switcher | At once, both ways |
| Colours: hover, pressed, selected, switches, arrows that turn | At once |
| Reading mode, panel views, Settings pages, theme, day and night | At once |
| Files dropped in a folder | At once. They are selected, which shows where they went |
| Messages in the corner | Come in within 80 ms, leave at once. You didn't cause them, so they may catch your eye |
| Loading | Keeps turning. It is the only thing that says work goes on |
| Saved and copied | A still tick on the thing itself for about a second, no movement |
| The line a search takes you to | Lit for half a second. The one thing meant to be noticed |

Interrupted halfway, closing wins at once. Reduced motion shows every result at once, colours included. Typing never moves anything by itself.

### How

| Part | What is done |
| --- | --- |
| UX15.1 At once | Tailwind's default becomes 0 where no second copy can undo it. Nuxt UI's own 200 ms parts, menus and dialogs too. Everything that made closing, tabs, dropped files and reversing move is deleted |
| UX15.2 Opening and dragging | What remains takes 80 ms from the theme's `enter`. `feedback` and `exit` become 0 in Vertex, Manuscript and Technical. A theme can still set its own, up to 300 ms |
| UX15.3 The editor package | Its arrow and buttons change at once, since 0.5.4. Vertex has [dropped its own copies](Package%20Issues.md) of the styles that moved there |

### Decisions

| ID | Proposed | The other way, and why not |
| --- | --- | --- |
| UX15.D1 | Opening moves for 80 ms | Nothing at all moves on a click, 14–52 ms. The calmest, but text and rows jump when a sidebar or folder opens. One number in the theme, so you can compare both in the app |
| UX15.D2 | Closing is at once | Closing moves as well. Looks more even, but every closing takes 4 times as long for something you're done with |
| UX15.D3 | Manuscript and Technical get the same times | They keep slower or quicker ones as part of their character. Then changing theme brings the slowness back |
| UX15.D4 | I change the editor package, you publish it | Override it from Vertex. Works today, but has to be kept in step with the package's inner parts |

### Checks

- **The wait is timed, not my own numbers.** `--motion` times each action above from click to still. It fails over 120 ms for what opens (80 and two frames; Properties is the closest) and, for the rest, if anything still runs in the next frame.
- **Nothing hides.** On every screen, menu, dialog and Settings page, each element is asked how long it would take to change. Anything that isn't in the table above fails. This would have caught the 150 ms and the callout.
- Whatever still moves must not do so at a constant speed.
- Typing, scrolling and 10,000 rows keep their times.
- **You try it in the app, not in a mockup.** The study looked fine and the app didn't.

What remains without motion, up to about 90 ms when changing tabs, is the note being drawn, not motion.
Making that faster belongs in the [Performance Plan](Performance%20Plan.md).

## 8. Decisions

1 and 2 were chosen by the user in the mockup, 29 Dec. The rest stand as proposed.

| # | Agreed | The other way, and why not |
| --- | --- | --- |
| 1 | At night, sidebars lighter than the note, as today and close to your Obsidian | Darker, as in OpenCode. Proposed, not chosen |
| 2 | A faint straight line between settings rows, as in OpenCode | Nothing. In long lists it is harder to match a switch to its label |
| 3 | Changing tab reveals its file in the tree | Mark it only if already visible. The tree never moves, but in a large vault you often won't see where you are |
| 4 | Tabs centred while they fit, as in the original and the references | Left-aligned, as B has now. Steadier when closing tabs, but pulls the eye to the corner |
| 5 | One 720 px column in Settings | Full width, as now. More fits, but a label and its switch end up far apart |

## 9. Order and checks

UX11 → UX12 → UX13 → UX8 → UX14 → UX7 → UX15 → UX9 → UX10. Each phase ends with captures beside the original (`f40c043`), today's and the mockup, and **isn't done until you have looked at it.**
They are taken in the condition you work in: night, violet, many tabs, a deep tree with long names, system scrollbars always on. Then day.

| Phase | Done when |
| --- | --- |
| UX11 | The measurement above finds no cut edge without a fade, no scrollbar wider than 12 px and no curled line, in the workspace, Home and every Settings page. A physical drag moves the note. The open row matches the tab after a tab change, link, back, close and restart, with 24 tabs and 10,000 notes |
| UX12 | No line between regions with every arrangement in section 4. Typing, sidebar motion and opening 10,000 notes stay within 10% of UX3's figures. Text over both backgrounds has 4.5:1 contrast in the three official themes |
| UX13 | Every settings page, including Navigator's, matches the mockup's parts at 1240, 900 and 600 px. UX5's and UX6's recorded flows still pass |
| UX14 | A list of every remaining line in the app, each with the reason it stays. You strike out any you disagree with |
| UX15 | From click to still takes at most 120 ms for what opens, and nothing else runs after the first frame. Nothing moves at a constant speed. No element on any screen has a time that isn't in section 7's table. Reduced motion shows the same result at once, and typing and scrolling keep their timings. You have tried it in the app |

**Risk:** a fade over the note could slow scrolling, or hide the caret at the edge. Scrolling a long note is timed with and
without it, and the caret must stay clear of both ends while typing and searching. If the blur costs frames, the gradient stays and the blur goes.
**Only you can check:** how it feels, a physical drag, and your own vault.

## 10. UX11 results and limits (29 Dec 2026)

[Night](assets/ux11/night.webp) · [Day](assets/ux11/day.webp) · [Outline open](assets/ux11/night-both.webp) ·
[Open and selected files](assets/ux11/files.webp) · [720 px](assets/ux11/narrow.webp) ·
[Plugins](assets/ux11/settings.webp) · [Theme](assets/ux11/theme.webp). Tabs, tags and cards keep today's shape until UX12 and UX13.

Native macOS app, night, violet, 25 tabs, with 9 and 10,000 notes. Scripted input.

| Reported | Before | Now |
| --- | --- | --- |
| Edges cut without a fade | Note, tabs, tree and both Settings columns | None in the workspace, Home or any of the nine Settings pages |
| Note scrollbar | Ignored the pointer | 12 px target. Dragging it 120 px moved the note 6,922 px |
| Open file's row | Unmarked, while an older one kept the accent | Marked and in view after a link-style open, tree click, tab click, close, and a tab change with the sidebar shut |
| Curled lines in Settings | 9 to 11 on Plugins | None. Straight, faint, inset |
| Scrollbar width | 17 px | 12 px, thumb only under the pointer |

- The fades cost nothing measurable: scrolling a 400-paragraph note took 18 ms per frame at p95 with and without them.
  The first version still showed half a line at each edge, so the gradient became solid for its first pixels.
- With 10,000 notes: reopening 1,146 ms (UX3: 1,122), warm palette 64 / 185 ms (68 / 188), typing p95 18 ms (18).
- The UX2, UX3 and UX5 trials pass again, including restart, recovery, Files and Navigator drags and failed saves. A jump in a long note now
  stops 80 px above the bottom edge instead of 4.
- Found on the way: revealing a file left its outer folder closed if the inner one was open, and an outline tooltip could end up in the
  window's corner once its line was hidden. Both fixed.
- **Not checked:** a physical drag and hover, Windows and Linux, search results in Settings, a chat's messages in a tab. Navigator, Git history and
  Bases still have today's edges, until UX14. With many tabs WebKit logs a harmless layout notice when a sidebar toggles; the previous version does too.

[Smoke case 167](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --look` (add `--large` for 10,000 notes).

## 11. UX12 and UX13: results and limits (29 Dec 2026)

Built together, because your notes after trying UX11 fell in both. Not done until you have looked.

| You reported | Cause | Now |
| --- | --- | --- |
| Empty space right of the tags in Files | UX11's own fault: springing back from the edge widened the rows, and they kept it | The tree can't be widened by its highlight |
| Empty space right of the tabs menu | Room kept to move the window by, at the far end | Gone (30 Dec, after 40 px between the tabs and their menu still looked wrong). The strip above and below the tabs moves the window |
| Chat tabs say Untitled | Names were only read once the Chats view had been open | Read when a chat's tab exists |
| Right view buttons look odd, first one cut | Outlined pills in a masked strip | No outline, grey when selected, whole |
| "Restore previous" too large, padding over the Settings list | A leaked font rule; a strip of its own for the window buttons | Normal size. The scope's label sits beside the window buttons |
| Search scrolls away in long Settings lists | It was the list's first row | Stays at the top in Plugins, Trust, AI providers and models, and in any plugin's `SettingsList` |
| Dragging the note's scrollbar selects text | Pressing it also started a selection | It doesn't |
| Commit and Push touches the edge | The row couldn't wrap and had no end padding | Same margin on both sides, wraps when narrow |
| The bottom panel looks out of place | A tinted strip inside the note's page, cut straight across it | The note's page ends above it with its own rounded corners, and the panel lies on the same tone as the sidebars |
| The path opens the browser's menu | Nothing else was there | The file's or folder's menu. The browser's menu no longer opens anywhere, except in text fields and on selected text |

Added as you asked:

- **Tabs:** right-click for Close, Close Others, Close After, Close All and the file's or chat's own actions. Resting on one shows its folder and first lines.
- **Tooltips** on every icon button, community plugins' included, from the name screen readers already get.
- **Drag a chat's tab to either side** and it shows there, also when that side is shut. A view opened as a tab can go back the same way. Notes can't: panels show views.
- **⌘\\ and ⇧⌘\\** toggle the left and right sidebar; also in View and the palette. ⌘B is bold.
- **Links** is one panel, "Links to this note" and "Links from this note". Your layout and on/off choice carry over.
- **From UX12:** centred tabs with the close button over the name's end, quiet tags, word count without a box, gaps instead of lines between panes and the bottom panel.
- **From UX13:** a centred 768 px column, headings above one soft card, filled menus.

[Chat dragged to the side](assets/ux12/docked.webp) · [Tab preview](assets/ux12/preview.webp) · [Tab menu](assets/ux12/menu.webp) · [Links](assets/ux12/links.webp) ·
[Day](assets/ux12/day.webp) · [720 px, Git](assets/ux12/narrow.webp) · [Plugins, scrolled](assets/ux12/settings.webp)

**Left for later:** the checkbox that takes the plugin icon's place on hover.
**Not checked:** physical drags and hovers, Windows and Linux, a real chat in progress while its tab moves.

[Smoke cases 168–170](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --look`.

## 12. The Theme page: results and limits (30 Dec 2026)

As in the mockup, with your answer: accent and fonts stay on top of any theme you pick.

[Night](assets/ux13/theme-night.webp) · [Pointing at Manuscript](assets/ux13/theme-pointed.webp) · [Just picked, with your accent and font](assets/ux13/theme-picked.webp) ·
[A theme's own page](assets/ux13/theme-edit.webp) · [Your own theme on](assets/ux13/theme-own.webp)

- Pointing at a theme shows it in the preview only. A click puts it on everywhere, says what was kept, and can be undone.
- Your changes hold the accent, fonts, corners, greys, code fonts and where tabs go. Each can go back to the theme's own. Greys do nothing on
  a theme with page colours of its own, so Manuscript always keeps its paper.
- Your own themes can now be changed in place, renamed and deleted. Before, every edit made another copy.
- **Asked for after it was built:** Flexoki and all four Catppuccin flavours. They only bring colours; shape and type stay Vertex's.
  A flavour also switches to its own day or night. [Latte](assets/ux13/latte.webp) · [Frappé](assets/ux13/frappe.webp) ·
  [Macchiato](assets/ux13/macchiato.webp) · [Mocha](assets/ux13/mocha.webp) · Flexoki by [night](assets/ux13/flexoki-night.webp) and [day](assets/ux13/flexoki-day.webp)
- **Also asked for:** a theme for day and another for night, with [a switch under the preview](assets/ux13/theme-apart.webp). Accent, fonts and tabs you chose
  stay on both. Flexoki uses Inter, IBM Plex Sans and IBM Plex Mono, which now come with Vertex, as does IBM Plex Serif.
- Unsaved edits wait on that theme's page. If something else changed the appearance meanwhile, saving says so once, and the second press saves yours.
- **Gone, on purpose:** choosing each part's source and pinning parts (the switch and "Your changes" replace it), the editable sample note
  with Outline, and replaying a theme's motion on its card. Older settings are read as they are: whatever differs from Vertex's defaults counts as yours.
- Checked in the app with scripted input: every step above, a failed write, a change made elsewhere, a workspace of its own, an untrusted one, sharing, installing, updating and
  rolling back a theme, restart, and an edit abandoned by killing the app. **Not checked:** a physical hover, screen readers, Windows and Linux.

[Smoke cases 159–164](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --settings`, `--packages` and `--author`.

## 13. The palette: results and limits (30 Dec 2026)

[Open](assets/ux8/open.webp) · [A search](assets/ux8/query.webp) · [Word count card](assets/ux8/card.webp) · [Actions](assets/ux8/actions.webp) ·
[Inside a note](assets/ux8/inside.webp) · [Day](assets/ux8/day.webp)

- One field finds note names, note text, headings, commands, settings, and chats by title or message. Text finds what isn't saved yet and lands on its line.
- → looks inside a note, Backspace goes back to the same search and row. ⌘K or a right-click has the row's actions.
- Two cards: sums, and Writer's Tools' word count. Each can be turned off from its own menu or in Settings → Command palette. Plugins can add their own.
- A plugin's group or card that throws or is slow is left out. A deleted note or a stopped plugin's row does nothing on Enter.
- "New Markdown File" is now "New Note" in every menu. It shows no keys: ⌘N is "New File…", which saves anywhere.

| 10,000 notes, ms | Before | Now |
| --- | --- | --- |
| Field ready, first opening | not measured | 70 |
| Field ready, later | 64 | 30 |
| First note names | 185 | 44 |

Note text takes about 400 ms there, in a debug build, with the 120 ms pause after typing. In a small vault the very first opening took 68 and 102 ms, against about 45 before.

**Left for later:** every open workspace as a scope (UX9), changing shortcuts (UX7).
**Limits:** a `# comment` inside a code block shows as a heading when searching the workspace. Settings lists a plugin's card only if that plugin
also runs in the Settings window, or once the card is off.
**Not checked:** physical keys, screen readers, reduced motion, locked chats, a card drawn with a Vue component, Windows and Linux.

[Smoke cases 171–173](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --palette`, and `--large` for the timings.

## 14. UX14: results, and every line that remains (30 Dec 2026)

| | Before | Now |
| --- | --- | --- |
| Home | [Before](assets/ux14/home-before.webp) | [Now](assets/ux14/home-after.webp), as in the mockup |
| Chat | [Before](assets/ux14/chat-before.webp): messages ran through the prompt | [Now](assets/ux14/chat-after.webp) · [Day](assets/ux14/chat-day-after.webp) |
| Git | [Before](assets/ux14/git-before.webp) | [Now](assets/ux14/git-after.webp) |
| Bases | [Cards](assets/ux14/base-cards-before.webp) · [Board](assets/ux14/base-board-before.webp) | [Cards](assets/ux14/base-cards-after.webp) · [Board](assets/ux14/base-board-after.webp) · [Table by day](assets/ux14/base-day-after.webp) |
| Workflows | [Before](assets/ux14/workflow-before.webp) | [Now](assets/ux14/workflow-after.webp) |
| LaTeX | [Before](assets/ux14/latex-before.webp) | [Now](assets/ux14/latex-after.webp) |
| A note | [Before](assets/ux14/note-before.webp) | [Now](assets/ux14/note-after.webp) · [A Base in it, by day](assets/ux14/note-day-after.webp) |
| Dialogs and menus | [Before](assets/ux14/dialog-before.webp) | [Now](assets/ux14/dialog-after.webp) · [A menu](assets/ux14/menu-after.webp) |
| Navigator | [Before](assets/ux14/navigator-before.webp) | [Now](assets/ux14/navigator-after.webp) · [In a tab](assets/ux14/navigator-tab-after.webp) |

### Every line that remains

**Strike out any you disagree with.** Anything not listed here has none.

| # | Line | Why it stays |
| --- | --- | --- |
| 1 | The grid of a table: in a note, a chat, a Base | A table is read along its lines. In a Base they now end with the last column |
| 2 | The bar beside a quote | It marks the quote |
| 3 | The outline of a callout and of a code block | Part of the note's own look, which this plan leaves alone. A callout inside a callout lost its own |
| 4 | Canvas cards, groups and arrows; Mermaid and Git's graph | They are the drawing |
| 5 | A dashed box for a remote image not loaded yet | Something you can click is missing there |
| 6 | Around menus, popovers, dialogs, the palette, tooltips, messages and the tab switcher | They float over other things |
| 7 | Around the canvas's and map's buttons, and the two panels over a workflow | The same: they float over a drawing |
| 8 | Between the joined buttons over a workflow and on a map | Each is a button of its own |
| 9 | Text fields, selects, outlined buttons, checkboxes, key caps; the commit message and the chat's prompt | You can see where to type or press |
| 10 | The outline of the selected button, top left | Your choice in UX1 |
| 11 | The separators and splits you place among the view buttons | You put them there |
| 12 | The faint line between rows in a Settings card | Decision 2 of this plan |
| 13 | The dotted guides in Files | They show which folder a file is in. You kept them (30 Dec) |
| 14 | Around a colour swatch and a small theme preview | Without it, a colour like the background can't be seen |
| 15 | The accent outline for keyboard focus, a drop target, the chosen Base cell, and a setting just jumped to | They say where you are, and go away |
| 16 | The line between split panes, and at a sidebar's edge | Only while the pointer is on it or dragging |
| 17 | Now Playing's flat line | Its resting state: the wave goes flat when nothing plays |
| 18 | The outline of an error in a workflow's Inspector, and under a node's name | Drawn by the workflows package, not by Vertex |

### What else changed

- **SF Mono and SF Pro are gone** from the app and its font lists. A Mac still has its own copies, which you can pick by name.
- Notices and labels are plain tinted boxes, without a second outline.
- "Jump to latest" in a chat sits above the prompt instead of on it.
- A long dialog cut its own title. It doesn't any more. The fields in New Note, Rename and the sign-in dialogs line up with the title.
- In dialogs, Cancel beside Delete is quiet. It used to be the brightest button.
- The image viewer said "0 KB" for every image. It no longer claims a size.
- Navigator's open document has the accent row, as in Files, instead of a dot. Selected rows are grey.
- **For plugin authors:** the [UI guide](../packages/vertex-plugin/docs/ui.md#rows-fades-and-scrollbars) has the row colours, `tw:fade-edges` and the scrollbars.

**A choice I made:** in menus there is no line before Delete either. Its colour and the space above it say enough.
**Limits:** where the system's web view is old (before Safari 26, or an old Linux WebKit), the new fades don't show and those areas cut as before.
The older ones (Files, notes, tabs, Settings) fade everywhere.
**Not checked:** a real drag onto a Base's board, a chat while it answers, the map view and Now Playing's controls on screen, Windows and Linux.

[Smoke cases 177–179](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --rest`: it opens every view and dialog by night, five by day, and fails on a cut edge.

## 15. UX7, shortcuts: results and limits (30 Dec 2026)

**Settings → Shortcuts** lists every command, Vertex's and plugins', with its keys. Click them, press new ones.

[The page](assets/ux7/page.webp) · [Keys another command has](assets/ux7/conflict.webp) · [Refused, with the reason](assets/ux7/refused.webp) ·
[A plugin that's off](assets/ux7/kept.webp) · [Keys that never change](assets/ux7/fixed.webp) · [Day](assets/ux7/day.webp)

- **Search** by name, plugin or keys: "cmd shift n" and ⇧⌘N both find New Folder. Filters show what you changed and what has no keys.
- **Taken keys** ask first: "⌘W is Close Tab. Use it here instead?" The other command says who has its keys, and gets them back when they're free.
- **Keys with one meaning** (Copy, Undo, switching tabs) can't be used. Letters alone can't either, since commands work while you type.
- **Keys a place already uses** can be: "In a note, ⌘B is still Bold." They work everywhere else.
- **A plugin that's off or gone** keeps your keys for when it's back. Until then they do nothing.
- **One truth:** the menu bar, the palette, tooltips and right-click menus all show the keys that work, and follow a change at once. A command without keys shows none.
- The palette is now in the View menu, so it stays reachable without keys. **New Note** is in the File menu and can have keys; it has none to begin with.
- Off macOS, Full Screen is F11. It was Ctrl+F, which is Find.
- **For plugin authors:** `accelerator` works for a command outside the menu too, and [`ctx.commands.keys`](../packages/vertex-plugin/docs/context.md#ctxcommandskeys) gives a hint's keys.

Also fixed: a change every window hears of, such as the language, could leave the menu bar with another window's commands, so ⌘W could have closed its tab.

**Limits:** shortcuts are yours, not a workspace's. The page knows a plugin's commands once a workspace has been open with it.
On a keyboard where [, ] or \ aren't keys of their own, such as a German one, choose letters, numbers or F keys instead.
With a dialog open, commands still work behind it, as they always have.
A plugin you turn off runs until you restart Vertex, and so do its keys.
**Not checked:** a real non-US keyboard and input method (only their key codes, in tests), screen readers, Windows and Linux.

[Smoke cases 180–182](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --keys`: it gives the app's own windows real key presses, through the page and the menu.

## 16. UX15: results and limits (30 Dec 2026)

From the click until nothing on screen changes any more, in ms. Median of 3, at 60 frames a second, with scripted clicks.

| Action | Second version | Now | Now, development build |
| --- | --- | --- | --- |
| Go to a tab, long note | 312 | 88 | 119 |
| Go to a tab | 153 | 91 | 120 |
| Close a tab | 187 | 18 | 17 |
| Open a file | 170 | 74 | 92 |
| Day or night | 167 | 50 | 62 |
| Reading mode | 136 | 69 | 70 |
| Open Properties | 116 | 96 | 108 |
| Unfold a section | 101 | 93 | 91 |
| Open a sidebar | 97 | 84 | 83 |
| Open a folder | 94 | 77 | 77 |
| Fold a section | 119 | 16 | 17 |
| Close a sidebar | 85 | 33 | 34 |
| Close a folder | 85 | 13 | 11 |
| Open a dialog | 85 | 33 | 35 |
| Open a menu | 72 | 40 | 45 |
| Settings: another page | 360 | 63 | 62 |

- **Every element was asked** how long it takes to change, on 13 places in a workspace and 13 Settings pages, nearly 10,000 of them. None has a time outside the table in section 7.
- **What was still there**, and is gone: a line counting down along every message, at constant speed; a picture in a chat's reply that sprang open for half a second; and chat gliding down to a new message.
- A folder moves only when you open it yourself. One that a new tab or a drop opens is there at once.
- Closing a sidebar halfway through opening wins at once.
- Typing takes 19 ms a key, with 9 notes and with 10,000, as before. The other tours pass again.
- Fixed on the way: after opening Properties or a folded section, the cursor stayed beside where its line had been.
- **Lost with it:** clicking a picture in a chat's reply no longer enlarges it.

**Limits:** a saved or installed theme with constant speed, or a time over 300 ms, is refused until that value is changed. The workflow editor's list of steps still glides to
the kind you pick; that's in [its own package](Package%20Issues.md). The map keeps its library's own movement when you zoom.
**Not checked:** real clicks and drags, Windows and Linux, and boards, workflows, Bases and maps for times of their own.

[Smoke case 183](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --motion`. Its windows open on your desktop, at normal speed.

## 17. Left out

- **New features.** This changes the look and repairs what broke.
- **A redesign of notes themselves** (headings, properties, callouts). Readability inside the note deserves its own pass.
- **Changing Manuscript and Technical.** They must obey the rules, but keep their character.
- **Decoration.** No patterns, glow or movement that answers nothing. Now Playing's line stays the only signature.
