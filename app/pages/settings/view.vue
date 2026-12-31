<script setup lang="ts">
import type {SelectItem} from '@nuxt/ui'
import type {PanelLayout} from "#shared/types/app/settings";
import {PANEL_COLUMNS} from "#shared/utils/defaults/apps";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import PanelArrangement from "~/components/Settings/PanelArrangement.vue";

definePageMeta({
    layout: 'settings'
})

const {t} = useI18n()
const {config, load} = useAppSettings()
const scope = useSettingsScope()
onMounted(load)

const statusBarItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.statusBarOnHover'), value: 'show-on-hover'},
    {label: t('app.settings.view.statusBarAlways'), value: 'always-shown'},
    {label: t('app.settings.view.statusBarNever'), value: 'always-hidden'},
])
const updateLinksItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.updateLinksAsk'), value: 'ask'},
    {label: t('app.settings.view.updateLinksUpdate'), value: 'update'},
    {label: t('app.settings.view.updateLinksKeep'), value: 'keep'},
])
const deletedFilesItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.deletedFilesTrash'), value: 'trash'},
    {label: t('app.settings.view.deletedFilesWorkspace'), value: 'workspaceTrash'},
    {label: t('app.settings.view.deletedFilesPermanent'), value: 'permanent'},
])
const filePaths = ['fileConfig.updateLinks' as const, 'fileConfig.deletedFiles' as const, 'fileConfig.attachmentsFolder' as const]
/** A folder path as typed: no leading or trailing slashes; empty means the top level. */
const folderPath = (event: Event) => (event.target as HTMLInputElement).value.trim().replace(/^\/+|\/+$/g, '')
const editorToggles = ['selectionToolbar', 'slashMenu', 'blockHandle'] as const
const foldArrowsItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.foldArrowsAlways'), value: 'always'},
    {label: t('app.settings.view.foldArrowsBlock'), value: 'block'},
    {label: t('app.settings.view.foldArrowsEditor'), value: 'editor'},
    {label: t('app.settings.view.foldArrowsFolded'), value: 'folded'},
    {label: t('app.settings.view.foldArrowsNever'), value: 'never'},
])
const headerTools = ['headerHistory', 'headerFormatting'] as const
const headerToolsItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.headerToolsLeft'), value: 'left'},
    {label: t('app.settings.view.headerToolsRight'), value: 'right'},
    {label: t('app.settings.view.headerToolsHidden'), value: 'hidden'},
])
const editorPanelPaths = [
    'viewConfig.editorPanel.showStatusBar' as const,
    'viewConfig.editorPanel.foldArrows' as const,
    ...[...editorToggles, ...headerTools].map(k => `viewConfig.editorPanel.${k}` as const),
]

const panelStyleItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.panelStyleButtons'), value: 'buttons'},
    {label: t('app.settings.view.panelStyleStrip'), value: 'strip'},
])
const panelNavigationItems = computed<SelectItem[]>(() => [
    {label: t('app.settings.view.panelGrid'), value: 'grid'},
    {label: t('app.settings.view.panelList'), value: 'list'},
])
const panels = computed(() => scope.effective.value?.viewConfig.panels)
const layoutPaths = ['viewConfig.panels.left', 'viewConfig.panels.right', 'viewConfig.panels.bottom', 'viewConfig.panels.hidden'] as const
const panelPaths = ['viewConfig.panels.style' as const, 'viewConfig.panels.navigation' as const, 'viewConfig.panels.columns' as const, ...layoutPaths]
const panelLayout = computed<PanelLayout>(() => ({
    left: scope.value('viewConfig.panels.left'),
    right: scope.value('viewConfig.panels.right'),
    bottom: scope.value('viewConfig.panels.bottom'),
    hidden: scope.value('viewConfig.panels.hidden'),
}))
const setLayout = (next: PanelLayout) => scope.set({[layoutPaths[0]]: next.left, [layoutPaths[1]]: next.right, [layoutPaths[2]]: next.bottom, [layoutPaths[3]]: next.hidden})
</script>

