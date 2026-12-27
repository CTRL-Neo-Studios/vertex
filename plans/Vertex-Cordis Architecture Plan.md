# Vertex-Cordis Architecture Plan

Branch: `t32/refactor/vertex-cordis`, from `t32/refactor/plugins` at `514ba3b` (26 Dec 2026).
Status: proposed. The isolated feasibility experiment passed; no part of the migration has shipped. **R0 is next.**

**Vertex should let someone build their own workspace out of applications that extend one another.** A writing studio,
a task manager and a research workspace should be different choices of services and views, not forks of Vertex. Opening
a Markdown file should still work without configuring any of them.

Follows the [Plugin Architecture Plan](Plugin%20Architecture%20Plan.md). The reference is
[DeepSeek Harness's use of Cordis](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md),
particularly its [browser client](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/web-client.md).
The candidate is upstream [Cordis Core](https://github.com/cordiverse/cordis) (MIT), not DSH's
[modified distribution](https://github.com/deepseek-ai/deepseek-harness/blob/master/vendor/README.md).

## What exists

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
- [ ] Reproduce the experiment above, including a failed provider, a rejected late task and a workspace close while loading.
- [ ] Demonstrate that an installed plugin and a bundled plugin use the same service registry and the same Vue and
  CodeMirror instances. Report unsupported platforms explicitly. Keep the existing host if safe cleanup, normal boot or
  native enforcement requires a fork or a second activation system; review the evidence before R1.

## R1: Runtime and lifetimes

### Change
- Bind each activation to a Cordis execution with its own Vue effect scope. A session ends without stopping window-level
  services. Pass explicit ownership and cancellation to async work; registrations after `await` must use their owner,
  not whichever Vue scope happens to be current. Ignore late completion from a superseded execution.
- Cancel and drain registered work before releasing dependencies. Report a non-cooperating operation rather than hanging
  silently or claiming it stopped. Dispose listeners, timers, CSS, commands and window channels on failure as on removal.

### Acceptance
- [ ] Start Tasks before Furball, replace Furball, close and reopen the workspace, then stop Tasks. One feed at a time,
  no old reminders or watchers. Remove manual scope capture only when this passes with the real plugins.
- [ ] An activation that throws after registering a command leaves no command. A later rejection cannot fail its replacement.

## R2: Service contracts and dependencies

### Change
- Distinguish the installed plugin id from the capability it provides. Required capabilities gate activation; optional
  integrations live in child scopes and can come and go. Diagnose missing, incompatible, failed, duplicate and cyclic
  providers by name. Choose a single provider explicitly where only one may write; use registration lists for many.
- Publish type-only contracts independently of implementations. Start with Furball → Tasks, remove the copied declaration
  and correct the SDK docs. Define how a consumer detects an incompatible provider. Type events at the service that owns
  them, including ordering, error handling and whether a listener can change the result.

### Acceptance
- [ ] Required A → B and optional B → A work in either discovery order. Required cycles explain why they cannot run.
  A consumer rebinds once to a replacement without changing the consumer or teaching the host its feature name.
- [ ] A community developer can type-check against Furball's published contract without importing its executable code.

## R3: Vertex loader, trust and SDK cutover

### Change
- Retain `modules/core-plugins.ts`, the installed catalog, shared-module bridge and Vite preset. Adapt eligible entries
  once. Resolve manifest prerequisites and service availability without a second manual start order. Preserve lazy loads,
  translated errors and Settings' distinction between off, waiting, active, failed and restart required.
- Cut over the production host only after parity. Remove obsolete runtime code and update author docs, examples and
  compatibility checks together. If the contract breaks, reject incompatible versions visibly before executing them.

### Acceptance
- [ ] Test core, installed, workspace override and own-window loads. Off, untrusted, modified and incompatible entries
  don't execute. A failed optional feature doesn't prevent an ordinary note from opening. Recovery works after restart.
- [ ] Exercise real ACLs with the feature on and off. Changing a service provider cannot widen filesystem reach. Test a
  development reload and a failed update with unsaved work. No hidden second runtime remains after cutover.

## R4: Workspace, documents and incremental changes

### Change
- Move session service assembly out of `app/layouts/session.vue`. Provide a current document snapshot and a conditional
  edit against its revision. Include pending custom-viewer edits, not just mounted Markdown. Define editor undo versus
  grouped file undo. Preflight stale targets; if a later write fails, report and retain undo for every applied change.
- Provide ordered change batches with identity, old/new paths, revision and what changed (text, properties, links,
  unresolved targets). Include editor saves, other plugins, external changes and undo. Keep raw watcher notifications
  distinct. Let consumers discover text-backed and link-bearing formats without hardcoding `.md` and `.txt`.

### Acceptance
- [ ] Race a pending task rename with completion from Furball. Keep both changes or report a conflict without overwriting.
  Repeat with an unsaved note and a tag edit. Fail the second write of a group; the first remains recoverable.
- [ ] Navigator follows a moved folder without comparing the whole workspace. Graph updates a tag colour with tag nodes
  hidden, sees a `.task` link where enabled and doesn't rebuild topology for a prose-only save. Measure against R0.

## R5: Editor, commands and views

### Change
- Give each domain ownership of its registrations and disposal. Preserve existing panel/tab ids, focus, keyboard bindings,
  nested editor behaviour and error boundaries. Share a mapped source-block handle for focus, editability and replacement
  rather than making Stat Block and Bases find the editor through CSS selectors.

### Acceptance
- [ ] Remove and restore Stat Block in an open note without remounting the editor, changing text or losing undo. Verify
  dice, fences, slash insertion, callouts, table cells and canvas cards. A stale or read-only block cannot write a copy.
- [ ] Switching Files to Navigator leaves navigation and file commands usable in a narrow pane and after restart.

## R6: Persistence and application-wide work

### Change
- Keep simple preferences simple. Support conflict-aware updates for shared state. Separate device-local data, portable
  workspace records and disposable indexes. A failed initial read must not become permission to overwrite with defaults.
- Give cross-window work one authoritative owner. Use explicit typed messages with cancellation, readiness and close
  handling. Coordinate with the [App Plugins Plan](App%20Plugins%20Plan.md) before moving work into a hidden window.
  Keep privileged operations in Rust. Do not make private history travel by default.

### Acceptance
- [ ] Concurrent Navigator updates survive. Two workspaces don't suppress or duplicate each other's reminders. Closing a
  secondary window during startup leaves no listener or task behind. Reopening doesn't replay an old request.
- [ ] Prove recovery from a failed write and a locked store. Review selective Git inclusion separately with
  [Creative Writing](Creative%20Writing%20Plan.md): ignoring a tracked file doesn't remove its history or encrypt it.

## R7: Consumer migration and release checks

### Change
- Migrate callers with the capability they use, not all at the end. R7 closes remaining gaps. Inventory the 19 core
  layers, SDK, template, settings sample and independent plugins. Keep boundary, API, version and locale checks current.
  Retire workarounds only when the minimum supported Vertex version supplies their replacement.

### Acceptance
- [ ] Exercise Tasks' Bases layouts and Chat tools, Furball, Graph, Navigator and Stat Block as installed bundles. Test
  missing optional integrations, workspace overrides, changed permissions, upgrade and a restart with restored tabs.
- [ ] Compare startup, retained resources and index work with R0. Verify macOS, Windows and Linux separately before
  claiming parity. Keep the base release recoverable; no irreversible user-data migration or automatic SDK publication.

## R8: Runtime inspection and plugin authoring

Expose a read-only inventory from the actual contracts: active services, providers, consumers, lifetimes, events,
permissions and reasons for inactivity. Make it useful to developers and coding agents. Exclude file contents, secrets,
private prompts and credentials. Don't open a network listener or grant an agent permission to install code.

- [ ] Starting with the template and inventory, a developer can add an independent provider and consumer without a
  kernel edit, diagnose a missing dependency and replace the provider. A failed plugin names the responsible owner.

## R9: Workspace compositions

Start with the current default and a minimal composition. A workspace can select compatible installed services and
views under the existing trust rules. Show what would change before applying a composition. A missing service should
leave an understandable recovery path, not a blank workspace.

- [ ] Open two workspaces with different provider choices. Nothing crosses between them unless explicitly shared.
  Restore the default without losing files, settings, plugin data or saved layouts. No plugin is silently trusted.

## Order and limits

R0 → R1 → R2 → R3 is the runtime decision and cutover. R4–R6 address independent host deficiencies; Cordis alone
fixes none of them. R7 verifies the migration. R8 and R9 exercise the larger goal of a programmable workspace.
Each phase ends with checks for its changed contracts and consumers, and a real desktop smoke check where visible.
Record actual results and remaining limits under each phase as built.

[CW0](Creative%20Writing%20Plan.md) can run independently. Don't require a vector database, generic agent framework,
new package manager, Node sidecar or a rewritten editor. Start retrieval against the existing index. Make it a shared
service only if experiments and a second consumer justify it. Fictional continuity and prose decisions belong to Creative
Writing, not the runtime.
