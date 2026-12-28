<script setup lang="ts">
import {EditorView} from "@codemirror/view";
import type {InternalLink} from "@type32/codemirror-rich-obsidian-editor";
import type {EditorHost} from "#shared/plugin/api";
import {baseWriter} from "../lib/baseWriter";

/**
 * A base embedded where Obsidian embeds one, each host passing its own props:
 * - `![[x.base]]` / `![[x.base#View]]` in a note (`linkData`, `subpath`): the file, its edits written to it;
 * - a ` ```base ` block (`codeContent`): the block's YAML, its edits written into the block;
 * - a canvas file card (the embed props with `card`: `filePath`, `subpath` `View`): the file, filling the card.
 * `this` is the file it's in (`host.notePath`: the note or the canvas); outside a workspace nothing shows.
 *
 * The editor unmounts embeds scrolled out of view and remounts them on the way back (and a block after each edit it
 * writes), so what must survive lives in `useState`: the shown view per embed, and each file's last text, which lets a
 * remount draw at its full height at once instead of collapsing while the file is read.
 */
defineOptions({inheritAttrs: false})
const props = defineProps<{
    host: EditorHost,
    linkData?: InternalLink,
    /** Workspace-relative; how a canvas card names its file (an editor embed has `linkData`). */
    filePath?: string,
    subpath?: string,
    codeContent?: string,
    card?: boolean,
}>()

const {t} = useI18n()
const toast = useToast()
// Outside a workspace there's nothing to query.
const session = props.host.session.session.workspaceSession ? props.host.session : null
const root = useTemplateRef<HTMLElement>('root')

const inBlock = props.codeContent !== undefined
const file = computed(() => {
    if (!session) return undefined
    if (props.linkData) return session.index.byUuid(props.linkData.referenceId)
    return props.filePath ? session.index.byPath(`${session.session.rootPath}/${props.filePath}`) : undefined
})

const texts = useState<Record<string, string>>('bases-embed-texts', () => ({}))
const text = ref<string | null>(props.codeContent ?? null)
const writeFile = shallowRef<ReturnType<typeof baseWriter>>()
let saving: Promise<void> | undefined
let request = 0

// A cached preview is read-only until we have its snapshot. Never let a slow reload replace a newer edit.
async function load() {
    const target = file.value
    if (!target || !session) return
    const id = ++request
    if (saving) await saving.catch(() => undefined) // save reports failures
    if (id !== request) return
    try {
        const snapshot = await session.documents.read(target.uuid)
        if (id !== request) return
        text.value = texts.value[target.fullPath] = snapshot.text
        writeFile.value = baseWriter(session.documents, snapshot, t('plugins.bases.editStep', {name: target.fileName}, 1), t('plugins.bases.changed'))
    } catch (error) {
        if (id !== request) return
        writeFile.value = undefined
        toast.add({title: String(error), color: 'error', icon: 'lucide:circle-alert'})
    }
}
if (!inBlock && session) {
    watch([() => file.value?.uuid, () => file.value?.fullPath], () => {
        request++
        writeFile.value = undefined
        text.value = texts.value[file.value?.fullPath ?? ''] ?? null
        void load()
    }, {immediate: true})
    const unsubscribe = session.index.onChange(changes => {
        if (changes.some(c => c.uuid === file.value?.uuid && c.text)) void load()
    })
    onBeforeUnmount(() => {
        request++
        unsubscribe()
    })
}

// The shown view, by embed: a link or a card by its file and subpath, a block by its text (moved to the new text when
// the block is written).
// ponytail: identical blocks (or links, or cards) in one note share their view; key by position if that ever matters.
const views = useState<Record<string, string>>('bases-embed-views', () => ({}))
const viewKey = computed(() => {
    const here = props.host.notePath
    if (inBlock) return `${here}\n${text.value}`
    return `${here}#${props.linkData?.referenceId ?? props.filePath}#${props.subpath ?? ''}`
})
const view = ref(views.value[viewKey.value] ?? props.subpath ?? '')
watch(view, name => views.value[viewKey.value] = name)

/** The block's editor and the position of its opening fence. */
function blockPlace() {
    const widget = root.value?.closest<HTMLElement>('.cm-embed-widget')
    const editor = widget?.closest<HTMLElement>('.cm-editor')
    const cm = editor ? EditorView.findFromDOM(editor) : null
    return cm && widget ? {cm, pos: cm.posAtDOM(widget), nested: !!editor?.parentElement?.closest('.cm-editor')} : null
}
// A block in a callout or table cell sits in a read-only copy of the note (a nested editor): Obsidian doesn't edit
// those, and a write would only change the copy. Known once the widget is attached.
const readonly = ref(false)
onMounted(() => queueMicrotask(() => readonly.value = inBlock && !!blockPlace()?.nested))

/** Replaces the block's YAML, as Obsidian does: the base's text, then a blank line before the closing fence. */
function writeBlock(next: string) {
    const place = blockPlace()
    if (!place) return
    const {cm, pos} = place, doc = cm.state.doc
    const open = doc.lineAt(pos)
    const fence = /^\s*(`{3,}|~{3,})/.exec(open.text)?.[1]
    if (!fence) return
    for (let n = open.number + 1; n <= doc.lines; n++) {
        const line = doc.line(n)
        if (line.text.trim().startsWith(fence) && /^\s*[`~]+\s*$/.test(line.text)) {
            cm.dispatch({changes: {from: doc.line(open.number + 1).from, to: line.from, insert: `${next}\n`}})
            return
        }
    }
}

// Writing a block redraws it (a new embed), so it waits for the edit's handler to finish, which may still switch the
// view; edits in the same tick go in one write, and the view goes with the new text.
let pending: string | null = null
async function save(next: string) {
    text.value = next
    if (inBlock) {
        if (pending === null) void nextTick(() => {
            views.value[viewKey.value] = view.value
            writeBlock(pending!)
            pending = null
        })
        pending = next
        return
    }
    if (!writeFile.value) return
    request++
    const task = saving = writeFile.value(next)
    try {
        await task
    } catch (error) {
        if (saving !== task) return
        toast.add({title: t('plugins.bases.saveFailed'), description: String(error), color: 'error', icon: 'lucide:circle-alert'})
        void load()
    } finally {
        if (saving === task) saving = undefined
    }
}
</script>

<template>
    <!-- `contain: inline-size`: wide layouts (a kanban's columns) scroll inside rather than widening the note. -->
    <div
        v-if="session && text !== null"
        ref="root"
        class="flex flex-col text-sm [contain:inline-size]"
        :class="card ? 'h-full' : 'my-2 rounded-lg border border-default overflow-hidden bg-default'"
    >
        <BasesBase
            :model-value="text"
            v-model:view="view"
            :session="session"
            :this-path="host.notePath"
            :embed="card ? 'card' : 'note'"
            :readonly="readonly || (!inBlock && !writeFile)"
            @update:model-value="save"
        />
    </div>
</template>
