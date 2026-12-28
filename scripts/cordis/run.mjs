// node scripts/cordis/run.mjs — macOS/APFS, built local SDK, installed sibling dependencies and cached Rust crates.
// Build the working trees once. Only the disposable copy gets hooks; all launches use the production host and ACLs.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {dirname, extname, join, resolve, sep} from 'node:path'
import {gzipSync} from 'node:zlib'
import {init, parse} from 'es-module-lexer'

assert.equal(process.argv.length, 2, 'usage: node scripts/cordis/run.mjs')
assert.equal(process.platform, 'darwin', 'The desktop trial uses macOS Tauri data paths and APFS clones')
const root = resolve(import.meta.dirname, '../..')
const lab = realpathSync(mkdtempSync(join(tmpdir(), 'vertex-cordis-')))
const site = join(lab, 'site')
const native = join(site, 'src-tauri')
// Tauri's build cache embeds absolute paths to permission files. Keep the dedicated trial cache.
const target = join(root, 'src-tauri/target/r0')
const appId = `dev.vertex.cordis.${crypto.randomUUID()}`
const data = join(homedir(), 'Library/Application Support', appId)
const vault = join(lab, 'vault')
const plain = join(vault, 'Plain.md')
const outside = join(lab, 'Outside.md')
const workspace = join(vault, '.vertex/plugins')
const plugins = join(data, 'plugins')
const development = join(lab, 'preview')
const files = join(site, '.output/public')
const run = (cwd, program, ...args) => execFileSync(program, args, {cwd, stdio: 'inherit'})
const read = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(read(path))
const save = (path, value) => writeFileSync(path, JSON.stringify(value))
const clone = (source, dest) => run(lab, '/bin/cp', '-cR', source, dest)
function patch(path, before, after) {
    const text = read(path)
    assert.equal(text.split(before).length, 2, `fixture no longer matches ${path}: ${before}`)
    writeFileSync(path, text.replace(before, () => after))
}

function snapshot(source, dest, paths) {
    mkdirSync(dest)
    // Include edits and new source files, not ignored output (notably the real Tauri target).
    const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths],
        {cwd: source, encoding: 'utf8'})
    for (const file of listed.split('\0')) {
        if (file && existsSync(join(source, file))) cpSync(join(source, file), join(dest, file), {verbatimSymlinks: true})
    }
    clone(join(source, 'node_modules'), join(dest, 'node_modules'))
}

function buildPlugin(dir, id) {
    run(dir, 'bun', 'run', 'typecheck')
    run(dir, 'bun', 'run', 'build')
    cpSync(join(dir, 'dist'), join(plugins, id), {recursive: true})
}

const sources = ['src', 'package.json', 'tsconfig.json', 'plugin.json', 'vite.config.ts', 'locales', 'README.md']
function buildSiblings() {
    const furball = join(lab, 'furball')
    const tasks = join(lab, 'tasks')
    snapshot(join(root, '../vertex-plugin-furball'), furball, [...sources, 'public', 'api'])
    snapshot(join(root, '../vertex-plugin-tasks'), tasks, sources)
    // Compile the real consumer against just the distributable declarations. No symlink to provider sources.
    const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--offline', '--json', '--ignore-scripts', '--pack-destination', lab],
        {cwd: join(furball, 'api'), encoding: 'utf8'}))
    assert.deepEqual(pkg.files.map(f => f.path).sort(), ['index.d.ts', 'package.json'])
    assert.equal(pkg.name, '@type32/vertex-furball-api')
    const contract = join(tasks, 'node_modules', pkg.name)
    rmSync(contract, {recursive: true, force: true})
    mkdirSync(contract)
    run(contract, 'tar', '-xzf', join(lab, pkg.filename), '--strip-components=1')
    // Tasks preloads the SDK in tsconfig. A standalone author can import the contract first.
    writeFileSync(join(tasks, 'consumer.ts'), `import type {} from '@type32/vertex-furball-api'
import {definePlugin} from '@type32/vertex-plugin'
export default definePlugin({setup(ctx) {
    ctx.whenPlugin('companion@1', (api, owner) => {
        owner.onDispose(api.onNudge(text => console.log(text.toUpperCase())))
        // @ts-expect-error a nudge needs text
        api.nudge(42)
    })
    // @ts-expect-error only major one was imported
    ctx.use('companion@2')
}})`)
    run(tasks, 'node_modules/.bin/tsc', '--ignoreConfig', '--strict', '--skipLibCheck', '--target', 'esnext',
        '--module', 'esnext', '--moduleResolution', 'bundler', '--rootDir', '.', '--outDir', 'consumer', 'consumer.ts')
    assert(!read(join(tasks, 'consumer/consumer.js')).includes('vertex-furball-api'), 'runtime contract import')
    console.log('Tasks contract:', pkg.filename)
    buildPlugin(furball, 'furball')
    buildPlugin(tasks, 'tasks')
    const statBlock = join(lab, 'stat-block')
    snapshot(join(root, '../vertex-plugin-stat-block'), statBlock, sources)
    buildPlugin(statBlock, 'stat-block')
    for (const name of ['tasks', 'stat-block', 'furball']) console.log(name, json(join(plugins, name, 'plugin.json')).version)
}

