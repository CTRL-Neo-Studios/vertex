<script setup lang="ts">
import {closeLinkSuggest, panelEnd, type ExternalLinkClickDetail, type InternalLinkClickDetail} from "@type32/codemirror-rich-obsidian-editor";
import {EditorState, Prec} from "@codemirror/state";
import {EditorView, keymap} from "@codemirror/view";
import {selectAll} from "@codemirror/commands";
import {readText, writeText} from "@tauri-apps/plugin-clipboard-manager";
import type {ContextMenuItem} from "@nuxt/ui";
import type {PluginMenuItem} from "#shared/plugin/api";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useAppNavigator} from "~/composables/app/useAppNavigator";
import {useAppOpener} from "~/composables/app/useAppOpener";
import {useActiveSessions} from "~/composables/active/useActiveSessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useNoteEditor} from "~/composables/active/editor/useNoteEditor";
import {usePropertiesOptions} from "~/composables/active/editor/usePropertiesOptions";
import useQuickToasts from "~/composables/utility/useQuickToasts";
import {foldPart} from "#shared/plugin/editorMotion";
import {noteMenuItems} from "~/utils/editor";

/**
 * The kernel's markdown viewer (`.md`, `.txt`): the rich editor, with what plugins add to note editors
 * (`useNoteEditor`) and to its right-click menu (`noteMenuItems`). The `ViewerProps` it doesn't declare are dropped.
 */
defineOptions({inheritAttrs: false})

const fileName = defineModel<string>('fileName')
const content = defineModel<string>({ default: '' })
const contentSaved = defineModel<boolean>('contentSaved', {default: false})

const props = withDefaults(defineProps<{
    sessionId: string,
    fileId: string,
    renaming: boolean,
    filePath?: string,
    disabled?: boolean
}>(), {
    renaming: false,
    filePath: '',
    disabled: false
})

const emit = defineEmits<{
    (e: 'rename', oldValue: string, newValue: string): void
}>()

const session = useActiveSessions().getSession(props.sessionId)
// Drawn once the session is handed to plugins (`ready`), so what they add always gets it.
const reading = ref(false)
const composing = ref(false)
const readOnly = computed(() => reading.value || props.disabled || props.renaming)
const {host, ready, codeBlocks: codeBlockMap, links, markdown, extensions} = useNoteEditor(session, () => props.filePath, readOnly, () => props.fileId)

// Header tools: the editor's latest state drives their enabled/active looks; each group sits where settings say.
const {effective} = useSettingsScope()
const editorInstance = useTemplateRef<{ view?: MaybeRef<EditorView | undefined> }>('editorInstance')
const editorState = shallowRef<EditorState>()
const stateTracker = EditorView.updateListener.of(update => { editorState.value = update.state })
const editorView = computed(() => unref(editorInstance.value?.view))
watch(editorView, view => { if (view) editorState.value = view.state }, {immediate: true})
const panel = computed(() => effective.value?.viewConfig.editorPanel)
const sides = ['left', 'right'] as const
const formatOpen = ref(false)

function closeFormat(event: KeyboardEvent) {
    formatOpen.value = false
    const group = event.currentTarget as HTMLElement
    group.querySelector('button')?.focus()
}

// Only fold the editor's actual replacement widget. Malformed YAML and forced source stay visible.
const hasProperties = computed(() => editorState.value && panelEnd(editorState.value) !== null)
const propertiesOpen = ref(false)
// A named draft can survive blur. Don't fold it away or switch it to read-only.
function propertyDraft() {
    return editorView.value?.dom.querySelector<HTMLInputElement>('.cm-property-draft input, .cm-property-input input, .cm-properties-widget input:focus')
}

function toggleProperties() {
    const input = propertiesOpen.value && propertyDraft()
    if (input) return input.focus()
    const view = editorView.value, panel = view?.dom.querySelector<HTMLElement>('.cm-properties-widget')
    if (view && panel) foldPart(view, panel)
    propertiesOpen.value = !propertiesOpen.value
}

