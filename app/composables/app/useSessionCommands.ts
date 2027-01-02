import type {ActiveSession} from "#shared/types/active/sessions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import type {SessionSaves} from "~/utils/sessionSaves";
import {useCommands} from "~/composables/app/useAppWindowMenu";
import NewFileModal from "~/components/Modals/NewFileModal.vue";
import PluginInventoryModal from "~/components/Modals/PluginInventoryModal.vue";
import {pluginSession, pluginStates} from "~/utils/plugins/runtime";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import useQuickToasts from "~/composables/utility/useQuickToasts";
import {registerCommand} from "~/utils/commands";
import {fileTypes} from "~/utils/contributions";
import {usePanels} from "~/composables/active/usePanels";

/**
 * Commands that act on the open session (tabs, save, new folder, New for each file type that offers it). Registered
 * by the session layout, so they are enabled exactly while a session window shows a session.
 */
export function useSessionCommands(session: ActiveSession | undefined, saves: SessionSaves) {
    const route = useRoute()
    const {t} = useI18n()
    const $qt = useQuickToasts()
    const {tabs, requestClose, getActiveTab} = useActiveTabs(session)
    const overlay = useOverlay()
    const newFileModal = overlay.create(NewFileModal)
    const isWorkspace = !!session?.workspaceSession
    const tabId = () => route.params.tabId as string | undefined
    const hasTab = () => !!tabId() && !!getActiveTab(tabId())
    const onTab = (run: (id: string) => unknown) => ({
        enabled: hasTab,
        run: () => {
            const id = tabId()
            if (id) return run(id)
        },
    })
    const panels = usePanels(session)

    useCommands({
        'file.save': onTab(saves.confirm),
        ...Object.fromEntries(([['left', 'Left'], ['right', 'Right'], ['bottom', 'Bottom']] as const).map(([area, name]) => [
            `view.toggle${name}Panel`, {run: () => panels.toggle(area), enabled: () => panels.areas.value[area].panes.length > 0},
        ])),
        ...(isWorkspace ? {
            'file.newNote': {run: () => newFileModal.open({asFolder: false, asLevel: 'same', fileExt: 'md', modalTitle: t('app.editor.ui.filetree.newMarkdownFile')})},
            'file.newFolder': {run: () => newFileModal.open({asFolder: true, asLevel: 'same', modalTitle: t('app.editor.ui.filetree.newFolder')})},
            'view.closeTab': onTab(id => requestClose(saves, id)),
            'view.closeAllTabs': {run: () => requestClose(saves), enabled: () => tabs.value.length > 0},
        } : {}),
    })

    onScopeDispose(registerCommand({
        id: 'plugins.inspect',
        plugin: 'kernel',
        label: 'app.commands.inspectPlugins',
        palette: true,
        run: () => overlay.create(PluginInventoryModal, {destroyOnClose: true}).open(),
    }))

    if (isWorkspace) {
        const scope = useSettingsScope()
        const compose = async () => {
            const modal = await import('~/components/Modals/WorkspaceCompositionModal.vue')
            overlay.create(modal.default, {destroyOnClose: true}).open()
        }
        onScopeDispose(registerCommand({
            id: 'plugins.compose', plugin: 'kernel', label: 'app.commands.composeWorkspace',
            menu: {section: 'view'}, palette: true, run: compose,
        }))
        watch(pluginSession, current => {
            if (!current || !scope.local.value.plugins?.composition) return
            const waiting = [...pluginStates() ?? []].filter(([, state]) => state.status === 'waiting' || state.status === 'failed')
            if (waiting.length) $qt.warning(t('app.composition.unavailable'), waiting.map(([id]) => id).join(', '), [
                {label: t('app.plugins.review'), onClick: compose},
            ])
        })
    }

    // File → New for each file type that offers it, after New Folder (group 0).
    if (isWorkspace) watchEffect(onCleanup => {
        for (const type of fileTypes.items.values()) {
            if (!type.new) continue
            const {label, command = label} = type.new
            const fileExt = type.extensions[0]
            onCleanup(registerCommand({
                id: `file.new.${type.id}`,
                plugin: 'kernel',
                label: command,
                menu: {section: 'file', group: 0},
                run: () => newFileModal.open({asFolder: false, asLevel: 'same', fileExt, modalTitle: t(label)}),
            }))
        }
    })
}
