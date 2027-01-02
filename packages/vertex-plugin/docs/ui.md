# UI

Everything a plugin draws (a view, a viewer, a tab, a code block, a settings page) is a `UiSlot`, given one of two
ways:

| | `mount(el, props)` | `component` |
| --- | --- | --- |
| What it is | A function that draws into `el` and returns what undoes it. | A lazily loaded Vue component that gets the props. |
| With | Anything: the DOM, a canvas, another framework, a library that wants an element. | Vue, Nuxt UI's components, Vertex's own (`/ui`). |
| Promise | Stable: the props are the contract's, and nothing else of Vertex's is involved. | Follows Vertex's Vue and Nuxt UI: a new major of Nuxt UI can break a template. |
| On a change of props | `mount` runs again, after what it returned has run. | Vue updates the component. |

Either way it draws inside an error boundary: what throws shows "{name} couldn't draw this" in its place, with the
error, and the rest of Vertex goes on.

```ts
ctx.views.panel({
    id: 'hello-canvas',
    label: 'plugins.hello.canvas',
    icon: 'i-lucide-chart-scatter',
    defaultArea: 'bottom',
    mount(el, {session}) {
        const canvas = el.appendChild(document.createElement('canvas'))
        canvas.dataset.files = String(session.index.files().length)
        return () => canvas.remove()
    },
})
```

## Vue

A component loader is `() => import('./View.vue')`, or a component made on the spot when it needs `ctx`:

```ts
import {h} from 'vue'
import View from './View.vue'

ctx.views.panel({
    id: 'hello',
    label: 'plugins.hello.view',
    icon: 'i-lucide-hand',
    defaultArea: 'right',
    component: async () => ({render: () => h(View, {ctx})}),
})
```

A view's component gets the point's props (`PanelViewProps`, `ViewerProps`…) as props; one made with `h` gets what it
passes. `vue` is Vertex's own copy, so `ref`, `computed`, `watch`, `provide` and `inject` work with Vertex's, and
what's reactive in the contract (`ctx.i18n`, `ctx.config.value`, `session.index`) is reactive in a template.

## Nuxt UI

