// Run inside the scratch project. Use Vertex's actual host and Vue in both arms, without Nuxt or a webview.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {setImmediate} from 'node:timers/promises'
import {build} from 'vite'
import {ref, watch} from 'vue'

await build({
    configFile: false, logLevel: 'error',
    resolve: {alias: {'~': resolve('app'), '#shared': resolve('shared')}},
    // Nuxt can link dist to the generated frontend. Never let the SSR build empty it.
    build: {ssr: true, outDir: '.r0-heap', rolldownOptions: {
        input: {host: 'app/utils/plugins/host.ts', candidate: 'app/r0/candidate.ts'},
        output: {entryFileNames: '[name].mjs'},
    }},
})
const {createPluginHost} = await import('./.r0-heap/host.mjs')
const adapter = await import('./.r0-heap/candidate.mjs')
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
const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
async function heap() {
    await setImmediate()
    global.gc()
    return process.memoryUsage().heapUsed
}
for (const candidate of [false, true]) {
    const times = [], open = [], closed = []
    async function cycle(i, baseline) {
        const start = performance.now()
        const host = createPluginHost(candidate ? adapter.adapt(entries) : entries, options)
        await host.apply(() => true)
        const tick = ref(0)
        host.startSession({tick})
        if (candidate) await adapter.settled()
        if (i >= 20 && i < 100) times.push(performance.now() - start)
        delivered = 0
        tick.value++
        assert.equal(delivered, 19)
        assert.equal(commands.size, 19)
        if (i >= 100) open.push(await heap() - baseline)
        host.endSession()
        if (candidate) await adapter.settled()
        tick.value++
        assert.equal(delivered, 19, 'stale session watcher')
        host.stop()
        if (candidate) await adapter.dispose()
        assert.equal(commands.size, 0)
    }
    for (let i = 0; i < 111; i++) {
        const baseline = i >= 100 ? await heap() : 0
        await cycle(i, baseline)
        if (i >= 100) closed.push(await heap() - baseline)
    }
    console.log(candidate ? 'candidate' : 'base', {ms: median(times), openBytes: median(open), closedBytes: median(closed)})
}
