import {Transaction, type EditorSelection, type Extension} from "@codemirror/state";
import {historyField} from "@codemirror/commands";
import type {ActiveTab} from "#shared/types/active/tabs";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveEditorContent} from "~/composables/active/editor/useActiveEditorContent";
import {EditorView, ViewPlugin} from "@codemirror/view";
import {editorLabels} from "@type32/codemirror-rich-obsidian-editor/kit";
import {blockDragHandle, selectionToolbar, slashMenu} from "@type32/codemirror-rich-obsidian-editor/ext";
import type {ActiveSession} from "#shared/types/active/sessions";
import {sessionScope} from "#shared/constants/app";
import {foldMotion} from "#shared/plugin/editorMotion";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import {useEditorFileDrops} from "~/composables/active/editor/useEditorFileDrops";

// Plugins must be stable objects (package README), so they are built once and only picked per settings.
const toolbarExt = selectionToolbar()
const slashExt = slashMenu()
const blockHandleExt = blockDragHandle()
/** Keeps the caret and what a search or jump finds out of the note's fading edges (`ScrollEdges`). */
const clearOfEdges = EditorView.scrollMargins.of(() => ({top: 48, bottom: 56}))

/** Editor package label keys (its README, "Labels / localization"); each maps to `app.editor.labels.<key>`. */
const LABEL_KEYS = [
    'bold', 'italic', 'strikethrough', 'highlight', 'link', 'wikilink', 'paragraph', 'heading1', 'heading2', 'heading3',
    'bulletList', 'orderedList', 'taskList', 'quote', 'callout', 'codeBlock', 'mathBlock', 'table', 'divider',
    'moveUp', 'moveDown', 'delete', 'askAi',
    'improve', 'fix', 'shorten', 'expand', 'simplify', 'continue', 'outline', 'brainstorm',
    'ui.blockHandle', 'ui.linkPlaceholder', 'ui.linkApply', 'ui.linkRemove',
    'ui.table.insertRowAbove', 'ui.table.insertRowBelow', 'ui.table.deleteRow', 'ui.table.insertColumnLeft',
    'ui.table.insertColumnRight', 'ui.table.deleteColumn', 'ui.table.alignLeft', 'ui.table.alignCenter',
    'ui.table.alignRight', 'ui.table.alignDefault', 'ui.table.clearCell', 'ui.table.addRow', 'ui.table.addColumn',
    'ui.table.dragRow', 'ui.table.dragColumn', 'ui.codeBlock.copy', 'ui.callout.edit',
    'ui.ai.suggestedEdit', 'ui.ai.suggestedInsertion', 'ui.ai.count', 'ui.ai.thinking', 'ui.ai.stale', 'ui.ai.staleTool',
    'ui.ai.instructionPlaceholder', 'ui.ai.refinePlaceholder', 'ui.ai.accept', 'ui.ai.discard', 'ui.ai.retry',
    'ui.ai.stop', 'ui.ai.edit', 'ui.ai.done', 'ui.ai.copy', 'ui.ai.insertBelow',
    'ui.properties.add', 'ui.properties.addField', 'ui.properties.name', 'ui.properties.deleteFrontmatter',
    'ui.properties.empty', 'ui.properties.remove', 'ui.properties.typeMenu',
    'ui.properties.type.text', 'ui.properties.type.list', 'ui.properties.type.number', 'ui.properties.type.checkbox',
    'ui.properties.type.date', 'ui.properties.type.datetime', 'ui.properties.type.tags', 'ui.properties.type.aliases',
    'ui.properties.type.object', 'ui.properties.type.unknown',
] as const

/**
 * Mounted markdown editors by `${scope}:${tabId}`; a view isn't serializable, so it lives here and not in `useState`.
 * Shallow-reactive, so code can wait for a note's editor to mount.
 */
const views = shallowReactive(new Map<string, EditorView>())
/** Per session scope, the tab whose markdown editor was mounted last: the note shown last (it can be closed since). */
const lastShown = new Map<string, string>()

