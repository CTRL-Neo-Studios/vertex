import type {ActiveTab} from "#shared/types/active/tabs";
import type {ActiveSession} from "#shared/types/active/sessions";
import type {PossiblyRef} from "#shared/types/types";
import {defaultActiveTab} from "#shared/utils/defaults/actives";
import {sessionScope, StateKey} from "#shared/constants/app";
import {useAppNavigator} from "~/composables/app/useAppNavigator";
import type {SessionSaves} from "~/utils/sessionSaves";

export function useActiveTabs(session?: ActiveSession) {
    const scope = sessionScope(session, 'useActiveTabs')
    const tabs = useState<ActiveTab[]>(StateKey.tabs(scope), () => [])
    const activeTabUuid = useState<string | null>(StateKey.activeTab(scope), () => null);
    const recent = useState<string[]>(StateKey.recentTabs(scope), () => [])

    /**
     * Opens a new tab for a given file UUID (or another kind's id, with its registered `kind`: `tabKinds`).
     * If the tab is already open, it just makes it active.
     */
    function openTab(fileUuidRef: PossiblyRef<string>, kind?: ActiveTab['kind']) {
        const fileUuid = unref(fileUuidRef)
        const existingTab = unref(tabs).find(t => t.fileUuid === fileUuid);
        if (!existingTab) {
            tabs.value.push(defaultActiveTab({ fileUuid: fileUuid, changesSaved: true, kind }));
        }
        activeTabUuid.value = fileUuid;

        return defaultActiveTab(getActiveTab(fileUuid))
    }

    /**
     * Opens many tabs for the given file UUIDs.
     * Makes the last opened tab active.
     */
    function openTabs(fileUuidsRef: PossiblyRef<string[]>) {
        const uuids = unref(fileUuidsRef)

        // Iterate through all provided UUIDs
        uuids.forEach(fileUuid => {
            const existingTab = unref(tabs).find(t => t.fileUuid == fileUuid);

            // Only push if it doesn't exist yet
            if (!existingTab) {
                tabs.value.push(defaultActiveTab({ fileUuid: fileUuid, changesSaved: true }));
            }
        });

        // Set the active tab to the last UUID in the list (if the list isn't empty)
        const uid = uuids[uuids.length - 1]
        if (uuids.length > 0 && uid) {
            activeTabUuid.value = uid;
            return getActiveTab(uid)
        }
    }


    /**
     * Closes a tab. If it was the active tab, it activates the next available tab.
     */
    function closeTab(uuidRef: PossiblyRef<string>) {
        const uuid = unref(uuidRef)
        const tabIndex = unref(tabs).findIndex(t => t.fileUuid === uuid);
        if (tabIndex === -1) return;

        // Was this the active tab?
        const wasActive = unref(activeTabUuid) === uuid;

        // Remove the tab from the array
        tabs.value.splice(tabIndex, 1);
        recent.value = recent.value.filter(id => id !== uuid)

        if (wasActive && unref(tabs).length > 0) {
            const nextTab = unref(tabs)[tabIndex] || unref(tabs)[tabIndex - 1];
            activeTabUuid.value = nextTab?.fileUuid || null;
        } else if (tabs.value.length === 0) {
            activeTabUuid.value = null;
        }
    }

    /**
     * Gets the tab in list of active tabs.
     * @param uuidRef uuid of the Tab.
     */
    function getActiveTab(uuidRef: PossiblyRef<string | undefined | null>): ActiveTab | undefined {
        const uuid = unref(uuidRef)
        return unref(tabs).find(i => i.fileUuid == uuid)
    }

    /**
     * Sets the active tab.
     */
    function setActiveTab(uuidRef: PossiblyRef<string>) {
        activeTabUuid.value = unref(uuidRef);
    }

    /**
     * Clears all tabs.
     */
    function clearTabs() {
        tabs.value = []
        activeTabUuid.value = null
        recent.value = []
    }

    /**
     * Checks if the tab of the UUID is opened.
     */
    function isTabOpened(uuidRef: PossiblyRef<string>) {
        const uuid = unref(uuidRef)
        const tabIndex = unref(tabs).findIndex(t => t.fileUuid === uuid);
        return tabIndex !== -1
    }

    function setTabSavedState(uuidRef: PossiblyRef<string>, state: PossiblyRef<boolean>) {
        const uuid = unref(uuidRef);
        const newState = unref(state);

        const tab = unref(tabs).find(t => t.fileUuid === uuid);
        if (tab) {
            tab.changesSaved = newState;
        }
    }

    /**
     * Closes tab `id` from outside the tab bar (a chat or a view moving back to its panel); if it was the shown one, it
     * shows the next first (`closeTab`'s pick). The route moves first: a route left on a closed tab falls back to
     * SessionTab, which sends the window to the empty page.
     */
    async function closeTabElsewhere(id: string) {
        if (!isTabOpened(id)) return
        if (activeTabUuid.value === id) {
            const at = tabs.value.findIndex(t => t.fileUuid === id)
            const next = tabs.value[at + 1] ?? tabs.value[at - 1]
            await useAppNavigator().toWorkspaceTab(session?.uuid, next && openTab(next.fileUuid))
        }
        closeTab(id)
    }

    /** A close request must include unpublished viewer buffers. Never close newly opened or re-edited tabs. */
    async function requestClose(saves: SessionSaves, id?: string) {
        const targets = id ? tabs.value.filter(tab => tab.fileUuid === id) : tabs.value.slice()
        for (const tab of targets) {
            if (!await saves.trySave(tab.fileUuid)) return
        }
        if (targets.some(tab => !tab.changesSaved || saves.dirty(tab.fileUuid))) return
        if (id) {
            if (targets[0] === getActiveTab(id)) await closeTabElsewhere(id)
        } else if (targets.length === tabs.value.length && targets.every((tab, i) => tab === tabs.value[i])) {
            clearTabs()
            await useAppNavigator().toWorkspaceEmptyTab(session?.uuid)
        }
    }

    return {
        tabs,
        activeTabUuid,
        recent,
        openTab,
        openTabs,
        closeTab,
        closeTabElsewhere,
        requestClose,
        setActiveTab,
        isTabOpened,
        getActiveTab,
        clearTabs,
        setTabSavedState
    };
}