function buildViews() {
    const graph = join(lab, 'graph')
    const navigator = join(lab, 'navigator')
    snapshot(join(root, '../vertex-plugin-graph'), graph, sources)
    snapshot(join(root, '../vertex-plugin-navigator'), navigator, sources)
    // The source checkout is named site here: Vertex is the binary on case-insensitive volumes.
    patch(join(navigator, 'src/tags.test.ts'), '../../vertex/shared/', '../../site/shared/')
    // Expose the mounted views' own data and actions only in the scratch bundles.
    patch(join(graph, 'src/GraphView.vue'), '</script>', `if (props.mode === 'local') Object.assign(globalThis, {graphProbe: () => ({
        whole: whole.value,
        nodes: graph.value.nodes.map(n => ({id: n.id, kind: n.kind, color: groupColor(n, groups.value)})),
        links: graph.value.links,
    })})
</script>`)
    const chosen = 'const chosen = shallowRef<Chosen>(saved ?? ROOT)'
    patch(join(navigator, 'src/navigator.ts'), chosen, `${chosen}
    Object.assign(globalThis, {navigatorProbe: () => ({state, chosen: chosen.value})})`)
    buildPlugin(graph, 'graph')
    buildPlugin(navigator, 'navigator')
}

function bundle(dir, id, fields, code) {
    mkdirSync(dir)
    save(join(dir, 'plugin.json'), {id, name: id, version: '1.0.0', apiVersion: 1, ...fields})
    writeFileSync(join(dir, 'main.js'), code)
}

const provider = revision => `export default {setup(ctx) {
    ctx.provide({revision: ${revision}})
    ${revision === 3 ? "throw new Error('preview update failed')" : ''}
}}`

// R0's two notes and four installed entries, before adding the failure cases and R4 views.
function fixtures(timing = false) {
    save(join(data, 'sessions.json'), {data: {openedSessions: []}})
    writeFileSync(join(vault, 'Note.md'), 'Start\n\nRoll {2d6+3}\n\n```statblock\nname: Goblin\nac: 15\n```\n')
    writeFileSync(join(vault, 'Task.md'), '---\ntask:\n  id: letter\n  title: Read the letter\n  due: "2020-01-01"\n  updatedAt: "2020-01-01T00:00:00Z"\n---\n')
    const enabled = {tasks: true, witness: true, 'stat-block': true, furball: false, bases: true, 'bases-map': true, 'now-playing': false, git: false}
    const settings = {language: 'en', recoverSessions: 'none', plugins: {
        enabled, config: {tasks: {alerts: !timing}, ai: {enabled: false}}, checkUpdates: false,
    }}
    if (timing) return save(join(data, 'settings.json'), {settings})

    buildViews()
    mkdirSync(workspace, {recursive: true})
    cpSync(join(plugins, 'tasks'), join(workspace, 'tasks'), {recursive: true})
    for (const [dir, source] of [[plugins, 'global'], [workspace, 'workspace']]) {
        writeFileSync(join(dir, 'tasks/main.js'), `\n;(globalThis.taskLoads ??= []).push('${source}')\n`, {flag: 'a'})
    }
    // Check evaluation itself, not just setup. Even the native path gate must ignore these manifests.
    const forbidden = `globalThis.forbiddenEntry = true; throw new Error('forbidden entry evaluated')`
    const broad = {permissions: ['files-outside-workspace']}
    bundle(join(workspace, 'altered'), 'altered', broad, forbidden)
    bundle(join(plugins, 'future'), 'future', {...broad, apiVersion: 99}, forbidden)
    const witness = join(plugins, 'witness/plugin.json')
    save(witness, {...json(witness), requires: ['bases', 'companion@2?', 'preview@1?']})
    // Settings owns a separate failing provider for the same key. Its diagnostics use its live host.
    bundle(join(plugins, 'panel'), 'panel', {name: 'Panel', windows: ['settings'], provides: 'preview@1'}, provider(3))
    bundle(join(plugins, 'reader'), 'reader', {name: 'Reader', windows: ['settings'], requires: ['preview@1?']},
        `export default {setup(ctx) { globalThis.readerReady = ctx.use('preview@1') === undefined }}`)
    bundle(join(plugins, 'dependent'), 'dependent', {name: 'Dependent', windows: ['session', 'settings'], requires: ['preview@1']}, `globalThis.dependentLoaded = true
export default {setup(ctx) { globalThis.dependentRevision = ctx.use('preview@1').revision }}`)
    bundle(development, 'preview', {provides: 'preview@1'}, provider(1))
    cpSync(development, join(plugins, 'preview'), {recursive: true})
    Object.assign(enabled, {preview: true, dependent: true, panel: true, reader: true, altered: true, future: true, graph: true, navigator: false})
    settings.plugins.sources = {preview: development}
    settings.plugins.config.graph = {showTags: false, groups: ['tag:idea green']}
    save(join(data, 'settings.json'), {settings})
    writeFileSync(outside, 'Not part of the workspace\n')
    writeFileSync(plain, 'Ordinary note\n')
    mkdirSync(join(vault, 'Collection'))
    mkdirSync(join(vault, 'Archive'))
    writeFileSync(join(vault, 'Collection/First.md'), 'First\n')
    writeFileSync(join(vault, 'Collection/Second.md'), 'Second\n', {mode: 0o444})
    writeFileSync(join(vault, 'External.md'), 'Original\n')
}

