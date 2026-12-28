# Config, data, secrets

| What | Where it lives | Use it for |
| --- | --- | --- |
| [Config](#ctxconfig) | The user's settings, `plugins.config.<id>`; a workspace's `.vertex/settings.json` for what it may override | What the user sets: options, filters, colours. |
| [Data](#ctxdataglobal-ctxdataworkspace) | A JSON document of the plugin's, for the app or for a workspace | What the plugin keeps: state, caches, per-folder notes. |
| [Secrets](#ctxsecretsget-ctxsecretsset-ctxsecretsdelete) | The system's keychain | Keys and tokens. |

## Config

### `ctx.config`

```ts
import {definePlugin} from '@type32/vertex-plugin'
import {computed} from 'vue'

interface Config {
    depth: number
    showTags: boolean
}

export default definePlugin<Config>({
    setup(ctx) {
        const depth = computed(() => ctx.config.value.depth)
        void ctx.config.set({depth: 3})
    },
})
```

- `value`: the config in this window, a workspace's overrides applied, every [schema](#the-schema) field checked and
  defaulted. Reactive: it follows the Settings window, other windows and a change of workspace settings.
- `set(patch, scope)`: writes paths inside the config (`{depth: 3}`, `{'colors.tags': '#f00'}`), `null` removing one.
  `scope` is `global` (default: the user's settings) or `workspace` (this window's workspace, for a path the manifest
  lets it override; anything else is refused).
- `overridden(path)`: whether this window's workspace overrides the path.

### The schema

Settings the Settings window draws from `plugin.json`, without running the plugin: the plugin needs no settings page
of its own. With one ([`ctx.settings.page`](context.md#ctxsettingspage)), the fields are at its top, on the same
page. A field's `default` is the config's default, so `ctx.config.value` has it too.

```json
"config": {
  "overridable": {"showTags": "workspace", "folder": "trustedWorkspace"},
  "schema": [
    {"key": "depth", "type": "number", "label": "plugins.hello.depth", "description": "plugins.hello.depthHelp", "default": 2, "min": 1, "max": 5},
    {"key": "showTags", "type": "switch", "label": "plugins.hello.showTags", "default": true},
    {"key": "folder", "type": "path", "kind": "folder", "label": "plugins.hello.folder", "default": ""}
  ]
}
```

| `type` | Value | Extra keys |
| --- | --- | --- |
| `switch` | `true` / `false` | |
| `text` | a string | `placeholder` |
| `color` | a CSS colour | `placeholder` |
| `number` | a number | `min`, `max`, `step` |
| `select` | one of the options' `value`s | `options: [{value, label}]` (labels are i18n keys) |
| `list` | a list of strings | `placeholder` |
| `path` | a workspace-relative path | `kind`: `file` or `folder` (its picker shows while a workspace's settings are edited) |

Every field has `key` (a path in the config: `depth`, `colors.tags`), `type`, `label` and `default`. `description` is
optional and one line: Settings cuts a longer one. `info`, optional too, is for what takes more to say (why, what's
sent, what an option costs): it opens from an info button beside the label. `label`, `description`, `info` and
options' labels are i18n keys of the plugin's, which `en.json` must have.

### Workspace overrides

A workspace can change some of the user's settings for itself, in its `.vertex/settings.json`, which travels with it.
`overridable` says which of the plugin's paths: `workspace` (any workspace) or `trustedWorkspace` (only once the user
trusts it: a path a stranger's vault shouldn't set, like a folder the plugin writes to). A path not listed is the
user's only. Settings shows the overridable ones while a workspace is edited, with Changed in this workspace and Use
global.

On a page of its own, a plugin edits its config through its `config` prop (`ScopedConfig`), which is the scope
Settings is editing ([a settings page](ui.md#vertexs-components)).

## Data

### `ctx.data.global`, `ctx.data.workspace`

Keep preferences in `ctx.config`. For records, each store is one small JSON document, read and written whole.

- `global` is on this device, in Vertex's data folder. Use it for recents and reminder history. Include the workspace
  identity in a key when two workspaces may have the same item. It isn't encrypted; use the keychain for secrets.
- `workspace` is portable (`.vertex/plugins-data/<id>.json`; `undefined` outside a workspace). Store only records
  intended to travel with this folder, like pins. Git or a sync tool may already track it.
- Keep disposable indexes and previews in session memory. Rebuild them from the original records when needed.

`get()` returns `undefined` when absent. Locked, unreadable or malformed JSON rejects; never treat a failed read as
an empty document. `set(value)` atomically replaces the document for single-writer data. After a failed read,
read successfully before calling `set`. `onChange` observes the latest committed value across windows, not a log
of every intermediate write. Its listener is removed with the calling scope or by the returned function.

For shared data, `update` reads the current record and asks Rust to commit only if its revision still matches:

```ts
const store = ctx.data.workspace
if (store) {
    const result = await store.update(current => {
        const colours = (current ?? {}) as Record<string, string>
        if (colours.projects === 'red') return undefined
        return {...colours, projects: 'red'}
    }, {signal: ctx.lifetime.signal})
    if (result.changed) console.log('Saved', result.value)
}
```

Pass a synchronous, pure function: it may run again after a concurrent write. Don't modify its argument or perform
side effects. Returning `undefined` skips the write. The result is `{changed, previous, value}` for the successful
attempt. I/O failures, invalid JSON, cancellation before submission and persistent contention reject; they don't
cause an unconditional write. Cancellation can't retract an already submitted write. This coordinates Vertex
windows in one process, not a sync protocol or a lock against arbitrary external editors.

## Secrets

### `ctx.secrets.get`, `ctx.secrets.set`, `ctx.secrets.delete`

Strings in the system's keychain (macOS Keychain, Windows Credential Manager), by name, the plugin's own: Vertex's
entries are `plugin:<id>:<name>`. `get` is `undefined` for a name with none. Needs the `secrets` permission.

```ts
await ctx.secrets.set('token', 'abc')
const token = await ctx.secrets.get('token')
```

## The network

### `ctx.http.fetch`

One GET from Vertex's native side, outside the webview's CORS rules, with the `Accept` header passed on. Redirects
come back unfollowed, the body stops past 2 MiB, and addresses on this computer or the local network are refused.
Needs the `network` permission.

```ts
const response = await ctx.http.fetch('https://api.example.com/items', {headers: {Accept: 'application/json'}})
const items = await response.json()
```

The webview's own `fetch` works too, under the web's rules: only from servers that allow it (CORS).

## Permissions

What a plugin may do beyond any window's own, in `plugin.json`'s `permissions`. The install dialog lists them; a call
the plugin hasn't asked for is refused.

| Permission | Grants |
| --- | --- |
| `network` | `ctx.http.fetch`. |
| `secrets` | `ctx.secrets`. |
| `files-outside-workspace` | Every file on the computer, in each window it runs in. Without it, a window reaches its workspace, the files the user picks in a dialog there, and the clipboard's. |
| `notifications` | `ctx.notifications.send`: system notifications, in each window it runs in. |