async function toggleReading() {
    const draft = !reading.value && propertyDraft()
    if (draft) return draft.focus()
    formatOpen.value = false
    if (!reading.value) editorView.value?.dispatch({effects: closeLinkSuggest.of(null)})
    reading.value = !reading.value
    await nextTick()
    if (!reading.value) editorView.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
    // Before the first composition update, CodeMirror can still run Enter/Tab or an editor shortcut.
    if (composing.value || event.isComposing || event.keyCode === 229) return event.stopPropagation()
    const target = event.target
    // The editor follows links on mousedown and suppresses the browser's own navigation on click.
    if (event.key === 'Enter' && target instanceof HTMLAnchorElement && target.matches('.cm-link, .cm-clickable-link')) {
        event.preventDefault()
        event.stopPropagation()
        if (target.dataset.internalLink) return openLink({referenceId: target.dataset.referenceId})
        if (target.dataset.url) return openUrlInBrowser(target.dataset.url)
        return
    }
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
    if (!(target instanceof HTMLElement) || !target.matches('.cm-content')) return
    const view = EditorView.findFromDOM(target)
    const caret = view?.coordsAtPos(view.state.selection.main.head)
    if (!caret) return
    event.preventDefault()
    target.dispatchEvent(new MouseEvent('contextmenu', {
        clientX: caret.left, clientY: caret.bottom, button: 2, bubbles: true, cancelable: true,
    }))
}

// Typing the third dash at the top of a note clicks Add property, before its input takes focus.
function onPropertyAdd(event: MouseEvent) {
    if ((event.target as Element).closest('.cm-properties-add')) propertiesOpen.value = true
}

// The editor's ArrowUp binding focuses Add property. Reveal it first when entering a folded panel.
const enterProperties = Prec.high(keymap.of([{
    key: 'ArrowUp',
    run(view) {
        if (propertiesOpen.value || readOnly.value) return false
        const end = panelEnd(view.state)
        if (end === null || view.moveToLineBoundary(view.state.selection.main, false, true).head > end + 1) return false
        propertiesOpen.value = true
        nextTick(() => view.dom.querySelector<HTMLElement>('.cm-properties-add')?.focus())
        return true
    },
}]))
// Some rich-text commands dispatch changes without checking the editable facet. Still accept model reloads.
const protectReading = EditorState.transactionFilter.of(tr =>
    tr.startState.readOnly && tr.docChanged && tr.newDoc.toString() !== content.value ? [] : tr)
const editorExtensions = computed(() => [
    ...extensions.value, stateTracker, enterProperties, protectReading,
    EditorView.contentAttributes.of({'aria-label': fileName.value || props.filePath, tabindex: '0'}),
])

// A link in the note opens its file's tab.
const $navi = useAppNavigator()
const {openTab} = useActiveTabs(session)
async function openLink({referenceId}: Pick<InternalLinkClickDetail, 'referenceId'>) {
    if (session?.workspaceSession && referenceId) await $navi.toWorkspaceTab(props.sessionId, openTab(referenceId))
}
// The editor follows no link itself: a web or mail link opens in the default app.
const {openUrlInBrowser} = useAppOpener()
const openExternalLink = ({url}: ExternalLinkClickDetail) => openUrlInBrowser(url)

// The editor's right-click menu (replaces the webview's, so spelling suggestions and Look Up are gone). Tables keep
// their own: their menu takes the event first. Plugins' items (Ask in chat) follow the kernel's, a group per
// registration.
const {t} = useI18n()
const $qt = useQuickToasts()
// The properties panel's suggestions: the workspace's property names and values.
const properties = usePropertiesOptions(session)
const selected = ref('')

function onMenuOpen(open: boolean) {
    const state = editorView.value?.state
    if (open && state) selected.value = state.sliceDoc(state.selection.main.from, state.selection.main.to)
}

/** A failed menu action (clipboard, a plugin's item) shows as a toast. */
const failed = (e: unknown) => $qt.error(t('app.editor.ui.editFailed'), e instanceof Error ? e.message : String(e))

/** Runs a menu action on the editor, then gives it focus back. */
function act(action: (view: EditorView) => unknown) {
    return async () => {
        const view = editorView.value
        if (!view) return
        try {
            await action(view)
        } catch (e) {
            failed(e)
        }
        view.focus()
    }
}

// A plugin's item runs once the menu has closed: closing puts focus back in the editor, which would take it from what
// the item opens (the chat's prompt).
let afterClose: (() => unknown) | null = null
const runAfterClose = (item: PluginMenuItem): ContextMenuItem => {
    const run = item.onSelect
    return {...item, onSelect: run && (() => { afterClose = run }), children: item.children?.map(runAfterClose)}
}
async function onCloseAutoFocus(event: Event) {
    if (!afterClose) return
    event.preventDefault()
    const run = afterClose
    afterClose = null
    try {
        await run()
    } catch (e) {
        failed(e)
    }
}