// A background tab keeps its place and undo stack, not the mounted view or its plugins.
const places = new WeakMap<ActiveTab, {text: string, selection: EditorSelection, history: unknown, top: number, focused: boolean}>()

/** The tab's markdown editor while it's mounted (its tab is the one shown), else `undefined`. */
export function editorViewOf(session: ActiveSession | undefined, tabId: string | null | undefined) {
    return tabId ? views.get(`${sessionScope(session, 'editorViewOf')}:${tabId}`) : undefined
}

/** The tab of the session's last shown markdown note, if one was shown. */
export function lastShownNoteOf(session: ActiveSession | undefined) {
    return lastShown.get(sessionScope(session, 'lastShownNoteOf'))
}

/** Every mounted markdown editor of the session. */
export function editorViewsOf(session: ActiveSession | undefined) {
    const prefix = `${sessionScope(session, 'editorViewsOf')}:`
    return [...views].flatMap(([key, view]) => key.startsWith(prefix) ? [view] : [])
}

/** The kernel's CodeMirror extensions for a tab's markdown editor (`useNoteEditor` adds the plugins'): labels, the tracker behind `editorViewOf`, file drops and the optional ready-made UI extensions. */
export function useActiveEditorExtensions(session: ActiveSession | undefined, tabId: MaybeRefOrGetter<string>, readOnly: MaybeRefOrGetter<boolean | undefined>) {
    const {effective} = useSettingsScope()
    const {t, locale} = useI18n()
    const fileDrops = useEditorFileDrops(session)
    // `{n}`/`{total}` are the package's own placeholders: pass them through vue-i18n untouched.
    const labels = computed(() => {
        void locale.value
        return editorLabels.of(Object.fromEntries(LABEL_KEYS.map(k => [k, t(`app.editor.labels.${k}`, {n: '{n}', total: '{total}'})])))
    })

    const scope = sessionScope(session, 'useActiveEditorExtensions')
    const viewKey = `${scope}:${toValue(tabId)}`
    const tab = useActiveTabs(session).getActiveTab(toValue(tabId))
    const content = tab && useActiveEditorContent(session, tab).content
    const previous = tab && places.get(tab)
    // Discard stale offsets and inverse changes if the file changed while away.
    const place = previous && previous.text === content?.value ? previous : undefined
    const history = place ? historyField.init(() => place.history) : []
    const paper = (view: EditorView) => view.dom.closest<HTMLElement>('[data-part="paper"]')
    onBeforeUnmount(() => {
        const view = views.get(viewKey)
        if (!view || !tab || !content) return
        places.set(tab, {
            text: content.value, selection: view.state.selection, history: view.state.field(historyField),
            top: paper(view)?.scrollTop ?? 0, focused: document.activeElement === view.contentDOM,
        })
    })
    const tracker = ViewPlugin.define(view => {
        views.set(viewKey, view)
        lastShown.set(scope, toValue(tabId))
        const initial = view.state
        if (place) nextTick(() => {
            // Frontmatter moves the initial selection past its widget during setup.
            if (views.get(viewKey) !== view || view.state.doc !== initial.doc) return
            view.dispatch({selection: place.selection, annotations: Transaction.addToHistory.of(false)})
            if (place.focused && document.activeElement === document.body) view.focus()
            const el = paper(view)
            if (el) el.scrollTop = place.top
        })
        return {destroy: () => { if (views.get(viewKey) === view) views.delete(viewKey) }}
    })
    return computed<Extension[]>(() => {
        const panel = effective.value?.viewConfig.editorPanel
        const editable = !toValue(readOnly)
        return [
            labels.value,
            tracker,
            history,
            clearOfEdges,
            foldMotion,
            fileDrops,
            editable && panel?.selectionToolbar !== false ? toolbarExt : [],
            editable && panel?.slashMenu !== false ? slashExt : [],
            editable && panel?.blockHandle !== false ? blockHandleExt : [],
        ]
    })
}