function prepare() {
    snapshot(root, site, ['app', 'layers', 'shared', 'modules', 'i18n', 'public', 'src-tauri', 'packages',
        'nuxt.config.ts', 'package.json', 'tsconfig.json', 'eslint.config.mjs'])
    for (const name of ['nuxt', 'vite', 'vue', '@type32/codemirror-rich-obsidian-editor', 'cordis']) {
        console.log(name, json(join(site, 'node_modules', name, 'package.json')).version)
    }
    patch(join(site, 'nuxt.config.ts'), "priority: ['local', 'google']", "priority: ['local']")
    // Refuse to launch under any other application identity.
    patch(join(native, 'Cargo.toml'), 'crate-type = ["staticlib", "cdylib", "rlib"]', 'crate-type = ["rlib"]')
    patch(join(native, 'src/lib.rs'), 'let mut builder = tauri::Builder::default()', `let context = context();\n    assert_eq!(context.config().identifier, "${appId}");\n    let mut builder = tauri::Builder::default()`)
    patch(join(native, 'src/lib.rs'), '.build(context())', '.build(context)')
    mkdirSync(plugins)
    buildSiblings()
    mkdirSync(vault)
    bundle(join(plugins, 'witness'), 'witness', {name: 'Witness', requires: ['bases']}, read(join(import.meta.dirname, 'witness.js')))
    const probes = join(site, 'app/cordis-trial')
    mkdirSync(probes)
    for (const file of ['observe.js', 'session.js', 'r1.js', 'r3.js', 'r4.js', 'r5-editor.js', 'r5-navigator.js']) cpSync(join(import.meta.dirname, file), join(probes, file))
    const draw = 'draw({codeContent, host, source})'
    patch(join(site, 'app/composables/active/editor/useNoteEditor.ts'), draw, `globalThis.cordisBlock?.(el, {codeContent, host, source}); ${draw}`)
    cpSync(join(import.meta.dirname, 'boot.client.js'), join(site, 'app/plugins/cordis-trial.client.js'))
    const runtime = join(site, 'app/utils/plugins/runtime.ts')
    patch(runtime, 'host = createPluginHost(entries(),', 'host = createPluginHost(observe(entries()),')
    patch(runtime, '.setEntries(pluginEntries())', '.setEntries(observe(pluginEntries()))')
    writeFileSync(runtime, `\nimport {observe} from '~/cordis-trial/r1'\nexport const trialHost = () => host!\n`, {flag: 'a'})
    // Edit on receipt, not before the native folder watcher's debounce (which could let autosave win).
    const updated = "('vertex://plugin-updated', async ({payload}) => {"
    patch(runtime, updated, `${updated}\n        globalThis.beforeTrialUpdate?.(payload.id)`)
    run(site, 'node_modules/.bin/nuxt', 'generate', '--logLevel', 'silent')
    const conf = join(native, 'tauri.conf.json')
    const config = json(conf)
    config.identifier = appId
    config.build.devUrl = `http://127.0.0.1:${server.address().port}`
    save(conf, config)
    run(native, 'cargo', 'build', '--quiet', '--locked', '--offline', '--target-dir', target, '--bin', 'Vertex')
    clone(join(target, 'debug/Vertex'), join(lab, 'Vertex'))
}

