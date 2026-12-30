# Vertex UI redesign

Written 29 Dec 2026. **Status: design agreed 29 Dec. UX11 built, waiting for the user's look; UX12 next.** Replaces the look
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
| [Theme](assets/redesign/now-theme.webp) | [Theme](assets/redesign/theme-night.webp) |
| [Home](assets/redesign/now-home.webp) | [Home](assets/redesign/home-night.webp) |
| Palette: not redesigned yet (UX8) | [Palette](assets/redesign/palette-night.webp) |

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
- **Theme.** Each theme card shows its picture, name and a check. Today each also has two swatches and two buttons, over a row of
  three more. Replay and Duplicate move into the card's menu; Customize, Library and Export into the group's header.
  Previews show the mode you are in. Mixing, conflicts, contrast, snippets and packages keep their behaviour and take the new style.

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

UX7 and UX8 follow. UX8's palette starts from the mockup: results fade under a floating action bar.

## 7. UX15: Motion pass

Asked for on 29 Dec, for later. After UX8, so the palette, the surface that moves most, is part of it.

**Every movement answers something you did, settles quickly and can be interrupted.** What stays still is as deliberate as what moves.

Today only the sidebars and theme previews follow the theme's timings. Elsewhere five durations between 100 and 300 ms are
written by hand, menus use Nuxt UI's own, and most of the app just switches (counted in the code, 29 Dec).

| Surface | To design |
| --- | --- |
| Tabs | The open pill slides to the next tab. A new tab makes room, a closed one gives it back, and a dragged one parts its neighbours |
| Files | Folders open and close from their row. The accent moves to the newly opened file. Dropped files settle into place |
| Panels | The view changes when you switch it. The top-left buttons move as you rearrange them. The sidebar keeps its current feel |
| Note | Fold, unfold and reading mode. A jump shows where you landed. **Never** the text you are typing |
| Menus, dialogs, palette | Grow from where they were opened and leave faster than they came. Results never animate while you type |
| Settings | Switches and choices. Changing theme or day and night fades once, together |
| Saved, copied, failed | A small sign beside the thing itself, not a toast sliding across the note |

- **Start with a study**, as for this redesign: a mockup of each movement with a slow-motion switch, to choose from before anything is built.
- One small set of timings and curves from the theme replaces the handwritten ones. Start from the studio guideline's 140–240 ms and its curve.
- Reduced motion switches straight to the result, everywhere. A theme can calm motion but not remove the feedback.
- Lists of 10,000 rows, typing and scrolling don't pay for it. CSS first; a motion library only if a chosen movement needs one.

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

UX11 → UX12 → UX13 → UX14 → UX7 → UX8 → UX15 → UX9 → UX10. Each phase ends with captures beside the original (`f40c043`), today's and the mockup, and **isn't done until you have looked at it.**
They are taken in the condition you work in: night, violet, many tabs, a deep tree with long names, system scrollbars always on. Then day.

| Phase | Done when |
| --- | --- |
| UX11 | The measurement above finds no cut edge without a fade, no scrollbar wider than 12 px and no curled line, in the workspace, Home and every Settings page. A physical drag moves the note. The open row matches the tab after a tab change, link, back, close and restart, with 24 tabs and 10,000 notes |
| UX12 | No line between regions with every arrangement in section 4. Typing, sidebar motion and opening 10,000 notes stay within 10% of UX3's figures. Text over both backgrounds has 4.5:1 contrast in the three official themes |
| UX13 | Every settings page, including Navigator's, matches the mockup's parts at 1240, 900 and 600 px. UX5's and UX6's recorded flows still pass |
| UX14 | A list of every remaining line in the app, each with the reason it stays. You strike out any you disagree with |
| UX15 | You have picked each movement in the study. Interrupting and reversing it halfway never jumps, reduced motion shows the same result at once, and typing and scrolling keep their timings |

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

## 11. Left out

- **New features.** This changes the look and repairs what broke.
- **A redesign of notes themselves** (headings, properties, callouts). Readability inside the note deserves its own pass.
- **Changing Manuscript and Technical.** They must obey the rules, but keep their character.
- **Decoration.** No patterns, glow or movement that answers nothing. Now Playing's line stays the only signature.
