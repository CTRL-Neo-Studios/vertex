# Vertex UI/UX Improvement Pass

28 Dec 2026. **UX0 implemented; three native drag checks passed 29 Dec. Manual display and controls checks remain.** UX1 has not started. Follows [Vertex-Cordis R0–R9](Vertex-Cordis%20Architecture%20Plan.md).
[Creative Writing](Creative%20Writing%20Plan.md) is paused for this pass. The choice of default is open until UX1.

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

Use the supplied studio note and nine screenshots as **inspiration only**. OpenCode: depth and grouping; ompi:
selection, previews and reversible motion; Obsidian: different navigation around a stable document; iA Writer:
reading rhythm; Raycast and Spotlight: immediate input and deeper actions on demand. No borrowed screens, assets,
private screenshot contents or automatic adoption of the website's style. Static images aren't motion evidence.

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
- [ ] Finish the manual display and controls checks: Windows at 150% OS scale, caption button clicks, remaining
  resize edges, macOS traffic-light actions and Linux window controls. See [SMOKE 145–146](../SMOKE.md).

### Results and limits (28 Dec 2026)

- Decorum removed the Windows frame. Vertex ignored its injected drag layer to keep the controls underneath
  clickable, leaving only incidental space between controls. A saved `decorated: false` could outlive the overlay.
  Windows and Linux now use native captions, outside the webview. Restoring geometry no longer restores decorations.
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
- [ ] Show A/B next to today's Vertex at 900 × 600 (current initial session and Settings size), 1440 × 900 and a
  narrow 720 × 480 stress case. Determine the smallest usable sizes; there is no declared minimum for those two windows.
- [ ] The user chooses what to retain, change or reject after trying both. Record that choice, screenshots and
  baseline timings here **before** replacing the default. Don't pick a winner based on the dark screenshots.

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
- [ ] Rapid toggle, reverse, resize mid-transition, change view, close during motion and relaunch. Last intent wins.
  Verify both sides, bottom panel, strips, stacked panes, the 192 px Navigator case and a workspace with Files off.
- [ ] A dirty note retains the same editor, selection, undo, visible passage and pending save. A pending custom-viewer
  edit survives. No focus moves into a hidden pane. No idle animation loop or repeated hidden-view work.

## UX3: Everyday interaction pass

Each row is a separate reviewable change. Keep the immediate reaction distinct from a successful operation.

| Surface | Response | Acceptance |
| --- | --- | --- |
| Tabs and navigation | Clear active, dirty, hover and keyboard focus states. Reveal close on focus as well as hover. Show a drag destination and keep the active tab in view. | [ ] Open, reorder, cancel, switch and close among many long, duplicate names. Preserve focus, history and saved plugin tabs on restart. No window drag from a tab. |
| Files and panels | Distinguish selection from the open document, valid drop from refusal, copy from move. Retain context through rename, undo and pane changes. | [ ] Multi-select across scrolling, drag between panes, drop into a note, cancel, undo and recover a failed operation. Repeat with Navigator in place of Files. |
| Writing | Tune line length, spacing, title, properties and heading hierarchy together. Keep the selection toolbar, slash menu, links and embeds out of the way of the text being edited. | [ ] Test a filename identical to the first heading without rewriting either. Type with IME, edit a table, callout and fenced block, undo and switch to read-only. No decoration over prose. |
| Menus, pickers and dialogs | Open at the invoking control, place within the window, accept input immediately. Back/Escape dismisses the innermost layer and restores focus. | [ ] Keyboard-only and pointer flows agree at all four window edges, at zoom and with long translated labels. No click through on dismissal. |
| Home and switching | Give New, Open, recent and already-open workspaces clear destinations. Distinguish loading, empty, missing and failed. | [ ] First launch, missing recent, slow open, failed restore and focusing a minimized workspace all leave a next action. No empty shell or flash of the wrong theme. |
| Saving and feedback | Keep routine success quiet. Put pending, conflict, blocked and retry beside the affected work. Reserve interruptions for decisions or risk of loss. | [ ] Failed save stays dirty and retryable. Partial group edits identify what changed and retain Undo. An idle optional tool, e.g. Git outside a repository, doesn't repeatedly interrupt writing. |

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
- [ ] Build the chosen default and a structurally different rail layout using only the public format. Switch with a
  dirty note and a plugin view open. Same state and keyboard actions, no duplicate controls, drag space intact.
- [ ] Load old settings with radius zero, missing fonts, per-workspace colors and custom CSS. Reject malformed,
  incompatible and unusable layouts. A native recovery action and startup bypass restore stock styling without
  deleting personal work, even when custom CSS hides every in-app control.