// Paste goes through a paste event, so CodeMirror's and the editor's paste handling (links, tables) still apply.
async function paste(view: EditorView) {
    const data = new DataTransfer()
    data.setData('text/plain', await readText())
    if (readOnly.value || view !== editorView.value) return
    view.focus()
    view.contentDOM.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
}

const menuItems = computed<ContextMenuItem[][]>(() => {
    const none = !selected.value
    const menu = 'app.editor.ui.noteMenu'
    return [
        [
            {label: t(`${menu}.cut`), icon: 'i-lucide-scissors', kbds: ['meta', 'x'], disabled: none || readOnly.value, onSelect: act(async view => {
                const {doc, selection} = view.state
                await writeText(selected.value)
                if (readOnly.value || view !== editorView.value || doc !== view.state.doc || !selection.eq(view.state.selection)) return
                view.dispatch({...view.state.replaceSelection(''), userEvent: 'delete.cut'})
            })},
            {label: t(`${menu}.copy`), icon: 'i-lucide-copy', kbds: ['meta', 'c'], disabled: none, onSelect: act(() => writeText(selected.value))},
            {label: t(`${menu}.paste`), icon: 'i-lucide-clipboard-paste', kbds: ['meta', 'v'], disabled: readOnly.value, onSelect: act(paste)},
            {label: t(`${menu}.selectAll`), icon: 'i-lucide-text-select', kbds: ['meta', 'a'], onSelect: act(view => selectAll(view))},
        ],
        ...[...noteMenuItems.items.values()]
            .map(def => def.items({host, selection: selected.value}).map(runAfterClose))
            .filter(group => group.length),
    ]
})
</script>

<template>
    <ViewerEditorLayoutWrapper
        scrollMode="vertical"
        v-model:fileName="fileName"
        @onRename="(oldValue: string, newValue: string) => emit('rename', oldValue, newValue)"
        :filePath="filePath"
        :renaming="renaming"
    >
        <template #default>
            <UButton
                v-if="hasProperties"
                data-part="metadata"
                :aria-expanded="propertiesOpen"
                :disabled="composing"
                color="neutral" size="xs" variant="ghost"
                :icon="propertiesOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                :label="t('app.editor.ui.propertiesToggle')"
                @click="toggleProperties"
            />
            <UContextMenu :items="menuItems" :content="{ onCloseAutoFocus }" @update:open="onMenuOpen">
                <!-- Frontmatter shows as the editor's own properties panel, offering the workspace's names and values. -->
                <Editor
                    v-if="ready"
                    :disabled="readOnly"
                    :extensions="editorExtensions"
                    ref="editorInstance"
                    v-model="content"
                    class="markdown-editor w-full"
                    data-part="editor"
                    :data-properties-open="propertiesOpen"
                    :data-composing="composing"
                    @compositionstart.capture="composing = true"
                    @compositionend.capture="composing = false"
                    @keydown.capture="onKeydown"
                    @click.capture="onPropertyAdd"
                    :special-code-block-map="codeBlockMap"
                    :internal-link-map="links"
                    :markdown="markdown"
                    :properties="properties"
                    context-menu-size="sm"
                    @update:model-value="() => contentSaved = false"
                    @internal-link-click="openLink"
                    @external-link-click="openExternalLink"
                />
            </UContextMenu>
        </template>
        <template v-for="side in sides" :key="side" #[`header-${side}`]>
            <ViewerEditorComponentHeaderTools
                v-if="panel?.headerHistory === side"
                class="history-tools"
                tools="history" :view="editorView" :state="editorState" :disabled="readOnly || composing"
            />
            <div
                v-if="panel?.headerFormatting === side"
                class="flex items-center z-10"
                :class="{'flex-row-reverse': side === 'right'}"
                @keydown.esc="closeFormat"
            >
                <UButton
                    data-part="format"
                    :aria-expanded="formatOpen"
                    :aria-label="t('app.editor.ui.formatTools')"
                    :disabled="readOnly || composing"
                    icon="i-lucide-type" size="xs" variant="ghost" color="neutral"
                    @mousedown.prevent
                    @click="formatOpen = !formatOpen"
                />
                <ViewerEditorComponentHeaderTools
                    v-if="formatOpen"
                    tools="format" :view="editorView" :state="editorState" :disabled="readOnly || composing"
                />
            </div>
            <UButton
                v-if="side === 'right'"
                data-part="reading"
                :aria-pressed="reading"
                :aria-label="t('app.editor.ui.readOnly')"
                :disabled="disabled || renaming || composing"
                icon="i-lucide-book-open" size="xs" color="neutral"
                :variant="reading ? 'soft' : 'ghost'"
                @click="toggleReading"
            />
        </template>
    </ViewerEditorLayoutWrapper>
