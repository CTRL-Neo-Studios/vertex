# Vertex-Cordis Architecture Plan

Branch: `t32/refactor/vertex-cordis`, from `t32/refactor/plugins` at `514ba3b` (26 Dec 2026).
Status: **R0–R9 built (28 Dec 2026).** macOS desktop passed. R7 Windows and Linux cross-checks passed; native runs still required for parity. No registry or app release.

**Vertex should let someone build their own workspace out of applications that extend one another.** A writing studio,
a task manager and a research workspace should be different choices of services and views, not forks of Vertex. Opening
a Markdown file should still work without configuring any of them.

Follows the [Plugin Architecture Plan](Plugin%20Architecture%20Plan.md). The reference is
[DeepSeek Harness's use of Cordis](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md),
particularly its [browser client](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/web-client.md).
The candidate is upstream [Cordis Core](https://github.com/cordiverse/cordis) (MIT), not DSH's
[modified distribution](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/README.md).

## Starting point before R0

- Vertex already discovers core layers, validates manifests, loads installed bundles with shared Vue and CodeMirror
  modules, and checks imports between layers. Keep these. Bases takes layouts, Chat takes tools, Workflows takes nodes
  and AI takes features. A plugin can already define a new way to extend Vertex without changing the kernel.
- `app/utils/plugins/host.ts` starts plugins by id, owns Vue scopes and hands out one API per plugin. In `whenPlugin`,
  a delayed callback runs in the plugin's scope, not necessarily the session that asked. A promise rejection is handled
  by id, not by the execution that started it. Tasks captures a Vue scope for Furball and detaches its workspace store.
- `shared/plugin/resolve.ts` considers optional edges when ordering. With A optionally using B and B requiring A, visiting
  A first can place B first. The runtime can then refuse B. The layer boundary test checks imports, not every `ctx.use`.
- `app/layouts/session.vue` constructs the session API. Chat checks expected text and writes through a mounted editor;
  Bases and Tasks read disk; Navigator checks the buffer first. `session.editor.content` recognizes Markdown and text,
  not every `loadsText` viewer. A `.task` viewer can also have a pending edit before it emits text. `editNotes` writes
  sequentially and records undo after the loop. A late failure can leave earlier writes without their undo entry.
- Graph reconstructs its inputs on saves, Navigator still compares whole UUID/path maps to find moves, and Tasks watches
  modification times. Vertex now emits its own rename events, but an editor save isn't a `modify` event. Stat Block and
  Bases both locate source fences by walking `.cm-embed-widget` and `.cm-editor` elements.
- `ctx.data` replaces a whole JSON document per plugin and scope. Atomic replacement doesn't protect two windows doing
  read/modify/write. Navigator's device state and Tasks' reminder history are examples. Chat has its own native store.
- Furball and Tasks already type an independent community API by augmenting `PluginApis` on `@type32/vertex-plugin`.
  The consumer copies `src/api.ts`. The SDK docs saying this can't be typed are behind the implementation.

These are source observations and failure cases to reproduce, not measured data loss or performance regressions.

## Feasibility experiment (26 Dec 2026)

A temporary Nuxt 4.7.0 SPA used Vue 3.5.46, Vite 8.3.8, the installed rich editor 0.5.0 and `cordis@4.0.0-rc.16`.
It reused Vertex's community bundle loader and registries with a partial SDK adapter, a synthetic workspace and a
separate macOS Tauri 2.12.5 shell linked against the compiled Vertex kernel. No Node sidecar or Cordis patch.

- Nuxt generation, browser and native webview passed. Tasks 0.4.1 connected to Furball 0.1.0 after late activation,
  followed a changed task and reconnected after replacement. A second run removed Tasks' manual scope capture and
  detached store in a copy, type-checked and built it, and switched sessions without losing either plugin.
- A service consumer cancelled outstanding work, stopped its Vue watcher and released the provider in that order.
  An isolated provider didn't satisfy a different workspace's consumer. The typed service probe compiled.
- Stat Block 0.1.0 parsed inline dice, rolled, rendered a fence and inserted one from its slash item. Removing and
  restoring its contributions and reconfiguring the editor preserved the same view and text. The adapter removed CSS.
- The session grant allowed `settings_get` and denied `plugins_waiting_restart` before and after. This did **not** test
  revoking a grant. The native window is the permission boundary, not a Cordis context.

| Isolated measurement | Existing Vertex host | Cordis adapter |
| --- | ---: | ---: |
| Median activation, ms | 0.048 | 1.020 |
| Approximate retained heap, KiB | 55 | 397 |

Node 24.21.0, 19 synthetic plugins with a command, a watcher and a provided API each. Median of 80 starts after 20
warmups; heap delta after GC divided by 50 retained hosts. A Vite library entry exporting `Context` was 45,924 bytes
minified, 12,619 gzipped. Neither number is the cost of starting Vertex. The temporary harness was removed. No full
app, production vault, cross-platform, multi-window or long-running index measurement has been made.

## Decisions (proposed)

| Decision | Why and limit |
| --- | --- |
| Pin upstream Core at the tested release for R0. Keep Cordis-specific lifecycle calls behind the Vertex SDK. | Several APIs are experimental. Test upgrades explicitly. Don't vendor the DSH fork or take its Node loader, YAML configuration or HMR machinery without a demonstrated need. |
| One Cordis root per webview that runs plugins. Workspace, document and operation lifetimes belong to their owners. | Separate webviews cannot share JS objects. Isolate workspace-local services; bridge only explicit native operations and messages. Don't start the same background writer in every window. |
| Vertex decides which code may load; Cordis decides when services are available. | Keep manifest validation, versions, window eligibility, enabled state, trust, bundle pins and native grants ahead of code execution. Don't run two competing activation graphs. |
| Use direct service calls for operations, typed events for observations and explicit interception points. | Each domain owns its contracts. A plugin cannot override a native denial, a trust check or a stale-write refusal. No generic publish-everything bus. |
| Keep the existing SDK surface where it conveys the right semantics. | An intentional break gets a coordinated API/SDK major and migration of every shipped consumer. Don't maintain two hosts or promise compatibility with unsupported bundles. Preserve user files, settings, ids and layout references. |
| Runtime disposal and permission revocation are separate. | Keep restart-required behaviour where Tauri retains grants or cleanup isn't proven. Never tell the user a privilege has been withdrawn when it hasn't. Installed code in the same webview isn't sandboxed. |
| Default composition first. | Keep Nuxt, Vue, CodeMirror, Rust and the current workspace format. Replacement must solve a real use case. Workspace configuration cannot install, trust or execute arbitrary code, or enable inference spending by itself. |

## R0: Reproducible baseline and decision to proceed

### Change
- Save a repeatable, isolated comparison using the actual host and the candidate. Use a scratch vault, separate app
  identity and local plugin bundles; no personal files, keychain entries, network inference or publishing. Record tool
  versions, fixture sources and commands. Keep only the useful regression cases, not a second demo application.
- Run through normal Vertex boot, including plugin discovery, Settings and a session. Compare the same enabled set on
  the base branch and candidate: cold/warm time to usable window, startup JS including static imports, heap after open
  and close, and repeated provider replacement. Distinguish framework cost from plugin work.

### Acceptance
- [x] Reproduce the experiment above, including a failed provider, a rejected late task and a workspace close while loading.
- [x] Demonstrate that an installed plugin and a bundled plugin use the same service registry and the same Vue and
  CodeMirror instances. Report unsupported platforms explicitly. Keep the existing host if safe cleanup, normal boot or
  native enforcement requires a fork or a second activation system; review the evidence before R1.

### Results and limits (27 Dec 2026)

**Proceed to R1, not cutover.** No fork or second plugin scheduler was needed. Both trials used `createPluginHost`
for eligibility, activation and window state. In the candidate, the R0 adapter used
Cordis for service publication, optional bindings and scoped effects. This is not a replacement for the manifest
resolver. `whenPlugin` callbacks can now run asynchronously; R1 must account for that before changing SDK guarantees.

**One constraint changes R1:** closing a loading execution did not abort its signal before its initializer finished,
even after yielding an event-loop turn. Its consumer never ran, and the watcher and provider were released after
completion. Waiting for that signal *inside* initialization could therefore block shutdown. Keep setup synchronous.
Start cancellable work as a registered task after activation; cancel pending loads at the owner and ignore stale results.
Don't rely on `fiber.signal` alone for an unfinished setup.

**Historical inputs:** R3 retired the comparison adapter. The [runner](../scripts/cordis/run.mjs) now exercises
only the production host. The R0 measurements below used these inputs:

| Fixture | Local input used |
| --- | --- |
| Tasks 0.4.1 | `../vertex-plugin-tasks` source at checkout `8b5abea`; type-checked and built twice in scratch |
| Furball 0.1.0 | `../vertex-plugin-furball/dist` (checkout `fdaa76a`, `main.js` SHA-256 prefix `d0bb4058c46b`) |
| Stat Block 0.1.0 | `../vertex-plugin-stat-block/dist` (checkout `abbab20`, `main.js` SHA-256 prefix `38143fa86aff`) |
| Witness | [Installed entry](../scripts/cordis/witness.js) comparing the Bases API and shared module identities |

R0 archived `514ba3b` for both variants, installed `cordis@4.0.0-rc.16` in scratch, type-checked the adapter and
lifecycle probe, generated each Nuxt SPA and served it over loopback to a debug Tauri build. Each variant got a
fresh app identifier. `src-tauri/target/r0` is a separate reusable Cargo cache: Tauri permission lists embed
absolute paths. No real workspace, keychain operation, model call or publication was part of the procedure.

Measured on macOS 27.0.1 arm64, Node 24.21.0, Bun 1.5.0, Rust/Cargo 1.94.0, Tauri 2.12.5, Nuxt 4.7.0, Vite 8.3.8,
Vue 3.5.46 and editor 0.5.0. Five launches passed. The stock comparisons had the same 21 active session plugins after
enabling Furball. Git and Now Playing were off. The fifth launch used the simplified Tasks copy, not included in timings.

| Desktop checkpoint (ms) | Base cold | Candidate cold | Base warm | Candidate warm |
| --- | ---: | ---: | ---: | ---: |
| Process launch to Home ready report | 1,185 | 1,187 | 504 | 527 |
| Home from navigation | 237 | 239 | 222 | 231 |
| Settings → Plugins from navigation | 241 | 249 | 239 | 248 |
| Session to restored note with localized block from navigation | 559 | 599 | 544 | 584 |

Cold means the first launch of that executable and identity, warm its immediate relaunch, not a flushed OS cache.
Home waits for an enabled button and two animation frames. Settings waits for installed rows. The session includes
indexing two Markdown files and mounting the editor. One pair per variant; the 40 ms higher session time in both
samples warrants remeasurement at cutover, not a conclusion about Cordis alone.

| Measurement | Base | Candidate |
| --- | ---: | ---: |
| Entry and transitive static JS, bytes | 706,194 | 744,276 |
| Same JS, gzip bytes | 238,818 | 251,009 |
| Synthetic activation including session, median ms | 0.048 | 0.823 |
| Open heap delta, median bytes | 73,472 | 416,176 |
| Closed heap delta, median bytes | 0 | −1,376 |

Both builds include instrumentation. JS counts each static module once, not lazy plugin downloads. The separate
Node probe used 19 synthetic plugins with one service, command and session watcher
each. It times 80 starts after 20 warmups, then measures 11 fresh hosts separately before opening, while open and
after disposal with forced GC. The small negative delta is GC noise, not a saving. This isn't webview heap, total
desktop memory or proof of no leaks.

- The installed witness and bundled Bases Map received the same Bases object. Vue `ref`, CodeMirror `EditorState`
  and `EditorView` matched by identity. Real task changes reached the late Furball feed on both variants.
- In a scratch Tasks copy without scope capture or a detached store, withdrawing and re-providing Furball's API
  20 times took 9 ms. One feed remained (21 adds, 20 removals). Leaving the session removed it. Reopening the same
  scratch workspace in that webview showed the new title with one feed (22 adds, 21 removals).
- The typed lifecycle probe separately switched distinct providers. A failed provider
  left no service. An isolated consumer stayed pending. Active work cancelled and drained before watcher cleanup and
  provider release. A rejection from the old task left the new workspace active.
- Stat Block's parser, dice and slash insertion ran on both. The candidate's test-only detach and reapply removed CSS,
  registrations and rendered output, then restored the block without changing the view or document text. This does not
  enable hot unloading in Vertex. Settings could query restart state; the session could read settings but could not
  query restart state before or after the exercise.

Windows, Linux, packaged release timing, native grant revocation and prolonged use remain untested. The runner is
macOS-only. R0 doesn't establish safe unloading for arbitrary plugins or change any production dependency.

## R1: Runtime and lifetimes

### Change
- Bind each activation to a Cordis execution with its own Vue effect scope. A session ends without stopping window-level
  services. Pass explicit ownership and cancellation to async work; registrations after `await` must use their owner,
  not whichever Vue scope happens to be current. Ignore late completion from a superseded execution.
- Cancel and drain registered work before releasing dependencies. Report a non-cooperating operation rather than hanging
  silently or claiming it stopped. Dispose listeners, timers, CSS, commands and window channels on failure as on removal.

### Acceptance
- [x] Start Tasks before Furball, replace Furball, close and reopen the workspace, then stop Tasks. One feed at a time,
  no old reminders or watchers. Remove manual scope capture only when this passes with the real plugins.
- [x] An activation that throws after registering a command leaves no command. A later rejection cannot fail its replacement.

### Results and limits (27 Dec 2026)

The [host](../app/utils/plugins/host.ts) still chooses eligible entries and their start order. One Cordis root per
window now owns their executions. Each session or provider callback depends on both the caller and the service it
uses. The [SDK lifetime](../packages/vertex-plugin/docs/context.md#lifetimes) lets work re-enter its Vue scope after
an `await`. Cancellation is cooperative: a task still draining after five seconds logs a warning; Vertex doesn't
force it to finish or release dependencies underneath it. Entry imports have a separate cancellation signal.
An import already evaluating cannot be interrupted, but a superseded result won't start the plugin or install CSS.

The R1 trial took the working Vertex and Tasks sources, including new non-ignored files, with
the other R0 fixtures and isolation. Both that trial and the pinned R0 comparison passed
on macOS arm64. R1 uses the actual host, not the R0 adapter. Its internal stop operation isn't a Settings switch:
turning off a plugin still requires a restart. No native grants changed.

- Tasks started first. The agenda showed the edited title in two successive native window opens. Twenty real Furball
  bundle replacements each removed the old feed before registering the new one. Reopening the workspace created one
  new feed; stopping Tasks left 22 registrations and 22 removals, no Tasks commands, file type or CSS. Accelerated
  reminder polls stopped and invalidating the old store's reactive input no longer caused reads. No OS notification
  was sent. Tasks no longer captures a Vue scope for Furball or creates a detached workspace store.
- Teardown now removes the original session by its saved id before awaiting cleanup. Looking up its id on the changed
  route had left the path occupied and the reopened workspace stuck on Loading.
- Stat Block detached and returned with the same editor and text. The shared module, Bases and native permission
  checks from R0 passed. Disposing a window channel disconnects that handle, not other handles to the same window.
- 41 focused Vertex tests passed, including failure rollback, stale completion, pending imports, slow shutdown and
  channel races. Changed-file lint, SDK typecheck/build, Tasks typecheck/build and 14 Tasks lifecycle, query and
  document tests passed. Two unrelated checks aren't green on the normal clock and dependency set: Nuxt typecheck
  reports seven errors in `@type32/latex2vue`; one `due.test.ts` recurrence case uses a November fixture while
  `dueNow` selects occurrences around today. Both due tests passed with the clock set to 18 Nov 2026.
- Windows, Linux, forced termination and third-party plugins outside the fixture set weren't exercised. R2 still owns
  service contracts and mixed optional/required ordering; R3 owns release compatibility and loader cutover.

## R2: Service contracts and dependencies

### Change
- Distinguish the installed plugin id from the capability it provides. Required capabilities gate activation; optional
  integrations live in child scopes and can come and go. Diagnose missing, incompatible, failed, duplicate and cyclic
  providers by name. Choose a single provider explicitly where only one may write; use registration lists for many.
- Publish type-only contracts independently of implementations. Start with Furball → Tasks, remove the copied declaration
  and correct the SDK docs. Define how a consumer detects an incompatible provider. Type events at the service that owns
  them, including ordering, error handling and whether a listener can change the result.

### Acceptance
- [x] Required A → B and optional B → A work in either discovery order. Required cycles explain why they cannot run.
  A consumer rebinds once to a replacement without changing the consumer or teaching the host its feature name.
- [x] A community developer can type-check against Furball's published contract without importing its executable code.

### Results and limits (27 Dec 2026)

- One API per activation, now addressable by a [service key](../packages/vertex-plugin/docs/package.md#pluginjson)
  instead of the installed id. A plugin id still owns settings, grants, resources and plugin prerequisites.
  `provides: "companion@1"` promises that exact API major during synchronous setup. Only required edges order startup.
  Optional ones subscribe in Cordis child scopes. An incompatible optional service leaves the consumer active.
- Enable just one provider per service name in a window. Overlapping enabled claims block startup rather than
  choosing by order. A provider still running until restart retains its slot. For many contributors the selected
  service owns a registration list, as with Furball's sources. Settings distinguishes window-specific problems
  and optional warnings. It predicts other windows from manifests, not their live execution failures.
- Furball's `api/` is the standalone `@type32/vertex-furball-api` package. Tasks imports its types, not a copy or
  the provider. `onNudge` observes an already committed message, in registration order, with no veto. Throws and
  rejected promises are logged independently. The [SDK example](../packages/vertex-plugin/docs/context.md#other-plugins)
  covers the explicit SDK type import needed to make declaration merging independent of consumer import order.
- Both plugins use the local SDK preset while unreleased. Build `packages/vertex-plugin` after Nuxt preparation,
  then run `bun install --frozen-lockfile` in both siblings. Tag workflows use pinned sibling checkouts (see each
  README). Workflow YAML and revision guards were checked locally, not on GitHub. No npm publication or tagging.
- 95 focused Vertex tests, 14 Tasks tests and the Furball event test passed. Changed-file lint, SDK typecheck/build,
  both plugin typechecks/builds and the five pinned R0 desktop launches passed. R0 now builds Furball at `fdaa76a`
  in scratch instead of assuming the working `dist/` still contains the original bundle.
- The desktop runner also covers R2. It packed `index.d.ts` and `package.json` only, compiled an
  independent contract-first consumer and Tasks against that archive, and checked no runtime contract import.
  In macOS Tauri, Settings displayed Furball's `companion@1` versus Witness's optional `companion@2`; Witness
  stayed active. Tasks rebound once per replacement (20), then ended with 22 feeds registered and 22 removed.
  Switching between different provider ids and both mixed-edge discovery orders passed in the host tests.
- Nuxt typecheck still reports seven errors in `@type32/latex2vue`. Windows, Linux and release upgrades were not
  exercised. Version keys are promises, not runtime inspection of a provider's implementation or a security boundary.

## R3: Vertex loader, trust and SDK cutover

### Change
- Retain `modules/core-plugins.ts`, the installed catalog, shared-module bridge and Vite preset. Adapt eligible entries
  once. Resolve manifest prerequisites and service availability without a second manual start order. Preserve lazy loads,
  translated errors and Settings' distinction between off, waiting, active, failed and restart required.
- Cut over the production host only after parity. Remove obsolete runtime code and update author docs, examples and
  compatibility checks together. If the contract breaks, reject incompatible versions visibly before executing them.

### Acceptance
- [x] Test core, installed, workspace override and own-window loads. Off, untrusted, modified and incompatible entries
  don't execute. A failed optional feature doesn't prevent an ordinary note from opening. Recovery works after restart.
- [x] Exercise real ACLs with the feature on and off. Changing a service provider cannot widen filesystem reach. Test a
  development reload and a failed update with unsaved work. No hidden second runtime remains after cutover.

### Results and limits (27 Dec 2026)

Vertex still selects eligible manifests and explains conflicts and cycles. It no longer builds a start order.
One Cordis component per eligible entry waits for its required services **before import**. Independent imports
can finish in either order. The R0 comparison adapter and its standalone probes are retired. The SDK stays at
`apiVersion: 1`; neither Cordis nor a new runtime entry point is required in installed bundles.

**Repeat:** on macOS/APFS as a non-root user, build the local SDK after Nuxt preparation, install dependencies
in the Tasks and Furball siblings, have the Stat Block sibling built and Rust crates cached, then run
`node scripts/cordis/run.mjs`. The runner uses scratch copies of the working sources, a separate app identifier,
a temporary workspace and the real Tauri ACL. All three launches passed on macOS arm64:

- An untrusted workspace ran global Tasks, not its own copy. Switching Tasks off showed the restart badge.
  On the next launch the notification command was denied until Tasks was enabled. After acceptance only workspace
  Tasks ran, including in its agenda window. An altered pin and an unsupported API never executed. The changed-copy
  warning appeared after mount. Both Tauri and the kernel denied reads outside the workspace across updates.
- A folder rebuild preserved an edit made during the reload event. The next update met a read-only note: reload
  stopped, the new edit remained in the editor, and Retry saved it when the file became writable. The replacement
  provider then threw. Its required consumer wasn't evaluated; the optional consumer and ordinary note stayed usable.
  Settings also showed distinct failed, waiting and optional integration messages.
- After repairing the provider while stopped, reopening the saved workspace restored both edits and activated its
  dependent. The packed contract, shared modules, two agenda opens, 20 Furball replacements, balanced cleanup and
  Stat Block editor checks from R1/R2 passed.

**Checks:** 144 focused Vitest cases, 31 kernel and four app ACL tests, changed-file ESLint, SDK typecheck/build,
template typecheck, Tasks and Furball typechecks/builds and Nuxt generation passed. `bun run typecheck` still reports
only the seven pre-existing `@type32/latex2vue` diagnostics.

**Limits:** discovery hashes bundle bytes even for disabled installs; importing and evaluating them stays lazy.
Failed file replacement or pin persistence restores the previous installation; a later JavaScript setup failure
doesn't roll back a completed installation. A changed live permission set requires restart. This remains a shared
webview, not a sandbox. A mounted plugin viewer can hold private edits, so reload waits for the user to save and
leave it; R4 owns the viewer buffer contract. No Windows, Linux, release signing or registry publication tested.

## R4: Workspace, documents and incremental changes

### Change
- Move session service assembly out of `app/layouts/session.vue`. Provide a current document snapshot and a conditional
  edit against its revision. Include pending custom-viewer edits, not just mounted Markdown. Define editor undo versus
  grouped file undo. Preflight stale targets; if a later write fails, report and retain undo for every applied change.
- Provide ordered change batches with identity, old/new paths, revision and what changed (text, properties, links,
  unresolved targets). Include editor saves, other plugins, external changes and undo. Keep raw watcher notifications
  distinct. Let consumers discover text-backed and link-bearing formats without hardcoding `.md` and `.txt`.

### Acceptance
- [x] Race a pending task rename with completion from Furball. Keep both changes or report a conflict without overwriting.
  Repeat with an unsaved note and a tag edit. Fail the second write of a group; the first remains recoverable.
- [x] Navigator follows a moved folder without comparing the whole workspace. Graph updates a tag colour with tag nodes
  hidden, sees a `.task` link where enabled and doesn't rebuild topology for a prose-only save. Measure against R0.

### Results (27 Dec 2026)

`useSessionContext` assembles the [session services](../packages/vertex-plugin/docs/session.md). Tasks, Navigator,
Bases and Chat use current snapshots and conditional edits. One mounted Markdown edit uses editor undo unless the
caller requests Files undo. A group checks all targets first, reports the failing uuid and applied subset, and keeps
one Files undo step even after a later failure. `index.onChange` publishes ordered committed changes separately from
raw paths. Capabilities follow the viewer and registered link extractors.

All five isolated macOS launches passed (`node scripts/cordis/run.mjs`, with the local SDK built and installed in
Tasks, Furball, Navigator and Graph). The real task viewer's pending title, completion and link survived closing the
tab. Navigator's tag on unsaved Markdown undid and redid independently of typing. Graph showed the `.task` edge,
updated the hidden-tag colour and kept the same graph on a prose save. An external edit invalidated a group before
its first write. A read-only second file then failed after the first write; Files undo restored the first. Navigator's
selection and pin followed the moved folder. The probe saw ten ordered batches, including the folder and its two
children in one. The earlier reload, ACL, trust, provider replacement and workspace reopen checks also passed.

The first two launches use R0's two notes and 21 active plugins. One cold/warm pair per build, not a distribution.
Cold launch took longer; the session checkpoint was lower than the R0 candidate. Instrumentation and host versions
differ, so neither difference isolates the cost of the document changes.

| Checkpoint (ms) | R0 base cold | R0 candidate cold | R4 cold | R0 base warm | R0 candidate warm | R4 warm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Process launch to Home ready report | 1,185 | 1,187 | 1,406 | 504 | 527 | 506 |
| Home from navigation | 237 | 239 | 222 | 222 | 231 | 190 |
| Settings → Plugins from navigation | 241 | 249 | 274 | 239 | 248 | 262 |
| Session to restored note with localized block | 559 | 599 | 562 | 544 | 584 | 560 |

Entry and transitive static JS: 759,463 bytes, 256,243 gzip (R0 candidate: 744,276 and 251,009). Separately,
`bun run bench` in Graph compared 20 prose saves over 1,000 entries on Bun 1.5.0. Graph `84b0cfb` took 20.292 ms
with 20 scans and rebuilds; the current handler took 0.025 ms with neither. This measures the plugin's data path,
not drawing, disk I/O or an R0 desktop Graph benchmark.

196 focused Vertex tests and 48 plugin tests passed. SDK and four plugin typechecks/builds, changed-file ESLint
and Nuxt generation passed. App typecheck still reports the seven existing `latex2vue` diagnostics.

Limits: conditional edits aren't an OS-level compare-and-swap. An external program can race the final read and
write. A viewer with private state must register its buffer; reload still defers for unregistered plugin viewers.
Structural watcher events retain the existing self-write window. No Windows, Linux or packaged release test.

## R5: Editor, commands and views

### Change
- Give each domain ownership of its registrations and disposal. Preserve existing panel/tab ids, focus, keyboard bindings,
  nested editor behaviour and error boundaries. Share a mapped source-block handle for focus, editability and replacement
  rather than making Stat Block and Bases find the editor through CSS selectors.

### Acceptance
- [x] Remove and restore Stat Block in an open note without remounting the editor, changing text or losing undo. Verify
  dice, fences, slash insertion, callouts, table cells and canvas cards. A stale or read-only block cannot write a copy.
- [x] Switching Files to Navigator leaves navigation and file commands usable in a narrow pane and after restart.

### Results (28 Dec 2026)

Editor, commands and views own their registrations. Scope shutdown and explicit removal release each contribution
once, including when a component outlives its plugin. Panel and tab ids are unchanged. Stat Block and Bases use
[the source handle](../packages/vertex-plugin/docs/context.md#ctxeditorcodeblock) on the existing editor 0.5.0.
It follows the mounted widget, checks the current parsed fence and refuses stale or read-only actions.

`node scripts/cordis/run.mjs` passed all five isolated macOS launches. Build the SDK and install it in the five
sibling projects (Tasks, Furball, Graph, Navigator and Stat Block) first. The probe builds the plugins in scratch
copies. Checks included:

- The same note editor, text, focus and selection survived Stat Block removal and restoration. Undo and redo of
  the slash insertion still worked. A failing installed renderer showed its own named error inside the editor.
- Dice rolled in the note, a callout, a table cell and a canvas card. Focus and replacement targeted the second
  of two identical blocks after text shifted. Stale handles, a callout and a display card refused edits. The
  editable card saved its changed block and returned to read-only display.
- At 192 px, Navigator opened a folder by keyboard, created a note and ran Open, Rename and Cmd+Z. After restart
  with Files off, the pane and selected folder returned. Back restored focus to the folder. Open, Rename and
  Cmd+Z worked again without changing the original note. The earlier lifecycle and workspace probes also passed.

93 focused Vertex tests, six Stat Block tests and 16 Navigator tests passed. SDK and plugin builds and typechecks
passed. ESLint reported the existing `RichText` prop warning, no errors. App typecheck remains blocked by the seven
existing `latex2vue` diagnostics. No Windows, Linux or signed release check. Test-only detach does not change the
restart policy for disabling an installed plugin.

## R6: Persistence and application-wide work

### Change
- Keep simple preferences simple. Support conflict-aware updates for shared state. Separate device-local data, portable
  workspace records and disposable indexes. A failed initial read must not become permission to overwrite with defaults.
- Give cross-window work one authoritative owner. Use explicit typed messages with cancellation, readiness and close
  handling. Coordinate with the [App Plugins Plan](App%20Plugins%20Plan.md) before moving work into a hidden window.
  Keep privileged operations in Rust. Do not make private history travel by default.

### Acceptance
- [x] Concurrent Navigator updates survive. Two workspaces don't suppress or duplicate each other's reminders. Closing a
  secondary window during startup leaves no listener or task behind. Reopening doesn't replay an old request.
- [x] Prove recovery from a failed write and a locked store. Review selective Git inclusion separately with
  [Creative Writing](Creative%20Writing%20Plan.md): ignoring a tracked file doesn't remove its history or encrypt it.

### Results (28 Dec 2026)

[Store updates](../packages/vertex-plugin/docs/config.md#data) use a content revision and one Rust compare/write
step across webviews. Only a stale revision retries the transform. Existing JSON layouts stay intact. Simple
preferences still use config or whole-value replacement. Failed reads don't authorize writes from defaults;
settings, trust and session state publish only after a successful save. Navigator shares portable pins and
presentation, keeps device state local and rebuilds previews in memory. Feedback and reminder claims stay outside
the workspace. No history was moved.

[Secondary windows](../packages/vertex-plugin/docs/context.md#ctxwindowsdefine-ctxwindowsopen-ctxwindowsisopen)
have a native instance id, typed channels, readiness and cancellation. The workspace session owns the agenda
and companion actions; Rust routes messages and rejects obsolete targets. No hidden-window scheduler, new grant
or new native command. The [App Plugins Plan](App%20Plugins%20Plan.md) still requires A0 before changing ownership.

`node scripts/cordis/run.mjs` passed five isolated macOS launches. In addition to R5's siblings, install the local
SDK in the settings sample. The trial built scratch copies of all six plugins.

- Forced stale Navigator writes from two clients: both pins and both device changes survived. An exclusive lock
  and then a non-writable parent directory left the original records intact. Both recovered in the same window.
- Settings showed a malformed milestone file, retained the recovered milestone when adding another, and kept the
  other feedback entry when one of two concurrent reports was removed. No real keychain access or model calls.
- Closing Tasks before readiness cancelled a pending post, released both listeners and left no stale send.
  Two fresh openings each received one current agenda. Furball's desktop received the current task.
- Tasks tests raced observers with identical task ids and due times across workspace roots. The desktop probe
  separately counted one notification across two sessions of the same workspace, intercepted before OS delivery.
  Reminder claims precede delivery: a crash or delivery failure after a claim can skip that reminder. Legacy
  unscoped claims are retained but not applied to arbitrary workspaces.
- [Creative Writing CW2](Creative%20Writing%20Plan.md#cw2-directions-alternatives-and-durable-history) records
  the separate Git review. A disposable repository confirmed that a new ignore rule excludes untracked records
  but leaves previously tracked contents intact. No changes to workspace Git policy or encryption.

173 focused Vertex tests, 51 Rust tests and 51 plugin tests passed. Two additional recurrence tests passed with
their 18 Nov 2026 fixture clock. SDK and affected plugin typechecks and builds passed. ESLint had no errors and
four existing Chat template warnings. App typecheck still reports the seven existing `latex2vue` diagnostics.
File locks are advisory, not distributed synchronization. No Windows, Linux or signed release checks.

## R7: Consumer migration and release checks

### Change
- Migrate callers with the capability they use, not all at the end. R7 closes remaining gaps. Inventory the 19 core
  layers, SDK, template, settings sample and independent plugins. Keep boundary, API, version and locale checks current.
  Retire workarounds only when the minimum supported Vertex version supplies their replacement.

### Acceptance
- [x] Exercise Tasks' Bases layouts and Chat tools, Furball, Graph, Navigator and Stat Block as installed bundles. Test
  missing optional integrations, workspace overrides, changed permissions, upgrade and a restart with restored tabs.
- [x] Compare startup, retained resources and index work with R0. Keep the base release recoverable; no irreversible
  user-data migration or automatic SDK publication.
- Verify separately before claiming parity:
  - [x] macOS arm64: native tests and ten isolated desktop launches.
  - [x] Windows x64: workspace and test targets cross-checked. Native execution not verified.
  - [x] Linux x64: workspace and test targets cross-checked. Native execution not verified.

### Consumer inventory (28 Dec 2026)

Development versions: Vertex `1.0.0-beta.2`, SDK `1.9.0-beta.1`, API **1**. A minimum of `1.0.0` also admits
beta.1, which lacks the new capabilities. The six migrated bundles now name beta.2 explicitly. The template and
the install fixture still use their published SDK ranges. Existing JSON, service keys, view ids and tab kinds stay
unchanged. No SDK or plugin was published.

| Core layers (19) | Contracts checked |
| --- | --- |
| ai, ai-assistant, chat, workflows, mermaid | AI features, editor integration, Chat tool ownership, optional workflow and diagram APIs |
| bases, bases-map | Views, property edits and the map's required Bases API |
| files, palette, git | Workspace commands, navigation, optional AI and Chat integrations |
| backlinks, outgoing-links, outline, writers-tools | Index, editor, status and panel consumers |
| canvas, image, latex, yaml-form | Viewers, embeds and nested editing |
| now-playing | Core-only pane contribution and native media boundary |

| Independent checkout | Development bundle | Verification |
| --- | --- | --- |
| Tasks | 0.4.2 | Calendar and Timeline on real `.base` tabs, four Chat tools, viewer, agenda, reminders |
| Furball | 0.1.1 | Packed `companion@1` declarations, feed replacement and desktop window |
| Navigator | 0.1.1 | Narrow pane, Files off, keyboard commands, concurrent updates and persistence |
| Graph | 0.1.2 | Task links, hidden-tag colours, prose invalidation and restored view tab |
| Stat Block | 0.1.1 | Dice, source handles, nested editors, reload and undo |
| Settings sample | 0.1.1 | Milestone recovery; keychain example disabled in the trial |
| Template (`my-plugin`) | 0.1.0 | Typechecked and built against its locked SDK and the candidate's offline npm tarball |
| `text-vertex-plugin` (`test-vertex-plugin`) | 0.2.0 | Published SDK 1.7.0, install/update/downgrade fixture |

### Results and limits

`bun scripts/cordis/consumers.ts` inventories the real checkouts and checks manifests, installed SDK versions,
locales and per-window resolution. The core boundary check also covers literal service lookups and exact majors.
After Nuxt preparation and a local SDK build, run frozen installs in the eight siblings and
`node scripts/cordis/run.mjs` on macOS/APFS. The runner uses isolated app data and scratch plugin copies.

- The installed Tasks integrations survived withdrawal and restoration of Bases and Chat. The workspace inbox
  override selected `R7 Inbox.task`. List, add, update and delete ran through the Chat tools. All three writes
  required approval and were denied in Read mode. A retained tool is now refused after its registration is
  removed or replaced. No model call, approval UI, system notification or keychain access was needed.
- Five additional launches staged a local install through Settings, declined and accepted an upgrade adding
  `network`, downgraded and restarted. The earlier fixture is the test plugin with a different manifest and marker,
  not a historical binary. The old grant stayed in force until restart in both directions, and changed code was
  refused while pending. The file, Graph view and focus returned. The test checked native authorization with a
  rejected URL, without sending a request. The Markdown file was unchanged and no stage was abandoned.
- Recovery: retain the base app (`514ba3b`) and matching pre-cutover plugin packages independently. With Vertex
  closed, preserve app data and workspace `.vertex` folders before trying an upgrade. To roll back, restore the
  matching bundles and pins with the old app, then restart. The trial exercised plugin rollback, not a signed
  application downgrade. There is no data conversion or automatic SDK publish step.

| Desktop checkpoint (ms) | R0 base cold / warm | R0 candidate cold / warm | R7 cold / warm |
| --- | --- | --- | --- |
| Launch to Home | 1,185 / 504 | 1,187 / 527 | 1,270 / 570 |
| Home from navigation | 237 / 222 | 239 / 231 | 284 / 270 |
| Settings → Plugins | 241 / 239 | 249 / 248 | 279 / 281 |
| Session to restored note | 559 / 544 | 599 / 584 | 543 / 563 |

One cold/warm pair, the same two notes and 21 active plugins. Home and Settings were slower in this sample;
the restored session was faster than the R0 candidate. Both builds include instrumentation, not identical probes.

| Measurement | R0 base | R0 candidate | R7 |
| --- | ---: | ---: | ---: |
| Entry and transitive static JS (bytes) | 706,194 | 744,276 | 764,837 |
| Same JS gzip (bytes) | 238,818 | 251,009 | 258,178 |
| Median activation with session (ms) | 0.048 | 0.823 | 1.943 |
| Median open heap delta (bytes) | 73,472 | 416,176 | 766,464 |
| Median closed heap delta (bytes) | 0 | −1,376 | 12,704 |

`node --expose-gc scripts/cordis/metrics.mjs` used Node 24.21.0 and the R0 sampling scheme (19 plugins, 20
warmups, 80 activations, 11 heap samples). The larger active footprint is a cost. After disposal no fixture
command or watcher remained active. The residual heap delta is not proof of a leak or of leak-free operation.
These are Node measurements, not webview memory.

| Index fixture | R0 source | R7 |
| --- | ---: | ---: |
| Ingest 128 linked notes (median ms) | 1.090 | 1.251 |
| 20 prose edits (median ms) | 0.225 | 0.153 |
| Graph resolutions for those edits | 20 | 0 |
| Graph resolutions for one retarget | 1 | 1 |

R0 had no standalone index timing. The probe ran `514ba3b` and current index sources with the same dependencies,
alternating nine measured runs after three warmups. Counts were separate from timings. Excludes native reads,
watchers, plugin projections and painting. Initial indexing cost more; prose-only edits avoided graph resolution.

163 focused Vertex tests, 57 native tests and 73 independent plugin tests passed, plus two Tasks recurrence
cases with their 18 Nov fixture clock. Changed-file ESLint, SDK typecheck/build, Nuxt generation and `actionlint`
passed. App typecheck still reports seven existing `latex2vue` errors. The
[Desktop checks workflow](../.github/workflows/windows-check.yml) runs independent contract and native jobs on
Windows, Ubuntu and macOS without publishing. `actionlint` checked the workflow; it wasn't dispatched here.

**Cross-checks from macOS:** `cargo check --locked --workspace --all-targets --target <triple>` passed separately
for `x86_64-pc-windows-msvc` (Zig 0.17 for C, archive and resource compilation) and `x86_64-unknown-linux-gnu`
(temporary Rust 1.94 target, Zig, Debian 12 amd64 development headers and pkg-config metadata including GTK and
WebKitGTK). Linux reported one unused media method, `Ring::push`. No link, native test execution or desktop launch
on either target. Before claiming parity, run the native jobs and repeat the installed-bundle, permission-change,
upgrade, rollback and tab-restoration checks on both systems. The automated desktop runner is macOS-only.

### Upgrading from the public beta (1 Jan 2027)

0.2.0-beta.6 (`origin/main`) and the working tree were built and run one after the other on macOS with the same data, under
an app name, home folder and keychain of their own. First made-up data with every setting changed, then copies of the
user's own app data, his workspaces and single files.

**Carried over:** open windows and tabs, recents and pins, chats (also the password-protected ones in a workspace), API
keys, trust, every setting of User and of a workspace, a workflow, which ran. So does data from before the beta (absolute
paths, `openLastOpenedWindows`, `trustedWorkspaces`). 20 of his recents opened. Opening changed no file in any workspace.

**Found and fixed**

| What happened after the upgrade | Cause |
| --- | --- |
| Chat answered "unknown AI provider" until any setting was changed | Rust reads AI's providers at their new place. Since `0c4726e` the file only moves there with the next save |
| With a git program of one's own, no setting could be saved, and Settings didn't say so | The save looked like choosing that program anew, which needs the file dialog |
| `.cm-content { font-size: … }` in someone's own CSS did nothing | Vertex's rule for the note's text weighed more. It has no weight now |
| After a restart, a chat's tab was called "Untitled" and stood out of view | Its name didn't wait for the session. The strip scrolled before the theme's font had made the tabs wider |

The first two are one fix, `move_legacy` in `state.rs`. The last has nothing to do with upgrading.

**Going back to the beta resets settings.** Once the new version has saved any, the beta finds AI, git, canvas, file tree and
workflow settings missing and writes its defaults over them. Notes, chats, keys, theme and trust stay. So the first start
after updating keeps the old settings as `settings.before-1.0.json`, beside `settings.json`, and never replaces that copy. To
go back with them: quit Vertex, install the beta, and before starting it put the copy in `settings.json`'s place. In a
workspace used on both versions, the beta ignores the settings the new one has moved.

**Not checked:** Windows and Linux, the signed app replacing itself through the updater, the real keychain, a sidebar's
width (the beta forgets it at every quit).

## R8: Runtime inspection and plugin authoring

Expose a read-only inventory from the actual contracts: active services, providers, consumers, lifetimes, events,
permissions and reasons for inactivity. Make it useful to developers and coding agents. Exclude file contents, secrets,
private prompts and credentials. Don't open a network listener or grant an agent permission to install code.

- [x] Starting with the template and inventory, a developer can add an independent provider and consumer without a
  kernel edit, diagnose a missing dependency and replace the provider. A failed plugin names the responsible owner.

### Results and limits (28 Dec 2026)

- Workspace palette → **[Inspect plugin runtime](../packages/vertex-plugin/docs/start.md#inspect-the-running-window)**,
  or `globalThis.vertexPluginInventory()` in the window's inspector. A detached schema-1 snapshot shows live APIs,
  provider and consumer ids, advertised service events, execution scopes, pending tasks, manifest permissions,
  exclusions and structured dependency or failure reasons. A removed but still active provider stays visible.
  A consumer is an active declared dependency or live binding, not a log of calls. Permissions aren't a native
  grant audit. Event metadata is optional; the inspector neither enumerates service objects nor dispatches events.
- No runtime listener on the network, installation capability, settings, paths, note text, event payloads or
  exception messages in the snapshot. Review public identifiers before sharing. The local failure toast still
  names the plugin and shows the error. Startup failures now wait for the mounted app before displaying the toast.
- [Authoring trial](../scripts/cordis/authoring.mjs): four separate template copies used the packed SDK's
  [guide](../packages/vertex-plugin/docs/context.md#provider-and-consumer-from-the-template). The installed reader
  diagnosed a missing `greeting@1`, received one event and reply from `greeting-hello`, then one from
  `greeting-howdy` after a switch and restart. `greeting-broken` failed after offering its API: no service,
  a waiting reader, and the correct owner in both the snapshot and toast. No application change between providers.
- `node scripts/cordis/run.mjs` passed all 14 isolated macOS launches, including the palette, visible JSON,
  manual refresh, copy success and denial with the OS clipboard intercepted, Escape, private-value exclusions,
  installed Furball → Tasks and R7 upgrade/rollback. 173 focused Vertex tests and six Furball tests passed,
  as did changed-file ESLint, SDK and Furball typechecks/builds, template builds and Nuxt generation.
  App typechecking still reports seven existing `@type32/latex2vue` errors. No R8 Windows or Linux desktop test.

## R9: Workspace compositions

Start with the current default and a minimal composition. A workspace can select compatible installed services and
views under the existing trust rules. Show what would change before applying a composition. A missing service should
leave an understandable recovery path, not a blank workspace.

- [x] Open two workspaces with different provider choices. Nothing crosses between them unless explicitly shared.
  Restore the default without losing files, settings, plugin data or saved layouts. No plugin is silently trusted.

### Results and limits (28 Dec 2026)

- **[View → Workspace composition…](../packages/vertex-plugin/docs/trust.md#workspace-compositions)** is also in
  the palette and on the empty workspace page. Default removes only the composition. Minimal selects Files and
  the palette from the current session catalog, subject to trust. It isn't a rule for future installations.
  Panel buttons come from registered views in the saved layout; the preview never loads code to discover views.
- The preview shows plugin, provider and panel changes, declared permissions and dependency problems. Selecting
  a provider deselects competing claims in the draft. Required conflicts block a custom selection. Default can
  still restore a previously incomplete setup with a warning. A missing service leaves the editor and the View
  menu available. Panel masking is immediate; running plugins and their grants remain until restart.
- [Desktop trial](../scripts/cordis/compositions.mjs): Guest kept `greeting-hello` while Studio used
  `greeting-howdy` for the same reader. Cancel and a broken dependency left the live selection alone.
  Studio restarted into Minimal, returned to Default, and recovered with a missing provider and disabled
  palette. Both workspaces kept their notes, settings, plugin records and saved panel arrangements.
  Neither the untrusted enable request nor an unpinned bundle ran. Trust records were unchanged.
- Guest received zero Studio workspace settings or plugin-data notifications across six checkpoints.
  Both native read paths denied the other workspace's note and an outside file. Global settings and global
  plugin records remain shared by design. This is workspace scoping, not a sandbox for installed code.
- 170 focused Vertex tests, 40 kernel tests, four app ACL tests, changed-file ESLint, SDK typecheck/build,
  Nuxt generation and all 18 isolated macOS launches (`node scripts/cordis/run.mjs`) passed. App typechecking
  still reports seven existing `@type32/latex2vue` errors. No R9 Windows or Linux execution or packaged release.

## Order and limits

R0 → R1 → R2 → R3 is the runtime decision and cutover. R4–R6 address independent host deficiencies; Cordis alone
fixes none of them. R7 verifies the migration. R8 and R9 exercise the larger goal of a programmable workspace.
Each phase ends with checks for its changed contracts and consumers, and a real desktop smoke check where visible.
Record actual results and remaining limits under each phase as built.

[CW0](Creative%20Writing%20Plan.md) can run independently. Don't require a vector database, generic agent framework,
new package manager, Node sidecar or a rewritten editor. Start retrieval against the existing index. Make it a shared
service only if experiments and a second consumer justify it. Fictional continuity and prose decisions belong to Creative
Writing, not the runtime.