// R0 counts each emitted module once, including re-exports but not dynamic imports or preload hints.
function startup() {
    const html = read(join(files, 'index.html'))
    const pending = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+\.js)"[^>]*>/g)].map(m => join(files, m[1]))
    const seen = new Set()
    let bytes = 0, gzip = 0
    for (const path of pending) {
        if (seen.has(path)) continue
        seen.add(path)
        const code = read(path)
        bytes += Buffer.byteLength(code)
        gzip += gzipSync(code).length
        for (const {d, n} of parse(code)[0]) if (d === -1 && n) pending.push(n.startsWith('/') ? join(files, n) : resolve(dirname(path), n))
    }
    assert(seen.size > 1, 'no static startup imports')
    return {modules: seen.size, bytes, gzip}
}

const mime = {'.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png'}
let trial
const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path === '/trial' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
        let body = ''
        for await (const chunk of req) body += chunk
        const info = JSON.parse(body)
        if (info.main) info.launchMs = Math.round(performance.now() - trial.start)
        console.log(trial.name, info)
        if (info.error) trial.error ??= info.error
        if (info.active) trial.active = info.active
        if (info.r4) trial.r4 = info.r4
        if (info.r5Editor) trial.r5Editor = info.r5Editor
        if (info.r5Navigator) trial.r5Navigator = info.r5Navigator
        if (info.external) writeFileSync(join(vault, 'External.md'), 'Changed outside Vertex: [[Missing]]\n')
        if (info.done) trial.done = true
        if (info.diagnostic) trial.diagnostic = info.diagnostic
        if (info.pinned) writeFileSync(join(workspace, 'altered/main.js'), '\n// changed after acceptance\n', {flag: 'a'})
        if (info.update) {
            assert.equal(info.update, trial.revision + 1)
            trial.revision = info.update
            if (trial.revision === 3) chmodSync(plain, 0o444)
            writeFileSync(join(development, 'main.js'), provider(trial.revision))
        }
        if (info.retry) chmodSync(plain, 0o600)
        res.end(JSON.stringify({vault, outside, launch: trial.name, revision: trial.revision}))
        return
    }
    const file = resolve(files, '.' + (extname(path) ? path : '/index.html'))
    if (!file.startsWith(files + sep) || !mime[extname(file)] || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, {'Content-Type': mime[extname(file)], 'Cache-Control': 'no-cache',
        'Content-Security-Policy': "connect-src 'self' ipc: http://ipc.localhost blob: data: vertex-plugin:"})
    if (extname(file) === '.html' && !trial.revision) return res.end(read(file).replace('<html', '<html data-timing'))
    res.end(readFileSync(file))
})

async function launch(name, revision) {
    trial = {name, revision, start: performance.now()}
    const app = spawn(join(lab, 'Vertex'), {cwd: lab, stdio: 'inherit', timeout: 25000, killSignal: 'SIGKILL'})
    const [status, signal] = await once(app, 'exit')
    assert(!trial.error && trial.done && status === 0, `${name}: ${trial.error ?? signal ?? status}`)
    if (name === 'updates' || name === 'restart') assert.equal(trial.r5Navigator?.restored, name === 'restart', 'Navigator switch or restart missing')
    if (name === 'restart') {
        assert(trial.r5Editor, 'source block checks did not finish')
        assert(trial.active, 'live plugin checks did not finish')
        assert(trial.diagnostic, 'Settings did not display the optional service mismatch')
        assert(trial.r4, 'workspace document checks did not finish')
    }
    return trial.active
}

try {
    delete process.env.TAURI_CONFIG
    process.env.NUXT_TELEMETRY_DISABLED = '1'
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    mkdirSync(data)
    try {
        prepare()
        await init
        console.log('Startup JS', startup())
        fixtures(true)
        const cold = await launch('cold')
        assert(cold?.length, 'cold launch did not report active plugins')
        fixtures(true)
        assert.deepEqual(await launch('warm'), cold, 'different enabled set')
        fixtures()
        await launch('untrusted', 1)
        await launch('updates', 1)
        assert.equal(trial.revision, 3)
        // Repair only the failed provider while Vertex is stopped. Reuse the actual settings, pins, notes and tabs.
        writeFileSync(join(development, 'main.js'), provider(4))
        cpSync(join(development, 'main.js'), join(plugins, 'preview/main.js'))
        await launch('restart', 4)
    } finally {
        rmSync(data, {recursive: true, force: true})
    }
} finally {
    server.close()
    rmSync(lab, {recursive: true, force: true})
}
