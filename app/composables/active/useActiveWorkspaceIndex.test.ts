import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest'
import {computed, ref, unref} from 'vue'
import {parseFrontmatter, parseYaml} from '@type32/codemirror-rich-obsidian-editor'
import type {WorkspaceChange} from '#shared/plugin/api'
import type {UITreeNode} from '#shared/types/active/workspace'
import {parentPathOf} from '#shared/utils/index/parse'
import {linkExtractors} from '~/utils/contributions'

const {invoke, watchFs} = vi.hoisted(() => ({invoke: vi.fn(), watchFs: vi.fn()}))
vi.mock('~/utils/vertexInvoke', () => ({vertexInvoke: invoke}))
vi.mock('~/utils/stateClient', () => ({stateClient: {moveTrust: async () => {}}}))
vi.mock('@tauri-apps/plugin-fs', () => ({watch: watchFs}))

const session = {uuid: 'workspace', workspaceSession: true, rootPath: '/v'}

beforeEach(() => {
    const state = new Map<string, unknown>()
    vi.stubGlobal('useState', (key: string, init: () => unknown) => {
        if (!state.has(key)) state.set(key, ref(init()))
        return state.get(key)
    })
    vi.stubGlobal('computed', computed)
    vi.stubGlobal('unref', unref)
    vi.stubGlobal('parseYaml', parseYaml)
    vi.stubGlobal('parseFrontmatter', parseFrontmatter)
})

/** Only the disk is simulated. The actual index, graph, registrations and Vue state drive each batch. */
async function build(files: Record<string, string | null>, root = '/v') {
    // Nuxt's parser globals must be in place before this module captures them at import time.
    const {useActiveWorkspaceIndex} = await import('./useActiveWorkspaceIndex')
    const index = useActiveWorkspaceIndex({...session, rootPath: root})
    const batches: (readonly WorkspaceChange[])[] = []
    onTestFinished(async () => {
        await index.stopWatcher()
        index.clearIndex()
        vi.unstubAllGlobals()
        vi.useRealTimers()
        vi.clearAllMocks()
    })
    // Windows names what it lists with `\`, whatever it was asked with.
    const native = (path: string) => root.startsWith('/') ? path : root + path.slice(root.length).replaceAll('/', '\\')
    const entry = (path: string) => ({
        path, name: path.slice(path.lastIndexOf('/') + 1), is_directory: files[path] === null, size: 0,
        children: Object.keys(files).filter(child => parentPathOf(child) === path),
    })
    invoke.mockImplementation(async (command: string, {rootPath, paths}: {rootPath: string, paths: string[]}) => {
        switch (command) {
            case 'scan_directory_recursive': return Object.keys(files).filter(path => path.startsWith(`${rootPath}/`)).map(entry)
                .map(found => ({...found, path: native(found.path), children: found.children.map(native)}))
            case 'describe_paths': return paths.map(path => ({path, entry: path in files ? entry(path) : undefined}))
            case 'read_text_files_batch': return paths.map(path => ({path, content: files[path]}))
            default: throw new Error(command)
        }
    })
    await index.buildIndex(root)
    const stop = index.onChange(batch => batches.push(batch))
    return {index, batches, stop, useActiveWorkspaceIndex}
}

