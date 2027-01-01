import {shallowReactive, watch as watchVue, type WatchStopHandle} from "vue";
import {sessionScope, StateKey} from "#shared/constants/app";
import type {ActiveWorkspaceFileIndex, NoteProperties, ScannedEntry, UITreeNode, WorkspaceIndexEvent, WorkspaceIndexListener} from "#shared/types/active/workspace";
import type {WorkspaceChange} from "#shared/plugin/api";
import {type UnwatchFn, watch, type WatchEvent} from "@tauri-apps/plugin-fs";
import {vertexInvoke} from "~/utils/vertexInvoke"
import {defaultActiveWorkspaceFileIndex} from "#shared/utils/defaults/actives";
import type {PossiblyRef} from "#shared/types/types";
import type {ActiveSession} from "#shared/types/active/sessions";
import {getFileExtensionFromPath, isPlainTextFile, isUnreadableAsText, isYamlFile, slashed, workspaceRelativePath} from "#shared/utils/fs/filenames";
import {type ContentParsers, isPropertiesFile, parentPathOf, parseLinkTargets, parseNoteMeta, parseProperties, PROPERTIES_FILE_NAMES} from "#shared/utils/index/parse";
import {LinkGraph} from "#shared/utils/index/linkGraph";
import {RecentWrites} from "#shared/utils/index/selfWrites";
import {getInternalLinks} from "#shared/utils/index/rewriteLinks";
import {planBatch} from "#shared/utils/index/watchBatch";
import {stateClient} from "~/utils/stateClient";
import {linkExtractors} from "~/utils/contributions";
import {viewerFor} from "~/utils/viewers";
import {createSessionSaves, type SessionSaves} from "~/utils/sessionSaves";
import {useActiveTabs} from "~/composables/active/useActiveTabs";

type ChangeListener = (changes: readonly WorkspaceChange[]) => void
type PendingChange = {-readonly [K in keyof WorkspaceChange]: WorkspaceChange[K]}

/**
 * Per-session runtime objects that must not be deep-reactive (watcher handle, listeners, link graph).
 * Keyed by session uuid; created on first use, dropped by `clearIndex`.
 */
class SessionRuntime {
    unwatch?: UnwatchFn
    listeners = new Set<WorkspaceIndexListener>()
    /** `watchUnder`'s listeners, each with its workspace-relative folder. */
    folderWatchers = new Set<{ prefix: string, fn: (paths: string[]) => void }>()
    changeListeners = new Set<ChangeListener>()
    revisions = shallowReactive(new Map<string, number>())
    serial = 0
    pending = new Map<string, PendingChange>()
    events: WorkspaceIndexEvent[] = []
    delivery: {changes: WorkspaceChange[], events: WorkspaceIndexEvent[]}[] = []
    touched = new Set<string>()
    graph = new LinkGraph(id => this.touched.add(id))
    unresolved = new Map<string, string[]>()
    byExtension = new Map<string, Set<string>>()
    selfWrites = new RecentWrites()
    /** When each new path was indexed, for as long as it's `LATELY`. */
    arrived = new Map<string, number>()
    /** True after `buildIndex` scanned the whole folder; a singlespace session only tracks its one file. */
    wholeFolder = false
    stopExtractors?: WatchStopHandle

    constructor(public root: string, readonly saves: SessionSaves) {}

    group(uuid: string, ext: string) {
        let ids = this.byExtension.get(ext)
        if (!ids) this.byExtension.set(ext, ids = new Set())
        ids.add(uuid)
    }

    ungroup(uuid: string, ext: string) {
        const ids = this.byExtension.get(ext)
        ids?.delete(uuid)
        if (!ids?.size) this.byExtension.delete(ext)
    }
}
const runtimes = new Map<string, SessionRuntime>()

interface FileReadResult { path: string, content?: string, error?: string }

/** The link extractor a plugin registered for files of this extension (a canvas's), if any. */
export const linkExtractorFor = (extension: string) => {
    for (const extractor of linkExtractors.items.values()) if (extractor.match(extension)) return extractor
}

const parsers: ContentParsers = {parseYaml, parseFrontmatter, getInternalLinks, linkExtractorFor}
const propertyNames = [...PROPERTIES_FILE_NAMES].sort()

/** Only formats that carry properties or links are read during indexing. */
const carriesLinks = (ext: string) => isPlainTextFile(ext) || !!linkExtractorFor(ext)
const isIndexedText = (path: string) => {
    const ext = getFileExtensionFromPath(path)
    return isYamlFile(ext) || carriesLinks(ext)
}

function differentFormat(from: string, to: string) {
    if (from === to || (isPlainTextFile(from) && isPlainTextFile(to))) return false
    return !(isYamlFile(from) && isYamlFile(to) && linkExtractorFor(from) === linkExtractorFor(to))
}

