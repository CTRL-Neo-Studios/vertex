import {copyFile, exists, mkdir, readDir, readTextFile, remove, rename, stat, writeFile, writeTextFile} from "@tauri-apps/plugin-fs"
import {vertexInvoke} from "~/utils/vertexInvoke"
import {dirname, join} from "@tauri-apps/api/path"
import {linkExtractorFor, useActiveWorkspaceIndex} from "~/composables/active/useActiveWorkspaceIndex";
import type {ActiveSession} from "#shared/types/active/sessions";
import type {ActiveWorkspaceFileIndex} from "#shared/types/active/workspace";
import type {DocumentEdit, DocumentEditError, FileOpSkip, SessionContext} from "#shared/plugin/api";
import {createDocuments, type WrittenNote} from "~/utils/documents";
import {SaveConflict} from "~/utils/sessionSaves";
import {editorViewOf} from "~/composables/active/editor/useActiveEditorExtensions";
import {useActiveTabs} from "~/composables/active/useActiveTabs";
import {renameTargets, rewriteLinks} from "#shared/utils/index/rewriteLinks";
import {parentPathOf} from "#shared/utils/index/parse";
import {fileNameFromPath, freeName, getFileExtensionFromPath, isPlainTextFile} from "#shared/utils/fs/filenames";
import UpdateLinksModal from "~/components/Modals/UpdateLinksModal.vue";
import FileConflictModal, {type ConflictAction} from "~/components/Modals/FileConflictModal.vue";
import {useSettingsScope} from "~/composables/app/useSettingsScope";
import useQuickToasts from "~/composables/utility/useQuickToasts";
import {relocatePath, removePath, renamePath} from "~/utils/fs";
import type {OutsideItem} from "~/utils/outsideItems";
import {useFilesHistory, type FilesStep} from "~/composables/active/useFilesHistory";

