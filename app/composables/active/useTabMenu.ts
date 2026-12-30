import type {ContextMenuItem} from '@nuxt/ui'
import type {ActiveSession} from '#shared/types/active/sessions'
import {useActiveTabs} from '~/composables/active/useActiveTabs'
import {useAppNavigator} from '~/composables/app/useAppNavigator'
import {keysOf} from '~/utils/commands'
import {pluginSession} from '~/utils/plugins/runtime'
import type {SessionSaves} from '~/utils/sessionSaves'
import {tabKinds} from '~/utils/views'

/** A tab's right-click menu: closing tabs, then what its file or its kind (`TabKindDef.menu`) offers. */
export function useTabMenu(session: ActiveSession | undefined, saves: SessionSaves) {
    const {t} = useI18n()
    const {tabs, activeTabUuid, openTab, requestClose, isTabOpened} = useActiveTabs(session)
    const navigator = useAppNavigator()

    /** Closes `ids` one after another, stopping at one that can't be saved. The tab that stays shows first. */
    async function close(ids: string[], stay: string) {
        if (activeTabUuid.value && ids.includes(activeTabUuid.value)) await navigator.toWorkspaceTab(session?.uuid, openTab(stay))
        for (const id of ids) {
            await requestClose(saves, id)
            if (isTabOpened(id)) return
        }
    }

    return (id: string | undefined): ContextMenuItem[][] => {
        const ids = tabs.value.map(tab => tab.fileUuid), at = id ? ids.indexOf(id) : -1
        if (!id || at === -1) return []
        const {kind} = tabs.value[at]!
        const others = ids.filter(other => other !== id), after = ids.slice(at + 1)
        return [
            [
                {label: t('app.editor.ui.closeTab'), icon: 'i-lucide-x', kbds: keysOf('view.closeTab'), onSelect: () => requestClose(saves, id)},
                {label: t('app.editor.ui.closeOtherTabs'), icon: 'i-lucide-copy-x', disabled: !others.length, onSelect: () => close(others, id)},
                {label: t('app.editor.ui.closeTabsAfter'), icon: 'i-lucide-arrow-right-to-line', disabled: !after.length, onSelect: () => close(after, id)},
                {label: t('app.commands.closeAllTabs'), icon: 'i-lucide-list-x', kbds: keysOf('view.closeAllTabs'), onSelect: () => requestClose(saves)},
            ],
            ...(kind ? tabKinds.get(kind)?.menu?.(id) : pluginSession()?.files.menuFor([id], {open: true})) ?? [],
        ]
    }
}