## UX5: Settings and personalization without code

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
- [ ] Search for a plugin field in English and Chinese, jump to the exact row, change scope and return. Test a
  disabled plugin, locked setting, failed save and concurrent change while previewing. No silent overwrite.
- [ ] Mix the typography from one preset with another's layout, pin a palette, try all three switching policies,
  cancel, apply, restart and reset. Two workspaces can look different. A new user can finish without opening CSS.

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
- [ ] Export a visually authored theme, publish it to a disposable local release fixture, install on a clean profile,
  update, decline, roll back and uninstall. Test offline, interrupted write, changed source, unsupported version,
  unsafe CSS/assets and an untrusted workspace. The last good appearance and personal edits remain recoverable.
- [ ] An independent author can reproduce an official preset from the guide, with no private selectors or kernel edits.

## UX7: Commands and shortcuts

### Change
- Resolve available actions by stable command ID and current context. Native menus, palette, tooltips and Settings →
  Shortcuts should agree on label, availability and effective binding. Preserve existing defaults and plugin IDs.
  Separate editable commands from native editing keys and editor-local behavior. Avoid double dispatch.
- Discover by name, key or owner. Record, clear, reset and reassign. Explain overlapping contexts and reserved
  combinations before replacing anything. Remember a missing plugin's binding without firing it. Separate local
  bindings from the optional system shortcut. Keep a clickable way in when no key is assigned.

### Acceptance
- [ ] Rebind the palette and a plugin command, resolve a conflict, reload the plugin and restart. Old key stops,
  new key fires once, hints match. Exercise non-US keyboards, IME, text fields, CodeMirror, modal focus and native Undo.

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
- [ ] Without a mouse, find one of two identical headings, inspect its parent, go back, open the right passage,
  act on a selection, change a shortcut and return. Escape unwinds one level at a time and returns focus to the editor.
- [ ] Rapidly change a query during a slow search, rename/delete a hit, stop a provider and close the palette.
  No stale action, abandoned work or full list rendered. Repeat with plugins off and a pending viewer edit.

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
- [ ] Invoke outside Vertex with zero, one, then two open workspaces containing identical paths. Verify attribution,
  filtered results, correct target, foreign read denial, close during search, failure of one source and no stale previews.
  Closed workspace contents never appear. No model call or unrelated system action.
- [ ] Test shortcut conflicts, rebind, disable, repeated invocation, Escape, multiple displays, scaling and focus return
  on each platform. If registration is unavailable, explain it and retain the menu path.

## UX10: Optional background operation and launch at login

### Change
- Keep today's launch and close behavior unless the user opts in. Offer staying available after closing the last
  window and starting quietly at login. Make the relationship explicit: login without a visible window needs a
  reachable way to reopen Vertex. Provide Show, Settings and Quit from a native surface. No workspace opens just
  to serve the palette. An explicit file-open request still wins. A real Quit flushes work and releases the shortcut.
- Use a single app instance. Reconcile settings with actual OS registration; explain refusal or unsupported desktop
  environments. Never enable login, persistence or a system shortcut from a theme, workspace or plugin setting.

### Acceptance
- [ ] With a disposable OS profile, test opt-in, login, last-window close, reopen, file association, secondary launch,
  failed registration, disable and Quit. No duplicate processes, abandoned hotkeys, invisible unreachable app or lost
  session recovery. Verify rollback of OS changes. Never use the developer's login items for an automated test.

## Decisions proposed

| Decision | Default | Alternative and cost |
| --- | --- | --- |
| Default appearance | Keep today's shell until the UX1 comparison. | Choosing from static references alone hides interaction and reflow problems. |
| Layout freedom | Declarative arrangements of real components and named parts. Plugins own new behavior. | Arbitrary templates would make theme authors responsible for keyboard operation and trust. |
| Preset switching | Keep personal changes initially; let the user set a different policy. Preview before replacement. | Always applying a complete preset makes experimentation destructive. |
| Distribution | Explicit repository checks and staged updates. No automatic publishing or network activity. | A hosted gallery needs moderation and infrastructure before the package format is proven. |
| Desktop reach | On invocation, query open sessions only. App-wide features opt in per device. | A persistent global index duplicates private text, goes stale and broadens access. |
| Release evidence | Local checks plus independent OS workflows and native input evidence. | Cross-compilation alone cannot demonstrate dragging, focus, shortcuts or login behavior. |

## Order and checks

UX0 → UX1 → UX2 → UX3 → UX4 → UX5 → UX6 → UX7 → UX8 → UX9 → UX10. Start using the same named parts in
UX1–UX3; publish only what the two layouts prove. UX7 doesn't depend on theme distribution. Keep the default
usable throughout. A phase closes on observed behavior, not a screenshot, compile or proposed test.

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
