<script setup lang="ts">
import type {TypeTerm} from "@type32/workflows/core"
import {defaultMessages, useWorkflowEditor, WorkflowViews, WorkflowWidget, WorkflowWorkbench, type WorkflowView} from "@type32/workflows/vue"
import {readText, writeText} from "@tauri-apps/plugin-clipboard-manager"
import type {DropdownMenuItem} from "@nuxt/ui"
import type {SessionContext} from "#shared/plugin/api"
import {ViewerLayout} from "~/plugin/ui"
import type {UndoResult} from "../../shared/effects"
import {useNotify} from "../lib/notify"
import {useWorkflowManifest} from "../lib/useWorkflowManifest"
import {newWorkflow, parseWorkflow, useWorkflowRunner} from "../lib/useWorkflowRunner"
import {useWorkflowWords} from "../lib/words"
import type {RunOutcome} from "../api"

/**
 * The `.workflow` editor (workspace mode only): a page of steps, or the same workflow as a canvas. The file is
 * untrusted JSON: it's loaded through `migrate`, and a file that doesn't load stays read-only. Edits serialize back
 * into the text model, which the tab autosaves.
 */
const fileName = defineModel<string>('fileName')
const content = defineModel<string>({default: ''})
defineModel<boolean>('contentSaved', {default: false})
const props = withDefaults(defineProps<{
    renaming: boolean,
    filePath?: string,
    sessionId: string,
    session: SessionContext,
    disabled?: boolean,
}>(), {filePath: '', disabled: false})
const emit = defineEmits<{ rename: [oldValue: string, newValue: string] }>()

const {t} = useI18n()
const notify = useNotify()
const runner = useWorkflowRunner(props.session)

const initial = parseWorkflow(content.value)
const loadProblems = ref(initial.problems)

const words = useWorkflowWords()
// Step names follow the app's language as of opening the tab.
const editor = useWorkflowEditor(useWorkflowManifest().value, initial.doc ?? newWorkflow(), {
    // A getter, so a locale switch reaches them.
    messages: () => words.messages(defaultMessages),
    show: words.show,
    problem: words.problem,
    clipboard: {read: readText, write: writeText},
})
// A tab opens as what was chosen last, in any of them.
const lastView = useLocalStorage<WorkflowView>('vertex-workflow-view', 'steps')
const view = ref(lastView.value)
watch(view, chosen => { lastView.value = chosen })
const title = computed(() => (fileName.value ?? '').replace(/\.workflow$/i, ''))

/** The picker an Entry, File, Note or Folder literal gets, by its resolved type. */
const PATH_WIDGETS: Record<string, {kind: 'file' | 'folder' | 'any', extensions?: string}> = {
    'vertex.Entry': {kind: 'any'},
    'vertex.File': {kind: 'file'},
    'vertex.Note': {kind: 'file', extensions: 'md'},
    'vertex.Folder': {kind: 'folder'},
}
const pathWidget = (type: TypeTerm | undefined) => (type?.kind === 'con' ? PATH_WIDGETS[type.id] : undefined)
const canvasKey = ref(0)

// Text ↔ document. `written` is the last text this viewer produced, so its own saves don't reload it. An edit made
// here carries the file's trust from the program it had (the text before) to the new one; an empty file had none.
let written = content.value
const serialize = () => `${JSON.stringify(editor.snapshot(), null, 2)}\n`
watch(() => editor.document.value, () => {
    if (loadProblems.value.length) return
    const text = serialize()
    if (text === content.value) return
    const before = content.value.trim() ? parseWorkflow(content.value).doc : undefined
    if (before || !content.value.trim()) runner.followEdit(props.filePath, before, editor.snapshot())
    written = text
    content.value = text
}, {deep: true})
watch(content, text => {
    if (text === written) return
    written = text
    const next = parseWorkflow(text)
    loadProblems.value = next.problems
    if (next.doc) {
        editor.document.value = next.doc
        canvasKey.value++
    }
})

const busy = ref(false)
const outcome = shallowRef<RunOutcome>()
const undone = shallowRef<UndoResult>()
const listed = ref(false)

