# Vertex UI/UX Improvement Pass

28 Dec 2026. **Every phase is built (1 Jan 2027).** The look of UX3 and UX5 was not accepted (29 Dec): it lost fades, added lines and marked
the wrong file. The [redesign (UX11–UX16)](UI%20Redesign%20Plan.md) replaced it and holds the results of UX7–UX10. UX9 and UX10 wait for
your eye. [What's left](UI%20Redesign%20Plan.md#20-what-was-still-open-1-jan-2027) needs real hands or another computer. Follows [Vertex-Cordis R0–R9](Vertex-Cordis%20Architecture%20Plan.md).
[Creative Writing](Creative%20Writing%20Plan.md) is paused for this pass.

**A person can start writing without configuring anything, make the workspace their own without learning CSS,
then share what they made.** Moving between a note, a tool and another workspace should never cost them their place.

## Design card

| Question | Vertex |
| --- | --- |
| Job and duration | Read, write and organize for hours. Keep the document, caret, selection and scroll position dependable. |
| Loudness | Low. Neutral means a complete, opinionated default someone could keep indefinitely. |
| Signal and mark | Selection, activity or quantity, drawn with stationary dots in the user's accent where they help. No signal, no dots. |
| Ground, type and corners | The user's theme and fonts. Start calm, slightly rounded. Check day and night equally. |
| Signature | Now Playing's line. No second ambient animation. Vertex must still feel finished with that plugin off. |
| What stays plain | The writing, code, answers, dense lists and frequently repeated controls. No pattern over content. |

**Still grid, moving signal.** The structure stays legible while attention moves. Opening a pane may move a boundary;
its labels shouldn't squirm to fit. A response can be focus, a changed label, a highlight, a moving edge or a useful
error. Don't play a transition just to prove that a click registered. Every state must read with marks and motion off.

The supplied studio note and nine screenshots set the look; the rules drawn from them are in the
[redesign](UI%20Redesign%20Plan.md#2-the-rules). This plan first called them "inspiration only", which was wrong.
No borrowed assets or private screenshot contents. Static images aren't motion evidence.

## Starting point

Read from the working sources on 28 Dec, not a new runtime measurement. Vertex `1.0.0-beta.2`, Nuxt UI `4.13.0`,
Tauri `2.12.5`, Decorum `1.1.1`. Keep [Settings](Settings%20Plan.md), [Performance](Performance%20Plan.md),
[Window Permissions](Window%20Permissions%20Plan.md) and [workspace composition](../packages/vertex-plugin/docs/trust.md#workspace-compositions) intact.

| Observation | Consequence |
| --- | --- |
| The user reports no draggable title-bar space on Windows. Decorum removes Windows decorations and provides a 32 px overlay. `app/app.vue` and `app/assets/css/main.css` put `pointer-events: none` on it and its drag region. Vertex marks its own headers; bare Tauri regions hit only the element itself, `deep` includes non-interactive descendants. [SMOKE](../SMOKE.md) row 74 checked a simulated header, not window movement. | A likely interaction between the overlay and actual hit targets, not a confirmed cause. Simply enabling the entire overlay could steal clicks from tabs. |
| `DashboardSidePanel.vue` removes the sidebar with `v-if="state.open"`. Its resize handle has transitions; the panel has no leaving state. ompi's shell instead eases the column for 220 ms, clips a fixed-width interior and disables transitions while dragging. | Compare behavior, not just durations. Vertex's CodeMirror wrapping and arbitrary plugin views need their own measurements. |
| `useAppTheme` already applies scoped colors, radius, four font choices and one CSS string. `ctx.ui.theme` reads rendered CSS. Settings already has search, previews, section resets and plugin pages. | Extend those paths. Don't build a second settings store or require theme-specific plugin builds. |
| `shared/utils/settings/scopes.ts` allows workspace theme values but requires trust for custom CSS. The app has no configured CSP. CSS can hide controls and request remote content. | A downloaded stylesheet is not as safe as validated colors. Don't apply arbitrary CSS on import or let it draw its own approval. |
| `layers/palette` uses `UDashboardSearch` with `meta_p`, New items, opted-in commands, plugin groups and an item per non-folder. Native menu handlers and accelerators also live in `app/utils/commands.ts`. Rust `search_notes` walks Markdown/text files even after its result limit to count further hits. | Keep one command identity. Don't run a full content search in every open workspace on every keystroke. |
| The start window hides during sessions. Plugin windows belong to sessions. R9 separates workspace state and grants. [Desktop checks](../.github/workflows/windows-check.yml) currently use a three-OS matrix; they don't launch the app. | A desktop palette needs explicit app ownership, not an invisible workspace or a timer in a hidden webview. A green compile doesn't prove a native interaction. |

## UX0: A window you can move

### Change
- Fix Windows dragging independently of the redesign. Trace the hit element, composed path, overlay, caption buttons
  and effective grant on the failing window. Reserve a continuous, discoverable empty grip even with overflowing tabs,
  both sidebars shut and large system text. Keep it outside theme-controlled slots. Prefer native drag behavior.
- Cover Home, single file, workspace, Settings, About and framed plugin windows. Respect intentional bare windows.
  Never turn file selection space, text, tab reordering, resize handles or window buttons into grips.
- Keep local checks. Give Windows, macOS and Linux separately runnable GitHub workflows sharing the existing checks
  rather than copying three suites. Keep PR/manual runs read-only and separate from release. Add an isolated native
  launch and input probe where an interactive desktop is available. Start with Windows; record runner limitations.

### Acceptance
- [x] On Windows, a real pointer drag from the empty grip changes the window's screen position. Record before/after.
  Test restored and maximized states, double-click, snap/restore, caption targets and resizing at 100% scale.
  Drag a tab or box-select files instead: the window stays put. Test crowded, empty and narrow headers.
- [x] Check title-bar movement with native input on macOS and Linux separately. Report build, launch and actual input.
- [x] Finish the manual display and controls checks: Windows at 150% OS scale, caption button clicks, remaining
  resize edges, macOS traffic-light actions and Linux window controls. See [SMOKE 145–146](../SMOKE.md).
  [Pass on all three](UI%20Redesign%20Plan.md#21-one-row-on-windows-and-linux-and-three-whole-computers-1-jan-2027) (1 Jan 2027), with the window's buttons in Vertex's own header on Windows and Linux.

### Results and limits (28 Dec 2026)

- Decorum removed the Windows frame. Vertex ignored its injected drag layer to keep the controls underneath
  clickable, leaving only incidental space between controls. A saved `decorated: false` could outlive the overlay.
  Windows and Linux then got native captions, outside the webview, until 1 Jan 2027: they looked out of place, so Vertex
  draws its own row now, with room kept free to drag by. Restoring geometry no longer restores decorations.
  On macOS the traffic lights remain in the integrated header, with reserved drag space beside scrolling tabs.
  Bare plugin windows stay bare. No additional grant. The old Windows hit path was traced in source, not on a device.
- [Windows](../.github/workflows/windows-check.yml), [macOS](../.github/workflows/macos-check.yml) and
  [Linux](../.github/workflows/linux-check.yml) have independent PR/manual entry points into
  [shared checks](../.github/workflows/desktop-check.yml). No release or write permissions. A draft PR runs all
  three even before a new workflow is available for manual dispatch on the default branch.
- After a frozen install and with native dependencies cached, run `node scripts/desktop/run.mjs` for the
  [isolated launch](../scripts/desktop/run.mjs). Only on a dedicated test desktop, add `--input` for pointer
  automation. It records the actual window bounds around drags, checks that tab and Files presses reach the
  webview and that Files selects multiple rows. An unavailable driver reports **manual**, not an input pass.
- macOS arm64: all eight window fixtures launched. Checked WebKit captures, grip hit areas and the visibility of
  AppKit's three buttons, including hidden buttons in the bare window. Settings restored its saved 800 physical
  pixels of width without losing the frame. With 24 tabs, both sides closed and 150% text at 720 × 480, the grip
  remained clear. A synthetic second press/release on the grip reached Tauri's double-click handler: native
  maximize reached 1512 × 949 and restored to 720 × 480. Webview drags on a tab and in Files left the window at
  (612, 242); Files selected three rows. These checks exercise the actual webview, not physical mouse input.
  The single-file case separately showed a Workflows startup error (no workspace).
- 81 focused Vitest and 17 Rust tests, Nuxt generation, changed-file ESLint, actionlint, Swift typechecking,
  Bash syntax and PowerShell parsing/C# compilation passed. Windows x64 Rust app and kernel test targets passed
  `cargo check` using Zig, not a link or native launch. App typecheck still reports seven existing `latex2vue` errors.

### Hosted results (29 Dec 2026)

[Draft #63](https://github.com/CTRL-Neo-Studios/vertex/pull/63), `0df6028`. All three jobs built Vertex, launched
eight isolated window fixtures and drove the workspace with OS pointer events. Tab drags and Files box selection
left the window stationary on each system. Each webview received both presses and selected three rows.

| Native run | Caption drag: start → end (screen coordinates) | Other evidence |
| --- | --- | --- |
| [Windows](https://github.com/CTRL-Neo-Studios/vertex/actions/runs/52454392270) | (54, 34) → (118, 66) px | 96 DPI. Left edge resized 916 → 876 px. Double-click maximized and restored. Top-edge snap maximized; dragging down restored to (108, 72). Native minimize, maximize and close hit tests passed. |
| [macOS](https://github.com/CTRL-Neo-Studios/vertex/actions/runs/52454392265) | (62, 51) → (86, 91) pt | WindowServer gesture on the integrated grip. Local pointer permission wasn't needed. |
| [Linux](https://github.com/CTRL-Neo-Studios/vertex/actions/runs/52454392275) | (600, 307) → (504, 355) px | Xvfb, Openbox and X11 input, not Wayland. |

Windows first opened an empty workspace instead of the saved tabs. The scan returned native separators where
the saved names used `/`. `7b26c83` normalized workspace-relative paths for the index and recovery, including
older Windows records, and gave the disposable Linux D-Bus name a non-numeric prefix. 96 focused path and index
tests passed locally. `0df6028` moved the macOS probe from process-only events to the hosted WindowServer and
added the Windows snap check. The 150% **text** case does not establish 150% **display** scaling.

## UX1: Choose the default by using it

### Change
- Capture today's baseline in an isolated app identity. Make two interactive studies using one disposable workspace,
  not two production shells. **A — Refined Vertex:** retain the existing silhouette and control positions; improve
  hierarchy, type, feedback and movement. **B — Reconsidered workspace:** one continuous ground, a raised writing
  surface, integrated navigation and more contextual tools. Allow a hybrid or neither.
- Hold the note, font, palette, active tab, pane widths, plugins and window dimensions constant. Compare a long note
  with properties, a single file, Files versus Navigator, two open sidebars, a compact palette and Settings → Appearance.
  Show light and dark, accents on and off, plus a reduced-motion version. Include a recognizable resting state.
- Record the same short interaction in each: type mid-paragraph, toggle the sidebar twice before it settles, switch
  tabs, find a heading, back out and resume typing. Compare how often the reader has to find their line or a control
  again. Include Home → reopen workspace and the first unsaved edit. Use synthetic material, not the supplied notes.

### Acceptance
- [x] Show A/B next to today's Vertex at 900 × 600 (current initial session and Settings size), 1440 × 900 and a
  narrow 720 × 480 stress case. Determine the smallest usable sizes; there is no declared minimum for those two windows.
- [x] The user chooses what to retain, change or reject after trying both. Record that choice, screenshots and
  baseline timings here **before** replacing the default. Don't pick a winner based on the dark screenshots.

### Decision (29 Dec 2026)

**Final choice: B.** After trying the revised study, the user chose standalone B with the subtle document
shadow, clearer draggable navigation buttons and configurable layout. This supersedes the initial choice below.

**First review: Original + B**, not A. Give the document room to breathe. Use contrast between large surfaces before
adding a border; reserve dividers for major regions such as left, middle and right. Don't outline every tab,
button or section. Keep selection and keyboard focus legible. With the last sidebar closed, the window and
writing surface become one: same background, no inset, raised edge, shadow or rounded sheet silhouette.
The user noted that an earlier B-like design felt cramped. Preserve the original's space rather than putting
the editor inside a smaller card.

The revised study keeps centred tabs, labelled navigation and the original wide reading measure, with B's
contextual tools and folding properties. With a sidebar open it uses a 4 px inset and a background change
rather than a ring. With both shut, even the inset goes away. [Light](assets/ux1/original-b-light.webp) ·
[Dark](assets/ux1/original-b-dark.webp) — clockwise from upper left: neither, Files, both, Outline.
The same closed-state rule now applies to B. The first-round screenshots below retain the options as reviewed.

### Study archive (29 Dec 2026)

The four-way switcher and study controls were temporary. The [launcher](../scripts/ux1/run.mjs) now
opens the production layout on synthetic data; see UX2 for current instructions.

### Results and limits (29 Dec 2026)

First review, before the decision. Native WebKit captures, **Today | A | B**, left to right. Each uses the same synthetic text, Geist, Zinc/Indigo,
three tabs, 240/208 px panes and plugins. The webview image excludes native traffic lights. The sample path on
Home is abbreviated and icons are bundled locally in all three. These are examples, not evidence of motion.

![Writing with Files: Today, A, B](assets/ux1/rest.webp)

| Both panes | Light | Dark |
| --- | --- | --- |
| 900 × 600 | [Compare](assets/ux1/light-900.webp) | [Compare](assets/ux1/dark-900.webp) |
| 1440 × 900 | [Compare](assets/ux1/light-1440.webp) | [Compare](assets/ux1/dark-1440.webp) |
| 720 × 480 | [Compare](assets/ux1/light-720.webp) | [Compare](assets/ux1/dark-720.webp) |

[Home](assets/ux1/home.webp) · [Single file](assets/ux1/single.webp) · [Navigator](assets/ux1/navigator.webp) ·
[Palette](assets/ux1/palette.webp) · [Appearance](assets/ux1/appearance.webp) · [Narrow settings](assets/ux1/appearance-720.webp) ·
[No accent](assets/ux1/neutral.webp) · [First pending edit](assets/ux1/pending.webp) ·
[Outline jump](assets/ux1/jump.webp) · [Resume](assets/ux1/resume.webp)

**Size.** 720 × 480 was the smallest sampled workspace keeping the active tab, grip and text inside the
two-pane layout. Writing width was only 262/230/212 px respectively. Close a side for sustained writing;
900 × 600 is more comfortable. At 640 × 400 and 600 × 360 the active tab clipped in all three. Settings
sections fit down to the smallest tested 600 × 360, but the search field was only 96–101 px and even at
720 × 480 some scope and description text was truncated. These aren't enforced window minimums.

**Historical native timings, ms.** The UX1 recorder used 9 files or 10,000 files including
1,000 backlinks. One sample per layout and size of notebook on macOS arm64. Reopen: Home recent to editor,
properties and Files. Palette: shortcut to focused field and to one matching file after filtering (includes
search delay). Typing: p95 of eight CodeMirror input transactions to next frame, not physical key-to-photon.
Pane: p95 / max frame interval over 440 ms, reversing at the first frame after 84 ms. Not a speed ranking.

| Notes | Layout | Reopen | First focus / result | Warm focus / result | Typing | Pane |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 9 | Today | 548 | 59 / 177 | 26 / 140 | 21 | 18 / 24 |
| 9 | A | 579 | 53 / 165 | 28 / 140 | 29 | 18 / 21 |
| 9 | B | 574 | 59 / 177 | 28 / 138 | 25 | 18 / 20 |
| 10,000 | Today | 1234 | 71 / 191 | 38 / 148 | 22 | 18 / 33 |
| 10,000 | A | 1152 | 72 / 194 | 46 / 158 | 31 | 18 / 21 |
| 10,000 | B | 1172 | 80 / 201 | 44 / 159 | 26 | 18 / 20 |

Today went directly from 240 to 0 px. A and B reversed from 14 px in the small run, held the editor and
returned to the same caret line. Reduced motion settled by the next frame. Today required two scripted
repositions (tab return and leaving a heading); A and B needed neither. Returning immediately, before the
heading scroll ran, first displaced the passage by 487/605 px in A/B. Replacing the queued scroll restored
the line to 0 px drift in both runs. This measures position, not a person's attention.

The UX1 trial passed both sizes, including pending text, jump, return and resumed typing.
ESLint passed. After three more close/open cycles each had one editor, one tree and one running animation.
Host process CPU advanced 10–20 ms over one idle second; excludes WebKit processes. WebKit didn't expose
long-task entries. These studies clip mounted panes and resize live; UX2 must compare wrapping and release
closed views. No heap, screen reader, Windows or Linux UX1 measurements. UX0's native tests don't cover these layouts.

**After review.** All four layouts passed the two native runs. B and Original + B also passed the four sidebar
combinations in both themes. With neither visible the sheet was full-width with the same computed background
as the workspace, no border, inset, radius or shadow. Original + B kept a 662 px writing measure at 1440,
402 px at 900 and 222 px at 720 with both sides open. Both navigation return and reversal had 0 px settled
drift. The same timing method gave the following results for the new study:

| Notes | Reopen | First focus / result | Warm focus / result | Typing | Pane |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 592 | 57 / 163 | 28 / 136 | 38 | 18 / 20 |
| 10,000 | 1162 | 82 / 204 | 44 / 159 | 30 | 18 / 20 |

## UX2: Sidebar motion and workspace continuity

### Change
- Apply the chosen geometry to the shell. Start with the sidebars as the first complete interaction. A press changes
  the control state immediately; the edge opens or closes from its current position. Keep contents at their intended
  width, clip during motion, and release hidden work when settled. Keep the toggle reachable and move focus back if
  its pane closes. No hidden hit targets or duplicate plugin mounts.
- Compare a live resize with a reveal that measures the editor once. Keep the caret or first visible text line anchored;
  don't animate paragraph wrapping through dozens of intermediate widths. Preserve the user's saved width, splits,
  active view and collapsed state. Never persist an intermediate width. Dragging follows the pointer directly.
- Start trials at 120 ms for local feedback and 200–220 ms for a pane, with a quicker exit. Tune by interaction,
  not a universal `transition: all`. Share named durations and easing. Reduced motion goes straight to the settled
  layout. Use existing Nuxt UI/Reka controls and CSS first; evaluate [Inspira UI](https://inspira-ui.com/docs/en/getting-started/installation)
  for a particular gap only. Compare keyboard access, reduced motion, license, added dependencies and native cost.

### Acceptance
- [x] Rapid toggle, reverse, resize mid-transition, change view, close during motion and relaunch. Last intent wins.
  Verified both sides, bottom panel, strips, stacked panes, 192 px Navigator and a workspace with Files off.
- [x] A dirty note retains the same editor, selection, undo, visible passage and pending save. A pending custom-viewer
  edit survives. No focus moves into a hidden pane. No idle panel animation loop or repeated hidden-view work.

### B in the workspace (29 Dec 2026)

[Files](assets/ux2/rest.webp) · [Both sides, dark](assets/ux2/dark-both.webp) · [Both closed](assets/ux2/light-closed.webp) ·
[Two columns during drag](assets/ux2/reorder.webp) · [Labelled list](assets/ux2/list.webp)

Tabs align left. Properties fold and **T** opens formatting. Only the document casts a shadow; closing both sides
removes the inset, corners and shadow. The UX2 captures predate the UX3 correction: on the upper left,
only the selected button has a ring. Keyboard focus is a separate cue.
Settings → View → Side Panels offers an icon grid (three across by default, 1–6 as space allows), a labelled
list or edge strips. Drag across rows and sides or open the menu with Shift+F10. Feedback takes 120 ms;
panes enter in 210 ms and exit in 165 ms. Reduced motion skips the reveal. Existing controls suffice.

On macOS with APFS, installed dependencies, cached Cargo dependencies and the sibling Navigator `dist/`,
run `node scripts/ux1/run.mjs` and open **Estuary**. Use only the samples: the notebook is disposable,
but opening another file would edit that real file. Add `--record` for the [native trial](../scripts/ux1/record.js)
and `--record --large` for 10,000 files. Each run quits and relaunches with the same scratch identity.

**Offscreen macOS WebKit, ms.** One sample per size, same fixture and timing definitions as UX1. The screen
was asleep. The recorder kept its own window rendering. These are DOM focus and frame measurements, not
foreground input latency. UX1 B was foreground; the two runs don't establish a speedup.

| Notes | Reopen | First focus / result | Warm focus / result | Typing p95 | Left reversal p95 / max | Right reversal p95 / max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 498 | 40 / 150 | 26 / 137 | 17 | 20 / 20 | 18 / 19 |
| 10,000 | 1074 | 74 / 213 | 50 / 162 | 17 | 19 / 19 | 18 / 20 |

**900 × 600, close / open.** A reveal wraps the editor once instead of resizing the prose on every frame.
The selected line moved 0 / 1 px in both modes at each size. Reversal drift was 0 px. The large close
had a **6 ms worse** frame p95 despite fewer wraps; this is a continuity improvement, not a frame-rate claim.

| Notes | Live widths | Reveal widths | Live frame p95 (ms) | Reveal frame p95 (ms) |
| ---: | ---: | ---: | ---: | ---: |
| 9 | 7 / 14 | 1 / 1 | 41 / 20 | 35 / 19 |
| 10,000 | 8 / 14 | 1 / 1 | 38 / 48 | 44 / 45 |

- Both restarts restored Navigator, the 60/40 stack, 192/272 px widths, Files off and right/bottom closed.
  The custom viewer kept its private draft through collapse and wrote only on Save. Returning from that viewer
  to a different tab did **not** restore the prior Markdown selection. This is distinct from toggling panels.
- In one idle second after repeated toggles: one editor, no trees, only the caret blink, zero new frame requests.
  The observer peaked at one mount and received no changes while hidden. Host CPU advanced 10 ms / 0 ms
  (9 / 10,000 files, 10 ms resolution; excludes WebKit). Long-task entries unavailable.
- Checked light/dark, 720 × 480 through 1440 × 900, 125% page zoom (1 px rounding), keyboard menus,
  divider keys, drag events and focus recovery. Offscreen desktop checks also passed 24 tabs at 150% text,
  maximize/restore, grip hit testing, tab exclusion and three-row Files selection.
- Open: physical input, screen reader, OS focus and display scaling. Repeat Windows and Linux title-bar checks
  on B; the UX0 native input results predate it. No new Windows or Linux timings.

## UX3: Everyday interaction pass

**The behaviour below was checked; the look was not accepted.** See [UX11 and UX12](UI%20Redesign%20Plan.md#3-ux11-repairs).

Each row is a separate reviewable change. Keep the immediate reaction distinct from a successful operation.

| Surface | Response | Acceptance |
| --- | --- | --- |
| Tabs and navigation | Active, dirty, failed and keyboard focus states. Close on focus or hover. Visible insertion mark and active tab. | [x] Open, reorder, cancel, switch and close among many long, duplicate names. Preserve focus, history and saved plugin tabs on restart. No window drag from a tab. |
| Files and panels | Separate selection from the open document and distinguish move, copy and refused drops. | [x] Multi-select across scrolling, drag between panes, drop into a note, cancel, rename, undo and recover a failed operation in Files and Navigator. |
| Writing | Tune measure, spacing, title, properties and heading hierarchy. Keep selection tools, slash menu, links and embeds clear of the text being edited. | [x] Matching filename and H1, synthetic IME composition, table, callout, fence, embed, Undo and read-only. Physical IME check remains. |
| Menus, pickers and dialogs | Anchor to the invoking control, contain long labels, accept input on opening. Back/Escape restores focus one level at a time. | [x] Four pointer corners at two zoom levels, keyboard invocation at the selected row, nested cancellation and no click-through. |
| Home and switching | Separate creation, opening, recents and running windows. Distinguish loading, empty, missing and failed. | [x] Empty Home, missing recent, slow dark workspace, failed restore, retry and focus of a minimized workspace. |
| Saving and feedback | Quiet success. Show pending, blocked and retry states beside the affected document. | [x] Retain dirty drafts on failure, retry, report partial edits with Undo, keep idle Git quiet outside a repository. |

### Results and limits (29 Dec 2026)

[Grid](assets/ux3/rest.webp) · [Dark](assets/ux3/dark-both.webp) · [List](assets/ux3/list.webp) ·
[Tabs](assets/ux3/tabs.webp) · [Cross-pane move](assets/ux3/files-move.webp) · [Read-only](assets/ux3/writing-reading.webp) ·
[Nested picker](assets/ux3/picker-zoom.webp) · [Partial edit](assets/ux3/save-partial.webp)

- The upper-left grid and list outline only the selected view. The separate keyboard focus cue remains.
  The UX2 tab-return failure is fixed: an unchanged open note recovered its selection, focus and undo history.
  Reopening the process restored the active tab, interleaved plugin tab, recent order and 60/40 split, not editor undo.
- Both file browsers retained the first and last selection across 32 rows. Copy, move, note links, refusal,
  clash cancellation, rename, Undo, partial import and retry passed. Redo left a replacement file intact.
  An external drop now copies; matching another file's metadata no longer authorizes a move.
- The 523 px text column at 1100 × 700 kept the selected text clear of the toolbar. Composition with `渡船`
  did not trigger a slash command. The matching heading and filename, cell, callout, fence, Base and link
  round-tripped to the original Markdown. A long translated picker title fit at 125% zoom.
- The empty dark workspace appeared after 742 ms including a deliberate 600 ms scan delay. Its first observed
  render was dark. A workspace replaced by a file preserved its saved tab list through Retry and Close.
  A minimized session returned to the foreground without opening another window.
- A real conflicting write blocked Close Tab, Close All and reload. Retry after reconciliation saved the draft.
  A second, unwritable file left the first named and undoable. Git outside a repository was checked by unit test.

**Native macOS arm64 WebKit, ms.** Same commands and definitions as UX2. Both sessions reported foreground
focus. One sample per fixture; scripted DOM inputs, not physical key-to-photon latency. Both sizes ran the
continuity, navigation and restart checks; the extra Home, writing, overlay, file and failure cases ran on the small fixture.

| Notes | Reopen | First focus / result | Warm focus / result | Typing p95 | Left reversal p95 / max | Right reversal p95 / max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 554 | 46 / 156 | 43 / 156 | 18 | 21 / 23 | 19 / 21 |
| 10,000 | 1122 | 78 / 204 | 68 / 188 | 18 | 21 / 22 | 21 / 21 |

Compared with UX1 B, warm results were **18 / 29 ms later** and typing p95 was **7 / 8 ms lower**.
At 900 × 600 both live comparisons used 9 / 14 text widths closing / opening. Production used one each,
with at most 1 px drift. Close p95 rose from 31 to 37 ms and 32 to 39 ms; open fell from 22 to 20 ms
and 51 to 46 ms. One idle second: 10 / 0 ms host CPU (excludes WebKit), zero requested frames, one editor,
caret blink only, no hidden tree or observer activity. WebKit long-task entries unavailable.

[Smoke cases 149–154](../SMOKE.md). Desktop webview tests passed grip, maximize/restore, 24 tabs at 150% text,
tab exclusion, three-row Files selection and framed/bare plugin windows. Still manual: physical drag and IME,
screen reader, system pickers including Save a copy, Windows display scaling and Linux/Wayland. No new
Windows/Linux or standalone browser measurements. No forced OS termination test.

## UX4: A public theme contract

### Change
- A preset supplies **palette** (day/night, system mode, accent and semantic states), **type**, **surfaces and density**,
  **shell layout**, **editor presentation** and **motion**. Each part can stand alone. Keep the editor's own font,
  code colors, readable width and rhythm distinct from interface styling. Derive secondary shades from a small palette.
- Define versioned `--vertex-*` properties, named parts and states, with documented defaults, units and examples.
  Map these onto Nuxt UI, CodeMirror and plugin surfaces. Existing `ctx.ui.theme` readers, including canvas renderers,
  must see changes and reversions. Don't promise stability for generated classes or DOM ancestry.
- Authors can place real controls in rows, columns, rails and stacks, and arrange **named parts** inside them.
  Example: a vertical tab can put the dirty indicator first, title and parent on two lines and close at the end.
  Vertex owns focus order, hit targets, interaction semantics, minimum sizes, overflow, caption space and recovery.
  Validate required and singleton parts, nesting and bounds; explain invalid layouts instead of rendering a broken shell.
- Presentation doesn't edit the workspace's plugin choices, accepted bundles, panel assignments, widths or saved tabs.
  Keep unavailable view references for when their plugins return. Existing theme settings and custom CSS survive
  the first launch and rollback. Don't rewrite settings merely by reading them.

### Acceptance
- [x] Build the chosen default and a structurally different rail layout using only the public format. Switch with a
  dirty note and a plugin view open. Same state and keyboard actions, no duplicate controls, drag space intact.
- [x] Load old settings with radius zero, missing fonts, per-workspace colors and custom CSS. Reject malformed,
  incompatible and unusable layouts. A native recovery action and startup bypass restore stock styling without
  deleting personal work, even when custom CSS hides every in-app control.

### Results and limits (29 Dec 2026)

[Author guide and examples](../packages/vertex-plugin/docs/ui.md#theme-presets-v1) · [Settings](assets/ux4/theme-settings.webp) ·
[B](assets/ux4/rest.webp) · [Rail](assets/ux4/rail.webp) · [Dark left rail](assets/ux4/rail-dark.webp) ·
[Light right rail](assets/ux4/rail-light.webp) · [Compact fallback](assets/ux4/rail-compact.webp) ·
[Invalid layout](assets/ux4/theme-error.webp) · [Recovery](assets/ux4/safe-theme.webp)

- **Settings → Theme** accepts v1 JSON or changes just the tab arrangement. B and the rail use the same
  public format. Switching with a pending edit kept the editor, selection, focus, autosave and Undo. The
  live plugin canvas changed from indigo to mint to green and back without remounting. A JavaScript keyword
  changed color and reverted. Tab reordering worked by keyboard and dispatched drag. At 720 × 480 the
  rail yielded to top tabs and returned on widening. The saved 192/272 px panes and 60/40 split survived.
- Malformed, wrong-version and incomplete documents left the previous preset intact. Correcting the draft
  applied it. Focused tests covered bounds, unknown fields, duplicate and missing parts, nesting, low text
  contrast, trust and unavailable views. Reading an existing settings file no longer saves migrations.
- A cold `--safe-theme` launch recovered an old profile containing `body{display:none!important}`.
  Restoring the profile from Settings hid both Home and Settings. The registered native **View → Use Stock
  Appearance** command recovered both without changing the stored settings. Only Settings can re-enable
  saved styling. The bypass is process-wide, not a permanent reset.
- The gallery, visual authoring, mixing and distribution remain UX5–6. No new public dependency on generated
  component classes, internal slot names or DOM ancestry.

**macOS arm64 WebKit, ms**, one recorded sample per size. Same fixtures and definitions as UX1. Run
`node scripts/ux1/run.mjs --record` for the theme, failure and recovery cases; add `--large` for the
10,000-note performance and restart trial. Measurements are for B, not a speed comparison between layouts.

| Notes | Reopen | First focus / result | Warm focus / result | Typing p95 | Left reversal p95 / max | Right reversal p95 / max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 549 | 45 / 151 | 41 / 157 | 19 | 21 / 27 | 23 / 23 |
| 10,000 | 1167 | 80 / 201 | 65 / 181 | 18 | 28 / 29 | 21 / 24 |

Versus UX1 B, the warm result arrived 19 / 22 ms later, and the left reversal p95 was 3 / 10 ms higher.
Typing p95 was 6 / 8 ms lower. A full close/open used one text width per direction with 0 / 1 px drift
at both sizes. Host CPU advanced 0 / 10 ms over one idle second (10 ms resolution, excludes WebKit).
Only the caret blink remained; no new frame requests or mounted hidden views. Long tasks unavailable.

[Smoke cases 155–157](../SMOKE.md). The macOS desktop trial passed maximize/restore, 24 tabs at 150% text,
grip, tab and Files hit tests. Native windows, scripted inputs and command dispatch, not a physical menu click.
Second-instance dispatch, screen readers, physical drag, Windows scaling and Linux/Wayland remain manual.
No new standalone browser or other OS timings.

## UX5: Settings and personalization without code

**The behaviour below was checked; the look was not accepted.** See [UX13](UI%20Redesign%20Plan.md#5-ux13-settings-and-theme).

### Change
- Refurbish the existing Settings window, not just Theme. Group by task, keep scope visible during search, put
  an explanation beside an unfamiliar choice and details behind Help. Keep plugin pages, deep links, keyboard search,
  English aliases and per-section resets. On narrow screens, move between list and detail with Back restoring the row.
- Appearance starts with a gallery of representative workspaces. Show typography on a paragraph, layout on a miniature
  workspace, day/night palettes together and motion on replay. Include the actual editor, an overlay and a plugin view
  in live preview. Preview is temporary and local to the selected target. Cancel, crash or scope switch must not commit it.
- **The user chooses how presets mix.** Offer Keep my changes, Use the author's look and Choose parts, with a
  rememberable preference. Show exactly what wins and why before applying. Keep the previous personal setup restorable.
  Resolve stock, User choices, allowed workspace choices and ordered snippets predictably; accessibility wins over presets.
  Distinguish a missing key from an explicit pinned value equal to today's default. Reset one part or inherit User again.
- Duplicate a preset, adjust every supported part visually, name it and export a complete theme without writing CSS.
  Include layout and part arrangement controls, optional theme-defined fields, contrast feedback, and a list of
  individually editable, orderable, switchable CSS snippets. Keep advanced controls out of the first-use path.
- Ship the neutral default and at least two meaningfully different official alternatives through the same contract.
  Try a spacious manuscript and compact technical workspace first; names and styling follow UX1.

### Acceptance
- [x] Search for a plugin field in English and Chinese, jump to the exact row, change scope and return. Test a
  disabled plugin, locked setting, failed save and concurrent change while previewing. No silent overwrite.
- [x] Mix the typography from one preset with another's layout, pin a palette, try all three switching policies,
  cancel, apply, restart and reset. Two workspaces can look different. A new user can finish without opening CSS.

### UX5 results · 29 Dec 2026

[Before: UX4 Settings](assets/ux4/theme-settings.webp) · [Gallery](assets/ux5/appearance-gallery.webp) ·
[Mix and live preview](assets/ux5/appearance-mix.webp) · [Conflict](assets/ux5/appearance-conflict.webp) ·
[Contrast](assets/ux5/design-colors.webp) · [Tab arrangement](assets/ux5/design-layout.webp) ·
[Snippets](assets/ux5/appearance-snippets.webp)

`node scripts/ux1/run.mjs --record --settings` used a disposable macOS app identity, synthetic settings,
the built Navigator and three launches on the same origin. Native WebKit windows, dispatched keys and clicks.

- [Chinese search in English](assets/ux5/settings-search.webp) and English search in Chinese landed on
  [Canvas → Content zoom threshold](assets/ux5/settings-chinese.webp). Switching scope kept the query.
  Disabled Now Playing led to its switch, not a dead field. Automatic updates were locked in the workspace
  and editable in User. At 600 × 360, Back from [detail](assets/ux5/settings-detail.webp) restored the
  [list](assets/ux5/settings-list.webp), scroll position and focus, or the highlighted result.
- The sample editor updated Outline; clicking the heading returned to its position. Escape restored the
  menu trigger. Cancel and switching scope removed the preview without a write. A read-only directory
  kept the draft available for retry. A competing radius change survived a rejected Apply.
- Mixed Manuscript typography and Technical navigation, pinned the stock palette, remembered Choose parts,
  switched with Keep and Author, and restored the previous mix. Named a copy, rejected bad contrast, set
  a right rail, reordered controls and tab parts, added a field, reset Motion alone and reopened the copy
  after a full reset. Advanced stayed closed for this path. Snippet precedence followed order, switches and
  the CSS pause. The v1 serializer and native JSON writer were tested separately, not the system Save dialog.
- Killed the isolated process during a new preview. Both settings files were byte-identical to their
  pre-preview contents. On relaunch, [Estuary](assets/ux5/applied-estuary.webp) used a left rail and 28 px
  controls; [Harbour](assets/ux5/applied-harbour.webp) used top tabs and 36 px controls. Both followed
  the User editor at 36 rem. Harbour kept its dark mode and square corners but not its untrusted CSS or preset.

**macOS arm64 WebKit, ms**, one B sample per size with `--record` and `--record --large`, as in UX1.

| Notes | Reopen | First focus / result | Warm focus / result | Typing p95 | Left reversal p95 / max | Right reversal p95 / max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 562 | 45 / 152 | 42 / 156 | 17 | 18 / 19 | 18 / 18 |
| 10,000 | 1166 | 78 / 201 | 67 / 183 | 21 | 22 / 26 | 18 / 19 |

Compared with UX1 B, warm results took 18 / 24 ms longer; typing p95 was 8 / 5 ms lower. The large
left reversal p95 rose 4 ms. Full close/open used one text width per direction with 0 / 1 px drift;
large-vault full opening reached 45 ms p95. Host CPU advanced 10 / 0 ms in one idle second (10 ms
resolution, excludes WebKit). Only the caret blink remained; no additional frame requests, mounted test
view or hidden tree. WebKit long-task entries were unavailable.

[Smoke cases 158–162](../SMOKE.md) · [User guide](../Concepts%20and%20Structures.md#appearance-and-recovery) ·
[Preset contract](../packages/vertex-plugin/docs/ui.md#theme-presets-v1). 201 focused tests, 30 Rust tests,
scoped lint and SDK typecheck/build passed. App typecheck still reports seven existing `@type32/latex2vue`
diagnostics. Desktop checks passed for Settings, 150% text, maximize/restore, tabs and Files. Recovery,
reduced-motion panel behavior and zoomed menus passed in the recorder. Physical input, OS Save, screen
reader announcements, system-wide reduced motion, Windows and Linux remain manual. No browser timings.

## UX6: Share, install and update themes

### Change
- Document a portable versioned package: identity, author, compatibility, parts, editable options and local assets.
  Export only the selected design. Review included snippets and font requirements; never bundle workspace paths,
  notes, identifying previews, personal settings, unlicensed fonts or studio reference assets.
- Import from file or a repository/release URL. Reuse safe staging and source tracking where applicable, not plugin
  execution. Show source, author, version, compatibility, changes and a preview. Check for updates on request;
  confirm source changes separately. Keep local edits separate from the downloaded original.
- Validate before preview: bounded data and assets, no traversal, executable entry points or external fetches from
  theme content. Accept portable CSS only through a parsed, restricted styling contract. Keep unrestricted personal
  CSS explicit and separate, not enabled by a download. Don't let a theme style its own safety or recovery controls.
  No workspace may install a theme, grant trust or initiate a network check by opening. Fall back locally if absent.

### Acceptance
- [x] Export a visually authored theme, publish it to a disposable local release fixture, install on a clean profile,
  update, decline, roll back and uninstall. Test offline, interrupted write, changed source, unsupported version,
  unsafe CSS/assets and an untrusted workspace. The last good appearance and personal edits remain recoverable.
- [x] An independent author can reproduce an official preset from the guide, with no private selectors or kernel edits.

### UX6 results · 29 Dec 2026

[Before: UX5](assets/ux5/appearance-gallery.webp) · [Theme library entry](assets/ux6/appearance-gallery.webp) ·
[Export](assets/ux6/theme-export.webp) · [Review](assets/ux6/theme-review.webp) ·
[Changed source at 630 × 480](assets/ux6/theme-source.webp)

- [Package v1](../packages/vertex-plugin/docs/ui.md#theme-packages-v1) is one bounded JSON file. The local
  asset is an optional 8 × 8 badge. Only reviewed text rules for the editor and tab titles travel; font files
  and personal CSS do not. The [public recipe](../packages/vertex-plugin/docs/ui.md#reproduce-manuscript)
  parsed as a package and reproduced every Manuscript part and editable field exactly. The badge and CSS
  examples also validated. This was a guide-only reproduction check, not a third-party usability session.
- `node scripts/ux1/run.mjs --record --packages` used two separate app identities and origins. The author
  changed Manuscript to a 47 rem measure, cancelled once, then exported Coast with one chosen rule and a
  badge. Only the file went to a disposable loopback release. The clean profile reviewed the file, installed
  from the repository and applied the rule by choice. It reached the sample editor text, not Apply.
- Decline, offline, an unsupported version, an executable field, unsafe CSS and a traversal asset left the
  original intact. Interruption after writing the temporary file but before rename left the settings file
  byte-identical. Retry installed 1.1.0 (53 rem); the applied local variant stayed at 45 rem. Rolling back,
  updating from another source, rolling back across sources and uninstalling preserved local edits and
  history. Both source changes required separate approval. An untrusted workspace reopened offline with the
  local variant, no installed package, no trust and zero theme requests.
- `--record --settings` passed UX5 again. The standard trial checked the stock bypass and legacy settings;
  it now waits for **both** windows to observe the restored stylesheet before issuing recovery.
  Desktop WebKit checks passed including Settings, 150% text, maximize/restore, tab and Files selection.

**macOS arm64 WebKit, ms**, one B run per fixture (`--record` and `--record --large`).

| Notes | Reopen | First focus / result | Warm focus / result | Typing p95 | Left reversal p95 / max | Right reversal p95 / max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 9 | 574 | 48 / 153 | 35 / 144 | 18 | 18 / 21 | 18 / 18 |
| 10,000 | 1165 | 76 / 198 | 60 / 177 | 18 | 22 / 23 | 18 / 18 |

Versus UX1 B, warm results took 6 / 18 ms longer and typing p95 was 7 / 8 ms lower. Left reversal
p95 rose 4 ms on the large fixture. Full close/open used one text width per direction, at most 1 px drift
and 19 / 18 ms and 30 / 42 ms p95 respectively. Host CPU advanced 10 ms in one idle second on each run
(10 ms resolution, excludes WebKit). Only the caret blink remained; no additional frame requests, mounted
test view or hidden tree. WebKit did not expose long tasks.

[Smoke cases 163–166](../SMOKE.md) · [User guide](../Concepts%20and%20Structures.md#sharing-and-updating-themes).
228 focused tests and 39 Rust tests passed, as did scoped lint and the SDK typecheck and build. The seven
existing `@type32/latex2vue` app diagnostics remain. Native windows with scripted input; only scratch
paths replaced the file pickers. No real release, external forge check or standalone browser timings.
Physical input, OS dialogs, screen readers, Windows and Linux remain manual.

## UX7: Commands and shortcuts

### Change
- Resolve available actions by stable command ID and current context. Native menus, palette, tooltips and Settings →
  Shortcuts should agree on label, availability and effective binding. Preserve existing defaults and plugin IDs.
  Separate editable commands from native editing keys and editor-local behavior. Avoid double dispatch.
- Discover by name, key or owner. Record, clear, reset and reassign. Explain overlapping contexts and reserved
  combinations before replacing anything. Remember a missing plugin's binding without firing it. Separate local
  bindings from the optional system shortcut. Keep a clickable way in when no key is assigned.

### Acceptance
- [x] Rebind the palette and a plugin command, resolve a conflict, reload the plugin and restart. Old key stops,
  new key fires once, hints match. [Results and limits](UI%20Redesign%20Plan.md#15-ux7-shortcuts-results-and-limits-30-dec-2026).
- [x] Exercise a real non-US keyboard and input method. Text fields, CodeMirror, modal focus and native Undo passed.
  German, French and Dvorak as macOS has them, and a stand-in for an input method, [pass](UI%20Redesign%20Plan.md#20-what-was-still-open-1-jan-2027)
  (1 Jan 2027). So do real presses with the German layout on all three systems, and macOS's own Pinyin.

## UX8: The workspace palette

### Change
- One fast entry, deeper controls on demand. Start compact with the current scope, input and a few useful actions.
  Keep the input anchored as results expand. Show the selected result's primary action and a discoverable Actions
  menu. No mandatory suggestions dashboard. Keep the current panel's own Search action where it exists.
- Search files, headings, note text, commands and settings together. Show relative paths for duplicate names. Navigate
  into results without opening tabs, preview, go back/forward with the query and selection intact, then commit or cancel.
  Contextual actions operate on the captured passage, file, tab or result, not whatever gains focus inside the palette.
  Recheck identity, revision, registration and permission before executing. Preserve confirmations and undo.
- Use the workspace index and change batches for fast results. Reconcile unsaved buffers. Bound and cancel expensive
  work; discard late replies. Show available matches immediately, with distinct searching, partial, failed and empty
  states. Reuse Settings destinations without loading settings-only plugins in sessions. Respect the native route contract.
- Keep existing commands and `paletteGroup` working. Add scoped SDK contributions for searchable destinations,
  previews, actions and interactive controls. Use real consumers: try Tasks and Now Playing when available. A faulty
  or withdrawn contribution can't break search or leave a runnable stale action. Furball stays an optional example.

### Acceptance
- [x] Without a mouse, find one of two identical headings, inspect its parent, go back, open the right passage,
  act on a selection, change a shortcut and return. Escape unwinds one level at a time and returns focus to the editor.
- [x] Rapidly change a query during a slow search, rename/delete a hit, stop a provider and close the palette.
  No stale action, abandoned work or full list rendered. Repeat with plugins off and a pending viewer edit.
  Both pass on macOS with key presses given to its own windows; [results](UI%20Redesign%20Plan.md#20-what-was-still-open-1-jan-2027).

## UX9: A desktop palette across open workspaces

### Change
- Share the interaction model with UX8, **not** its filesystem reach. A configurable, disableable global shortcut
  summons a single compact Vertex window from another app. Also offer a menu entry. No binding silently claimed.
  Start with Vertex actions and workspace switching. Search across **open** workspaces by default, clearly labeled;
  allow narrowing to one. No crawling closed folders or searching private plugin history by implication.
- Run the [App Plugins A0 probe](App%20Plugins%20Plan.md#a0-spike-the-hidden-start-window) before choosing window
  ownership. Rust owns OS registration, window identity and routing. Keep each workspace authoritative for its own
  results and actions. No union of file grants, plugin broadcast bus or workspace code loaded in the desktop window.
  Only eligible app-level contributions run there. Exchange bounded display data and short-lived action references
  tied to a specific open session and query. Do not expose results to other sessions or persist queries for logging.
- Return focus on dismissal; on selection, raise the owning window and navigate there. Keep the palette on the
  invoking display. Invalidate requests on hide, close, lock, trust change and session replacement. Handle one slow
  workspace without blocking the rest. Never replay requests into a reopened workspace.

### Acceptance
- [x] Invoke outside Vertex with zero, one, then two open workspaces containing identical paths. Verify attribution,
  filtered results, correct target, foreign read denial, close during search, failure of one source and no stale previews.
  Closed workspace contents never appear. No model call or unrelated system action. Built; [results and
  limits](UI%20Redesign%20Plan.md#18-ux9-the-palette-over-other-apps-results-and-limits-31-dec-2026).
- [ ] Test shortcut conflicts, rebind, disable, repeated invocation, Escape, multiple displays, scaling and focus return
  on each platform. If registration is unavailable, explain it and retain the menu path.
  Conflicts, rebind and disable pass on macOS; real keys, full screen, repeats, Escape and focus return on all three; a second display on Linux. Second displays on macOS and Windows are left.

## UX10: Optional background operation and launch at login

### Change
- Keep today's launch and close behavior unless the user opts in. Offer staying available after closing the last
  window and starting quietly at login. Make the relationship explicit: login without a visible window needs a
  reachable way to reopen Vertex. Provide Show, Settings and Quit from a native surface. No workspace opens just
  to serve the palette. An explicit file-open request still wins. A real Quit flushes work and releases the shortcut.
- Use a single app instance. Reconcile settings with actual OS registration; explain refusal or unsupported desktop
  environments. Never enable login, persistence or a system shortcut from a theme, workspace or plugin setting.

### Acceptance
- [x] With a disposable OS profile, test opt-in, login, last-window close, reopen, file association, secondary launch,
  failed registration, disable and Quit. No duplicate processes, abandoned hotkeys, invisible unreachable app or lost
  session recovery. Verify rollback of OS changes. Never use the developer's login items for an automated test.
  Passes on GitHub's macOS, Windows and Linux machines, where the system itself started Vertex from its login item. That was a
  development build: the installed app's own login is left. [Results and limits](UI%20Redesign%20Plan.md#19-ux10-running-without-a-window-results-and-limits-1-jan-2027).
  A real login, Windows and Linux are left.

## Decisions proposed

| Decision | Default | Alternative and cost |
| --- | --- | --- |
| Default appearance | Standalone B, with adjustable navigation and a seamless closed state. | The labelled list remains available without maintaining a second shell. |
| Layout freedom | Declarative arrangements of real components and named parts. Plugins own new behavior. | Arbitrary templates would make theme authors responsible for keyboard operation and trust. |
| Preset switching | Keep personal changes initially; let the user set a different policy. Preview before replacement. | Always applying a complete preset makes experimentation destructive. |
| Distribution | Explicit repository checks and staged updates. No automatic publishing or network activity. | A hosted gallery needs moderation and infrastructure before the package format is proven. |
| Desktop reach | On invocation, query open sessions only. App-wide features opt in per device. | A persistent global index duplicates private text, goes stale and broadens access. |
| Release evidence | Local checks plus independent OS workflows and native input evidence. | Cross-compilation alone cannot demonstrate dragging, focus, shortcuts or login behavior. |

## Order and checks

UX0–UX6 → [UX11–UX14](UI%20Redesign%20Plan.md#9-order-and-checks) → UX7 → UX8 → UX16 → UX9 → UX10. Start using the same named parts in
UX1–UX3; publish only what the two layouts prove. UX7 doesn't depend on theme distribution. Keep the default
usable throughout. A phase closes on observed behavior **and** a look the user has accepted, not a compile or proposed test.

- For every phase record results and limits beneath it, including platform, input, before/after evidence and anything
  not checked. Update affected [smoke cases](../SMOKE.md), SDK docs, user guidance and English/Chinese labels with
  the implementation. Preserve plugin boundaries and run focused tests of the changed contracts and callers.
- Compare against UX1 with a small vault and the Performance Plan's 10k-file scale. Record warm/cold palette opening,
  key-to-first-paint, time to first useful result, long tasks, sidebar frame times, idle CPU and retained work after
  repeated open/close. Use the same device and fixtures; report native and browser results separately. Proposed gates:
  focus ready on the first visible frame, warm input feedback within 100 ms at p95, no new main-thread task over
  100 ms during typing or toggling, and no active work left by closed previews. Report regressions, don't average OSes.
- Verify keyboard-only, screen reader names and focus, contrast, zoom, reduced motion, day/night and compact sizes.
  Recheck Windows title-bar space after each layout change. Keep native results open where infrastructure falls short.
  Use isolated local app identities and synthetic workspaces. No production data, paid calls, real publication or release.

## Left out

The [advanced visual workshop](../sidenotes/Theme%20workshop.md) is an exploration, not a prerequisite for sharing.
No general OS launcher, built-in desktop pet, theme marketplace, arbitrary code in themes, replacement editor or
Creative Writing implementation. The desktop palette is a way into Vertex, not authority over the rest of the computer.