<template>
    <SettingsScrollLayout :title="t('app.settings.view.title')" v-if="config">
        <div class="space-y-7">
            <SettingsSection :title="t('app.settings.view.files')" :dirty="scope.isDirty(filePaths)" @reset="scope.reset(filePaths)">
                <SettingsRow setting="fileConfig.updateLinks" :label="t('app.settings.view.updateLinks')" :description="t('app.settings.view.updateLinksDescription')" :info="t('app.settings.view.updateLinksInfo')">
                    <USelect
                        :model-value="scope.value('fileConfig.updateLinks')"
                        :aria-label="t('app.settings.view.updateLinks')"
                        :items="updateLinksItems"
                        class="w-52"
                        @update:model-value="scope.set({'fileConfig.updateLinks': $event})"
                    />
                </SettingsRow>
                <SettingsRow setting="fileConfig.deletedFiles" :label="t('app.settings.view.deletedFiles')" :description="t('app.settings.view.deletedFilesDescription')" :info="t('app.settings.view.deletedFilesInfo')">
                    <USelect
                        :model-value="scope.value('fileConfig.deletedFiles')"
                        :aria-label="t('app.settings.view.deletedFiles')"
                        :items="deletedFilesItems"
                        class="w-52"
                        @update:model-value="scope.set({'fileConfig.deletedFiles': $event})"
                    />
                </SettingsRow>
                <SettingsRow setting="fileConfig.attachmentsFolder" :label="t('app.settings.view.attachmentsFolder')" :description="t('app.settings.view.attachmentsFolderDescription')" :info="t('app.settings.view.attachmentsFolderInfo')">
                    <UInput
                        :model-value="scope.value('fileConfig.attachmentsFolder')"
                        :aria-label="t('app.settings.view.attachmentsFolder')"
                        :placeholder="t('app.settings.view.attachmentsFolderTop')"
                        class="w-52"
                        @change="scope.set({'fileConfig.attachmentsFolder': folderPath($event)})"
                    />
                </SettingsRow>
            </SettingsSection>

            <SettingsSection
                :title="t('app.settings.view.editorPanel')"
                :dirty="scope.isDirty(editorPanelPaths)"
                @reset="scope.reset(editorPanelPaths)"
            >
                <SettingsRow setting="viewConfig.editorPanel.showStatusBar" :label="t('app.settings.view.statusBar')" :description="t('app.settings.view.statusBarDescription')">
                    <USelect
                        :model-value="scope.value('viewConfig.editorPanel.showStatusBar')"
                        :aria-label="t('app.settings.view.statusBar')"
                        :items="statusBarItems"
                        class="w-52"
                        @update:model-value="scope.set({'viewConfig.editorPanel.showStatusBar': $event})"
                    />
                </SettingsRow>
                <SettingsRow
                    v-for="key in editorToggles"
                    :key="key"
                    :setting="`viewConfig.editorPanel.${key}`"
                    :label="t(`app.settings.view.${key}`)"
                    :description="t(`app.settings.view.${key}Description`)"
                >
                    <USwitch
                        :model-value="scope.value(`viewConfig.editorPanel.${key}`)"
                        :aria-label="t(`app.settings.view.${key}`)"
                        @update:model-value="scope.set({[`viewConfig.editorPanel.${key}`]: $event})"
                    />
                </SettingsRow>
                <SettingsRow setting="viewConfig.editorPanel.foldArrows" :label="t('app.settings.view.foldArrows')" :description="t('app.settings.view.foldArrowsDescription')">
                    <USelect
                        :model-value="scope.value('viewConfig.editorPanel.foldArrows')"
                        :aria-label="t('app.settings.view.foldArrows')"
                        :items="foldArrowsItems"
                        class="w-52"
                        @update:model-value="scope.set({'viewConfig.editorPanel.foldArrows': $event})"
                    />
                </SettingsRow>
                <SettingsRow
                    v-for="key in headerTools"
                    :key="key"
                    :setting="`viewConfig.editorPanel.${key}`"
                    :label="t(`app.settings.view.${key}`)"
                    :description="t(`app.settings.view.${key}Description`)"
                >
                    <USelect
                        :model-value="scope.value(`viewConfig.editorPanel.${key}`)"
                        :aria-label="t(`app.settings.view.${key}`)"
                        :items="headerToolsItems"
                        class="w-52"
                        @update:model-value="scope.set({[`viewConfig.editorPanel.${key}`]: $event})"
                    />
                </SettingsRow>
            </SettingsSection>

            <SettingsSection
                :title="t('app.settings.view.panels')"
                :description="t('app.settings.view.panelsDescription')"
                :info="t('app.settings.view.panelsInfo')"
                :dirty="scope.isDirty(panelPaths)"
                @reset="scope.reset(panelPaths)"
            >
                <SettingsRow setting="viewConfig.panels.style" :label="t('app.settings.view.panelStyle')" :description="t('app.settings.view.panelStyleDescription')" :info="t('app.settings.view.panelStyleInfo')">
                    <USelect
                        :model-value="panels?.style"
                        :aria-label="t('app.settings.view.panelStyle')"
                        :items="panelStyleItems"
                        class="w-52"
                        @update:model-value="scope.set({'viewConfig.panels.style': $event})"
                    />
                </SettingsRow>
                <SettingsRow setting="viewConfig.panels.navigation" :label="t('app.settings.view.panelNavigation')" :description="t('app.settings.view.panelNavigationDescription')">
                    <USelect
                        :model-value="panels?.navigation"
                        :aria-label="t('app.settings.view.panelNavigation')"
                        :items="panelNavigationItems"
                        :disabled="panels?.style !== 'buttons'"
                        class="w-52"
                        @update:model-value="scope.set({'viewConfig.panels.navigation': $event})"
                    />
                </SettingsRow>
                <SettingsRow setting="viewConfig.panels.columns" :label="t('app.settings.view.panelColumns')" :description="t('app.settings.view.panelColumnsDescription')">
                    <USelect
                        :model-value="panels?.columns"
                        :aria-label="t('app.settings.view.panelColumns')"
                        :items="PANEL_COLUMNS"
                        :disabled="panels?.style !== 'buttons' || panels.navigation !== 'grid'"
                        class="w-52"
                        @update:model-value="scope.set({'viewConfig.panels.columns': $event})"
                    />
                </SettingsRow>
                <SettingsRow stacked setting="viewConfig.panels.left" :label="t('app.settings.view.panelLayout')" :description="t('app.settings.view.panelLayoutDescription')">
                    <PanelArrangement :layout="panelLayout" @update="setLayout" @reset="scope.reset([...layoutPaths])"/>
                </SettingsRow>
            </SettingsSection>
        </div>
    </SettingsScrollLayout>
</template>
