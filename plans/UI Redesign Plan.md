# Vertex UI redesign

Written 29 Dec 2026. **Status: UX11 to UX13 done; you liked UX12 and the new mockups (30 Dec). The Theme page, UX8's palette, UX14 and [UX7's shortcuts](#15-ux7-shortcuts-results-and-limits-30-dec-2026) are built; you said they look good. [Any line can still go](#14-ux14-results-and-every-line-that-remains-30-dec-2026). UX15 took most motion away instead of making it quick, so it's withdrawn. [UX16, motion](#7-ux16-motion), is [built](#ux161-to-ux166-everything-else-31-dec-2026). [UX9, the palette over other apps](#18-ux9-the-palette-over-other-apps-results-and-limits-31-dec-2026), and [UX10, running without a window](#19-ux10-running-without-a-window-results-and-limits-1-jan-2027), are built and wait for your eye. [What's left](#21-one-row-on-windows-and-linux-and-three-whole-computers-1-jan-2027) needs your hands or another computer.** Replaces the look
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

## 7. UX16: Motion

Written 30 Dec 2026. Status: agreed and [built](#17-ux160-results-30-dec-2026); [what stays without motion](#ux161-to-ux166-everything-else-31-dec-2026). Replaces UX15, whose rule "at once, unless it opens" was wrong.

**Whatever you do in Vertex moves: quickly, smoothly, both ways. Nothing just appears, disappears or jumps.**

### What was found

| You saw | Cause |
| --- | --- |
| Nuxt UI's own animations are gone | My doing. One block in `main.css` sets `animation: none` on every menu, dialog, popover and tooltip, and stops every closing animation. Another line takes the time of switches, arrows, tabs and hover colours to 0. Both apply to plugins too |
| Closing, tab switching and views just toggle | Also mine: closing takes 0 ms. Switching a tab or a view swaps one for the other, and never had motion |
| It looks like 30 frames a second | Three causes. Your screen draws 120 a second, but WebKit keeps pages near 60 (its setting `PreferPageRenderingUpdatesNear60FPS`, on by default). Sidebars and the bottom panel change their width or height, so the page is laid out again for every frame. And 80 ms is only 5 frames at 60 |
| Scrolling from the table of contents jumps | It was never animated |
| I kept missing things | My test failed only on what moved too long. It couldn't see what doesn't move at all |

Low Power Mode is off and Reduce Motion isn't set on this Mac, so neither is the cause. Measuring found [two more causes](#17-ux160-results-30-dec-2026).

### The rules

1. **Everything you cause moves.** An exception needs a reason in the list below.
2. **Both ways.** What opens with motion closes with it. Pressed again halfway, it turns around from where it is.
3. **Never at constant speed, never over 300 ms.** Yours, unchanged.
4. **Smooth.** Only position, size by scaling, and opacity change while something moves. Nothing is laid out for each frame.
5. **Reduce Motion is ignored,** everywhere, Nuxt UI's parts and the Now Playing line included. A theme can still set every time to 0.
6. **It never makes you wait.** Clicks and keys work while something moves, and typing moves nothing.

| Kind | In, ms | Out, ms |
| --- | --- | --- |
| Colours: hover, pressed, selected | 120 | 120 |
| Menus, tooltips, popovers (Nuxt UI's own) | 100 | 100 |
| Dialogs, switches, arrows, accordions, messages (Nuxt UI's own) | 200 | 200 |
| Sides, sections, folders, views, tabs, rows | 220 | 180 |
| Scrolling to a place | up to 300 | |

### Everything that gets motion

**★ is what you pointed out.** The rest I found by going through the list of all components and what shows or hides in them. I haven't opened every one, so UX16.1 searches the running app for what's still missing.

**The window**

| What | Motion |
| --- | --- |
| ★ Left and right sidebar, showing and hiding | Slides, and the page makes room with it |
| Bottom panel, showing and hiding | The same, from below |
| ★ Views in the left sidebar, top row: Files, Chats, Git, Navigator | The outline slides to the new button. The view comes in from that side |
| ★ Views in the right sidebar and the bottom panel | The same |
| A second pane in a side, added or closed | Opens and closes like a section |
| A chat dragged to a side; a view opened as a tab | Lands where it was dropped; comes in |
| Panel buttons dragged to another side | Make room there too, instead of a line |
| Narrow window: Settings' list and page | One slides over the other |

**Tabs**

| What | Motion |
| --- | --- |
| ★ Going to a tab, by click, keys or Ctrl+Tab | The highlight slides to it. The note comes in |
| Opening, closing, reordering, dropping | The others make room or close up |
| Unsaved dot, saved tick, close button | Fade and grow in |
| Tab switcher (Ctrl+Tab) | Comes in and goes; its highlight slides |

**A note**

| What | Motion |
| --- | --- |
| ★ Note properties | Unfold and fold |
| A property added, removed or moved | The rows make room |
| ★ Formatting tools behind T | Slide out of the button, and back |
| ★ Table of contents, and the lines beside a note | The note scrolls there. The mark slides to the heading |
| Folding headings, lists and code; callouts, also inside each other | Both ways |
| Reading mode | The marks fade, the text stays in place |
| Links, search results and "Go to line" | Scroll there, then light the line |
| Slash menu, link list, selection toolbar | As menus |
| Status bar and path shown on hover; a failed save's message | Slide in and out |

**Files and lists**

| What | Motion |
| --- | --- |
| ★ Folders, opening and closing | Both ways; the arrow turns |
| Files created, deleted, renamed, moved, dropped | Rows make room or close up |
| Going to the open file | The list scrolls there |
| Folder trees when attaching or choosing a place | As Files |
| Chats and their folders; Links' groups | As Files |
| Git: staging a file, a commit's details, history | The row travels to the other group; details unfold |

**Chat, Settings, Bases, palette, Home**

| What | Motion |
| --- | --- |
| A message sent, a reply starting, scrolling to the latest | Come in from below; scroll |
| Thinking, tool calls, question cards, attachments, editing a message | Unfold; chips come and go |
| Pictures in replies | Zoom again, within 300 ms |
| Settings: changing page, search results, the nine fold-out blocks | Page comes in; blocks unfold |
| Settings: Reset, Undo, shortcut answers, unsaved bars | Unfold in the row |
| Snippets and tab parts moved up or down; models and providers added or removed | Rows trade places |
| Picking a theme, day and night | Colours fade over |
| Bases: groups, filter rows, layout, search field, a menu's inner pages | Unfold; inner pages slide sideways |
| Bases: cards, columns and filter rows being dragged | The others make room |
| Palette: opening, closing, the kinds, the selected row, looking inside a note | Comes in; highlights slide; inside a note slides sideways |
| Home: recent list, opening a workspace | Rows close up; the workspace comes in |

**Nuxt UI, back as it was:** 31 dialogs, 20 popovers, 63 tooltips, 25 menus, 34 dropdown lists, 23 switches, checkboxes, radio buttons, buttons, accordions and corner messages. Also in plugins.

**Without motion, on purpose:** text you type or a reply being written; the results that change with each letter you type; sorting or filtering more rows than fit the window (those on screen fade); resizing, panning and zooming by hand, which follow you.

### Parts

| Part | What is done |
| --- | --- |
| UX16.0 A smooth base | Measure frames while things move, in the development app too. Lift WebKit's 60 cap. Delete my block that switched Nuxt UI off. Ignore Reduce Motion. Sidebars and the bottom panel slide without laying out the page for each frame. **Then you try it, before I go on** |
| UX16.1 Finding the rest | A test presses every control on every screen and lists each change that happened without motion. What it finds is added to the tables above |
| UX16.2 Window and tabs | Views, tabs, panes, docking, the sliding highlight |
| UX16.3 Notes | Properties, formatting tools, folds, reading mode, scrolling to a place |
| UX16.4 Files and lists | Both ways, rows coming, going and moving, Git, Chats |
| UX16.5 The other places | Chat, Settings, Bases, palette, Home |
| UX16.6 Plugins | The same ready-made pieces for plugin authors. Navigator and Tasks use them, in their own projects |

**How:** five shared pieces instead of one solution per place: something that unfolds, content that is swapped, rows in a list, a highlight that slides, and scrolling to a place. The unfolding both ways that I deleted comes back from `0f9d14e`.

### Decisions

| ID | Proposed | The other way, and why not |
| --- | --- | --- |
| UX16.D1 | The times above | One time for everything. Simpler, but a tooltip at 220 ms feels slow and a sidebar at 100 ms looks like a jump |
| UX16.D2 | Lift the 60 cap with WebKit's own private setting, on macOS only | Leave it at 60. Uses less battery while things move, but looks half as smooth on your screen. Apple can remove the setting; then it's 60 again and nothing breaks. Vertex already uses private macOS features |
| UX16.D3 | When a tab or view changes, only the new one moves | Move both. Prettier, but both notes would have to be drawn at once, which makes switching slower |
| UX16.D4 | Scrolling far: jump to just before the place, scroll the last bit | Scroll all the way. In a long note, 300 ms of that is a blur |
| UX16.D5 | Reduce Motion is ignored, as you asked | Follow it. People who get dizzy from motion would then be spared; now they need a theme with times of 0 |

### Checks

| Part | Done when |
| --- | --- |
| UX16.0 | Each sidebar movement shows its frames: how many, and the longest gap. No gap over 17 ms in the finished app; the development app's numbers stand beside it. Every kind of Nuxt UI part moves again. You say it's smooth |
| UX16.1 to UX16.5 | The test that presses everything finds no change without motion, except those listed above. Each movement goes both ways, starts from where things were, turns around halfway, isn't linear and ends within 300 ms |
| Always | Typing, scrolling and 10,000 files keep their times. The test runs with Reduce Motion set and finds the same motion |

**Risk:** these times are close to the first version you called too slow. That one also faded colours one after another, up to 360 ms, which I think is what felt slow. That's why you try UX16.0 first: all times sit in one place and can be changed in a minute.
**Risk:** switching tabs takes 90 to 120 ms before the note is drawn. The highlight moves at once, so the click is answered while the note is being drawn.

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

UX11 → UX12 → UX13 → UX8 → UX14 → UX7 → UX16 → UX9 → UX10. Each phase ends with captures beside the original (`f40c043`), today's and the mockup, and **isn't done until you have looked at it.**
They are taken in the condition you work in: night, violet, many tabs, a deep tree with long names, system scrollbars always on. Then day.

| Phase | Done when |
| --- | --- |
| UX11 | The measurement above finds no cut edge without a fade, no scrollbar wider than 12 px and no curled line, in the workspace, Home and every Settings page. A physical drag moves the note. The open row matches the tab after a tab change, link, back, close and restart, with 24 tabs and 10,000 notes |
| UX12 | No line between regions with every arrangement in section 4. Typing, sidebar motion and opening 10,000 notes stay within 10% of UX3's figures. Text over both backgrounds has 4.5:1 contrast in the three official themes |
| UX13 | Every settings page, including Navigator's, matches the mockup's parts at 1240, 900 and 600 px. UX5's and UX6's recorded flows still pass |
| UX14 | A list of every remaining line in the app, each with the reason it stays. You strike out any you disagree with |
| UX16 | [Section 7's checks](#7-ux16-motion) pass and you have tried it in the app |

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

**Added 1 Jan 2027:** in Settings → Plugins, the checkbox takes the icon's place on hover, on keyboard focus, and in every row once one is ticked.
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

**Left for later:** every open workspace as a scope ([UX9](#18-ux9-the-palette-over-other-apps-results-and-limits-31-dec-2026)), changing shortcuts (UX7). Both are built.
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

**Withdrawn.** It removed motion instead of making it quick. [UX16](#7-ux16-motion) replaces it. The timings below are what the app does until then.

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

## 17. UX16.0: results (30 Dec 2026)

**Two causes the plan didn't know,** both found by measuring:

- **Movements were over before the first picture.** An animation's clock starts when it's made, but drawing a menu takes 40 to 80 ms. A menu's 100 ms movement was about half over in time, and nearly there in distance, when you first saw it. That was so for every Nuxt UI part and for the sidebars. Every movement now starts in the first picture there is.
- **Opening Properties never moved.** It began, and one frame later my own code ended it, because the editor had measured its lines again. My test held the movement still to look at it, so it didn't notice. It now goes on, and the test watches it in real time.

| Movement | Frames a second, before | Now | Longest frame, before | Now |
| --- | --- | --- | --- | --- |
| Left sidebar, closing and opening | 60 | 120 | 33 to 49 ms | 11 to 14 ms |
| Right sidebar, closing and opening | 60 | 120 | 24 to 48 ms | 11 ms |
| Bottom panel, closing and opening | 60 | 120 | 19 to 40 ms | 11 ms |

Built app, 1240 × 800, three rounds, on this Mac's 120 Hz screen. The development app is the same but for its longest frame, 16 ms.

- **Nuxt UI is back:** menus, right-click menus, dialogs, the palette, tooltips, dropdown lists, switches, messages with their countdown, and enlarging a picture in a chat's reply. Colours take 120 ms.
- **Sidebars and the bottom panel** slide in 220 ms and out in 180, and turn around when pressed again halfway. The page, tabs, tools and the bottom panel's row each go along from their own place: no jump of a pixel, in wide and narrow windows, with strips and with tabs along the side.
- **From click to first movement:** 30 to 65 ms for panels, 40 to 65 for menus. That is laying out and drawing.
- **Folders, folded sections and Properties** open in 220 ms, and the cursor now goes along with its line. Closing them is still at once.
- **Reduce Motion** is taken out of every stylesheet, Nuxt UI's and the packages' included.

**Still at once, for UX16.1 to UX16.5:** closing folders, folds and Properties, the formatting tools, scrolling to a heading, and everything else in section 7's tables.
**Limits:** a picture in a reply takes Nuxt UI's own half second to enlarge (UX16.5). While the right side slides in, its buttons pass under the one that opened it.
**Not checked:** real clicks, Windows and Linux (the frame rate is only lifted on macOS), and battery use at 120 frames a second.

### UX16.2, tabs and views (30 Dec 2026)

You tried UX16.0 and missed tab switching, so this came before UX16.1.

- **Going to a tab:** the highlight slides over from the last tab, also when you're faster than it is. The note fades in from the side its tab is on, or from above or below with tabs along the side. The highlight starts at once, while the note is still being read and drawn (about 60 ms).
- **Opening, closing, reordering and dropping a tab:** the others make room or close up. A dropped tab goes to its place from where you let go.
- **More tabs than fit:** the strip glides to the open one.
- **The dot and the tick** grow in. The close button fades in, and a long name gives way to it instead of being cut at once.
- **Ctrl+Tab's list** fades in and out, and its highlight slides.
- **Views in the sidebars and the bottom panel:** the outline or fill slides to the new button and the view comes in from that side.
- **Search beside Chats** opened a search window from before the new palette. It now opens the palette, on Chats.
- **Opening or closing a side in a narrow window** changes how wide the tabs are; they slide to their new places too.
- Fixed on the way, all from UX16.0: the palette waited for its own closing (200 ms) before it did what you chose, and what you typed right after closing it was lost. A cursor below a section that opens could end up beside the wrong line when you went to another window at that moment.

### UX16.1 to UX16.6, everything else (31 Dec 2026)

**One engine instead of hundreds of small animations.** About 430 places in Vertex show or hide something. Instead of changing each, the window now watches what's drawn: whatever comes, goes or changes place in a marked area moves by itself, dialogs, popovers and plugins included. New screens get it for free.

| Part | What moves now |
| --- | --- |
| UX16.1 Finding the rest | `--silent` presses every control on every screen and lists what changed without motion. It named dozens of places at first; what's left is below |
| UX16.2 Window | A second pane in a side; panel buttons make room in another side too, instead of a line; a chat or view opened elsewhere comes in |
| UX16.3 Notes | Closing folds, callouts and Properties; a property added, removed or moved; the formatting tools; reading mode; gliding to a heading, a search result or a line |
| UX16.4 Files and lists | Folders both ways; files made, moved, renamed and deleted; gliding to the open file; folder pickers; Git, where a staged file travels to the other group; Chats, Links and the comparison |
| UX16.5 The rest | Chat messages, chips and questions; Settings' pages, bars and menu mark; Bases' rows, groups, columns, cards and menus; the palette; Home; colours fade over |
| UX16.6 Plugins | A plugin's view in a side, dialog or Settings page needs nothing. For tabs there is `data-flow` (SDK docs, Motion). Navigator has it since 0.1.1, Tasks since 0.4.2 |

A movement started again halfway turns around. Nothing moves while you type or scroll, or in a window that isn't seen. While lines of a note move, the cursor waits hidden for its line instead of passing over others.

**Canvas, task views and workflows**, once you had added their packages:

- **Canvas** (`@type32/jsoncanvas-editor`): cards and edges come, go and glide to their places, on undo, redo, aligning and nudging too, with their edges and the toolbar. The toolbar, its colours, the bars and the dialogs come and go. Going to a card also glides there without a zoom. Dropped, a card stays where you let go. More than 200 cards at a time change at once.
- **Task views** (`@type32/tasks-ui-components`): rows, sections, lists, the open task's editor, folds in the timeline, days, weeks and months. On the board the cards make room for the one you drag, instead of a line.
- **Workflows** (`@type32/workflows`): nodes and wires come, go and glide to their places, wires attached; another block's graph fades in; the node library, the inspector, the bars, the map and the quick search open and close, and the controls make room; the zoom buttons zoom instead of jumping.
- Found on the way: a canvas's right-click menu lost its items while it closed, and its dialogs vanished at once.
- **In Vertex** since `@type32/jsoncanvas-editor` 0.1.4 and `@type32/workflows` 0.1.4. The task views (`@type32/tasks-ui-components` 0.4.2) came with the Tasks plugin 0.4.2. To try unreleased builds, name them for `run.mjs`: `UX_LOCAL` (packages) and `UX_PLUGINS` (plugins).

**Still at once:** rows and columns added to a table in a note (its cells are editors of their own; the general way made it overshoot), the 12 pixels an advanced filter's field grows by, and the workspace opening from Home, which is a window of its own.
**Still longer than 300 ms:** enlarging a picture in a reply, Nuxt UI's own half second.

### Fold arrows (30 Dec 2026)

You asked for a choice of when they show. **Settings → View → Fold Arrows** has it, for notes, cards and code files (editor 0.5.5): Always Shown (as before), On Block Hover, On Note Hover, Only When Folded, Always Hidden. What's folded keeps its arrow in all but the last. The text stays where it is with each.

Repeat with `node scripts/ux1/run.mjs --record --motion`.

## 18. UX9, the palette over other apps: results and limits (31 Dec 2026)

[Two workspaces](assets/ux9/two.webp) · [Inside one](assets/ux9/inside.webp) · [One that fails](assets/ux9/failed.webp) · [Its keys](assets/ux9/keys.webp)

**View → Search Open Workspaces…** opens the palette in a small window of its own, over whatever you're doing. Give it keys in
**Settings → Shortcuts** (⌥Space works well) and they open it from any app while Vertex runs. It has none until you do.

- **Finds** notes and their text in every open workspace, each under its workspace's name. → on a workspace, or the menu in the field, looks only there.
- **Switches** to an open workspace or opens one from before. A workspace whose name you begin to type comes first.
- **Starts** New File, New Workspace, Open File, Open Folder and Settings.
- **The app you're in stays in front.** Escape, the same keys or a click elsewhere closes the palette, and you go on typing where you were. Choosing something brings that workspace forward.
- The palette inside a workspace has **Every open workspace** in its field's menu: it opens this one with what you've typed.
- **Keys** someone else has are explained: another command, or macOS (⌘Space is Spotlight's).

**What each window may know:** a workspace searches itself and answers only the palette. None hears of another's notes. What's in a closed workspace never shows, only its name.
A result works only while it's on screen. One that fails or doesn't answer is named, and the others go on.

| From the last key, ms | |
| --- | --- |
| Names, from two workspaces | 22 |
| Text, from two workspaces | 190 |
| Names, from one minimised for 11 minutes | 9 |

**Fixed while building:** Escape in the new window crashed Vertex, and so did quitting with it loaded. Both are in the tour now.

**Limits:** once it has keys, its window stays loaded, hidden. macOS doesn't say when another app has the same keys: then both open.
On a keyboard with other letter places than the US one, choose Space or an F key: macOS goes by the place.
On Linux with Wayland there are no keys for every app; Settings says so. A workspace's own commands aren't found here.
**Not checked:** your real keys, over an app in full screen, several displays (their places only by calculation), screen readers, Windows and Linux.

[Smoke case 185](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --desktop`. It brings Finder forward for a moment.

## 19. UX10, running without a window: results and limits (1 Jan 2027)

[The switches](assets/ux10/settings.webp) · [Refused, with the reason](assets/ux10/refused.webp)

**Settings → General** has two new switches, both off until you turn them on.

- **Keep Vertex running:** closing the last window doesn't quit. On a Mac Vertex stays in the Dock, and a click opens Home. On Windows and Linux an icon in the system tray does, and starting Vertex again works everywhere. The keys for searching workspaces go on working.
- **Open at login:** Vertex starts when you log in. With the first switch on, it starts without a window.
- **The menu bar stays alive** with no window open: Open Vertex, Settings… and Quit Vertex.
- **Nothing runs unseen that isn't needed.** Home isn't kept hidden: it's made again when you open it. Only the palette's window stays, if it has keys.
- **Last time's windows** come back when you first open Home after a login, not at the login itself. If you choose something in the palette first, they stay closed. A workspace you closed by hand doesn't come back.
- **The system has the last word on login.** The switch shows what the system has, so turning Vertex off in System Settings shows here too. If the system refuses, the reason is there.
- A file opened from Finder opens as always. A second start at login changes nothing. A reload or an update brings your windows back.

Also fixed: with only minimised windows, a click on the Dock's icon did nothing. Now it brings one back.

**Limits:** only the installed app can open at login, so the switch is off in the development app. macOS runs an app from a temporary place until you move it out of Downloads; Settings asks you to move it first.
Some Linux desktops show no tray icons; there, start Vertex again. On Windows, an update installed in a Vertex that started at login may leave it in the tray.
**Not checked:** a real login, the Dock and menu bar with a real mouse, and Windows and Linux beyond compiling for Windows.

[Smoke cases 186–187](../SMOKE.md). Repeat with `node scripts/ux1/run.mjs --record --background`. Its home folder is a temporary one: it never touches this computer's login items.

## 20. What was still open (1 Jan 2027)

Every check from the earlier phases that this Mac can do by itself is done.

- **By keys alone (UX8):** from a note to one of two headings with the same name, back, to the right one, a selection made bold, a shortcut changed in Settings and back. Escape closes one thing at a time. Tab reaches every control, whatever macOS is set to.
- **While things change (UX8):** a note renamed as you press Enter still opens (it came up empty and couldn't be written in; fixed). A palette closed while it searches stays closed. It works with most plugins off, and an unsaved edit in a plugin's editor is still there afterwards.
- **German, French and Dvorak (UX7):** writing, Undo and shortcuts follow that keyboard's letters. ü is refused as a shortcut.
- **Writing Chinese or Japanese (UX7): a bug, fixed.** Escape, meant to drop the letters being composed, closed the palette or the dialog. Now every field in the app and in plugins leaves those keys to the input method.
- **Chat's errors (you found this):** one showed its internal name, `plugins.chat.noModel`, cut off at the edge. Every chat error is in words now, and long words wrap in all alerts and messages.
- **The red and yellow window buttons (UX0)** aren't covered by anything and work.

| | Notes | Workspace opens | Palette, first / result | Later / result | Typing | Sidebar, usual / longest frame |
| --- | --- | --- | --- | --- | --- | --- |
| UX1 | 9 | 574 | 59 / 177 | 28 / 138 | 25 | 18 / 20 |
| Now | 9 | 658 | 79 / 140 | 17 / 28 | 16 | 12 / 21 |
| UX1 | 10,000 | 1172 | 80 / 201 | 44 / 159 | 26 | 18 / 20 |
| Now | 10,000 | 1299 | 78 / 107 | 25 / 41 | 16 | 12 / 34 |

In ms, one run each, in a test build. Opening a workspace looked slower, so it was timed eleven times in three versions, one after the other: 680 now, 684 before UX9, 704 before the last motion work. The code isn't slower; this Mac was busier.
With nothing going on, Vertex draws nothing and uses about 0.01 s of processor time a second.

What needed real hands or other computers is in [section 21](#21-one-row-on-windows-and-linux-and-three-whole-computers-1-jan-2027).

Repeat with `node scripts/ux1/run.mjs --record --hands`. It switches neither keyboard layout nor input method: it reads the layouts and stands in for the input method.
A key in the menu bar is found by its place in the layout the Mac is on, so menu keys were only tried where both layouts have them in the same place.

## 21. One row on Windows and Linux, and three whole computers (1 Jan 2027)

[Windows](assets/ux0/windows.webp) · [Its menus](assets/ux0/menu.webp) · [Linux](assets/ux0/linux.webp)

**Your report:** the system's title bar and menu bar made Vertex ugly there. Both are gone. The header is one row, as on macOS: ☰ with the menus on the left, the window's buttons on the right, 48 px always free to drag by.
This undoes UX0's native captions, which had fixed dragging at the price of the looks. Now both work. ☰ has all commands with their keys, but not Undo, Cut, Copy and Paste: those are keys and the note's own menu.

Real keys, mouse, displays and logins were then tried on GitHub's own macOS 15, Windows Server 2025 and Ubuntu 24.04 machines, with `scripts/desktop/system.mjs`. All of it passes on all three now. It found:

- **Windows: Files listed every note twice,** once in its folder and once at the top. Windows writes paths with `\`; now every path gets `/` where it comes in.
- **Linux: switching between day and night crashed Vertex** for those who turn off WebKit's fast graphics (`WEBKIT_DISABLE_DMABUF_RENDERER=1`, a common remedy for NVIDIA cards). WebKit dies on the fade, so colours change at once on Linux.
- **Linux: the keys for Search Open Workspaces opened it again** instead of closing it.
- **macOS: a file made in another app and named right away** stayed in Files under both names.
- **macOS: a window of a single file,** or one full of tabs, left almost nothing to drag it by.
- **A single file said "Workflows couldn't start".**

**Not checked:** a second display on macOS and Windows (only calculated), snapping and its menu on Windows, Wayland, the installed app's own login, a screen reader.

Start it by hand from GitHub's Actions once the workflow is on `dev`: it isn't part of the checks on every push.

## 22. Left out

- **New features.** This changes the look and repairs what broke.
- **A redesign of notes themselves** (headings, properties, callouts). Readability inside the note deserves its own pass.
- **Changing Manuscript and Technical.** They must obey the rules, but keep their character.
- **Decoration.** No patterns, glow or movement that answers nothing. Now Playing's line stays the only signature.