// Runs go through the editor, so its views show them live and can pause, step or stop them. Trust is asked first, so
// nothing of a run shows behind that question.
async function act(kind: 'dry' | 'run', stepping = false) {
    if (busy.value || editor.running.value || !editor.ready()) return
    undone.value = outcome.value = undefined
    try {
        const doc = editor.snapshot()
        const name = title.value || t('plugins.workflows.fileType')
        if (kind === 'run' && !await runner.askTrust(doc, name, props.filePath)) return notify.info(t('plugins.workflows.workflow.declined'))
        editor.stepping.value = stepping
        const out = await editor.run(live => kind === 'dry' ? runner.dryRun(doc, name, {}, live) : runner.run(doc, name, props.filePath, {}, live))
        if (!out) return notify.info(t('plugins.workflows.workflow.declined'))
        outcome.value = out
        listed.value = out.dry && out.ops.length > 0
        if (out.result.fault?.node) editor.focus(out.result.fault.node)
    } catch (error) {
        notify.error(t('plugins.workflows.workflow.failed'), await runner.failureOf(error, editor.snapshot()))
    } finally {
        editor.stepping.value = false
    }
}
defineShortcuts({meta_enter: () => act('run'), meta_shift_enter: () => act('dry')})

async function undo() {
    busy.value = true
    try {
        undone.value = await runner.undo()
        outcome.value = undefined
        editor.trace.value = []
    } catch (error) {
        notify.error(t('plugins.workflows.workflow.failed'), await runner.failureOf(error))
    } finally {
        busy.value = false
    }
}
function closeReport() {
    outcome.value = undone.value = undefined
    editor.trace.value = []
}
const runMenu = computed<DropdownMenuItem[]>(() => [
    {label: t('plugins.workflows.workflow.stepByStep'), icon: 'i-lucide-step-forward', onSelect: () => void act('run', true)},
])

/** How the last run went, or its undo, in a line. */
const report = computed(() => {
    const u = undone.value
    if (u) {
        const reasons = [...new Set(u.skipped.map(s => words.problem(s.reason) ?? s.reason))].join('; ')
        return {
            icon: 'i-lucide-undo-2', color: u.skipped.length ? 'text-warning' : 'text-muted',
            text: [t('plugins.workflows.workflow.undone', {count: u.undone}, u.undone), u.skipped.length && t('plugins.workflows.workflow.undoSkipped', {count: u.skipped.length, reasons}, u.skipped.length)].filter(Boolean).join(' '),
        }
    }
    const out = outcome.value
    if (!out) return undefined
    const {fault, status} = out.result
    const count = out.ops.length
    const changes = t(out.dry ? 'plugins.workflows.workflow.wouldChangeCount' : 'plugins.workflows.workflow.changedCount', {count}, count)
    if (status === 'ok') return out.dry ? {icon: 'i-lucide-eye', color: 'text-primary', text: changes} : {icon: 'i-lucide-circle-check', color: 'text-success', text: `${t('plugins.workflows.workflow.ok')} ${changes}`}
    if (!fault || status === 'aborted') return {icon: 'i-lucide-square', color: 'text-muted', text: `${t('plugins.workflows.workflow.aborted')} ${changes}`}
    const where = fault.node ? t('plugins.workflows.workflow.fault', {step: editor.said(fault.node)}) : t('plugins.workflows.workflow.faultPlain')
    return {icon: 'i-lucide-circle-alert', color: 'text-error', text: `${where} ${editor.explainFault(fault)} ${count ? changes : ''}`}
})
</script>