export function useActiveWorkspaceTools(session?: ActiveSession) {
    const $tabs = useActiveTabs(session)
    const $qt = useQuickToasts()
    // Not `useI18n`: the Bases palette group uses it outside a component's setup.
    const {t} = useNuxtApp().$i18n
    const scope = useSettingsScope()
    const updateLinksModal = useOverlay().create(UpdateLinksModal)
    const conflictModal = useOverlay().create(FileConflictModal)
    const index = useActiveWorkspaceIndex(session)
    const {getFileByUuid, getFileByPath, getFilteredFiles, addFileToIndex, addPaths, moveFileInIndex, removeFileFromIndex, getRenameImpact, markSelfWrite, updateIndex} = index
    const {read, registerBuffer, content, commit, replacement} = createDocuments(index, uuid => editorViewOf(session, uuid))
    const history = useFilesHistory(session?.uuid)
    const deletedFiles = () => scope.effective.value?.fileConfig.deletedFiles ?? 'trash'

    /**
     * An item put in a trash, with what restoring it needs: the system Trash's record (`trash_item` in Rust), or its
     * path in the workspace's `.trash/` (`workspace`); and the indexed items it took along, parent first, to index
     * them again with their uuids.
     */
    interface Trashed { original: string, trashed?: string | null, deletedAt: number, workspace?: boolean, nodes: { path: string, uuid: string }[] }
    /** What one operation did, as undoing it needs (`remember`). Paths are absolute. */
    interface Change {
        /** Items moved or renamed; what's inside a folder went along. */
        moves: { uuid: string, from: string, to: string }[]
        /** Document edits and links rewritten during moves. */
        notes: WrittenNote[]
        /** Folders removed once a merge emptied them. */
        merged: { path: string, uuid: string }[]
        /** Items deleted, or replaced in a clash, into a trash. */
        trashed: Trashed[]
        /** Items created (an import, paste or duplicate) as they were then; `trash` holds one while it's undone. */
        created: { path: string, uuid: string, size: number, modified: number, trash?: Trashed }[]
        failed: string[]
    }
    const newChange = (): Change => ({moves: [], notes: [], merged: [], trashed: [], created: [], failed: []})

    function requireSaved(file: ActiveWorkspaceFileIndex) {
        const dirty = filesIn(file).find(node => index.saves.dirty(node.uuid))
        if (dirty) throw new Error(t('app.editor.ui.filetree.dirty', {name: dirty.relativePath}))
    }

    /** Puts `file` in the system Trash or in the workspace's `.trash/` (under a free name), out of the index and tabs. */
    async function toTrash(file: ActiveWorkspaceFileIndex, where: 'trash' | 'workspaceTrash'): Promise<Trashed> {
        requireSaved(file)
        markSelfWrite(file.fullPath)
        let item: Trashed
        if (where === 'workspaceTrash') {
            const dir = await join(session!.rootPath!, '.trash')
            if (!await exists(dir)) await mkdir(dir)
            const path = await join(dir, freeName(file.fileName, (await readDir(dir)).map(e => e.name), file.isFolder))
            requireSaved(file)
            await rename(file.fullPath, path)
            item = {original: file.fullPath, trashed: path, deletedAt: Math.floor(Date.now() / 1000), workspace: true, nodes: []}
        } else item = {...await vertexInvoke<Omit<Trashed, 'nodes'>>('trash_item', {path: file.fullPath}), nodes: []}
        const removed = removeFileFromIndex(file.fullPath)
        // The route leaves a shown tab first; left on it, the page kept showing the gone note in a plain editor.
        for (const node of removed) await $tabs.closeTabElsewhere(node.uuid)
        item.nodes = removed.reverse().map(n => ({path: n.fullPath, uuid: n.uuid}))
        return item
    }

    /** Puts a trashed item back where it was and indexes it again; false (or a throw) when its place is taken or it's gone. */
    async function fromTrash(item: Trashed) {
        markSelfWrite(...item.nodes.map(n => n.path))
        if (item.workspace) {
            if (await exists(item.original) || !item.trashed || !await exists(item.trashed)) return false
            await rename(item.trashed, item.original)
        } else await vertexInvoke('trash_restore', {item: {original: item.original, trashed: item.trashed, deletedAt: item.deletedAt}})
        // One pass for the item and everything in it, each with the uuid it had.
        await addPaths([item.nodes[0]?.path ?? item.original], session!.rootPath!, new Map(item.nodes.map(n => [n.path, n.uuid])))
    }

    /**
     * Indexes what a bulk operation writes, in passes (`addPaths`) instead of an entry at a time: when it's done
     * (`flush`), and about twice a second on the way, so each file is in the index while the watcher still skips its
     * events as the app's own (`markSelfWrite`'s window).
     */
    function indexingAsWritten(root: string) {
        let pending: string[] = [], last = Date.now()
        const flush = async () => {
            const paths = pending
            pending = []
            last = Date.now()
            if (paths.length) await addPaths(paths, root)
        }
        return {
            flush,
            async wrote(path: string) {
                pending.push(path)
                if (Date.now() - last > 500) await flush()
            },
        }
    }

    /** Moves the item `uuid` from `from` to `to`, on disk and in the index; false unless it's still at `from`. */
    async function shift(uuid: string, from: string, to: string) {
        if (getFileByUuid(uuid)?.fullPath !== from) return false
        markSelfWrite(from)
        await relocatePath(from, to)
        markSelfWrite(to)
        moveFileInIndex(from, to, session!.rootPath!)
    }

    /** Writes `text` into the note `uuid` if it still reads `expected`; false otherwise. */
    async function rewrite(uuid: string, expected: string, text: string) {
        if (!getFileByUuid(uuid)) return false
        const snapshot = await read(uuid)
        if (snapshot.text !== expected) return false
        await commit([{snapshot, text}], [])
    }

    const sizeAndTime = async (path: string) => {
        const info = await stat(path)
        return {size: info.size, modified: info.mtime?.getTime() ?? 0}
    }

    // A partial undo must never let Redo remove or change an item Undo didn't touch.
    const undone = new WeakSet<object>()
    async function each<T extends object>(back: boolean, items: T[], path: (item: T) => string, work: (item: T) => Promise<unknown>) {
        const skipped: string[] = []
        for (const item of items) {
            if (back === undone.has(item)) continue
            try {
                if (await work(item) === false) skipped.push(fileNameFromPath(path(item)))
                else if (back) undone.add(item)
                else undone.delete(item)
            } catch (error) {
                console.error(`[files history] ${path(item)}`, error)
                skipped.push(fileNameFromPath(path(item)))
            }
        }
        return skipped
    }

    /**
     * Reverses `c`, last part first, each item only where it's as the change left it: created items to a trash if
     * unchanged (size and modified time; never deleted for good), notes back if their text is still the change's,
     * merged folders made again, items moved back, and trashed ones restored. Returns what it skipped.
     */
    const undoChange = async (c: Change) => [
        ...await each(true, [...c.created].reverse(), i => i.path, async item => {
            const node = getFileByPath(item.path)
            if (!node || node.uuid !== item.uuid) return false
            const now = await sizeAndTime(item.path)
            if (now.size !== item.size || now.modified !== item.modified) return false
            item.trash = await toTrash(node, deletedFiles() === 'workspaceTrash' ? 'workspaceTrash' : 'trash')
        }),
        ...await each(true, c.notes, n => getFileByUuid(n.uuid)?.fullPath ?? '', n => rewrite(n.uuid, n.after, n.before)),
        ...await each(true, [...c.merged].reverse(), f => f.path, async folder => {
            if (getFileByPath(folder.path)) return false
            markSelfWrite(folder.path)
            await mkdir(folder.path)
            await addPaths([folder.path], session!.rootPath!, new Map([[folder.path, folder.uuid]]))
        }),
        ...await each(true, [...c.moves].reverse(), m => m.to, m => shift(m.uuid, m.to, m.from)),
        ...await each(true, [...c.trashed].reverse(), i => i.original, fromTrash),
    ]

    /** Does `c` again after an undo, in its own order and with the same care. Returns what it skipped. */
    const redoChange = async (c: Change) => [
        ...await each(false, c.trashed, i => i.original, async item => {
            const node = getFileByPath(item.original)
            if (!node || node.uuid !== item.nodes[0]?.uuid) return false
            Object.assign(item, await toTrash(node, item.workspace ? 'workspaceTrash' : 'trash'))
        }),
        ...await each(false, c.moves, m => m.from, m => shift(m.uuid, m.from, m.to)),
        ...await each(false, c.merged, f => f.path, async folder => {
            const node = getFileByPath(folder.path)
            if (!node || node.uuid !== folder.uuid || node.children.length) return false
            await remove(node.fullPath)
            removeFileFromIndex(node.fullPath)
        }),
        ...await each(false, c.notes, n => getFileByUuid(n.uuid)?.fullPath ?? '', n => rewrite(n.uuid, n.before, n.after)),
        ...await each(false, c.created, i => i.path, async item => {
            if (!item.trash || await fromTrash(item.trash) === false) return false
            item.trash = undefined
            Object.assign(item, await sizeAndTime(item.path))
        }),
    ]

    /** Keeps `change` as an undo step named `label` if it did anything; `toast` reports it, with an Undo button. */
    function remember(change: Change, label: string, toast?: string) {
        const {moves, notes, merged, trashed, created, failed} = change
        if (!moves.length && !notes.length && !merged.length && !trashed.length && !created.length) return
        const step: FilesStep = {label, undo: () => undoChange(change), redo: () => redoChange(change)}
        history.push(step)
        if (toast || failed.length) {
            const actions = [{label: t('app.editor.ui.filetree.undo'), onClick: () => void history.undo(step)}]
            if (failed.length) {
                const relative = (path: string) => path.slice(session!.rootPath!.length + 1)
                const done = [...moves.map(m => relative(m.to)), ...created.map(i => relative(i.path)), ...trashed.map(i => relative(i.original)), ...merged.map(i => relative(i.path))]
                $qt.warning(t('app.editor.ui.filetree.partial', {done: done.join(', '), failed: failed.join(', ')}), undefined, actions)
            } else if (toast) $qt.success(toast, undefined, actions)
        }
        return step
    }

    /**
     * Creates a file or folder relative to `atUuid` (workspace root when absent):
     * `below` = inside it if it is a folder, `same` = next to it, `above` = next to its parent.
     * Throws if the path exists or the write fails.
     */
    async function createFile(atUuid: string | undefined, fileName: string, asFolder = false, atLevel: 'above' | 'same' | 'below' = 'below') {
        const root = session?.rootPath
        if (!root || !fileName) return
        const anchor = getFileByUuid(atUuid)
        let dir = root
        if (anchor) {
            dir = anchor.isFolder && atLevel === 'below' ? anchor.fullPath : await dirname(anchor.fullPath)
            if (atLevel === 'above' && dir !== root) dir = await dirname(dir)
        }
        const path = await join(dir, fileName)
        if (await exists(path)) throw new Error(`"${path}" already exists.`)
        if (asFolder) await mkdir(path, {recursive: true})
        else await writeTextFile(path, '')
        return addFileToIndex(path, root)
    }

    /** Renames a file or folder in place (a file keeps its extension when `newName` has none). Throws on failure. */
    async function renameFile(uuid: string, newName: string) {
        const change = newChange(), name = getFileByUuid(uuid)?.fileName ?? ''
        try {
            await relocateFiles([{uuid, relocate: path => renamePath(path, newName)}], change)
        } finally {
            remember(change, t('app.editor.ui.filetree.stepRename', {name}))
        }
    }

    /** What's directly in the folder `dir` (absolute; the workspace root too). */
    const entriesIn = (dir: string) => getFilteredFiles(f => parentPathOf(f.fullPath) === dir)
    const within = (path: string, folder: string) => path.startsWith(`${folder}/`)

    /** An item going into a folder: the workspace's own (a move) or from outside (an import). */
    interface Incoming<T> { name: string, isFolder: boolean, size: number, modified: Date | number, children: () => T[] }
    type Side = { isFolder: boolean, size: number, modified: Date | number }
    /** Where an item goes (`dir`, `name`), and what's in the way: an indexed item (`uuid`) or another incoming one. */
    type Step<T> = { item: T, dir: string, name: string, clash?: Side & { uuid?: string }, rival?: Step<T>, action?: ConflictAction }

    /**
     * Plans items going into the folder `destDir` (absolute), as a file manager does, before anything happens:
     * - a folder onto a folder of the same name merges: its contents are planned into that folder instead (`merged`);
     * - a name already taken (ignoring case, by an indexed item or by another incoming one) asks through
     *   `FileConflictModal`: Replace, Keep both ("Note 2.md", the name is chosen here) or Skip, optionally for every
     *   clash left. Replacing another incoming item means that one stays out.
     * `preset` answers a clash without asking (paste's Keep both in the item's own folder); such an item never merges.
     * Returns the steps to carry out (skipped ones dropped), or false when cancelled.
     */
    async function planInto<T extends Incoming<T>>(items: T[], destDir: string, preset?: (item: T, dir: string) => ConflictAction | undefined) {
        const root = session!.rootPath!
        const steps: Step<T>[] = [], merged: T[] = []
        const claimed = new Map<string, Step<T>>()
        const plan = (item: T, dir: string) => {
            const lower = item.name.toLowerCase(), key = `${dir}/${lower}`
            const clash = entriesIn(dir).find(e => e.fileName.toLowerCase() === lower)
            const answer = preset?.(item, dir)
            if (clash?.isFolder && item.isFolder && !answer) {
                merged.push(item)
                for (const child of item.children()) plan(child, clash.fullPath)
                return
            }
            const rival = clash ? undefined : claimed.get(key)
            const step: Step<T> = {
                item, dir, name: item.name, rival,
                clash: clash ? {uuid: clash.uuid, isFolder: clash.isFolder, size: clash.size, modified: clash.modifiedTime} : rival && {...rival.item},
            }
            if (step.clash) step.action = answer
            steps.push(step)
            claimed.set(key, step)
        }
        for (const item of items) plan(item, destDir)

        const clashes = steps.filter(s => s.clash && !s.action)
        let always: ConflictAction | undefined
        for (const [i, step] of clashes.entries()) {
            if (!always) {
                const answer = await conflictModal.open({
                    name: step.item.name,
                    folder: step.dir === root ? fileNameFromPath(root) : getFileByPath(step.dir)?.relativePath ?? step.dir,
                    existing: step.clash!,
                    incoming: step.item,
                    remaining: clashes.length - i - 1,
                }).result
                if (!answer || answer.action === 'cancel') return false
                if (answer.all) always = answer.action
                step.action = answer.action
            } else step.action = always
        }
        for (const step of steps) if (step.action === 'replace' && step.rival) step.rival.action = 'skip'

        const used = new Map<string, string[]>()
        for (const step of steps) {
            if (step.action === 'skip') continue
            const names = used.get(step.dir) ?? []
            if (step.action === 'keepBoth') step.name = freeName(step.name, [...entriesIn(step.dir).map(e => e.fileName), ...names], step.item.isFolder)
            used.set(step.dir, [...names, step.name])
        }
        return {steps: steps.filter(s => s.action !== 'skip'), merged}
    }

    /** Don't write through a refused Replace, or replace permanently before the incoming write can succeed. */
    async function replaceClashes<T>(steps: Step<T>[], change: Change) {
        const ids = steps.flatMap(s => s.action === 'replace' && s.clash?.uuid ? [s.clash.uuid] : [])
        if (!ids.length) return steps
        await removeItems(ids, change, true)
        return steps.filter(s => s.action !== 'replace' || !s.clash?.uuid || !getFileByUuid(s.clash.uuid))
    }

    type Indexed = Incoming<Indexed> & { file: ActiveWorkspaceFileIndex }
    const asIncoming = (file: ActiveWorkspaceFileIndex): Indexed => ({
        name: file.fileName, isFolder: file.isFolder, size: file.size, modified: file.modifiedTime, file,
        children: () => file.children.flatMap(path => {
            const child = getFileByPath(path)
            return child ? [asIncoming(child)] : []
        }),
    })

    /**
     * Moves files and folders into the folder `destDir` (absolute), as a file manager does. An item inside another
     * moved folder goes with it; one already in `destDir`, or a folder into itself, stays. Clashes and merges are
     * `planInto`'s, all asked before anything moves, so Cancel moves nothing; a merged folder is removed once empty.
     * Then one `relocateFiles`, so the links get one dialog. One undo step, and a "Moved N item(s)" toast with Undo.
     * Returns false when cancelled; throws the first failure, after moving the rest.
     */
    async function moveFiles(uuids: string[], destDir: string) {
        const change = newChange()
        try {
            return await moveInto(uuids, destDir, change)
        } finally {
            const count = change.moves.length + change.merged.length
            remember(change, t('app.editor.ui.filetree.stepMove', {count}), t('app.editor.ui.filetree.moved', {count}))
        }
    }

    async function moveInto(uuids: string[], destDir: string, change: Change) {
        if (!session?.rootPath) return false
        const picked = uuids.map(id => getFileByUuid(id)).filter(f => !!f)
        const folders = picked.filter(f => f.isFolder)
        const top = picked.filter(f => !folders.some(o => within(f.fullPath, o.fullPath))
            && parentPathOf(f.fullPath) !== destDir
            && !(f.isFolder && (destDir === f.fullPath || within(destDir, f.fullPath))))
        const plan = await planInto(top.map(asIncoming), destDir)
        if (!plan) return false

        const steps = await replaceClashes(plan.steps, change)
        try {
            await relocateFiles(steps.map(({item, dir, name}) => ({uuid: item.file.uuid, relocate: async (path: string) => relocatePath(path, await join(dir, name))})), change)
        } finally {
            // Merged folders left empty, deepest first; one with a skipped item stays.
            for (const {file} of plan.merged.reverse()) {
                const node = getFileByUuid(file.uuid)
                if (node && !node.children.length) {
                    await remove(node.fullPath)
                    removeFileFromIndex(node.fullPath)
                    change.merged.push({path: node.fullPath, uuid: node.uuid})
                }
            }
        }
        return true
    }

    /** The indexed item an outside one is: by its path when known, else the one item with its name, size and modified
     *  time (a folder: the same contents, recursively). Several matches are no match. */
    function indexedMatch(item: OutsideItem): string | undefined {
        if (item.path) return getFileByPath(item.path)?.uuid
        const same = (file: ActiveWorkspaceFileIndex, it: OutsideItem): boolean => {
            if (file.fileName !== it.name || file.isFolder !== it.isFolder) return false
            if (!it.isFolder) return file.size === it.size && Math.abs(+file.modifiedTime - +it.modified) < 2000
            const mine = file.children.flatMap(path => getFileByPath(path) ?? []), theirs = it.children()
            return mine.length === theirs.length && theirs.every(t => mine.some(m => same(m, t)))
        }
        const hits = getFilteredFiles(f => same(f, item))
        return hits.length === 1 ? hits[0]!.uuid : undefined
    }

    /** Import copies only. Moves require a known row drag; metadata from another app can't authorize a move. */
    async function importItems(items: OutsideItem[], destDir: string, inPlace = false) {
        const change = newChange()
        try {
            return await importInto(items, destDir, inPlace, change)
        } finally {
            const count = change.created.length
            remember(change, t('app.editor.ui.filetree.stepAdd', {count}), count ? t('app.editor.ui.filetree.added', {count}) : undefined)
        }
    }

    async function importInto(items: OutsideItem[], destDir: string, inPlace: boolean, change: Change) {
        const root = session?.rootPath
        if (!root || !items.length) return []
        const plan = await planInto(items, destDir, inPlace ? (item, dir) => item.source && parentPathOf(item.source) === dir ? 'keepBoth' : undefined : undefined)
        if (!plan) return []

        const steps = await replaceClashes(plan.steps, change)
        const added: string[] = []
        const indexing = indexingAsWritten(root)
        const paths: string[] = []
        const write = async (item: OutsideItem, path: string, top = false) => {
            try {
                if (top && await exists(path)) throw new Error(`"${path}" already exists.`)
                markSelfWrite(path)
                if (item.isFolder) await mkdir(path)
                else if (item.source) await copyFile(item.source, path)
                else await writeFile(path, await item.read!(), {createNew: true})
                if (top) paths.push(path)
                await indexing.wrote(path)
                if (item.isFolder) for (const child of item.children()) await write(child, await join(path, child.name))
            } catch (error) {
                console.error(`[importItems] could not add ${path}`, error)
                change.failed.push(item.name)
            }
        }
        for (const {item, dir, name} of steps) await write(item, await join(dir, name), true)
        await indexing.flush()
        for (const path of paths) {
            const uuid = getFileByPath(path)?.uuid
            if (!uuid) continue
            added.push(uuid)
            // As it is once written (a folder's time moves as its contents arrive): Undo trashes it only if unchanged.
            change.created.push({path, uuid, ...await sizeAndTime(path)})
        }
        if (change.failed.length && !added.length && !change.trashed.length) $qt.error(t('app.editor.ui.filetree.addFailed', {names: change.failed.join(', ')}))
        return added
    }

    const filesIn = (node: ActiveWorkspaceFileIndex): ActiveWorkspaceFileIndex[] => node.isFolder
        ? node.children.flatMap(path => {
            const child = getFileByPath(path)
            return child ? filesIn(child) : []
        })
        : [node]

    /** One item to move or rename: `relocate` does it on disk and returns the new path. */
    type Relocation = { uuid: string, relocate: (path: string) => Promise<string> }

    /**
     * Moves or renames files and folders on disk and in the index (uuids stay, so open tabs and expanded folders
     * follow), then updates the links that pointed at them, or at the notes inside them, as `fileConfig.updateLinks`
     * says: asking once for all of them (the dialog can remember the answer for the workspace), always, or never.
     * Links not updated stay as written and become unresolved, never silently dropped. Only links whose text
     * changes count: `[[Note]]` still finds a note moved to another folder. One failing item doesn't stop the rest;
     * the first failure is thrown after the links are done. What it did goes into `change`.
     */
    async function relocateFiles(relocations: Relocation[], change: Change) {
        if (!session?.rootPath) return
        const items = relocations.flatMap(r => {
            const file = getFileByUuid(r.uuid)
            return file ? [{...r, file}] : []
        })
        if (!items.length) return
        // What links to the moved notes has to be read before the moves: afterwards those targets don't resolve.
        const moved = items.flatMap(({file}) => filesIn(file).map(f => ({uuid: f.uuid, oldRel: f.relativePath, impact: getRenameImpact(f.uuid)})))
        let failure: unknown
        for (const {file, relocate} of items) {
            try {
                const from = file.fullPath
                markSelfWrite(from)
                const to = await relocate(from)
                markSelfWrite(to)
                moveFileInIndex(from, to, session.rootPath)
                change.moves.push({uuid: file.uuid, from, to})
            } catch (error) {
                change.failed.push(file.relativePath)
                failure ??= error
            }
        }
        await updateMovedLinks(moved, items.length === 1 ? items[0]!.file.fileName : undefined, items.length, change)
        if (failure) throw failure
    }

    type Moved = { uuid: string, oldRel: string, impact: ReturnType<typeof getRenameImpact> }
    async function updateMovedLinks(moved: Moved[], fileName: string | undefined, count: number, change: Change) {
        if (!session) return
        // Per linking note (by uuid: it may have moved too), each old target and its new text.
        const changes = new Map<string, Map<string, string>>()
        for (const {uuid: id, oldRel, impact} of moved) {
            const newRel = getFileByUuid(id)?.relativePath
            if (!newRel || newRel === oldRel) continue
            for (const {file: ref, targets} of impact) {
                for (const [from, to] of renameTargets(targets, oldRel, newRel)) {
                    if (from === to) continue
                    if (!changes.has(ref.uuid)) changes.set(ref.uuid, new Map())
                    changes.get(ref.uuid)!.set(from, to)
                }
            }
        }
        if (changes.size === 0) return

        const choice = scope.effective.value?.fileConfig.updateLinks ?? 'ask'
        let update = choice === 'update'
        if (choice === 'ask') {
            const answer = await updateLinksModal.open({
                fileName: fileName ?? '',
                count,
                referencingFiles: [...changes.keys()].map(id => getFileByUuid(id)?.relativePath ?? ''),
                linkCount: [...changes.values()].reduce((n, m) => n + m.size, 0),
                canRemember: session.workspaceSession,
            }).result
            update = !!answer?.update
            if (answer?.remember) await scope.set({'fileConfig.updateLinks': update ? 'update' : 'keep'})
        }
        if (!update) return

        let rewritten = 0
        for (const [id, targets] of changes) {
            const ref = getFileByUuid(id)
            if (!ref) continue
            const ext = getFileExtensionFromPath(ref.fileName)
            // Notes' links, or what the format's link extractor rewrites; a format whose extractor can't is left as is.
            const rewrite = isPlainTextFile(ext) ? rewriteLinks : linkExtractorFor(ext)?.rewrite
            if (!rewrite) continue
            try {
                const snapshot = await read(id)
                const result = rewrite(snapshot.text, targets)
                if (result.count === 0) continue
                await commit([{snapshot, text: result.text}], change.notes)
                rewritten += result.count
            } catch (error) {
                console.error(`[relocateFiles] could not update links in ${ref.fullPath}`, error)
                change.failed.push(ref.relativePath)
                $qt.error(t('app.editor.ui.updateLinks.failed', {file: ref.relativePath}))
            }
        }
        $qt.success(t('app.editor.ui.updateLinks.done', {links: rewritten}))
    }

    /**
     * Deletes as `fileConfig.deletedFiles` says: into the system Trash or the workspace's `.trash/`, as one undo step
     * with a toast offering Undo, or for good (after `DeleteFilesModal` asked), which can't be undone.
     */
    async function deleteFiles(uuids: string[]) {
        const change = newChange(), where = deletedFiles()
        await removeItems(uuids, change)
        const count = change.trashed.length
        remember(change, t('app.editor.ui.filetree.stepDelete', {count}), t(where === 'workspaceTrash' ? 'app.editor.ui.filetree.trashedWorkspace' : 'app.editor.ui.filetree.trashed', {count}))
    }

    /** Removes items (deleted ones, or ones a clash's Replace displaces) as the setting says; a trashed one goes into `change`. */
    async function removeItems(uuids: string[], change: Change, replacing = false) {
        const policy = deletedFiles()
        const where = replacing && policy === 'permanent' ? 'trash' : policy
        for (const uuid of uuids) {
            const file = getFileByUuid(uuid)
            if (!file) continue
            try {
                if (where !== 'permanent') change.trashed.push(await toTrash(file, where))
                else {
                    requireSaved(file)
                    await removePath(file.fullPath)
                    // Everything removed (a folder's notes too) loses its tab.
                    for (const removed of removeFileFromIndex(file.fullPath)) await $tabs.closeTabElsewhere(removed.uuid)
                }
            } catch (error) {
                console.error(`[deleteFiles] could not delete ${file.fullPath}`, error)
                change.failed.push(file.relativePath)
                $qt.error(t('app.editor.ui.filetree.deleteFailed', {name: file.fileName}), String(error))
            }
        }
    }

    /** Writes a document the user edited and re-indexes it, without the watcher treating it as an external edit. */
    async function saveContent(uuid: string, content: string) {
        const path = getFileByUuid(uuid)?.fullPath
        const base = index.saves.base(uuid)
        if (!path) throw new SaveConflict()
        const stored = await readTextFile(path)
        if (getFileByUuid(uuid)?.fullPath !== path || (stored !== content && stored !== base)) throw new SaveConflict()
        if (stored !== content) {
            markSelfWrite(path)
            await writeTextFile(path, content)
        }
        await updateIndex(path, content)
    }

    async function apply(edits: readonly DocumentEdit[], label: string, undo?: 'files') {
        const change = newChange()
        try {
            await commit(edits, change.notes, undo !== 'files')
        } catch (error) {
            const step = remember(change, label)
            if (step) {
                const partial = error as DocumentEditError
                const paths = new Map(edits.map(({snapshot}) => [snapshot.uuid, snapshot.path]))
                const title = t('app.editor.ui.partialEdit', {label, file: paths.get(partial.uuid)})
                const description = t('app.editor.ui.changedFiles', {names: partial.applied.map(id => paths.get(id)).join(', ')})
                partial.message = `${title}. ${description}`
                $qt.warning(title, description, [{label: t('app.editor.ui.filetree.undo'), onClick: () => void history.undo(step)}])
            }
            throw error
        }
        remember(change, label)
    }

    const documents: SessionContext['documents'] = {read, apply, registerBuffer}
    const writeDocument = async (uuid: string, text: string) => commit([await replacement(uuid, text)], [])
    async function editNotes(edits: { uuid: string, text: string }[], label: string) {
        const changes = await Promise.all(edits.map(({uuid, text}) => replacement(uuid, text)))
        await apply(changes, label, 'files')
    }

    /** The workspace folder at `relative` (`''`: the top level), created and indexed if missing. Returns its full path. */
    async function ensureFolder(relative: string) {
        const root = session!.rootPath!
        let path = root
        for (const part of relative.split('/').filter(Boolean)) {
            path = await join(path, part)
            if (getFileByPath(path)) continue
            markSelfWrite(path)
            if (!await exists(path)) await mkdir(path)
            await addFileToIndex(path, root)
        }
        return path
    }

    /**
     * Outside items as workspace uuids, as a note's file drops and a canvas's take them: ones the workspace already has
     * (`indexedMatch`) as they are, the rest copied into the attachments folder (`fileConfig.attachmentsFolder`, created
     * when first needed).
     */
    async function importAttachments(items: OutsideItem[]) {
        const own: string[] = [], outside: OutsideItem[] = []
        for (const item of items) {
            const uuid = indexedMatch(item)
            if (uuid) own.push(uuid)
            else outside.push(item)
        }
        if (!outside.length) return own
        const folder = await ensureFolder(scope.effective.value?.fileConfig.attachmentsFolder ?? 'Attachments')
        return [...own, ...await importItems(outside, folder)]
    }

    /**
     * Checks items going to workspace-relative paths: each must exist, its target be free (by another item or one
     * earlier in the list, ignoring case; a case-only rename is free), and not inside the item itself or inside another
     * item of the list (it goes along with that one). Returns what may go, with absolute targets, and what can't.
     */
    async function targetsOf(items: { uuid: string, to: string }[]) {
        const root = session!.rootPath!
        const ok: { file: ActiveWorkspaceFileIndex, rel: string, target: string }[] = []
        const skipped: FileOpSkip[] = []
        const claimed = new Set<string>()
        const files = items.map(i => getFileByUuid(i.uuid))
        for (const [i, {to}] of items.entries()) {
            const file = files[i]
            const rel = to.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
            const target = await join(root, rel)
            const lower = target.toLowerCase()
            if (!file || !rel || rel.split('/').some(part => part === '..' || part === '.')) skipped.push({to, reason: 'missing'})
            else if (files.some(other => other && other !== file && other.isFolder && within(file.fullPath, other.fullPath))) skipped.push({to, reason: 'inside'})
            else if (within(lower, file.fullPath.toLowerCase())) skipped.push({to, reason: 'inside'})
            else if (claimed.has(lower) || (lower !== file.fullPath.toLowerCase() && await exists(target))) skipped.push({to, reason: 'exists'})
            else {
                claimed.add(lower)
                ok.push({file, rel, target})
            }
        }
        return {ok, skipped}
    }

    /**
     * Moves and renames items to workspace-relative paths (missing folders created), as one undo step with a toast; links
     * to them follow (`relocateFiles`, as `fileConfig.updateLinks` says). Nothing is replaced: what can't go is skipped
     * and returned (`targetsOf`). Throws the first failure, after moving the rest.
     */
    async function relocateTo(items: { uuid: string, to: string }[]) {
        const {ok, skipped} = await targetsOf(items)
        const change = newChange()
        for (const skip of skipped) change.failed.push(skip.to)
        try {
            await relocateFiles(ok.map(({file, rel, target}) => ({
                uuid: file.uuid,
                relocate: async (from: string) => {
                    await ensureFolder(rel.split('/').slice(0, -1).join('/'))
                    return relocatePath(from, target)
                },
            })), change)
        } finally {
            const count = change.moves.length + change.merged.length
            remember(change, t('app.editor.ui.filetree.stepMove', {count}), t('app.editor.ui.filetree.moved', {count}))
        }
        return {done: change.moves.map(m => ({uuid: m.uuid, to: getFileByUuid(m.uuid)?.relativePath ?? m.to})), skipped}
    }

    /** Copies items to workspace-relative paths (a folder with what's in it), as one undo step with a toast; skips as `relocateTo` does. */
    async function duplicateTo(items: { uuid: string, to: string }[]) {
        const root = session!.rootPath!
        const {ok, skipped} = await targetsOf(items)
        const change = newChange()
        for (const skip of skipped) change.failed.push(skip.to)
        const done: { uuid: string, to: string }[] = []
        const indexing = indexingAsWritten(root)
        const written = new Set<string>()
        const copy = async (from: ActiveWorkspaceFileIndex, path: string, top = false) => {
            markSelfWrite(path)
            if (from.isFolder) await mkdir(path)
            else await copyFile(from.fullPath, path)
            if (top) written.add(path)
            await indexing.wrote(path)
            for (const child of from.isFolder ? from.children.flatMap(p => getFileByPath(p) ?? []) : []) await copy(child, await join(path, child.fileName))
        }
        try {
            let failure: unknown
            for (const {file, rel, target} of ok) {
                try {
                    await ensureFolder(rel.split('/').slice(0, -1).join('/'))
                    await copy(file, target, true)
                } catch (error) {
                    change.failed.push(rel)
                    failure ??= error
                }
            }
            if (failure) throw failure
        } finally {
            // Also after a failure: what was copied is indexed, and the step can be undone.
            await indexing.flush()
            for (const {rel, target} of ok) {
                if (!written.has(target)) continue
                const uuid = getFileByPath(target)?.uuid
                if (!uuid) continue
                done.push({uuid, to: rel})
                change.created.push({path: target, uuid, ...await sizeAndTime(target)})
            }
            const count = change.created.length
            remember(change, t('app.editor.ui.filetree.stepAdd', {count}), t('app.editor.ui.filetree.added', {count}))
        }
        return {done, skipped}
    }

    return {createFile, renameFile, moveFiles, relocateTo, duplicateTo, importItems, importAttachments, indexedMatch, ensureFolder, deleteFiles, deletedFiles, saveContent, documents, content, writeDocument, editNotes, undo: history.undo, redo: history.redo, undoLabel: history.undoLabel, redoLabel: history.redoLabel}
}
