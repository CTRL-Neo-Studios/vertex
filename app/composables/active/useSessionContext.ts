import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import {useActiveWorkspaceTools} from "~/composables/active/useActiveWorkspaceTools";
import {useFileActions} from "~/composables/active/useFileActions";
import {useWorkspaceVault} from "~/composables/active/useWorkspaceVault";
import {editorViewOf, lastShownNoteOf} from "~/composables/active/editor/useActiveEditorExtensions";
import {usePropertyTypes} from "~/composables/active/editor/usePropertyTypes";
import {useAppNavigator} from "~/composables/app/useAppNavigator";
import {useAppOpener} from "~/composables/app/useAppOpener";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import type {usePanels} from "~/composables/active/usePanels";
import VaultPickModal from "~/components/Modals/VaultPickModal.vue";
import {StateKey} from "#shared/constants/app";
import type {ActiveSession} from "#shared/types/active/sessions";
import type {SessionContext} from "#shared/plugin/api";
import {commandHandlers, listCommands, paletteGroups, registeredCommands, shortcuts} from "~/utils/commands";
import {embeds} from "~/utils/editor";
import {fileUrl} from "~/utils/fileUrl";
import {vertexInvoke} from "~/utils/vertexInvoke";
import {draggedRows, FILES_DRAG, fromFile, outsideItems, outsideItemsAt, pastedImage, type OutsideItem} from "~/utils/outsideItems";

/** Removed with the plugin's session scope when called from an `onSession` callback; the caller may remove it sooner. */
function withScope<T extends () => unknown>(off: T) {
    if (getCurrentScope()) onScopeDispose(off)
    return off
}

/** A single-file window has no workspace to share: its index is empty to plugins and nothing is watched. */
const NO_INDEX: SessionContext['index'] = {
    revision: () => 0, capabilities: () => ({text: false, links: false}), onChange: () => () => {},
    files: () => [], tree: () => [], byPath: () => undefined, byUuid: () => undefined, resolveLink: () => undefined,
    backlinks: () => [], forelinks: () => [], links: () => [], unresolved: () => [], on: () => () => {}, search: async () => ({hits: [], more: 0}),
}