<template>
    <ViewerLayout
        scrollMode="none"
        v-model:fileName="fileName"
        @onRename="(oldValue: string, newValue: string) => emit('rename', oldValue, newValue)"
        :filePath="filePath"
        :renaming="renaming"
        :showStatusBar="false"
        :topSpacing="false"
        :bottomSpacing="false"
        :cursorText="false"
    >
        <template v-if="!loadProblems.length" #header-left>
            <WorkflowViews v-model="view" :editor="editor"/>
        </template>
        <template v-if="!loadProblems.length" #header-right>
            <div class="flex items-center gap-1" data-part="workflow-run">
                <UTooltip v-if="runner.canUndo.value && !editor.running.value" :text="t('plugins.workflows.workflow.undoHint')">
                    <UButton
                        size="sm" color="neutral" variant="ghost" icon="i-lucide-undo-2"
                        :aria-label="t('plugins.workflows.workflow.undoHint')" :disabled="busy" @click="undo"
                    />
                </UTooltip>
                <template v-if="editor.running.value">
                    <UButton
                        v-if="!editor.pausedAt.value && !editor.stepping.value"
                        size="sm" color="neutral" variant="ghost" icon="i-lucide-pause"
                        :label="t('plugins.workflows.canvas.pause')" @click="editor.stepping.value = true"
                    />
                    <UButton size="sm" color="neutral" variant="soft" icon="i-lucide-square" :label="t('plugins.workflows.workflow.stop')" @click="editor.cancel()"/>
                </template>
                <template v-else>
                    <UTooltip :text="t('plugins.workflows.workflow.dryRunHint')">
                        <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-eye" :label="t('plugins.workflows.workflow.dryRun')" :disabled="busy" @click="act('dry')"/>
                    </UTooltip>
                    <UFieldGroup size="sm">
                        <UButton color="neutral" variant="soft" icon="i-lucide-play" :label="t('plugins.workflows.workflow.run')" :disabled="busy" @click="act('run')"/>
                        <UDropdownMenu :items="runMenu" :content="{align: 'end'}">
                            <UButton color="neutral" variant="soft" icon="i-lucide-chevron-down" :aria-label="t('plugins.workflows.workflow.runMore')" :disabled="busy"/>
                        </UDropdownMenu>
                    </UFieldGroup>
                </template>
            </div>
        </template>
        <div
            v-if="loadProblems.length"
            class="w-full p-6 pt-12"
        >
            <UAlert
                color="error"
                variant="soft"
                icon="i-lucide-file-x"
                :title="t('plugins.workflows.workflow.invalid')"
                :description="t('plugins.workflows.workflow.invalidDescription')"
            />
            <ul class="mt-3 space-y-1 font-mono text-xs text-muted">
                <li v-for="(d, i) in loadProblems" :key="i">{{ d.message }}</li>
            </ul>
        </div>
        <!-- Under the header, whose gradient fades it out at the top, as a note fades under it. -->
        <div
            v-else
            class="workflow-viewer w-full h-full"
        >
            <WorkflowWorkbench :key="canvasKey" v-model:view="view" :editor="editor" :title="title" :top="40">
                <template #widget="w">
                    <WorkflowPathWidget
                        v-if="pathWidget(w.type)"
                        :kind="pathWidget(w.type)!.kind"
                        :extensions="pathWidget(w.type)!.extensions"
                        :session-id="props.sessionId"
                        :value="w.value"
                        :fallback="w.fallback"
                        :update="w.update"
                        :embedded="w.where === 'menu'"
                    />
                    <WorkflowDataWidget
                        v-else-if="w.schema?.type === 'array' || w.schema?.type === 'object'"
                        :port="w.port"
                        :schema="w.schema"
                        :value="w.value"
                        :fallback="w.fallback"
                        :update="w.update"
                        :embedded="w.where === 'menu'"
                    />
                    <WorkflowWidget v-else v-bind="w"/>
                </template>
                <template #report>
                    <section v-if="report" class="wf-float flex flex-col overflow-hidden" data-part="workflow-report" role="status">
                        <div v-if="listed && outcome" class="max-h-56 overflow-y-auto fade-edges px-3.5 pt-3">
                            <WorkflowOps :ops="outcome.ops"/>
                        </div>
                        <div class="flex items-center gap-2 py-1.5 ps-3.5 pe-1.5 text-sm">
                            <UIcon :name="report.icon" class="size-4 shrink-0" :class="report.color"/>
                            <p class="min-w-0 grow pe-2">{{ report.text }}</p>
                            <UButton
                                v-if="outcome?.ops.length" size="sm" color="neutral" variant="ghost"
                                :label="t(listed ? 'plugins.workflows.workflow.hide' : 'plugins.workflows.workflow.show')" @click="listed = !listed"
                            />
                            <UButton v-if="outcome?.dry && outcome.result.status === 'ok' && outcome.ops.length" size="sm" color="neutral" variant="soft" :label="t('plugins.workflows.workflow.run')" @click="act('run')"/>
                            <UButton v-else-if="outcome && !outcome.dry && runner.canUndo.value" size="sm" color="neutral" variant="ghost" :label="t('plugins.workflows.workflow.undo')" :disabled="busy" @click="undo"/>
                            <UButton size="sm" color="neutral" variant="ghost" icon="i-lucide-x" :aria-label="t('plugins.workflows.workflow.close')" @click="closeReport"/>
                        </div>
                    </section>
                </template>
            </WorkflowWorkbench>
        </div>
    </ViewerLayout>
</template>

<style scoped>
/* It moves as the theme says. */
.workflow-viewer {
    --wf-enter: var(--vertex-pane-enter);
    --wf-exit: var(--vertex-pane-exit);
    --wf-ease: var(--vertex-pane-ease);
}
</style>
