// node --expose-gc scripts/cordis/metrics.mjs — installed dependencies and local R0 Git objects only.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {setImmediate} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {build, version as vite} from 'vite'
import {computed, ref, unref, version as vue, watch} from 'vue'

assert.equal(typeof globalThis.gc, 'function', 'Run node --expose-gc scripts/cordis/metrics.mjs')
const root = resolve(import.meta.dirname, '../..')
const base = '514ba3b0c2ea9ced4d433d92a9bb0e088ed2dfc8'
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
const load = path => import(pathToFileURL(path).href)

// Same fixture and sampling as cb33a32:scripts/cordis/heap.mjs. Await the production host itself, not an adapter.
async function hostMetrics({createPluginHost}) {
    const commands = new Set()
    let delivered = 0
    const entries = Array.from({length: 19}, (_, i) => {
        const id = `bench-${i}`
        const setup = ctx => {
            ctx.provide({i})
            ctx.commands.register({id: 'tick', run: () => i})
            ctx.onSession(({tick}) => watch(tick, () => delivered++, {flush: 'sync'}))
        }
        return {manifest: {id, name: id, version: '1.0.0', apiVersion: 1}, source: 'core', load: async () => ({default: {setup}})}
    })
    const options = {
        window: {kind: 'session', label: 'session-bench'},
        config: () => ({value: {}}), services: () => ({}),
        contribute(point, id, command) {
            commands.add(command)
            return () => commands.delete(command)
        },
        onFailed(manifest, error) { throw error },
    }
    const times = [], open = [], closed = []
    async function heap() {
        await setImmediate()
        globalThis.gc()
        return process.memoryUsage().heapUsed
    }
    async function cycle(i, baseline) {
        const start = performance.now()
        const host = createPluginHost(entries, options)
        await host.apply(() => true)
        const tick = ref(0)
        await host.startSession({tick})
        if (i >= 20 && i < 100) times.push(performance.now() - start)
        delivered = 0
        tick.value++
        assert.equal(delivered, 19)
        assert.equal(commands.size, 19)
        if (i >= 100) open.push(await heap() - baseline)
        await host.endSession()
        tick.value++
        assert.equal(delivered, 19, 'stale session watcher')
        await host.stop()
        assert.equal(commands.size, 0)
    }
    for (let i = 0; i < 111; i++) {
        const baseline = i >= 100 ? await heap() : 0
        await cycle(i, baseline)
        if (i >= 100) closed.push(await heap() - baseline)
    }
    return {activationMs: median(times), openBytes: median(open), closedBytes: median(closed)}
}

async function bundle(source, outDir, input) {
    await build({
        root: source, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
        cacheDir: join(lab, 'cache'),
        resolve: {alias: {'~': join(source, 'app'), '#shared': join(source, 'shared')}},
        build: {ssr: true, outDir, emptyOutDir: false, rolldownOptions: {
            input, external: /\.vue$/, output: {entryFileNames: '[name].mjs'},
        }},
    })
}

async function prepareIndex(historical) {
    const source = historical ? join(lab, 'base') : root
    const out = join(lab, historical ? 'r0' : 'current')
    const index = 'app/composables/active/useActiveWorkspaceIndex.ts'
    const graph = 'shared/utils/index/linkGraph.ts'
    if (historical) {
        // Resolve every local runtime import against the pinned tree, never a mixture of revisions.
        for (const file of [index, graph, 'shared/constants/app.ts', 'shared/utils/defaults/actives.ts',
            'shared/utils/fs/filenames.ts', 'shared/utils/panelLayout.ts', 'shared/utils/index/parse.ts',
            'shared/utils/index/rewriteLinks.ts', 'shared/utils/index/selfWrites.ts', 'shared/utils/index/watchBatch.ts',
            'app/utils/vertexInvoke.ts', 'app/utils/stateClient.ts', 'app/utils/contributions.ts',
            'app/utils/registry.ts', 'app/utils/panelViews.ts']) {
            const bytes = execFileSync('git', ['--no-replace-objects', 'show', `${base}:${file}`],
                {cwd: root, env: {...process.env, GIT_NO_LAZY_FETCH: '1'}})
            mkdirSync(dirname(join(source, file)), {recursive: true})
            writeFileSync(join(source, file), bytes)
        }
    }
    // Enter just after the native scan/read. Expose the synchronous ingest step only in a disposable copy.
    const code = readFileSync(join(source, index), 'utf8')
    const anchor = '        buildIndex,'
    assert.equal(code.split(anchor).length, 2, 'Index entry point changed')
    const entry = `${out}.ts`
    writeFileSync(entry, code.replace(anchor, `${anchor} addEntries,${historical ? '' : ' publish,'}`))
    await bundle(source, out, {index: entry, graph: join(source, graph)})
    const {useActiveWorkspaceIndex} = await load(join(out, 'index.mjs'))
    const {LinkGraph} = await load(join(out, 'graph.mjs'))
    return {historical, useActiveWorkspaceIndex, LinkGraph, ingest: [], prose: []}
}