function fileExtOf(fileName: string) {
    const dot = fileName.lastIndexOf('.')
    return dot > 0 ? fileName.slice(dot + 1) : ''
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** How long macOS goes on calling a file new: it says so again with the file's next changes. */
const LATELY = 60_000

/** How long the watcher waits with no event before it applies what it gathered (Watcher Plan, W3): a `git checkout` is one batch. */
const BATCH_QUIET = 100

/**
 * The file index of one session, in both modes. A workspace scans its folder (`buildIndex`); a singlespace
 * session is a workspace rooted at the file's folder that indexes and watches only that file (`openFile`).
 */
export function useActiveWorkspaceIndex(session?: ActiveSession) {
    const scope = sessionScope(session, 'useActiveWorkspaceIndex')
    const fileIndex = useState<Record<string, ActiveWorkspaceFileIndex>>(StateKey.workspaceIndex(scope), () => ({}))
    const uuidToFilePathIndex = useState<Map<string, string>>(StateKey.workspaceUuidToPath(scope), () => new Map())

    function runtime(): SessionRuntime {
        let rt = runtimes.get(scope)
        if (!rt) {
            rt = new SessionRuntime(session?.rootPath ?? '', createSessionSaves(useActiveTabs(session).setTabSavedState))
            runtimes.set(scope, rt)
        }
        return rt
    }

    const relativeOf = (path: string) => {
        const {root} = runtime()
        return workspaceRelativePath(root, path.slice(root.length))
    }

    const mode = session?.workspaceSession ? 'workspace' : 'singlespace'
    const revision = (uuid: string) => runtime().revisions.get(uuid) ?? 0

    function capabilities(uuid: string) {
        const node = getFileByUuid(uuid)
        if (!node || node.isFolder) return {text: false, links: false}
        const ext = getFileExtensionFromPath(node.fullPath)
        return {text: !!viewerFor(ext, mode)?.loadsText, links: carriesLinks(ext)}
    }

    function onChange(listener: ChangeListener) {
        const listeners = runtime().changeListeners
        listeners.add(listener)
        return () => { listeners.delete(listener) }
    }

    /** Coalesce a write and its derived changes, preserving the first position and the original path. */
    function record(node: ActiveWorkspaceFileIndex, type: WorkspaceChange['type'] = 'modify', oldPath?: string) {
        const rt = runtime(), {uuid, isFolder, relativePath: path} = node
        let change = rt.pending.get(uuid)
        if (!change) {
            change = {uuid, type, path, isFolder, revision: 0, text: false, properties: false, tags: false, links: false, unresolved: false}
            rt.pending.set(uuid, change)
        }
        if (type === 'rename') {
            change.type = type
            change.oldPath ??= oldPath
            change.path = path
        } else if (type === 'remove' || type === 'create') {
            change.type = type
            change.path = path
            if (!isFolder && rt.changeListeners.size) change.text = !!viewerFor(getFileExtensionFromPath(path), mode)?.loadsText
            if (type === 'remove') {
                delete change.oldPath
                change.properties = !!Object.keys(node.properties).length
                change.tags = !!node.meta.tags.length || node.properties.tags !== undefined || node.properties.tag !== undefined
                change.links = !!(node.forelinks.length || node.backlinks.length)
                change.unresolved = rt.unresolved.delete(uuid)
            }
        }
        return change
    }

    /** Finish all derived state before notifying anyone. No pending mutation spans an await. */
    function publish() {
        const rt = runtime(), g = rt.graph
        for (const uuid of rt.touched) {
            const node = getFileByUuid(uuid)
            if (!node) continue
            const forelinks = g.forelinks(uuid), backlinks = g.backlinks(uuid), unresolved = g.unresolved(uuid)
            if (!sameList(node.forelinks, forelinks)) {
                node.forelinks = forelinks
                record(node).links = true
            }
            if (!sameList(node.backlinks, backlinks)) {
                node.backlinks = backlinks
                record(node).links = true
            }
            if (!sameList(rt.unresolved.get(uuid) ?? [], unresolved)) {
                if (unresolved.length) rt.unresolved.set(uuid, unresolved)
                else rt.unresolved.delete(uuid)
                record(node).unresolved = true
            }
        }
        rt.touched.clear()
        for (const change of rt.pending.values()) {
            change.revision = ++rt.serial
            if (change.type === 'remove') rt.revisions.delete(change.uuid)
            else rt.revisions.set(change.uuid, change.revision)
        }
        const changes = rt.changeListeners.size ? [...rt.pending.values()] : []
        rt.pending.clear()
        if (!changes.length && !rt.events.length) return
        // A listener may itself make a synchronous edit. Everybody sees the first batch first.
        rt.delivery.push({changes, events: rt.events})
        rt.events = []
        if (rt.delivery.length > 1) return
        for (const batch of rt.delivery) {
            if (batch.changes.length) for (const listener of rt.changeListeners) {
                try {
                    listener(batch.changes)
                } catch (error) {
                    console.error('[index] a change listener threw', error)
                }
            }
            for (const event of batch.events) broadcast(event)
        }
        rt.delivery.length = 0
    }

    const fileTree = computed<UITreeNode[]>(() => {
        const index = unref(fileIndex)
        // Nothing a save changes but `icon`: a note's other properties don't rebuild the tree.
        const toNode = (file: ActiveWorkspaceFileIndex): UITreeNode => ({
            uuid: file.uuid,
            fileName: file.fileName,
            relativePath: file.relativePath,
            isFolder: file.isFolder,
            icon: file.icon,
            children: file.children.flatMap(path => {
                const child = index[path]
                return child ? [toNode(child)] : []
            }),
        })
        // Sorted like a folder's children (the scan and every move sort those), so a file moved to the top level
        // lands in place rather than at the end.
        return Object.keys(index).filter(p => !index[parentPathOf(p)]).sort().map(p => toNode(index[p]!))
    })

    function setProperties(node: ActiveWorkspaceFileIndex, properties: NoteProperties) {
        if (JSON.stringify(properties) === JSON.stringify(node.properties)) return
        const change = record(node)
        change.properties = true
        if (JSON.stringify(properties.tags) !== JSON.stringify(node.properties.tags)
            || JSON.stringify(properties.tag) !== JSON.stringify(node.properties.tag)) change.tags = true
        node.properties = properties
        node.icon = typeof properties.icon === 'string' && properties.icon ? properties.icon : undefined
    }

    function syncFolderProperties(path: string) {
        const parent = unref(fileIndex)[parentPathOf(path)]
        if (!parent?.isFolder) return
        const id = getPropertiesFile(parent.uuid)
        setProperties(parent, id ? getFileByUuid(id)!.properties : {})
    }

    /** Properties, and for notes the tags and links Bases reads; what didn't change isn't written. */
    function applyProperties(node: ActiveWorkspaceFileIndex, content: string) {
        const path = node.fullPath
        const {properties, error} = parseProperties(path, content, parsers)
        if (error) console.warn(`[index] could not parse properties of ${path}:`, error)
        setProperties(node, properties)
        if (isPropertiesFile(node.fileName)) syncFolderProperties(path)
        if (!isPlainTextFile(getFileExtensionFromPath(path))) return
        const meta = parseNoteMeta(content, properties)
        if (!sameList(meta.tags, node.meta.tags)) record(node).tags = true
        if (JSON.stringify(meta) !== JSON.stringify(node.meta)) node.meta = meta
    }

    /** Full scan. Used once per window open; everything after is incremental. */
    async function buildIndex(rootRef: PossiblyRef<string>) {
        const root = unref(rootRef)
        const rt = runtime()
        rt.root = root
        rt.wholeFolder = true
        const started = Date.now()

        const entries = await scan(root)
        const texts = await readTexts([], entries)
        if (runtimes.get(scope) !== rt) return
        rt.graph = new LinkGraph(id => rt.touched.add(id))
        rt.byExtension.clear()
        rt.revisions.clear()
        rt.unresolved.clear()
        fileIndex.value = {}
        unref(uuidToFilePathIndex).clear()
        addEntries(entries, texts)
        publish()
        followExtractors()
        console.log(`[index] ${entries.length} entries, ${texts.size} parsed in ${Date.now() - started}ms`)
    }

    /** A folder's contents. Every path in the index has `/`, so a name's folder is what's before its last one. */
    async function scan(rootPath: string) {
        const entries = await vertexInvoke<ScannedEntry[]>('scan_directory_recursive', {rootPath})
        for (const entry of entries) {
            entry.path = slashed(entry.path)
            entry.children = entry.children.map(slashed)
        }
        return entries
    }

    /** A newly registered extractor only reads files with an affected extension. */
    function followExtractors() {
        const rt = runtime()
        rt.stopExtractors?.()
        rt.stopExtractors = watchVue(() => [...linkExtractors.items.values()], (next, previous) => {
            const affected: string[] = []
            for (const [ext, ids] of rt.byExtension) {
                if (isPlainTextFile(ext) || previous.find(d => d.match(ext)) === next.find(d => d.match(ext))) continue
                for (const id of ids) affected.push(id)
            }
            if (affected.length) void refreshFormats(affected, true)
        })
    }

    /** An extension change or late extractor can make a previously unparsed file readable. Don't overwrite a newer save. */
    async function refreshFormats(ids: string[], extractorChanged: boolean) {
        const rt = runtime()
        const requests = ids.map(uuid => {
            const {fullPath, modifiedTime} = getFileByUuid(uuid)!
            return {uuid, fullPath, modifiedTime}
        })
        const texts = await readTexts(requests.map(r => r.fullPath)).catch(error => {
            console.error('[index] could not read new formats', error)
            return new Map<string, string>()
        })
        if (runtimes.get(scope) !== rt) return
        for (const {uuid, fullPath, modifiedTime} of requests) {
            const node = getFileByUuid(uuid)
            if (!node || getFileExtensionFromPath(node.fullPath) !== getFileExtensionFromPath(fullPath)) continue
            if (extractorChanged) record(node).links = true
            if (node.modifiedTime !== modifiedTime) continue
            const text = texts.get(fullPath)
            if (text !== undefined) applyProperties(node, text)
            relink(node, text)
        }
        publish()
    }

    /** Singlespace: index only `path`, rooted at its folder. */
    function openFile(path: string) {
        followExtractors()
        return addFileToIndex(path, parentPathOf(path))
    }

    function clearIndex() {
        fileIndex.value = {}
        unref(uuidToFilePathIndex).clear()
        runtimes.get(scope)?.stopExtractors?.()
        runtimes.delete(scope)
    }

    /** The text of the entries whose format carries properties or links, read in one call. */
    async function readTexts(files: string[], entries: ScannedEntry[] = []) {
        const readable = (path: string) => isIndexedText(path) && !isUnreadableAsText(getFileExtensionFromPath(path))
        const recent = runtime().selfWrites
        const paths = files.filter(path => readable(path) || recent.has(path))
        for (const entry of entries) if (!entry.is_directory && readable(entry.path)) paths.push(entry.path)
        const texts = new Map<string, string>()
        if (!paths.length) return texts
        for (const r of await vertexInvoke<FileReadResult[]>('read_text_files_batch', {paths})) {
            if (r.error || r.content === undefined) console.warn(`[index] could not read ${r.path}: ${r.error}`)
            else texts.set(r.path, r.content)
        }
        return texts
    }

    /**
     * Puts entries in the index in one synchronous pass, so what reads the index recomputes once, however many there
     * are: the nodes and the link graph, each one's properties and links from `texts`, then the links of every file
     * they touch. One at a time, each add cost a recomputation of everything derived from the whole index (about
     * 90 ms in a workspace of 13,000 files: the undo of a deleted folder of 2,000 notes took three minutes).
     *
     * `entries` are as the scan describes them (a folder with its `children`); one already indexed is left alone.
     * `uuids` gives entries back the uuids they had (the undo of a delete), unless in use. Raises no event: the
     * caller does. Returns what it added, parents first.
     */
    function addEntries(entries: ScannedEntry[], texts: ReadonlyMap<string, string>, uuids?: ReadonlyMap<string, string>) {
        const index = unref(fileIndex), uuidMap = unref(uuidToFilePathIndex), rt = runtime()
        const added: ActiveWorkspaceFileIndex[] = []
        for (const e of entries) {
            if (index[e.path]) continue
            const uuid = uuids?.get(e.path)
            const node = defaultActiveWorkspaceFileIndex({
                uuid: uuid && !uuidMap.has(uuid) ? uuid : undefined,
                fullPath: e.path,
                relativePath: relativeOf(e.path),
                fileName: e.name,
                fileExt: fileExtOf(e.name),
                isFolder: e.is_directory,
                size: e.size,
                children: e.children,
                createdTime: e.created ? new Date(e.created) : new Date(),
                modifiedTime: e.modified ? new Date(e.modified) : new Date(),
            })
            index[e.path] = node
            uuidMap.set(node.uuid, e.path)
            if (!node.isFolder) {
                rt.group(node.uuid, getFileExtensionFromPath(e.path))
                rt.graph.addFile({id: node.uuid, relativePath: node.relativePath})
            }
            added.push(node)
        }
        // A folder that was there before lists what arrived in it (one that arrived has its `children` from the scan):
        // once a folder, not once an arrival.
        const arrived = new Set(added.map(n => n.fullPath)), into = new Map<string, string[]>()
        for (const node of added) {
            const parent = parentPathOf(node.fullPath)
            if (!arrived.has(parent) && index[parent]) (into.get(parent) ?? into.set(parent, []).get(parent)!).push(node.fullPath)
        }
        for (const [parent, paths] of into) index[parent]!.children = [...new Set([...index[parent]!.children, ...paths])].sort()
        added.sort((a, b) => (a.fullPath < b.fullPath ? -1 : 1))
        for (const node of added) record(node, 'create')
        for (const node of added) {
            if (node.isFolder) continue
            const text = texts.get(node.fullPath)
            if (text !== undefined) {
                const indexed = index[node.fullPath]!
                applyProperties(indexed, text)
                relink(indexed, text)
            }
        }
        return added
    }

    /** Gather arrivals before committing any of a watcher's batch. */
    async function arrivals(paths: string[]) {
        const states = await describePaths(paths)
        const describe = async (entry: ScannedEntry): Promise<ScannedEntry[]> => {
            if (!entry.is_directory) return [entry]
            const inside = await scan(entry.path).catch((error: unknown): ScannedEntry[] => {
                console.error(`[index] could not scan ${entry.path}`, error)
                return []
            })
            inside.push({...entry, children: inside.filter(e => parentPathOf(e.path) === entry.path).map(e => e.path).sort()})
            return inside
        }
        // A path may be named twice, or be inside a folder named too: `addEntries` takes each once.
        return (await Promise.all(states.flatMap(s => (s.entry ? [describe(s.entry)] : [])))).flat()
    }

    function arrive({fullPath}: ActiveWorkspaceFileIndex) {
        const rt = runtime()
        rt.events.push({type: 'create', path: fullPath})
        rt.arrived.set(fullPath, Date.now())
    }

    /** What arrived lately and is no longer there, though the watcher didn't name it. */
    async function vanished(named: Set<string>) {
        const {arrived} = runtime(), index = unref(fileIndex)
        for (const [path, at] of arrived) if (!index[path] || Date.now() - at > LATELY) arrived.delete(path)
        return (await describePaths([...arrived.keys()].filter(path => !named.has(path)))).filter(({entry}) => !entry)
    }

    /** Indexes arrivals (folders with their contents) in one pass, then raises a `create` for each, parents first. */
    async function addPaths(paths: string[], root: string = runtime().root, uuids?: ReadonlyMap<string, string>) {
        const rt = runtime()
        rt.root = root
        const entries = await arrivals([...new Set(paths)].filter(path => !unref(fileIndex)[path]))
        const texts = await readTexts([], entries)
        if (runtimes.get(scope) !== rt) return []
        const added = addEntries(entries, texts, uuids)
        for (const node of added) arrive(node)
        publish()
        return added
    }

    /**
     * What the disk has at each path, in one call (`describe_paths`): gone (no `entry`), or an entry without its
     * `children`, its path and name as the folder lists them (a disk that ignores case finds `Note.md` for `note.md`).
     */
    async function describePaths(paths: string[]) {
        if (!paths.length) return []
        const states = await vertexInvoke<{ path: string, entry?: ScannedEntry | null }[]>('describe_paths', {paths})
        return states.map(({path, entry}) => ({path, entry: entry ? {...entry, path: `${parentPathOf(path)}/${entry.name}`} : undefined}))
    }

    /** Indexes the item at `path` (`addPaths`); the entry, also when it was there already, or `null` when nothing is. */
    async function addFileToIndex(path: string, root: string = runtime().root) {
        if (!unref(fileIndex)[path]) await addPaths([path], root)
        return unref(fileIndex)[path] ?? null
    }

    /** Takes the item at `path` out of the index, a folder's contents first; everything it removed. */
    function remove(path: string) {
        const rt = runtime(), index = unref(fileIndex)
        const removedNodes: ActiveWorkspaceFileIndex[] = []
        function detach(item: string) {
            const node = index[item]
            if (!node) return
            record(node, 'remove')
            if (node.isFolder) for (const child of node.children) detach(child)
            else {
                rt.ungroup(node.uuid, getFileExtensionFromPath(item))
                rt.graph.removeFile(node.uuid)
            }
            unref(uuidToFilePathIndex).delete(node.uuid)
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- Vue 3 proxies deleteProperty on the reactive index
            delete index[item]
            removedNodes.push(node)
        }
        detach(path)
        if (removedNodes.length) {
            const parent = index[parentPathOf(path)]
            if (parent) parent.children = parent.children.filter(c => c !== path)
            if (isPropertiesFile(removedNodes.at(-1)!.fileName)) syncFolderProperties(path)
            rt.events.push({type: 'remove', path, removedNodes})
        }
        return removedNodes
    }

    /**
     * Rename/move, keeping uuids (and therefore open tabs). Links written against the old name are kept
     * as unresolved targets; `getRenameImpact` lets the UI offer to rewrite them.
     *
     * One synchronous pass, so what reads the index recomputes once, however much a folder holds. It awaited a path
     * join (an IPC call) per child, and the page recomputed between children: 75 ms each in a workspace of 13,000
     * files, 2 s for a folder of 26 notes.
     */
    function move(oldPath: string, newPath: string, external: boolean) {
        const rt = runtime(), index = fileIndex.value
        const original = index[oldPath]
        if (!original || oldPath === newPath) return
        const relocate = (from: string, to: string) => {
            const node = index[from]
            if (!node) return
            const fileName = to.slice(to.lastIndexOf('/') + 1)
            // Its times stay: a rename doesn't modify a file.
            const next = {...node, fullPath: to, relativePath: relativeOf(to), fileName, fileExt: fileExtOf(fileName)}
            record(next, 'rename', node.relativePath)
            if (node.isFolder) {
                next.children = []
                for (const child of node.children) {
                    const childTo = `${to}/${child.slice(child.lastIndexOf('/') + 1)}`
                    relocate(child, childTo)
                    next.children.push(childTo)
                }
            } else rt.graph.moveFile(node.uuid, next.relativePath)
            // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- Vue 3 proxies deleteProperty on the reactive index
            delete index[from]
            index[to] = next
            unref(uuidToFilePathIndex).set(node.uuid, to)
        }
        relocate(oldPath, newPath)
        // Moves inside the open workspace (Vertex's own, and ones its watcher sees) carry trust along.
        void stateClient.moveTrust(oldPath, newPath).catch(e => console.error('[index] could not move trust', e))

        const oldParent = index[parentPathOf(oldPath)]
        if (oldParent) oldParent.children = oldParent.children.filter(c => c !== oldPath)
        const newParent = index[parentPathOf(newPath)]
        if (newParent && !newParent.children.includes(newPath)) {
            newParent.children.push(newPath)
            newParent.children.sort()
        }

        if (!original.isFolder) {
            const node = index[newPath]!
            const from = getFileExtensionFromPath(oldPath), to = getFileExtensionFromPath(newPath)
            if (from !== to) {
                rt.ungroup(node.uuid, from)
                rt.group(node.uuid, to)
                if (differentFormat(from, to)) {
                    if (carriesLinks(from) !== carriesLinks(to)) record(node).links = true
                    setProperties(node, {})
                    if (node.meta.tags.length) record(node).tags = true
                    node.meta = {tags: [], links: [], embeds: []}
                    rt.graph.setLinks(node.uuid, [])
                    if (!external && isIndexedText(newPath)) void refreshFormats([node.uuid], false)
                }
            }
            if (isPropertiesFile(original.fileName)) syncFolderProperties(oldPath)
            if (isPropertiesFile(node.fileName)) syncFolderProperties(newPath)
        }
        // Legacy listeners get one rename for a whole folder, unlike onChange.
        rt.events.push({type: 'rename', oldPath, newPath})
    }

    /** A file may be text-backed without needing parsing (the code viewer, for example). */
    function modified(path: string, content?: string) {
        const node = unref(fileIndex)[path]
        if (!node || node.isFolder) return
        node.modifiedTime = new Date()
        record(node).text = content !== undefined || !!viewerFor(getFileExtensionFromPath(path), mode)?.loadsText
        if (content === undefined) return
        applyProperties(node, content)
        relink(node, content)
    }

    function relink(node: ActiveWorkspaceFileIndex, content?: string) {
        const graph = runtime().graph
        let targets: string[] = []
        if (content !== undefined) {
            try {
                targets = parseLinkTargets(node.fullPath, content, parsers)
            } catch (error) {
                console.error(`[index] could not extract links from ${node.fullPath}`, error)
            }
        }
        graph.setLinks(node.uuid, targets)
    }

    /** Call right before the app writes a file itself, so the watcher does not re-process it. */
    function markSelfWrite(...paths: string[]) {
        runtime().selfWrites.mark(...paths)
    }

    /** Files whose links currently point at `uuid`, with the exact link text — used to offer link rewriting on rename. */
    function getRenameImpact(uuid: string) {
        const g = runtime().graph
        return g.referencingFiles(uuid)
            .map(id => ({file: getFileByUuid(id)!, targets: g.targetsPointingAt(id, uuid)}))
            .filter(r => r.file && r.targets.length > 0)
    }

    /**
     * Tells the listeners. `create`, `remove` and `rename` come from the index's own `addFileToIndex`,
     * `removeFileFromIndex` and `moveFileInIndex`, so they're raised whoever changed the files: the app (Files' New,
     * Delete, Rename, moves, their undo) or another program (the watcher). A listener that throws is logged and the
     * rest still hear it: a file operation is never left half done by one.
     */
    function broadcast(event: WorkspaceIndexEvent) {
        for (const listener of runtime().listeners) {
            try {
                listener(event)
            } catch (error) {
                console.error('[index] a listener threw', error)
            }
        }
    }

    /**
     * Applies one batch of what changed on disk (Watcher Plan, W3): tells `changed` and `watchUnder` listeners, reloads
     * the workspace's settings when their file is among the paths, then asks the disk what the paths are now
     * (`describePaths`), works out what that does to the index (`planBatch`) and reads changed and new files together.
     * A single synchronous pass commits moves, removals, modifications and arrivals, then notifies open tabs.
     * The watcher's word on what kind of change it was isn't trusted (macOS reports a file's recent
     * events together); only its pairing of a rename's two paths is, which keeps an entry's uuid, and so its tab.
     */
    async function applyBatch(seen: Set<string>, paths: Set<string>, renames: { from: string, to: string }[]) {
        const rt = runtime()
        // What listeners of raw changes get: every path named, the app's own writes too (git, chats, property types).
        const all = [...seen]
        if (rt.wholeFolder) {
            broadcast({type: 'changed', paths: all})
            // The workspace's own settings changed on disk (an editor, git, sync): Rust re-reads and broadcasts them.
            if (all.includes(`${rt.root}/.vertex/settings.json`)) {
                void stateClient.reloadWorkspaceSettings(rt.root).catch(e => console.error('[index] workspace settings', e))
            }
            for (const {prefix, fn} of rt.folderWatchers) {
                const under = all.filter(p => relativeOf(p).startsWith(prefix))
                if (under.length) {
                    try {
                        fn(under)
                    } catch (error) {
                        console.error('[index] a folder watcher threw', error)
                    }
                }
            }
        }
        // Same rule as the scan: nothing under a dot name is indexed (`.vertex/`, `.git/`, `.DS_Store`).
        const hidden = (path: string) => relativeOf(path).split('/').some(part => part.startsWith('.'))
        const changes = await describePaths([...paths].filter(path => !hidden(path)))
        const index = unref(fileIndex)
        // A file made and renamed soon after: macOS says only that there's a new one, by its second name.
        const fresh = changes.filter(({path, entry}) => entry && !index[path])
        const gone = fresh.length ? await vanished(seen) : []
        if (gone.length === 1 && fresh.length === 1) renames = [...renames, {from: gone[0]!.path, to: fresh[0]!.path}]
        else changes.push(...gone)
        const plan = planBatch({renames, changes}, {has: path => !!index[path]}, {root: rt.root, wholeFolder: rt.wholeFolder, isSelfWrite: () => false})
        const entries = plan.adds.length ? await arrivals(plan.adds) : []
        // A rename can switch parsers without writing any text. Read it in this batch, not a later one.
        const reparse = new Set<string>()
        for (const {from, to} of plan.moves) {
            if (!index[from]?.isFolder && differentFormat(getFileExtensionFromPath(from), getFileExtensionFromPath(to))) reparse.add(to)
        }
        if (reparse.size) for (const path of plan.reads) reparse.delete(path)
        const before = rt.serial
        const texts = await readTexts(reparse.size ? [...plan.reads, ...reparse] : plan.reads, entries)
        if (runtimes.get(scope) !== rt) return
        for (const {from, to} of plan.moves) move(from, to, true)
        for (const path of plan.removes) remove(path)
        for (const path of reparse) {
            const node = index[path], text = texts.get(path)
            if (node && text !== undefined) {
                applyProperties(node, text)
                relink(node, text)
            }
        }
        for (const path of plan.reads) {
            // An in-app save while the batch was reading has already committed fresher text.
            const node = index[path]
            if (node && revision(node.uuid) > before && rt.selfWrites.has(path)) continue
            if (rt.selfWrites.echo(path, texts.get(path))) continue
            modified(path, texts.get(path))
            rt.events.push({type: 'modify', path})
        }
        if (entries.length) for (const node of addEntries(entries, texts)) arrive(node)
        publish()
    }

    /**
     * Watches the workspace (the fs plugin's watch, its own debounce 50 ms) and gathers what it reports into batches:
     * one is applied once `BATCH_QUIET` ms pass without an event, the next only after it. Structural self-writes are
     * filtered on arrival. A save's echo is checked against the settled text, not just the time of the event.
     */
    async function startWatcher(root: string) {
        await stopWatcher()
        const rt = runtime()
        rt.root = root
        // Every path named (for `changed`), and those the app didn't just write itself (for the index).
        let seen = new Set<string>(), paths = new Set<string>(), renames: { from: string, to: string }[] = []
        let timer: ReturnType<typeof setTimeout> | undefined
        let queue: Promise<void> = Promise.resolve()
        const flush = () => {
            const batch = {seen, paths, renames}
            seen = new Set()
            paths = new Set()
            renames = []
            queue = queue.then(() => applyBatch(batch.seen, batch.paths, batch.renames)).catch(e => console.error('[index] watcher batch failed', e))
        }
        const unwatch = await watch(root, (event: WatchEvent) => {
            const type = event.type
            if (typeof type !== 'object' || type === null || !event.paths.length || 'access' in type || 'metadata' in type) return
            const named = event.paths.map(slashed)
            for (const path of named) seen.add(path)
            const [from, to] = named
            if ('modify' in type && type.modify.kind === 'rename' && named.length === 2 && from && to) {
                // One onto a path the app just wrote is the app's own (a rename, an undo out of the trash).
                if (!rt.selfWrites.structural(to)) renames.push({from, to})
            } else {
                for (const path of named) if (!rt.selfWrites.structural(path)) paths.add(path)
            }
            clearTimeout(timer)
            timer = setTimeout(flush, BATCH_QUIET)
        }, {recursive: rt.wholeFolder, delayMs: 50})
        rt.unwatch = () => {
            clearTimeout(timer)
            unwatch()
        }
    }

    async function stopWatcher() {
        const rt = runtimes.get(scope)
        rt?.unwatch?.()
        if (rt) rt.unwatch = undefined
    }

    function getFileByUuid(uuidRef: PossiblyRef<string | undefined>): ActiveWorkspaceFileIndex | null {
        const uuid = unref(uuidRef)
        const path = uuid ? unref(uuidToFilePathIndex).get(uuid) : undefined
        return path ? unref(fileIndex)[path] ?? null : null
    }

    function getFileByPath(path: PossiblyRef<string>): ActiveWorkspaceFileIndex | undefined {
        return unref(fileIndex)[unref(path)]
    }

    function getFilesByPaths(paths: PossiblyRef<string[]>): ActiveWorkspaceFileIndex[] {
        return unref(paths).map(p => unref(fileIndex)[p]).filter((f): f is ActiveWorkspaceFileIndex => !!f)
    }

    function getFilteredFiles(filter: (file: ActiveWorkspaceFileIndex) => boolean): ActiveWorkspaceFileIndex[] {
        return Object.values(unref(fileIndex)).filter(filter)
    }

    /**
     * The file a link target (`[[target]]` without `#heading`) points at, as the link graph resolves it. Reactive to
     * files being added, removed or renamed (the uuid map), so a link to a note that appears later resolves then.
     */
    function resolveLink(target: string): ActiveWorkspaceFileIndex | undefined {
        void unref(uuidToFilePathIndex).size
        const id = runtime().graph.resolveTarget(target)
        return id ? getFileByUuid(id) ?? undefined : undefined
    }

    function getPropertiesFile(uuidRef: PossiblyRef<string | undefined>): string | undefined {
        const node = getFileByUuid(uuidRef)
        if (!node) return
        if (!node.isFolder) return isPropertiesFile(node.fileName) ? node.uuid : undefined
        for (const name of propertyNames) {
            const file = unref(fileIndex)[`${node.fullPath}/${name}`]
            if (file && !file.isFolder) return file.uuid
        }
    }

    function on(listener: WorkspaceIndexListener): () => void {
        const listeners = runtime().listeners
        listeners.add(listener)
        return () => listeners.delete(listener)
    }

    /**
     * Raw watcher paths under a workspace-relative folder (`.vertex/chats/`), for what lives where the index doesn't
     * look (dot folders). Whole-folder watches only.
     */
    function watchUnder(prefix: string, fn: (paths: string[]) => void): () => void {
        const watchers = runtime().folderWatchers
        const watcher = {prefix, fn}
        watchers.add(watcher)
        return () => watchers.delete(watcher)
    }

    return {
        saves: runtime().saves,
        buildIndex,
        openFile,
        fileIndex,
        fileTree,
        getFileByUuid,
        addFileToIndex,
        addPaths,
        describePaths,
        removeFileFromIndex(path: string) {
            const removed = remove(path)
            publish()
            return removed
        },
        moveFileInIndex(oldPath: string, newPath: string, root: string = runtime().root) {
            const rt = runtime()
            rt.root = root
            rt.selfWrites.mark(oldPath, newPath)
            move(oldPath, newPath, false)
            publish()
        },
        startWatcher,
        stopWatcher,
        clearIndex,
        on,
        onChange,
        revision,
        capabilities,
        watchUnder,
        /** For writes the app makes to a file on behalf of another feature (the watcher ignores self-writes), so open tabs reload. */
        notifyModified: (path: string) => broadcast({type: 'modify', path}),
        async updateIndex(path: string, content: string) {
            const rt = runtime()
            if (rt.unwatch) rt.selfWrites.record(path, content)
            modified(path, content)
            publish()
        },
        markSelfWrite,
        getRenameImpact,
        getFileByPath,
        getFilesByPaths,
        getFilteredFiles,
        resolveLink,
        /** Every resolved link as a pair of uuids, and a file's targets that find no file: read off the link graph. */
        links: () => runtime().graph.links(),
        unresolved: (uuid: string) => runtime().graph.unresolved(uuid),
        getPropertiesFile,
    }
}