</template>

<style scoped>
.history-tools:not(:focus-within, :has(button:enabled)) { visibility: hidden; }
[data-part=format][aria-expanded=true] { background: color-mix(in oklab, var(--ui-primary) 10%, transparent); }

[data-part=metadata], .markdown-editor { max-width: var(--vertex-measure); }
[data-part=metadata] { width: 100%; padding-inline-start: 10px; color: var(--vertex-hint); margin-bottom: 8px; }

.markdown-editor[data-properties-open=false] :deep(.cm-properties-widget:not(:focus-within)) { display: none; }
.markdown-editor { --metadata-label-width: clamp(5rem, 16cqw, 8rem); }
.markdown-editor :deep(.cm-content:not(.cm-content .cm-content)) {
    color: var(--ui-text-highlighted);
    font-size: var(--vertex-editor-size);
    line-height: var(--vertex-leading);
    font-weight: 400;
    letter-spacing: -.008em;
}
.markdown-editor :deep(.cm-heading) { line-height: 1.25 !important; font-weight: 580; letter-spacing: -.022em; }
.markdown-editor :deep(.cm-heading-1) { font-size: clamp(1.625rem, 5cqw, 2.25rem) !important; font-weight: 620; letter-spacing: -.038em; }
.markdown-editor :deep(.cm-heading-2) { font-size: 1.375rem !important; }
.markdown-editor :deep(.cm-heading-3) { font-size: 1.1875rem !important; }
.markdown-editor :deep(.cm-heading-4) { font-size: 1.0625rem !important; }
.markdown-editor :deep(.cm-content .cm-line:has(.cm-heading)) { padding-block: .35em 0; scroll-margin-top: 1rem; }
.markdown-editor :deep(.cm-content .cm-line:has(.cm-heading-1)) { padding-top: 0; }
/* No margin: CodeMirror doesn't see one under a widget, so the arrows below would sit that much too high. */
.markdown-editor :deep(.cm-properties) { padding: 4px 0 20px; }
.markdown-editor :deep(.cm-properties [data-slot=root]:not(:focus-within, :hover)) { box-shadow: none; }
.markdown-editor :deep(.cm-property-key input), .markdown-editor :deep(.cm-properties-actions button) { color: var(--vertex-hint); font-size: 13px; }
.markdown-editor :deep(.cm-property-icon) { width: 21px; }

.markdown-editor :deep(:is(.cm-link, .cm-clickable-link)) {
    overflow-wrap: anywhere;
    text-underline-offset: .16em;
    text-decoration-thickness: 1px;
}
.markdown-editor :deep(.cm-embed-widget) { max-inline-size: 100%; overflow: auto; padding-block: .5rem; }
.markdown-editor :deep(.cm-codeblock-flair-container) { max-width: calc(100% - 1rem); }
.markdown-editor :deep(.cm-codeblock-copy-button) { max-width: 100%; overflow: hidden; white-space: nowrap; }
.markdown-editor :deep(.cm-line-codeblock-begin:has(.cm-codeblock-flair-container)) { min-height: 2rem; }
</style>

<style>
/* Reka portals these outside the sheet. Scroll on the available side instead of crossing the selection. */
.cm-slash-menu, .cm-link-suggest, .cm-selection-toolbar {
    max-width: var(--reka-popover-content-available-width);
    overflow: auto;
}
.cm-slash-menu { max-height: min(16rem, var(--reka-popover-content-available-height)); }
.cm-link-suggest { max-height: min(15rem, var(--reka-popover-content-available-height)); }
.cm-selection-toolbar { max-height: var(--reka-popover-content-available-height); }
body:has(.markdown-editor[data-composing=true]) [data-reka-popper-content-wrapper]:has(.cm-slash-menu, .cm-link-suggest, .cm-selection-toolbar) {
    visibility: hidden;
    pointer-events: none;
}
</style>