async function indexMetrics() {
    const {parseFrontmatter, parseYaml} = await import('@type32/codemirror-rich-obsidian-editor')
    // Same Vue state and parser bindings as useActiveWorkspaceIndex.test.ts; no Nuxt, native calls or viewers mounted.
    const state = new Map()
    Object.assign(globalThis, {computed, unref, parseFrontmatter, parseYaml, useState(key, init) {
        if (!state.has(key)) state.set(key, ref(init()))
        return state.get(key)
    }})
    const arms = [await prepareIndex(true), await prepareIndex(false)]
    const path = i => `/v/note-${i}.md`
    const text = (target, revision) => `Revision ${revision} #project [[note-${target}]] [[Missing]]`
    const files = Array.from({length: 128}, (_, i) => ({path: path(i), name: `note-${i}.md`, is_directory: false, children: []}))
    const texts = new Map(files.map(({path}, i) => [path, text((i + 1) % files.length, 0)]))
    const edits = Array.from({length: 20}, (_, i) => text(1, i + 1))
    async function trial(arm, record, counts) {
        state.clear()
        const index = arm.useActiveWorkspaceIndex({uuid: 'fixture', rootPath: '/v', workspaceSession: true})
        const start = performance.now()
        index.addEntries(files, texts)
        if (!arm.historical) index.publish()
        const ingestResolves = counts?.resolve
        const built = performance.now()
        for (const content of edits) await index.updateIndex(path(0), content)
        const saved = performance.now()
        const afterEdits = counts?.resolve
        if (record) {
            arm.ingest.push(built - start)
            arm.prose.push(saved - built)
        }
        const node = i => index.getFileByPath(path(i))
        assert.equal(index.links().length, files.length)
        assert.deepEqual(node(1).backlinks, [node(0).uuid])
        assert.deepEqual(index.unresolved(node(0).uuid), ['Missing'])
        await index.updateIndex(path(0), text(2, 21))
        assert.deepEqual(node(1).backlinks, [])
        assert(node(2).backlinks.includes(node(0).uuid))
        index.clearIndex()
        if (counts) {
            assert.equal(counts.setLinks, files.length + edits.length + 1)
            assert.equal(ingestResolves, files.length)
            assert.equal(counts.resolve - afterEdits, 1, 'retarget should resolve the edited file')
            return {ingestResolves, proseResolves: afterEdits - ingestResolves, retargetResolves: counts.resolve - afterEdits}
        }
    }
    for (let round = 0; round < 12; round++) {
        await trial(arms[round % 2], round >= 3)
        await trial(arms[1 - round % 2], round >= 3)
    }
    // Count real graph work in a separate, untimed pass, never in the timing samples.
    for (const arm of arms) {
        const counts = {setLinks: 0, resolve: 0}
        const proto = arm.LinkGraph.prototype
        for (const method of Object.keys(counts)) {
            const original = proto[method]
            proto[method] = function (...args) {
                counts[method]++
                return original.apply(this, args)
            }
        }
        const work = await trial(arm, false, counts)
        console.log(arm.historical ? base : 'working tree', {
            ingest128Ms: median(arm.ingest), prose20Ms: median(arm.prose), ...work,
        })
    }
}

const lab = realpathSync(mkdtempSync(join(tmpdir(), 'vertex-metrics-')))
try {
    symlinkSync(join(root, 'node_modules'), join(lab, 'node_modules'), 'dir')
    console.log({platform: process.platform, arch: process.arch, node: process.version, vite, vue})
    const host = join(lab, 'host')
    await bundle(root, host, {host: join(root, 'app/utils/plugins/host.ts')})
    console.log('Host medians (R0 recorded; only production measured now)', {
        baseR0: {activationMs: 0.048, openBytes: 73472, closedBytes: 0},
        candidateR0: {activationMs: 0.823, openBytes: 416176, closedBytes: -1376},
        current: await hostMetrics(await load(join(host, 'host.mjs'))),
    })
    await indexMetrics()
} finally {
    rmSync(lab, {recursive: true, force: true})
}
