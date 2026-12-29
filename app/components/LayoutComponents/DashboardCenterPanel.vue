<script setup lang="ts">
import {SplitterGroup, SplitterPanel} from "reka-ui";
import PanelDivider from "./PanelDivider.vue";
import TabsHeaderComponent from "~/components/TabsHeaderComponent.vue";
import DashboardBottomPanel from "~/components/LayoutComponents/DashboardBottomPanel.vue";
import SidebarCollapserButton from "~/components/SidebarCollapserButton.vue";
import {SESSION_PANELS} from "~/composables/active/usePanels";
import {panelViews} from "~/utils/panelViews";

defineProps<{bottomPresent: boolean}>()
const emit = defineEmits<{'resize-start': []}>()
const {t} = useI18n()
const {areas, style} = inject(SESSION_PANELS)!

const bottom = computed(() => areas.value.bottom)
// In the panels, a collapsed bottom area takes no room: a toggle in the editor's corner, where it opens, says it's
// there and what it holds (the strips hold its views instead).
const bottomHidden = computed(() => style.value === 'buttons' && !!bottom.value.panes.length && !bottom.value.open)
const showBottom = computed(() => t('app.panels.showBottom', {
    views: bottom.value.panes.flatMap(p => p.views).map(id => t(panelViews.get(id)!.label)).join(', '),
}))
</script>

<template>
    <UDashboardPanel
        id="content"
        data-part="desk"
        :ui="{body: 'relative p-0 sm:p-0 overflow-hidden items-center', root: 'lg:not-last:border-none'}"
    >
        <template #header>
            <UDashboardNavbar :toggle="false" :ui="{ root: 'border-none h-(--ui-header-height) sm:p-0 p-0 w-full gap-0', center: 'flex w-full h-full p-0 sm:p-0 m-0 sm:m-0 gap-0', left: 'pl-0 gap-0', right: 'pr-0 gap-0' }" data-tauri-drag-region>
                <template #default>
                    <TabsHeaderComponent/>
                </template>
            </UDashboardNavbar>
        </template>
        <template #body>
            <!-- The page always sits in the first panel, so opening or closing the bottom area never remounts the editor.
            Its height is kept per set of panels (`localStorage`), for every window. Collapsed, the bottom area takes no
            room: the toggle in the editor's corner (In the panels) or the left strip (Strips) brings it back. -->
            <div data-part="page" class="w-full h-full min-h-0 shrink-0">
                <SplitterGroup direction="vertical" auto-save-id="vertex-bottom">
                    <SplitterPanel id="content" :order="0" :min-size="20" class="relative">
                        <slot/>
                        <UTooltip v-if="bottomHidden" :text="showBottom" :content="{ side: 'left' }">
                            <SidebarCollapserButton
                                side="bottom"
                                class="absolute z-20 right-2 bottom-1"
                                :aria-label="showBottom"
                                data-bottom-toggle
                            />
                        </UTooltip>
                    </SplitterPanel>
                    <template v-if="bottomPresent">
                        <PanelDivider
                            :open="bottom.open"
                            class="relative shrink-0 h-px bg-default transition-colors data-[state=hover]:bg-primary data-[state=drag]:bg-primary after:absolute after:inset-x-0 after:-inset-y-1.5 cursor-ns-resize"
                            @pointerdown.capture="emit('resize-start')"
                            @keydown.capture="emit('resize-start')"
                        />
                        <SplitterPanel id="bottom" data-part="bottom" :inert="!bottom.open" :data-open="bottom.open" :order="1" :min-size="10" :default-size="30">
                            <div style="height: var(--reveal-height, 100%)">
                                <DashboardBottomPanel/>
                            </div>
                        </SplitterPanel>
                    </template>
                </SplitterGroup>
            </div>
        </template>
    </UDashboardPanel>
</template>