Vertex is drawn with [Nuxt UI](https://ui.nuxt.com) v4, and a plugin's templates have every one of its components by
name, as Vertex's do:

```vue
<script setup lang="ts">
import {ref} from 'vue'

const query = ref('')
const refresh = () => {}
</script>

<template>
    <UButton label="Refresh" icon="i-lucide-refresh-cw" variant="soft" @click="refresh"/>
    <UInput v-model="query" placeholder="Filter"/>
</template>
```

In a render function, `resolveComponent('UButton')` (from `vue`). The composables come from `@nuxt/ui/composables`
(`useToast`, `useOverlay`), so a plugin's toast is Vertex's:

```ts
import {useToast} from '@nuxt/ui/composables'

useToast().add({title: ctx.i18n.t('plugins.hello.done'), color: 'success'})
```

A dialog of the plugin's opens the same way, from anywhere (a command, a menu item): a component whose root is a
`UModal`, which emits `close` when it's done.

```ts
import {useOverlay} from '@nuxt/ui/composables'
import RenameModal from './RenameModal.vue'

const modal = useOverlay().create(RenameModal, {destroyOnClose: true})
const name = await modal.open({current: 'Hello'}).result // what `emit('close', value)` gave
```

Nothing else may be imported from `@nuxt/ui`: it would be a second Nuxt UI beside Vertex's, and the build refuses it.
The SDK types the components, so `vue-tsc` checks their props.

A component library built on Nuxt UI works when it imports Nuxt UI's components by file
(`import UButton from '@nuxt/ui/components/Button.vue'`): the build makes each one Vertex's component of that name. Its
stylesheet is imported with the plugin's (`import 'the-library/style.css'` in `main.ts`) and lands in `styles.css`; its
classes need a prefix of their own, as a plugin's do. Dates for Nuxt UI's date and time inputs are `@internationalized/date`'s,
which is Vertex's copy too; hold one in a `shallowRef` (`ref` types it as a plain object without its private fields).

### Icons

An icon is an Iconify name: `i-lucide-hand`, in an `icon` prop or `<UIcon name="i-lucide-hand"/>`. Lucide
(`i-lucide-*`, Vertex's own set) and Simple Icons (`i-simple-icons-*`, brands) draw offline. The `i-…` classes of
Nuxt's icon CSS aren't in a plugin's Tailwind: draw an icon with `UIcon`.

## Vertex's components

From `@type32/vertex-plugin/ui`, so a plugin's UI looks and behaves as Vertex's. Their props are the contract's
(`SettingsRowProps`, `ViewerLayoutProps`… in `@type32/vertex-plugin`), and `vue-tsc` checks them.

| Component | |
| --- | --- |
| `SettingsScrollLayout` | A settings page: the title (`title`) and the `header-leading` and `header-trailing` slots in a header over the scrolling content. On a [`ctx.settings.page`](context.md#ctxsettingspage), Settings already lays the page out: this draws its content there, its title and header slots in that page's header. `globalOnly` marks a page none of whose settings a workspace may change. |
| `SettingsSection` | A group of rows under a title, with a reset button while `dirty` (emits `reset`). `description` is one line; `info` is what takes more, behind an info button; `empty` is what to say while it has no rows. Buttons go in its `actions` slot. |
| `SettingsRow` | One setting: `label`, `description` (one line: a longer one is cut), `info`, `icon`, `error`; the control is the default slot. `stacked` puts the control below the label at full width (an editor, a list); a stacked row without a `label` is its content alone (a notice). `setting` (`config.path('depth')`) makes it follow the scope Settings edits: Global only, Changed in this workspace, Use global. |
| `SettingsList` | A list in a section: `items` (each with an `id`; their type is what `text`, `group`, `filters` and `actions` get), `text(item)` for its search, `empty`, the `row` and `actions` slots (`{item}`). With `actions` (`{id, label(count), icon, color, confirm(count), applies(item), run(items)}`), a checkbox per row, one for all shown, and a button per action for the selection. `icon(item)` puts an icon at a row's start; the checkbox takes its place on hover and keyboard focus, and in every row once one is ticked. `group(item)` puts headings between rows; `filters` (`{id, label, test(item)}`, the first the default) a select beside the search; `v-model:query` and `v-model:filter` hold them. The search stays at the top while the page scrolls. |
| `ViewerLayout` | A file viewer's frame: the editable title (`v-model:fileName`, `@on-rename`), the content (the default slot), the status bar with the registered status items. |
| `NoteEditor` | A Markdown editor inside something else (a card, a form): `text`, `notePath`; emits `update`, `done` (Esc), `openLink`. `readonly` shows it without editing (a canvas card that isn't being edited): no cursor, no `update`; only its links, buttons and widgets take a click. |
| `PluginMount` | Draws a contribution's UI with props (another plugin's embed, from `session.editor.embedFor`). `owner` names the plugin it fails for when the UI isn't a registered contribution. |
| `VaultPicker` | The workspace's files or folders, inline (`v-model`: workspace-relative paths). |
| `TextDiff` | Two texts line by line, numbered and folded (`sides: {before, after}`). |
| `Markdown` | Someone else's Markdown, drawn as Vertex draws a plugin's README (`value`): no raw HTML, Vue components or attributes (they show as text); links open in the browser, web and mail ones only; a relative image draws from `assetUrl` (give `ctx.plugin.assetUrl`), a remote one only once the reader clicks Load images. |

And two functions: `openExternal(url)` opens a web or mail link in the default browser or mail app (anything else is
refused), and `useScrollFade(element)`, the classes that fade a scroll area's edges as Vertex's panels do: each end,
while there's more past it. `useScrollFade(element, {axis: 'x'})` is for a row that scrolls sideways. In a component with
Tailwind, [`tw:fade-edges`](#rows-fades-and-scrollbars) does the same without a script.

### Rows, fades and scrollbars

Vertex separates things with space and tone. A line is for a table, a field, a quote and what floats (a menu, a dialog).
A plugin's view fits in when it does the same:

| | Class |
| --- | --- |
| The row of the document that's open | `tw:bg-primary/16`, and `aria-current="page"` |
| Selected rows | `tw:bg-(--ui-text-highlighted)/10`. The open one among several: `tw:bg-primary/32` |
| The row under the pointer | `tw:hover:bg-(--ui-text-highlighted)/5` |
| Keyboard focus | `tw:focus-visible:outline-2 tw:focus-visible:-outline-offset-2 tw:focus-visible:outline-primary` |
| A card, or a box inside one | `tw:rounded-lg tw:bg-elevated/60`, no outline |
| A notice | `<UAlert variant="soft">` |

- **`tw:fade-edges`** on a scroll area dissolves each side that has more past it, and only then. `--fade-size` is how far
  (2rem); `--fade-top-size`, `-bottom-`, `-left-` and `-right-size` set one side, `0px` where a row sticks to it:
  `tw:fade-edges tw:[--fade-top-size:0px]`. It uses the element's `animation`, so put it on the scroll area inside a popover,
  not on the popover. Dialogs, menus and selects have it already.
- **Scrollbars** look like Vertex's by themselves. In a side panel, give the view's scrolling list `tw:panel-scroll`: its
  bar sits at the panel's edge and its rows keep their width when there's nothing to scroll. The panel pads the sides, so the
  list needs none. `tw:no-scrollbar` hides the bar where a wheel is enough.

### Motion

Whatever the user does moves, both ways. What you render in a side panel, on a settings page, in a dialog or a popover
does so by itself: a row that comes is uncovered, one that goes is covered, the others make room. Write `v-if`, `v-for`
and `v-show`, and no transitions. On your own elements, and in what you show in a tab:

| | Attribute |
| --- | --- |
| Everything inside moves | `data-flow` |
| Not in here: what's dragged or drawn by its own rules, text that streams in | `data-flow="off"` |
| What replaces something fades in from a side | `data-flow-from` on their parent: `left`, `right`, `up` or `down` |
| A row travels from one list to another, or a virtual list draws it again under another element | the same `data-flow-id` |
| A row you place yourself (a virtual list's `transform`, or `top` and `left`) glides when its place changes | a `data-flow-id` |
| The mark of what's chosen slides to the next | `data-marks` on the group and the class `sliding-mark` on each, with `aria-selected`, `aria-current`, `aria-pressed` or `aria-checked`. Give the mark's look to `::before`: `tw:aria-selected:before:bg-elevated` |

Rows need a stable `:key`. What changes while the user types or scrolls doesn't move. For hover colours use
`tw:transition-colors`; its time is the theme's.

A section holds rows and nothing else: a row is what pads, so every page lines up. A settings page, all three Settings
components together:

```vue
<script setup lang="ts">
import type {SettingsPageProps} from '@type32/vertex-plugin'
import {SettingsRow, SettingsScrollLayout, SettingsSection} from '@type32/vertex-plugin/ui'

defineProps<SettingsPageProps>()
const defaults = {depth: 2}
</script>

<template>
    <SettingsScrollLayout title="Hello">
        <SettingsSection title="Graph" :dirty="config.isDirty(['depth'], defaults)" @reset="config.reset(['depth'], defaults)">
            <SettingsRow label="Depth" description="How many links away to look." :setting="config.path('depth')">
                <UInputNumber :model-value="config.value('depth') as number" :min="1" :max="5" @update:model-value="v => config.set({depth: v})"/>
            </SettingsRow>
            <SettingsRow stacked label="Notes" info="Kept with the workspace, and shown to nobody else." :setting="config.path('notes')">
                <UTextarea class="tw:w-full" :model-value="config.value('notes') as string" @update:model-value="v => config.set({notes: v})"/>
            </SettingsRow>
        </SettingsSection>
    </SettingsScrollLayout>
</template>
```

(Labels are text here to keep it short; a plugin's come from `ctx.i18n.t`.)

## Styles

`@import "@type32/vertex-plugin/tailwind.css";` at the top of the plugin's CSS gives it Tailwind, against Vertex's
theme. A plugin's classes carry the prefix `tw:`, before everything else in the class:

```vue
<template>
    <div class="tw:flex tw:items-center tw:gap-2 tw:p-3 tw:text-sm tw:text-muted tw:hover:bg-elevated">
        <UButton class="tw:w-full" :ui="{label: 'tw:truncate'}" label="Open"/>
    </div>
</template>
```

The build writes the prefixed classes the plugin uses into its `styles.css`; a class without the prefix isn't the
plugin's and writes nothing.

- **Why a prefix:** the plugin's stylesheet loads beside Vertex's, and two stylesheets that both define `.p-4` can't be
  ordered against each other: a plugin's `p-4`, loaded later, would undo the `sm:p-6` of every card and modal in the
  window. With its own names a plugin's CSS sets nothing on Vertex's elements, and a Vertex update can't change how the
  plugin looks.
- **Everything else is Tailwind as usual:** variants after the prefix (`tw:hover:…`, `tw:sm:…`, `tw:dark:…`), the
  markers too (`tw:group` with `tw:group-hover:…`, `tw:peer`), arbitrary values (`tw:w-[42px]`), opacity
  (`tw:bg-primary/20`).
- **The theme:** Nuxt UI's colours (`tw:text-muted`, `tw:bg-elevated`, `tw:border-default`, `tw:text-primary`),
  Tailwind's palette and spacing, Vertex's fonts (`tw:font-sans`, `tw:font-mono`) and its own utilities
  (`tw:no-scrollbar`). The colours and fonts are CSS variables, so they follow the user's colours, light and dark,
  and fonts by themselves. For what CSS can't reach (a canvas), read
  [`ctx.ui.theme`](context.md#ctxuithemedark-ctxuithemevalue).
- **On a Nuxt UI component**, a class of yours (`class`, `ui`) wins over the component's own of the same weight, since
  the plugin's stylesheet comes later: `tw:rounded-full` rounds a button. The component keeps its states that weigh
  more (`hover:`, `disabled:`); override those with the same variant (`tw:hover:bg-…`).
- **No preflight, nothing on `:root`.** Plain CSS a plugin writes (a `<style>` in a component, a rule in its CSS file)
  is the page's, like any CSS: scope it (`<style scoped>`, a class starting with the plugin's id). It's the way to
  style what the plugin adds to Vertex's own elements, like an editor decoration's class.
- Tailwind finds the classes in the project's files, skipping what Git ignores. A `.gitignore` in a folder above the
  project that ignores it hides them until the project is a Git repository of its own (`git init`).

## Theme packages v1

A package is a single **`theme.json`** file (UTF-8, at most 65,536 bytes), not an archive or a plugin.
It needs no build, script, manifest, private selectors or app changes. **Settings → Theme → Export theme**
creates one from the selected design. Check the name, author credit, ID, release version and local fonts.
The share dialog starts with no snippets selected and a blank badge. Review what you add; don't put
private information in names or labels. **Advanced → Export design JSON** still writes just a preset.

### Reproduce Manuscript

Save this complete example as `theme.json`. It uses the same design as the built-in Manuscript.
Change the example ID and author before publishing your own version. In **Settings → Theme**, under User, choose
**Add a theme** → **Open file**, check the preview, then **Install**. Turn off **Keep my changes when I pick a
theme** and click it. Expect a warm page, top tabs with the title first, roomy buttons and a 36 rem Georgia
column. On a machine without Georgia the editor uses its local fallback. Its pencil opens its page: look
under Quick options for the Reading space control.

```json
{
  "format": "vertex-theme",
  "packageVersion": 1,
  "themeApi": 1,
  "id": "example-manuscript",
  "author": "Example Studio",
  "version": "1.0.0",
  "design": {
    "version": 1,
    "name": "Manuscript",
    "palette": {
      "light": {"surface": "#fffbf1", "ink": "#382f26", "accent": "#974527", "secondary": "#426151"},
      "dark": {"surface": "#25201d", "ink": "#f3e7d1", "accent": "#ffb487", "secondary": "#9bccae"}
    },
    "type": {"font": "Inter", "size": 1.025},
    "editor": {"font": "Georgia", "size": 1.125, "measure": 36, "lineHeight": 1.85},
    "surfaces": {"density": "roomy", "radius": 0.375, "inset": 16, "sheetRadius": 16, "elevation": "soft"},
    "layout": {
      "navigation": {"kind": "row", "items": ["tabs", "workspace", "tabs-menu"]},
      "tab": {"kind": "row", "items": ["title", "status", "icon", "close"]}
    },
    "fields": [{"label": "Reading space", "target": "surfaces.density", "choices": ["regular", "roomy"]}]
  }
}
```

### Package rules

- `format`, `packageVersion` and `themeApi` must match the example. `design` is a named
  [v1 preset](#theme-presets-v1), including its optional `fields`. Keep the serialized design within
  32,768 UTF-16 code units. Unknown keys are errors. Do not include source URLs, paths, previews,
  reference art, notes, personal settings, binaries or font files. Name required local font families instead.
- Choose a stable `id` of 1–64 lowercase ASCII letters or digits separated by single hyphens.
  Bump `version` on every change: three decimal numbers of up to nine digits each, no extra leading
  zeros. Keep `author`, design name, field labels and snippet names short (1–80 UTF-16 code units).
  Use ordinary letters, marks, numbers, spaces and simple punctuation (`. _ ' ’ ( ) + & , -`); no paths,
  double dots or invisible controls. Include a letter in the author credit.
- Optional `assets` allows one local pixel badge, e.g.
  `[{"name":"badge","rows":["...##...","..####..",".######.","########","...##...","...##...","...##...","...##..."]}]`.
  Exactly eight rows of eight pixels: `#` filled, `.` empty. The badge is drawn in the review, not loaded from a path.
- Optional `snippets` allows at most eight `{name, css}` entries of up to 2,048 UTF-16 code units of
  CSS each. For example: `[{"name":"Titles","css":"[data-part=\"tab-title\"] { font-weight: 600; }"}]`.
  Each rule uses exactly `[data-part="editor"]` or `[data-part="tab-title"]` with double quotes.
  Use `font-style: normal` or `italic`, `font-weight: 400`, `500`, `600` or `700`, and `letter-spacing: 0`,
  `0.01em`, `0.02em`, `0.03em` or `0.04em`. Separate declarations with semicolons. No comments, escapes,
  URLs, variables, other selectors, at-rules or `!important`. Vertex rejects the entire package on a bad
  rule. Only the parsed choices are rendered, in order, inside workspaces after explicit selection.
  These rules do not grant access to personal CSS or to approval and recovery controls.

### Release and update

Attach `theme.json` to a versioned release. A repository URL such as `https://github.com/owner/repo`
checks the latest release. A release page like `https://github.com/owner/repo/releases/tag/v1.0.0`
selects that version first and tracks the repository thereafter. A direct `.json` URL rechecks that exact
file. Use HTTPS without credentials, queries or fragments; plain HTTP is for loopback fixtures only.
File imports remember no disk path: choose a file again to update. Package contents cannot specify a source.

Checks are manual. An update must match the installed ID. Changing publisher or source needs separate
confirmation; a new local file also needs confirmation. An author credit is not proof of identity.
The library keeps the previous original for **Roll back**. Installation, update, rollback and removal
change the list of themes, not how Vertex looks. Click the theme to use the new version.

## Theme presets v1

In **Settings → Theme**, use a theme's pencil, name your copy and edit it visually, or use **Advanced →
Edit preset**, paste a JSON object and choose **Apply preset**. The JSON replaces the selected scope's
preset; omitted fields use its personal choices or the defaults below. Workspace presets and CSS require
trust. A theme cannot run code, fetch fonts or change plugin grants.

The themes on that page use this same format. What people changed by hand (accent, fonts, corners, tabs, day or night) stays on
top of a theme they pick, in place of the theme's own value, unless they turned that off. Page and text colors are always the theme's.
Enabled personal CSS applies after the design, User before workspace, with snippets in list order. A legacy
workspace stylesheet replaces the User stylesheet, not the snippets. **Advanced → Export design JSON**
resolves the design to a standalone v1 preset without CSS, scope, history or plugin
settings. Use [Export…](#theme-packages-v1) for a shareable package with release information.

The root carries `data-vertex-theme="1"`. Match that version, not the Vertex release. `version` is the
only required top-level key. All objects reject unknown fields. Use at most 32,768 UTF-16 code units.
An incompatible or malformed document shows the location of the problem instead of applying a partial
layout. If a bad preset is already on disk, the app uses B with the personal settings underneath it.

### Examples

The default navigation in B. `{"version":1}` has the same effect.

```json
{
  "version": 1,
  "layout": {
    "navigation": {"kind": "row", "items": ["workspace", "tabs", "tabs-menu"]},
    "tab": {"kind": "row", "items": ["icon", "title", "status", "close"]}
  }
}
```

A rail with two-line document titles, distinct night and day colors and a narrower reading column.
Each top-level section can also be used on its own with `version`.

```json
{
  "version": 1,
  "name": "Harbour",
  "fields": [
    {"label": "Reading space", "target": "surfaces.density", "choices": ["compact", "regular"]}
  ],
  "palette": {
    "mode": "system",
    "light": {"surface": "#fffffa", "ink": "#153834", "accent": "#137654"},
    "dark": {"surface": "#17201f", "ink": "#f0fbf8", "accent": "#52dcb6", "warning": "#efbc59"}
  },
  "type": {"font": "Inter", "size": 1},
  "surfaces": {"density": "compact", "radius": 0, "sheetRadius": 4, "inset": 6, "elevation": "none"},
  "layout": {
    "navigation": {
      "kind": "rail", "side": "left", "width": 208,
      "content": {"kind": "column", "items": [
        {"kind": "row", "items": ["workspace", "tabs-menu"]}, "tabs"
      ]}
    },
    "tab": {"kind": "row", "items": ["status", "icon", {"kind": "stack", "items": ["title", "parent"]}, "close"]}
  },
  "editor": {
    "font": "Georgia", "mono": "IBM Plex Mono", "size": 1.125, "measure": 30, "lineHeight": 1.8,
    "code": {"dark": {"keyword": "#ecab74"}}
  },
  "motion": {"enter": 120, "ease": "ease-out"}
}
```

### Fields and resolved properties

Optional `name` and shortcut `label` values must be nonblank, at most 80 characters after trimming.
`fields` accepts up to four controls, each with a unique `target`: `palette.mode`, `surfaces.density`,
`surfaces.elevation` or `motion.ease`. Give each two to four distinct `choices` from that target's
allowed values below. These are shortcuts for existing settings, not additional settings or arbitrary
paths. They follow their part when mixing.

Each property below has the prefix `--vertex-`. Measurements use CSS pixels or `rem` as indicated.
`ctx.ui.theme.value('--vertex-accent')` reads the resolved accent. Read it inside a reactive effect to
redraw a canvas on changes **and reversions**. CSS consumers normally use the semantic Nuxt UI classes.

| JSON field | Property | Accepted values and baseline |
| --- | --- | --- |
| `palette.mode` | `ctx.ui.theme.dark` reports the resolved mode | `system` (default), `light`, `dark` |
| `palette.light` / `palette.dark` | `surface`, `ink`, `accent`, `secondary`, `success`, `info`, `warning`, `error` | Each role takes `#RRGGBB`. Set `surface` and `ink` together with contrast at least 4.5:1. Defaults: Nuxt UI day/night neutrals (Zinc), Indigo accent, Nuxt UI semantic colors. |
| Derived colors | `text`, `muted`, `ground`, `edge`, `hint` | Body text, secondary text, workspace surround, boundaries and supplementary labels. Background, border and state shades are derived, not required input. Body and secondary text keep about 4.5:1 on `surface`: a pale `ink` is mixed in less faintly. |
| `type.font`, `type.mono`, `type.size` | `ui-font`, `ui-mono`, `ui-size` | One local family per font, 1–128 characters. Geist and Geist Mono fallbacks. Base UI size 0.875–1.25 rem, default 1; does not resize the editor. |
| `surfaces.density`, `surfaces.radius` | `control-height`, `radius` | `compact`, `regular` (default), `roomy`: 28, 32, 36 px for tab and panel buttons. UI radius 0–2 rem, default 0.25. |
| `surfaces.inset`, `surfaces.sheetRadius`, `surfaces.elevation` | `inset`, `sheet-radius`, `elevation` | Integer 0–20 px (9), integer 0–28 px (12), `soft` (default shadow) or `none`. With both sides closed the writing surface is flush. |
| `editor.font`, `editor.mono`, `editor.size` | `editor-font`, `editor-mono`, `editor-size` | Independent local families, defaults Geist and Geist Mono. Size 0.875–1.75 rem, default responsive 0.9375–1 rem. |
| `editor.measure`, `editor.lineHeight` | `measure`, `leading` | Maximum width 28–80 rem (41), unitless line height 1.3–2.2 (1.7). |
| `editor.code.light` / `editor.code.dark` | `code-` followed by token | Optional `#RRGGBB` for `background`, `normal`, `comment`, `keyword`, `string`, `function`, `important`, `operator`, `property`, `punctuation`, `tag`, `value`. Omitted tokens keep the editor's syntax palette. |
| `motion.feedback`, `motion.enter`, `motion.exit` | `feedback`, `pane-enter`, `pane-exit` | Integer 0–300 ms (120, 220, 180). Zero is immediate; more than 300 is refused. `feedback`: colors, and any plain `tw:transition-*`. `enter`: what opens in the window (panels, folders, folded sections) and what parts around something dragged. `exit`: what closes there. Nuxt UI's parts keep their own times. The system's Reduce Motion is not followed. |
| `motion.ease` | `pane-ease` | `standard` (default, cubic-bezier(.2,.78,.24,1)), `ease-out`, `ease-in-out`. |

### Layout and parts

- A layout requires both `navigation` and `tab`. Arrange `workspace`, `tabs` and `tabs-menu` **once each**
  in a row, or in a rail's column. In the column, the switcher and menu may share a nested row in either
  order. No other nesting is allowed there. The switcher can dock in the open left panel when first in a row.
- A rail needs `side` (`left` or `right`) and an integer `width` of 160–280 px. Vertex reserves at least
  240 px for the desk, 192 px per open side and space for any strips. If even the narrowest rail cannot fit
  or height is below 240 px, it temporarily uses B. Single-file windows always use the normal header.
- A tab row places `icon`, `title`, `status` and `close` once each. Only a rail may replace `title` with
  the exact `title`/`parent` stack above. The parent is omitted at the workspace root. The icon is optional
  at render time for ordinary horizontal file tabs. Vertex owns drag targets, captions, focus, close behavior
  and recovery. There are no arbitrary templates, commands, per-theme plugin lists or panel widths.
- Style named parts with `[data-part="…"]`, not generated classes, element types or parent/child selectors.
  Public v1 parts: `workspace`, `desk`, `page`, `paper`, `editor`, `tools`, `metadata`, `left`, `right`,
  `bottom`, `panel-button`, `workspace-switcher`, `tabs`, `tabs-menu`, `tab-list`, `tab`, `tab-icon`,
  `tab-title`, `tab-parent`, `tab-status`, `tab-close`. Optional or closed parts may be absent.
- States: `workspace` has `data-rail="left|right"` only in rail mode. `tabs` has `data-orientation` horizontal
  or vertical. `tab` exposes `data-active`, `data-dirty`, `data-failed` as `"true"` or `"false"`.
  Panel buttons use `aria-pressed`. `metadata` uses `aria-expanded`.
  The fill or outline of the open `tab` and of a pressed `panel-button` is its `::before`, which slides to the next one.
  Interactive parts support `:focus-visible` and `:hover`; don't remove focus cues.

If personal CSS hides the app, **View → Use Stock Appearance** bypasses it and the saved theme across
windows until restart. Launch with `--safe-theme` to bypass them before the first window renders.
Edit the offending setting in **Settings → Theme**, then choose **Restore saved appearance**. Neither
recovery path clears the saved preset or CSS.