describe('committed workspace changes', () => {
    it('lists Windows files once, under their folders, and follows what its watcher names', async () => {
        vi.useFakeTimers()
        const root = 'C:/Notes'
        const files: Record<string, string | null> = {[`${root}/A.md`]: '[[Sub/B]]', [`${root}/Sub`]: null, [`${root}/Sub/B.md`]: '', [`${root}/Sub/Deep`]: null, [`${root}/Sub/Deep/C.md`]: ''}
        const {index, batches} = await build(files, root)
        const shape = (nodes: UITreeNode[]): unknown[] => nodes.map(n => n.children?.length ? [n.relativePath, shape(n.children)] : n.relativePath)
        expect(shape(index.fileTree.value)).toEqual(['A.md', ['Sub', ['Sub/B.md', ['Sub/Deep', ['Sub/Deep/C.md']]]]])
        const a = index.getFileByPath(`${root}/A.md`)!, b = index.getFileByPath(`${root}/Sub/B.md`)!
        expect(a.forelinks).toEqual([b.uuid])

        watchFs.mockResolvedValueOnce(vi.fn())
        await index.startWatcher(root)
        const send = watchFs.mock.calls[0]![1]
        files[`${root}/Sub/New.md`] = files[`${root}/Sub/B.md`]!
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete files[`${root}/Sub/B.md`]
        files[`${root}/Sub/Deep/D.md`] = ''
        send({type: {modify: {kind: 'rename'}}, paths: [`${root}\\Sub\\B.md`, `${root}\\Sub\\New.md`]})
        send({type: {create: {kind: 'file'}}, paths: [`${root}\\Sub\\Deep\\D.md`]})
        await vi.runAllTimersAsync()
        expect(batches).toMatchObject([[{type: 'rename', uuid: b.uuid, path: 'Sub/New.md'}, {type: 'create', path: 'Sub/Deep/D.md'}, {type: 'modify', path: 'A.md', unresolved: true}]])
        expect(shape(index.fileTree.value)).toEqual(['A.md', ['Sub', [['Sub/Deep', ['Sub/Deep/C.md', 'Sub/Deep/D.md']], 'Sub/New.md']]])
    })

    it('publishes a shared tab save once, distinguishing prose, body tags, frontmatter and unresolved targets', async () => {
        const {index, batches, stop, useActiveWorkspaceIndex} = await build({'/v/A.md': '[[B]] [[Missing]]', '/v/B.md': ''})
        const a = index.getFileByPath('/v/A.md')!, b = index.getFileByPath('/v/B.md')!
        const version = computed(() => index.revision(a.uuid)), before = version.value
        const other = useActiveWorkspaceIndex(session)
        other.saves.edit(a.uuid, 'prose [[B]] [[Missing]]', text => other.updateIndex(a.fullPath, text))
        await index.saves.save(a.uuid)
        expect(version.value).toBeGreaterThan(before)
        expect(batches).toEqual([[{
            type: 'modify', path: 'A.md', uuid: a.uuid, revision: version.value, isFolder: false,
            text: true, tags: false, properties: false, links: false, unresolved: false,
        }]])
        await index.updateIndex(a.fullPath, '#red [[B]] [[Missing]]')
        await index.updateIndex(a.fullPath, '---\ntags: [blue]\n---\n#red [[B]] [[Other]]')
        index.notifyModified(a.fullPath)
        expect(batches.slice(1)).toMatchObject([
            [{text: true, tags: true, properties: false, links: false, unresolved: false}],
            [{text: true, tags: true, properties: true, links: false, unresolved: true}],
        ])
        expect(index.unresolved(a.uuid)).toEqual(['Other'])
        expect(b.backlinks).toEqual([a.uuid])
        stop()
        await index.updateIndex(a.fullPath, '')
        expect(batches).toHaveLength(3)
    })

    it('delivers reentrant mutations to every subscriber in commit order', async () => {
        const {index} = await build({'/v/A.md': '', '/v/B.md': ''})
        const paths: string[] = []
        index.onChange(([change]) => {
            if (change?.path === 'A.md') index.moveFileInIndex('/v/B.md', '/v/C.md')
        })
        index.onChange(changes => paths.push(...changes.map(change => change.path)))
        await index.updateIndex('/v/A.md', 'first')
        expect(paths).toEqual(['A.md', 'C.md'])
    })

    it('orders a folder before its descendants, tracks unresolved changes with stable edges, and restores identities on undo', async () => {
        const {index, batches} = await build({'/v/Old': null, '/v/Old/B.md': '', '/v/A.md': '[[Old/B]] [[New/B]]'})
        const a = index.getFileByPath('/v/A.md')!, b = index.getFileByPath('/v/Old/B.md')!
        index.moveFileInIndex('/v/Old', '/v/New')
        expect(batches[0]).toMatchObject([
            {type: 'rename', oldPath: 'Old', path: 'New', isFolder: true},
            {type: 'rename', oldPath: 'Old/B.md', path: 'New/B.md', uuid: b.uuid},
            {type: 'modify', uuid: a.uuid, links: false, unresolved: true, text: false},
        ])
        expect(index.unresolved(a.uuid)).toEqual(['Old/B'])
        index.moveFileInIndex('/v/New', '/v/Old')
        const removed = index.removeFileFromIndex('/v/Old')
        expect(index.revision(b.uuid)).toBe(0)
        expect(batches[2]).toMatchObject([
            {type: 'remove', path: 'Old'}, {type: 'remove', uuid: b.uuid}, {uuid: a.uuid, links: true, unresolved: true},
        ])
        await index.addPaths(['/v/Old'], '/v', new Map(removed.map(node => [node.fullPath, node.uuid])))
        expect(batches[3]).toMatchObject([
            {type: 'create', path: 'Old'}, {type: 'create', uuid: b.uuid, links: true}, {uuid: a.uuid, links: true, unresolved: true},
        ])
        expect(index.revision(b.uuid)).toBeGreaterThan(batches[2]![1]!.revision)
        expect(index.unresolved(a.uuid)).toEqual(['New/B'])
        expect(index.getFileByUuid(b.uuid)?.backlinks).toEqual([a.uuid])
    })

    it('reports both the source and the next owner when a duplicate basename takes over', async () => {
        const {index, batches} = await build({'/v/A.md': '[[B]]', '/v/one/B.md': '', '/v/two/B.md': ''})
        const a = index.getFileByPath('/v/A.md')!, next = index.getFileByPath('/v/two/B.md')!
        index.removeFileFromIndex('/v/one/B.md')
        expect(batches[0]).toMatchObject([
            {type: 'remove', path: 'one/B.md'}, {uuid: a.uuid, links: true, unresolved: false}, {uuid: next.uuid, links: true},
        ])
        expect(next.backlinks).toEqual([a.uuid])
        expect(a.forelinks).toEqual([next.uuid])
    })

    it('updates inherited folder properties on writes, moves and removal', async () => {
        const {index, batches} = await build({'/v/a': null, '/v/b': null, '/v/a/properties.yml': 'icon: initial'})
        await index.updateIndex('/v/a/properties.yml', 'icon: changed\ntags: [blue]')
        expect(batches[0]).toMatchObject([
            {path: 'a/properties.yml', text: true, properties: true, tags: true},
            {path: 'a', text: false, properties: true, tags: true},
        ])
        index.moveFileInIndex('/v/a/properties.yml', '/v/b/properties.yml')
        expect(index.getFileByPath('/v/a')!.properties).toEqual({})
        expect(index.getFileByPath('/v/b')!.icon).toBe('changed')
        index.removeFileFromIndex('/v/b/properties.yml')
        expect(index.getFileByPath('/v/b')!.icon).toBeUndefined()
        expect(batches[2]).toMatchObject([{type: 'remove'}, {path: 'b', properties: true, tags: true}])
    })

    it('commits a watcher batch at the new paths and keeps raw and self-write paths out of it', async () => {
        vi.useFakeTimers()
        const files: Record<string, string | null> = {'/v/old': null, '/v/old/A.md': '', '/v/data.json': '', '/v/self.md': ''}
        const {index, batches} = await build(files)
        const raw: string[][] = []
        index.on(event => { if (event.type === 'changed') raw.push(event.paths) })
        watchFs.mockResolvedValueOnce(vi.fn())
        await index.startWatcher('/v')
        const send = watchFs.mock.calls[0]![1]
        index.markSelfWrite('/v/self.md')
        Object.assign(files, {'/v/new': null, '/v/new/A.md': '[[B]] #external', '/v/B.md': ''})
        send({type: {modify: {kind: 'rename'}}, paths: ['/v/old', '/v/new']})
        send({type: {modify: {kind: 'data'}}, paths: ['/v/new/A.md', '/v/B.md', '/v/data.json', '/v/.git/index', '/v/self.md']})
        await vi.runAllTimersAsync()
        expect(raw).toEqual([['/v/old', '/v/new', '/v/new/A.md', '/v/B.md', '/v/data.json', '/v/.git/index', '/v/self.md']])
        expect(batches).toMatchObject([[
            {type: 'rename', oldPath: 'old', path: 'new'},
            {type: 'rename', oldPath: 'old/A.md', path: 'new/A.md', text: true, tags: true, links: true, unresolved: false},
            {type: 'modify', path: 'data.json', text: true, links: false},
            {type: 'create', path: 'B.md', links: true},
        ]])
        expect(index.getFileByPath('/v/B.md')!.backlinks).toEqual([index.getFileByPath('/v/new/A.md')!.uuid])
    })

    it('takes a new file that macOS names only by its second name for a rename', async () => {
        vi.useFakeTimers()
        const files: Record<string, string | null> = {'/v/A.md': '', '/v/Sub': null}
        const {index, batches} = await build(files)
        watchFs.mockResolvedValueOnce(vi.fn())
        await index.startWatcher('/v')
        const send = (path: string) => watchFs.mock.calls[0]![1]({type: {create: {kind: 'file'}}, paths: [path]})
        files['/v/Untitled.md'] = ''
        send('/v/Untitled.md')
        await vi.advanceTimersByTimeAsync(200)
        const {uuid} = index.getFileByPath('/v/Untitled.md')!
        delete files['/v/Untitled.md']
        files['/v/Sub/Named.md'] = '#kept'
        send('/v/Sub/Named.md')
        await vi.advanceTimersByTimeAsync(200)
        expect(batches[1]).toMatchObject([{type: 'rename', uuid, oldPath: 'Untitled.md', path: 'Sub/Named.md', tags: true}])
        expect(index.getFileByPath('/v/Untitled.md')).toBeUndefined()

        // Two at once can't be told apart: both go, both come.
        for (const name of ['B', 'C']) { files[`/v/${name}.md`] = ''; send(`/v/${name}.md`) }
        await vi.advanceTimersByTimeAsync(200)
        delete files['/v/B.md']
        delete files['/v/C.md']
        for (const name of ['D', 'E']) { files[`/v/${name}.md`] = ''; send(`/v/${name}.md`) }
        await vi.advanceTimersByTimeAsync(200)
        expect(index.fileTree.value.map(n => n.fileName)).toEqual(['A.md', 'D.md', 'E.md', 'Sub'])
    })

    it('distinguishes a save echo from an immediate external overwrite in the same watcher window', async () => {
        vi.useFakeTimers()
        const files = {'/v/A.md': 'first'}
        const {index, batches} = await build(files)
        watchFs.mockResolvedValueOnce(vi.fn())
        await index.startWatcher('/v')
        const send = () => watchFs.mock.calls[0]![1]({type: {modify: {kind: 'data'}}, paths: ['/v/A.md']})
        index.markSelfWrite('/v/A.md')
        await index.updateIndex('/v/A.md', files['/v/A.md'] = 'saved')
        send()
        await vi.advanceTimersByTimeAsync(200)
        expect(batches).toHaveLength(1)
        files['/v/A.md'] = '#outside'
        send()
        await vi.advanceTimersByTimeAsync(200)
        expect(batches[1]).toMatchObject([{path: 'A.md', tags: true, text: true}])
        expect(index.getFileByPath('/v/A.md')!.meta.tags).toEqual(['#outside'])
    })

    it('reparses an external extension rename in the same batch without claiming a content write', async () => {
        vi.useFakeTimers()
        const files: Record<string, string | null> = {'/v/A.json': '[[B]]', '/v/B.md': ''}
        const {index, batches} = await build(files)
        const a = index.getFileByPath('/v/A.json')!
        watchFs.mockResolvedValueOnce(vi.fn())
        await index.startWatcher('/v')
        files['/v/A.md'] = '[[B]]'
        watchFs.mock.calls[0]![1]({type: {modify: {kind: 'rename'}}, paths: ['/v/A.json', '/v/A.md']})
        await vi.runAllTimersAsync()
        expect(batches).toMatchObject([[
            {type: 'rename', uuid: a.uuid, oldPath: 'A.json', path: 'A.md', links: true, text: false},
            {type: 'modify', path: 'B.md', links: true, text: false},
        ]])
        expect(index.getFileByPath('/v/B.md')!.backlinks).toEqual([a.uuid])
    })

    it('batches late extractors, including files with no edges, and reads only that format', async () => {
        const {index, batches} = await build({'/v/A.md': '', '/v/B.task': '[[A]]', '/v/C.task': '', '/v/pic.png': ''})
        const a = index.getFileByPath('/v/A.md')!, b = index.getFileByPath('/v/B.task')!
        expect(index.capabilities(a.uuid)).toEqual({text: true, links: true})
        expect(index.capabilities(b.uuid)).toEqual({text: true, links: false})
        expect(index.capabilities(index.getFileByPath('/v/pic.png')!.uuid)).toEqual({text: false, links: false})
        const changed = Promise.withResolvers<undefined>()
        index.onChange(() => changed.resolve(undefined))
        const unregister = linkExtractors.register({id: 'tasks', match: ext => ext === 'task', targets: (text, read) => read(text).map(l => l.path)})
        try {
            await changed.promise
            expect(index.capabilities(b.uuid)).toEqual({text: true, links: true})
            expect(invoke).toHaveBeenLastCalledWith('read_text_files_batch', {paths: ['/v/B.task', '/v/C.task']})
            expect(batches).toMatchObject([[
                {path: 'B.task', links: true, text: false}, {path: 'C.task', links: true, text: false}, {path: 'A.md', links: true},
            ]])
            expect(a.backlinks).toEqual([b.uuid])
        } finally {
            unregister()
        }
    })
})
