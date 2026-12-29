<script setup lang="ts">
import {EditorView} from '@codemirror/view'
import {panelSamples} from '#shared/plugin/panelSamples'
import {stockPreset, type ThemePreset} from '#shared/utils/themePreset'
import {panelViews} from '~/utils/panelViews'
import {contributionOwner} from '~/utils/plugins/runtime'

const {preset} = defineProps<{preset: ThemePreset}>()
const {t} = useI18n()
const sample = `# ${t('app.settings.gallery.title')}
${t('app.settings.gallery.paragraph')}
## ${t('app.settings.gallery.heading')}
${t('app.settings.gallery.detail')}

\`\`\`js
const tide = 'low'
\`\`\``
const editor = useTemplateRef<{view?: EditorView}>('editor')
const view = computed(() => editor.value?.view)
const open = ref(false)
const popover = computed(() => ({align: 'end' as const, 'aria-label': t('app.settings.gallery.options')}))

// Only live registrations with a session-free sample can participate. Never load a disabled plugin.
const panel = computed(() => {
    for (const def of panelViews.values()) {
        const ui = panelSamples.get(def)
        if (ui) return {def, ui, owner: contributionOwner(def)}
    }
    return undefined
})
const extensions = computed(() => [
    EditorView.contentAttributes.of({'aria-label': t('app.settings.gallery.editor')}),
    panel.value?.ui.extension ?? [],
])
function reset() {
    const target = view.value
    if (target) target.dispatch({changes: {from: 0, to: target.state.doc.length, insert: sample}, selection: {anchor: 0}, scrollIntoView: true})
    open.value = false
}
</script>

<template>
    <div data-theme-preview class="min-w-0">
        <p class="text-sm text-muted mb-2">{{ t('app.settings.gallery.temporary') }}</p>
        <div class="workspace rounded-lg overflow-hidden ring ring-default" data-part="workspace">
            <SettingsThemeSampleLayout :layout="preset.layout ?? stockPreset.layout" class="flex-1">
                <template #menu>
                    <UPopover v-model:open="open" :content="popover">
                        <UButton
                            data-theme-overlay icon="i-lucide-chevron-down" size="xs" variant="soft"
                            :aria-label="t('app.settings.gallery.options')" :title="t('app.settings.gallery.options')"
                        />
                        <template #content>
                            <div data-theme-popover class="p-2 w-52 max-w-full space-y-2">
                                <p class="px-1 text-sm font-medium text-highlighted">{{ t('app.settings.gallery.options') }}</p>
                                <UButton block data-theme-reset variant="soft" icon="i-lucide-rotate-ccw" :label="t('app.settings.gallery.reset')" @click="reset"/>
                            </div>
                        </template>
                    </UPopover>
                </template>
                <!-- Keep focus on the invoking control at mount and let Tab leave the editor. -->
                <div data-theme-editor data-part="editor" :inert="!view" class="min-h-full p-3" @keydown.tab.capture.stop>
                    <Editor
                        ref="editor" class="mx-auto w-full" :model-value="sample" :extensions :fold-gutter="false"
                        :properties="false" :placeholder="t('app.settings.gallery.editor')" context-menu-size="sm"
                    />
                </div>
            </SettingsThemeSampleLayout>
            <aside v-if="panel && view" data-theme-plugin :aria-label="t(panel.def.label)" class="overflow-auto p-1">
                <div class="flex items-center gap-1.5 px-2 p-1 text-xs font-semibold text-muted">
                    <UIcon :name="panel.def.icon" class="shrink-0"/>{{ t(panel.def.label) }}
                </div>
                <PluginMount :ui="panel.ui" :owner="panel.owner" :props="{view}"/>
            </aside>
        </div>
    </div>
</template>

<style scoped>
[data-theme-preview], [data-theme-editor] { container-type: inline-size; }
.workspace { display: flex; height: 16rem; background: var(--vertex-ground); }
[data-theme-plugin] { width: clamp(8rem, 24%, 12rem); }
@container (width < 28rem) {
    .workspace { flex-direction: column; height: 21rem; }
    [data-theme-plugin] { width: 100%; max-height: 7rem; }
}
[data-theme-editor] { max-width: var(--vertex-measure); margin-inline: auto; }
[data-theme-editor]:focus-within { outline: 2px solid var(--ui-primary); outline-offset: -2px; border-radius: var(--vertex-sheet-radius); }
[data-theme-editor] :deep(.cm-content:not(.cm-content .cm-content)) {
    color: var(--ui-text-highlighted);
    font-family: var(--font-editor);
    font-size: var(--vertex-editor-size);
    line-height: var(--vertex-leading);
    font-weight: 400;
}
[data-theme-editor] :deep(.cm-heading) { line-height: 1.25 !important; font-weight: 580; letter-spacing: -.022em; }
[data-theme-editor] :deep(.cm-heading-1) { font-size: clamp(1.625rem, 5cqw, 2.25rem) !important; font-weight: 620; letter-spacing: -.038em; }
[data-theme-editor] :deep(.cm-heading-2) { font-size: 1.375rem !important; }
</style>