/** The session as plugins' `onSession` callbacks get it. */
export function useSessionContext(session: ActiveSession, panels: ReturnType<typeof usePanels>): SessionContext {
    const isWorkspace = session.workspaceSession
    const index = useActiveWorkspaceIndex(session)
    const $tabs = useActiveTabs(session)
    const $tools = useActiveWorkspaceTools(session)
    const settingsScope = useSettingsScope()
    const propertyTypes = usePropertyTypes(session)
    const $files = useFileActions(session)
    const vault = isWorkspace && session.rootPath ? useWorkspaceVault(session, $tools.writeDocument) : undefined
    const openFolders = useState<string[]>(StateKey.expandedFolders(session.uuid), () => [])
    const vaultPicker = useOverlay().create(VaultPickModal)
    return {
        session,
        documents: {
            read: $tools.documents.read,
            apply: $tools.documents.apply,
            registerBuffer: (uuid, buffer) => withScope($tools.documents.registerBuffer(uuid, buffer)),
        },
        views: {show: panels.showView, openInTab: panels.openInTab},
        index: isWorkspace ? {
            files: () => Object.values(index.fileIndex.value),
            tree: () => index.fileTree.value,
            byPath: index.getFileByPath,
            byUuid: uuid => index.getFileByUuid(uuid) ?? undefined,
            resolveLink: index.resolveLink,
            backlinks: uuid => index.getFileByUuid(uuid)?.backlinks ?? [],
            forelinks: uuid => index.getFileByUuid(uuid)?.forelinks ?? [],
            links: index.links,
            unresolved: index.unresolved,
            capabilities: index.capabilities,
            revision: index.revision,
            onChange: listener => withScope(index.onChange(listener)),
            on: listener => withScope(index.on(listener)),
            search: (query, options) => vertexInvoke('search_notes', {root: session.rootPath, query, options}),
        } : NO_INDEX,
        commands: {
            list: () => listCommands(commandHandlers.value, registeredCommands.values(), shortcuts.value),
            paletteGroups: () => [...paletteGroups.items.values()],
        },
        files: {
            assetUrl: fileUrl,
            write: $tools.writeDocument,
            async create(folder, name) {
                const dir = await $tools.ensureFolder(folder)
                return (await $tools.createFile(index.getFileByPath(dir)?.uuid, name)) ?? undefined
            },
            edit: $tools.editNotes,
            move: (uuids, folder) => $tools.moveFiles(uuids, folder ? `${session.rootPath}/${folder}` : session.rootPath!),
            undo: () => $tools.undo(),
            redo: () => $tools.redo(),
            importAttachments: async files => (isWorkspace ? $tools.importAttachments(files.map(fromFile)) : []),
            pick: async options => (isWorkspace ? vaultPicker.open({...options, sessionId: session.uuid}).result : undefined),
            vault() {
                if (!vault) throw new Error('A single-file window has no workspace')
                return vault
            },
            iconFor: name => $files.iconFor(name),
            openFolders,
            menuFor: (uuids, options) => $files.menuFor(uuids, options),
            newItems: folder => $files.newItems(folder),
            copy: uuids => $files.copy(uuids),
            paste: folder => $files.paste(folder),
            remove: uuids => $files.remove(uuids),
            importDrop: (transfer, folder, options) => $files.importDrop(transfer, folder, options),
            drag: {
                start: (...args) => $files.dragStart(...args),
                rows: draggedRows,
                carries: transfer => !!transfer?.types.some(type => type === FILES_DRAG || type === 'Files'),
            },
            async openWithDefaultApp(uuid) {
                const file = index.getFileByUuid(uuid)
                if (file) await useAppOpener().openFileWithDefaultApp(file.fullPath)
            },
            async reveal(uuids) {
                const paths = uuids.flatMap(uuid => index.getFileByUuid(uuid)?.fullPath ?? [])
                if (paths.length) await useAppOpener().revealFilesInFileManager(paths)
            },
            async outside(source) {
                // A drop's files are read before the first `await`, while its event lasts.
                const pending = source === 'clipboard'
                    ? vertexInvoke<string[]>('clipboard_files_get').then(outsideItemsAt)
                    : Array.isArray(source) ? Promise.resolve(source.map(file => pastedImage(file))) : outsideItems(source)
                const own: string[] = [], items: OutsideItem[] = []
                for (const item of isWorkspace ? await pending : []) {
                    const uuid = $tools.indexedMatch(item)
                    if (uuid) own.push(uuid)
                    else items.push(item)
                }
                const folder = settingsScope.effective.value?.fileConfig.attachmentsFolder ?? 'Attachments'
                return {own, items, folder, import: async chosen => $tools.importAttachments(items.filter(item => chosen.includes(item)))}
            },
            relocate: items => (isWorkspace ? $tools.relocateTo(items) : Promise.resolve({done: [], skipped: []})),
            duplicate: items => (isWorkspace ? $tools.duplicateTo(items) : Promise.resolve({done: [], skipped: []})),
        },
        properties: {
            types: () => propertyTypes?.types.value ?? {},
            setType: async (key, type) => { await propertyTypes?.set(key, type) },
        },
        tabs: {
            open: (id, kind) => useAppNavigator().toWorkspaceTab(session.uuid, $tabs.openTab(id, kind)),
            close: id => $tabs.requestClose(index.saves, id),
            active: () => $tabs.activeTabUuid.value,
            list: () => $tabs.tabs.value.map(t => ({kind: t.kind, id: t.fileUuid})),
            recent: () => $tabs.recent.value,
        },
        editor: {
            viewOf: tabId => editorViewOf(session, tabId),
            embedFor: ext => [...embeds.items.values()].find(def => def.match(ext)),
            content: $tools.content,
            lastShownNote: () => lastShownNoteOf(session),
        },
        watch: (prefix, fn) => (isWorkspace ? withScope(index.watchUnder(prefix, fn)) : () => {}),
    }
}
