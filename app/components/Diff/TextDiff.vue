<script setup lang="ts">
import type {TextDiffProps} from "#shared/plugin/components";
import {useRowMotion} from "#shared/plugin/rows";
import {diffCounts, isBinaryText, lineDiff, splitRows, type DiffFold, type DiffLine} from "#shared/utils/textDiff";

/**
 * Two versions of a text, line by line: side by side when there's room and in one column when there isn't; unchanged
 * stretches fold (click to open; an opened fold stays open when the text changes). Where the versions come from is the
 * caller's (git's diff tab, a chat's staged change). `sides` missing = still loading; a side missing = the file isn't
 * on it (new, deleted). `failed` shows instead of the diff. The `header` slot gets the +/− counts.
 */
const props = defineProps<TextDiffProps>()
defineSlots<{ header?(props: { added: number, removed: number, binary: boolean }): unknown }>()
const {t} = useI18n()

const binary = computed(() => [props.sides?.before, props.sides?.after].some(text => text !== undefined && isBinaryText(text)))
const items = computed(() => (props.sides && !binary.value ? lineDiff(props.sides.before ?? '', props.sides.after ?? '') : []))
const counts = computed(() => diffCounts(items.value))
// Folds are known by their first line, so an opened one stays open when the diff reloads.
const opened = ref(new Set<number>())
const foldKey = (fold: DiffFold) => fold.lines[0]?.old ?? 0
const shown = computed(() => items.value.flatMap(i => (i.kind === 'fold' && opened.value.has(foldKey(i)) ? i.lines : [i])))
const rows = computed(() => splitRows(shown.value))
const unfold = (fold: DiffFold) => (opened.value = new Set([...opened.value, foldKey(fold)]))
type SplitRow = (typeof rows.value)[number]
type UnifiedRow = (typeof shown.value)[number]

const box = useTemplateRef<HTMLElement>('box')
const {width} = useElementSize(box)
const sideBySide = computed(() => width.value >= 760)

const list = () => box.value?.querySelector<HTMLElement>('[data-diff-layout]') ?? undefined
const moving = useRowMotion(list, () => [...list()?.querySelectorAll<HTMLElement>('[data-index]') ?? []].flatMap(el => {
    const name = el.querySelector<HTMLElement>('[data-line]')?.dataset.line
    return name ? [[name, el] as const] : []
}))
watch(opened, () => moving())

const lineClass = (line?: DiffLine) =>
    !line ? 'bg-elevated/40' : line.kind === 'add' ? 'bg-success/10' : line.kind === 'del' ? 'bg-error/10' : ''
const sign = (line?: DiffLine) => (line?.kind === 'add' ? '+' : line?.kind === 'del' ? '−' : '')
const signClass = (line?: DiffLine) => (line?.kind === 'add' ? 'text-success' : 'text-error')
</script>

<template>
    <div class="h-full min-h-0 flex flex-col">
        <slot name="header" :added="counts.added" :removed="counts.removed" :binary/>
        <div ref="box" class="flex-1 min-h-0">
            <UEmpty
                v-if="failed"
                variant="naked"
                size="sm"
                icon="i-lucide-file-x"
                class="h-full"
                :title="t('app.diff.loadFailed')"
            />
            <UEmpty
                v-else-if="binary"
                variant="naked"
                size="sm"
                icon="i-lucide-file-question"
                class="h-full"
                :title="t('app.diff.binary')"
                :description="t('app.diff.binaryHint')"
            />
            <UEmpty
                v-else-if="sides && !counts.added && !counts.removed"
                variant="naked"
                size="sm"
                icon="i-lucide-circle-check"
                class="h-full"
                :title="t('app.diff.noChanges')"
            />
            <!-- Only the rows on screen exist (a new 20 000-line file is otherwise 160 000 elements); rows wrap, so each is
                 measured. Find in page reaches only the drawn rows. The scrollbar's room is always kept: WebKit leaves
                 rows drawn before it appears at the width they had. -->
            <UScrollArea
                v-else-if="sides && sideBySide"
                key="split"
                :items="rows"
                :virtualize="{estimateSize: 20, paddingStart: 8, paddingEnd: 8}"
                class="h-full overflow-y-scroll! font-mono text-xs leading-5 fade-edges"
                data-diff-layout="split"
            >
                <template #default="{item: row}: {item: SplitRow}">
                    <button
                        v-if="'fold' in row"
                        type="button"
                        :data-line="`fold ${foldKey(row.fold)}`"
                        class="mx-2 w-[calc(100%-1rem)] rounded-md py-0.5 bg-elevated/60 hover:bg-elevated text-center text-muted font-sans"
                        @click="unfold(row.fold)"
                    >
                        {{ t('app.diff.unchanged', {count: row.fold.lines.length}) }}
                    </button>
                    <div v-else class="grid grid-cols-2 gap-x-1" :data-line="`${row.left?.old} ${row.right?.new}`">
                        <div v-for="(line, side) in [row.left, row.right]" :key="side" :class="['flex min-w-0', lineClass(line)]">
                            <span class="w-12 shrink-0 pe-2 text-right text-dimmed tabular-nums select-none">{{ side === 0 ? line?.old : line?.new }}</span>
                            <span :class="['w-4 shrink-0 select-none', signClass(line)]">{{ sign(line) }}</span>
                            <span class="flex-1 min-w-0 pe-3 whitespace-pre-wrap break-words">{{ line?.text }}</span>
                        </div>
                    </div>
                </template>
            </UScrollArea>
            <UScrollArea
                v-else-if="sides"
                key="unified"
                :items="shown"
                :virtualize="{estimateSize: 20, paddingStart: 8, paddingEnd: 8}"
                class="h-full overflow-y-scroll! font-mono text-xs leading-5 fade-edges"
                data-diff-layout="unified"
            >
                <template #default="{item}: {item: UnifiedRow}">
                    <button
                        v-if="item.kind === 'fold'"
                        type="button"
                        :data-line="`fold ${foldKey(item)}`"
                        class="mx-2 w-[calc(100%-1rem)] rounded-md py-0.5 bg-elevated/60 hover:bg-elevated text-center text-muted font-sans"
                        @click="unfold(item)"
                    >
                        {{ t('app.diff.unchanged', {count: item.lines.length}) }}
                    </button>
                    <div v-else :class="['flex min-w-0', lineClass(item)]" :data-line="`${item.old} ${item.new}`">
                        <span class="w-10 shrink-0 pe-2 text-right text-dimmed tabular-nums select-none">{{ item.old }}</span>
                        <span class="w-10 shrink-0 pe-2 text-right text-dimmed tabular-nums select-none">{{ item.new }}</span>
                        <span :class="['w-4 shrink-0 select-none', signClass(item)]">{{ sign(item) }}</span>
                        <span class="flex-1 min-w-0 pe-3 whitespace-pre-wrap break-words">{{ item.text }}</span>
                    </div>
                </template>
            </UScrollArea>
        </div>
    </div>
</template>
