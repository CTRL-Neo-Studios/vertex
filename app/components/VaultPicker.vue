<script setup lang="ts">
import type {TreeItem, TreeProps} from "@nuxt/ui"
import type {UITreeNode} from "#shared/types/active/workspace"
import type {VaultPickerProps} from "#shared/plugin/components"
import {extensionOf} from "#shared/utils/vault"
import {useActiveSessions} from "~/composables/active/useActiveSessions"
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex"

/**
 * The vault as a tree to pick from: files, folders or either, one or several, optionally only some extensions
 * (comma-separated). Searching lists matches flat. The model is vault-relative paths (`''` = the vault root).
 */
const props = withDefaults(defineProps<Omit<VaultPickerProps, 'modelValue'>>(), {kind: 'any', multiple: false, extensions: ''})
const model = defineModel<string[]>({default: () => []})
const {t} = useI18n()
const {fileTree} = useActiveWorkspaceIndex(useActiveSessions().getSession(props.sessionId))

const query = ref('')
const term = ref('')
// Each search walks the vault. Flush on ArrowDown so an immediate Enter can't pick a stale row.
const search = useDebounceFn(() => { term.value = query.value }, 150)
watch(query, search, {flush: 'sync'})
onScopeDispose(search.cancel)
const tree = useTemplateRef<{ $el: HTMLElement }>('tree')
// Nuxt UI passes item.value to its label function, but Reka already supplies the value.
const virtualize = {textContent: (item: TreeItem) => item.label ?? ''} as unknown as TreeProps['virtualize']
const selection = computed(() => {
    const items = model.value.map(path => ({id: `p:${path}`}))
    return props.multiple ? items : items[0]
})

async function focusResults(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    search.flush()
    await nextTick()
    tree.value?.$el.querySelector<HTMLElement>('[role=treeitem]')?.focus()
}

const expanded = ref<string[]>([])
const wanted = computed(() => props.extensions.split(/[\s,]+/).map(e => e.replace(/^\./, '').toLowerCase()).filter(Boolean))
const pickable = (node: UITreeNode) => props.kind === 'any' || (props.kind === 'folder') === node.isFolder
// Folders always show, so files inside them can be reached.
const shown = (node: UITreeNode) => node.isFolder || (props.kind !== 'folder' && (!wanted.value.length || wanted.value.includes(extensionOf(node.relativePath).toLowerCase())))

function toggle(path: string) {
    if (!props.multiple) model.value = [path]
    else model.value = model.value.includes(path) ? model.value.filter(p => p !== path) : [...model.value, path]
}

const item = (path: string, label: string, isFolder: boolean, canPick: boolean, children?: TreeItem[]): TreeItem => ({
    id: `p:${path}`,
    path,
    label,
    icon: isFolder ? undefined : 'i-lucide-file',
    children,
    onSelect(e: Event) {
        e.preventDefault()
        if (canPick) toggle(path)
    },
})

const items = computed<TreeItem[]>(() => {
    const q = term.value.trim().toLowerCase()
    if (q) {
        const found: TreeItem[] = []
        const walk = (nodes: UITreeNode[]) => nodes.forEach(n => {
            if (shown(n) && pickable(n) && n.fileName.toLowerCase().includes(q)) found.push(item(n.relativePath, n.relativePath, n.isFolder, true))
            if (n.isFolder) walk(n.children)
        })
        walk(fileTree.value)
        return found
    }
    const build = (nodes: UITreeNode[]): TreeItem[] => nodes.filter(shown).map(n =>
        item(n.relativePath, n.fileName, n.isFolder, pickable(n), n.isFolder ? build(n.children) : undefined))
    const tree = build(fileTree.value)
    return props.kind === 'folder' ? [item('', t('app.editor.ui.vaultPicker.root'), true, true), ...tree] : tree
})
</script>

<template>
    <div class="flex flex-col gap-2" data-part="vault-picker">
        <UInput
            v-model="query" icon="i-lucide-search" size="sm" autofocus
            :placeholder="t('app.editor.ui.vaultPicker.search')" :aria-label="t('app.editor.ui.vaultPicker.search')"
            @keydown.down="focusResults"
        />
        <!-- Virtual: only the rows on screen are drawn (a vault's tree or a one-letter search can be thousands). -->
        <UTree
            ref="tree"
            v-model:expanded="expanded"
            :items="items" :get-key="(i: TreeItem) => i.id as string"
            :model-value="selection" :multiple="props.multiple"
            size="sm" :virtualize class="max-h-72 overscroll-contain"
            :aria-label="t('app.editor.ui.vaultPicker.choose')"
        >
            <template #item-label="{item: i}"><span :data-flow-id="i.path">{{ i.label }}</span></template>
            <template #item-trailing="{item: i}">
                <UIcon v-if="model.includes(i.path)" name="i-lucide-check" class="size-4 shrink-0 text-primary"/>
            </template>
        </UTree>
        <p v-if="!items.length" class="p-2 text-sm text-muted">{{ t('app.editor.ui.vaultPicker.nothing') }}</p>
    </div>
</template>
