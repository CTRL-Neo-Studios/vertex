<script setup lang="ts">
import type {SettingsPageProps} from "#shared/plugin/api";
import {SettingsRow, SettingsScrollLayout, SettingsSection} from "~/plugin/ui";
import {paletteContext} from "../plugin";

/** The command palette's page: its widgets, each with a switch. */
const props = defineProps<SettingsPageProps>()
const {t} = useI18n()

const keys = computed(() => paletteContext().commands.keys('desktop'))
const off = computed(() => (props.config.value('off') ?? {}) as Record<string, string>)
/** Those registered in this window, and those turned off whose plugin only runs in a workspace's. */
const widgets = computed(() => {
    const here = paletteContext().commands.paletteWidgets().map(({id, label, description, pluginName}) => ({id, label: label(), plugin: pluginName, about: description?.()}))
    const away = Object.entries(off.value).filter(([id]) => !here.some(widget => widget.id === id)).map(([id, label]) => ({id, label, plugin: id.split(':')[0], about: undefined}))
    return [...here, ...away]
})
function turn(id: string, label: string, on: boolean) {
    const {[id]: _, ...others} = off.value
    return props.config.set({off: on ? others : {...others, [id]: label}})
}
</script>

<!-- settings-index: /settings/palette -->
<template>
    <SettingsScrollLayout :title="t('plugins.palette.settings.title')" global-only>
        <div class="space-y-7">
            <SettingsSection :title="t('plugins.palette.settings.desktop')" :description="t('plugins.palette.settings.desktopDescription')">
                <SettingsRow :label="t('plugins.palette.settings.desktopKeys')" :description="t('plugins.palette.settings.desktopKeysDescription')">
                    <UButton to="/settings/shortcuts" color="neutral" variant="soft" size="sm" data-desktop-keys :label="keys ? undefined : t('plugins.palette.settings.chooseKeys')">
                        <template v-if="keys" #default><UKbd v-for="key in keys" :key="key" :value="key" variant="soft"/></template>
                    </UButton>
                </SettingsRow>
            </SettingsSection>
            <SettingsSection :title="t('plugins.palette.settings.widgets')" :description="t('plugins.palette.settings.widgetsDescription')">
                <SettingsRow v-for="widget in widgets" :key="widget.id" data-no-index :label="widget.label" :description="[t('plugins.palette.settings.from', {plugin: widget.plugin}), widget.about].filter(Boolean).join(' · ')">
                    <USwitch :model-value="!(widget.id in off)" :aria-label="widget.label" :data-widget="widget.id" @update:model-value="turn(widget.id, widget.label, $event)"/>
                </SettingsRow>
            </SettingsSection>
        </div>
    </SettingsScrollLayout>
</template>
