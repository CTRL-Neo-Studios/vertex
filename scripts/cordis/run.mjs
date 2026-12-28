// `node scripts/cordis/run.mjs` compares pinned R0 fixtures; `... run.mjs r1` exercises the current working trees.
// Only the scratch tree gets the test hooks.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {dirname, extname, join, resolve, sep} from 'node:path'
import {gzipSync} from 'node:zlib'

const phase = process.argv[2] ?? 'r0'
assert(['r0', 'r1'].includes(phase), 'usage: node scripts/cordis/run.mjs [r0|r1]')
const r1 = phase === 'r1'
assert.equal(process.platform, 'darwin', 'The desktop trial uses macOS Tauri data paths and APFS clones')
const root = resolve(import.meta.dirname, '../..')
const lab = realpathSync(mkdtempSync(join(tmpdir(), `vertex-${phase}-`)))
const site = join(lab, 'vertex')
const native = join(site, 'src-tauri')
// Tauri's build cache embeds absolute paths to permission files. Never share it with the actual app.
const target = join(root, 'src-tauri/target/r0')
const appId = `dev.vertex.${phase}.${crypto.randomUUID()}`
const vault = join(lab, 'vault')
const plugins = join(lab, 'plugins')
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

function snapshot(source, dest, revision, paths) {
    mkdirSync(dest)
    if (r1) {
        // Include edits and new source files, not ignored output (notably the real Tauri target).
        const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths],
            {cwd: source, encoding: 'utf8'})
        for (const file of listed.split('\0')) {
            if (file && existsSync(join(source, file))) cpSync(join(source, file), join(dest, file), {verbatimSymlinks: true})
        }
    } else {
        const archive = join(lab, `${revision}.tar`)
        run(source, 'git', 'archive', '-o', archive, revision, ...paths)
        // Fresh mtimes invalidate the previous temporary checkout's Cargo permission lists.
        run(dest, 'tar', '-xmf', archive)
    }
    clone(join(source, 'node_modules'), join(dest, 'node_modules'))
}

function prepare() {
    snapshot(root, site, '514ba3b', ['app', 'layers', 'shared', 'modules', 'i18n', 'public',
        'src-tauri', 'packages', 'nuxt.config.ts', 'package.json', 'tsconfig.json', 'eslint.config.mjs'])
    const cordis = '4.0.0-rc.16'
    const install = !r1 && !existsSync(join(site, 'node_modules/cordis/package.json'))
    if (install) run(lab, 'npm', 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', `cordis@${cordis}`)
    for (const name of ['nuxt', 'vite', 'vue', '@type32/codemirror-rich-obsidian-editor', 'cordis']) {
        const {version} = json(join(install && name === 'cordis' ? lab : site, 'node_modules', name, 'package.json'))
        if (name === 'cordis') assert.equal(version, cordis, 'expected the pinned Cordis release')
        console.log(name, version)
    }
    // Keep the normal kernel, grants and boot. Refuse to launch under any other application identity.
    patch(join(native, 'Cargo.toml'), 'crate-type = ["staticlib", "cdylib", "rlib"]', 'crate-type = ["rlib"]')
    patch(join(native, 'src/lib.rs'), 'let mut builder = tauri::Builder::default()', `let context = context();\n    assert!(context.config().identifier.starts_with("${appId}."));\n    let mut builder = tauri::Builder::default()`)
    patch(join(native, 'src/lib.rs'), '.build(context())', '.build(context)')
    mkdirSync(vault)
    mkdirSync(plugins)
    cpSync(join(root, '../vertex-plugin-stat-block/dist'), join(plugins, 'stat-block'), {recursive: true})
    // The installed witness uses the same module table as SDK-built bundles. Bases Map is its bundled peer.
    mkdirSync(join(plugins, 'witness'))
    save(join(plugins, 'witness/plugin.json'), {id: 'witness', name: 'Witness', version: '1.0.0', apiVersion: 1,
        requires: r1 ? ['bases', 'companion@2?'] : ['bases']})
    cpSync(join(import.meta.dirname, 'witness.js'), join(plugins, 'witness/main.js'))
    const sources = ['src', 'package.json', 'tsconfig.json', 'plugin.json', 'vite.config.ts', 'locales', 'README.md']
    const furball = join(lab, 'furball')
    const tasks = join(lab, 'tasks')
    snapshot(join(root, '../vertex-plugin-furball'), furball, 'fdaa76a', [...sources, 'public', ...(r1 ? ['api'] : [])])
    snapshot(join(root, '../vertex-plugin-tasks'), tasks, '8b5abea', sources)
    if (r1) {
        // Compile the real consumer against just the distributable declarations. No symlink to provider sources.
        const [pkg] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', lab],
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
    }
    buildPlugin(furball, 'furball')
    buildPlugin(tasks, 'tasks')
    for (const name of ['tasks', 'stat-block', 'furball']) console.log(name, json(join(plugins, name, 'plugin.json')).version)
    const probes = join(site, 'app/r0')
    mkdirSync(probes)
    for (const file of ['observe.js', 'session.js', ...(r1 ? ['r1.js'] : ['candidate.ts', 'lifecycle.ts'])]) {
        cpSync(join(import.meta.dirname, file), join(probes, file))
    }
    cpSync(join(import.meta.dirname, 'boot.client.js'), join(site, 'app/plugins/r0.client.js'))
    const runtime = join(site, 'app/utils/plugins/runtime.ts')
    patch(runtime, 'host = createPluginHost(entries(),', 'host = createPluginHost(observe(entries()),')
    writeFileSync(runtime, `\nimport {observe} from '~/r0/${r1 ? 'r1' : 'observe'}'\nexport const trialHost = () => host!\n`, {flag: 'a'})
    if (r1) {
        patch(runtime, '.setEntries(pluginEntries())', '.setEntries(observe(pluginEntries()))')
        patch(join(probes, 'session.js'), 'const r1 = null', "const r1 = await import('./r1')")
        return
    }
    cpSync(join(import.meta.dirname, 'heap.mjs'), join(site, 'heap.mjs'))
    save(join(site, 'r0.json'), {
        compilerOptions: {strict: true, skipLibCheck: true, noEmit: true, target: 'esnext', moduleResolution: 'bundler',
            paths: {'#shared/*': ['./shared/*']}},
        files: ['app/r0/lifecycle.ts', 'app/r0/candidate.ts'],
    })
    run(site, 'node_modules/.bin/tsc', '--project', 'r0.json')
    // The pinned R0 host has no single-plugin stop.
    patch(join(site, 'app/utils/plugins/host.ts'), '        states,', `        states,
        detach(id: string) {
            running.get(id)!.scope.stop()
            running.delete(id)
            states.delete(id)
        },`)
}

function buildPlugin(dir, id) {
    run(dir, 'bun', 'run', 'typecheck')
    run(dir, 'bun', 'run', 'build')
    cpSync(join(dir, 'dist'), join(plugins, id), {recursive: true})
}

function simplifyTasks() {
    const tasks = join(lab, 'tasks')
    const main = join(tasks, 'src/main.ts')
    const store = join(tasks, 'src/workspace.ts')
    patch(main, "import {getCurrentScope} from 'vue'", '')
    patch(main, 'const scope = getCurrentScope()\n            ctx.whenPlugin(\'furball\', furball => scope?.run(() => feedFurball(ctx, s, furball)))', "ctx.whenPlugin('furball', furball => feedFurball(ctx, s, furball))")
    patch(store, 'effectScope, ', '')
    patch(store, 'effectScope(true).run(() => create(session))!', 'create(session)')
    buildPlugin(tasks, 'tasks')
}

// Count each emitted module once, including re-exports but not dynamic imports or preload hints.
async function startup() {
    const {init, parse} = await import('es-module-lexer')
    await init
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
    if (path === '/r0' && req.method === 'POST') {
        let body = ''
        for await (const chunk of req) body += chunk
        const info = JSON.parse(body)
        if (info.main) info.launchMs = Math.round(performance.now() - trial.start)
        console.log(trial.name, info)
        if (info.error) trial.error = info.error
        if (info.active) trial.active = info.active
        if (info.done) trial.done = true
        if (info.diagnostic) trial.diagnostic = info.diagnostic
        res.end(JSON.stringify({vault, simplified: trial.simplified, r1}))
        return
    }
    const file = resolve(files, '.' + (extname(path) ? path : '/index.html'))
    if (!file.startsWith(files + sep) || !mime[extname(file)] || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, {'Content-Type': mime[extname(file)], 'Cache-Control': 'no-cache'})
    res.end(readFileSync(file))
})

async function launch(mode, start, data) {
    const name = `${mode}/${start}`
    const simplified = start === 'simplified'
    if (start !== 'warm') cpSync(plugins, join(data, 'plugins'), {recursive: true})
    save(join(data, 'settings.json'), {settings: {language: 'en', recoverSessions: 'none', plugins: {
        enabled: {tasks: true, witness: true, 'stat-block': true, furball: false, bases: true, 'bases-map': true, 'now-playing': false, git: false},
        config: {tasks: {alerts: r1}, ai: {enabled: false}}, checkUpdates: false,
    }}})
    save(join(data, 'sessions.json'), {data: {openedSessions: []}})
    writeFileSync(join(vault, 'Note.md'), 'Start\n\nRoll {2d6+3}\n\n```statblock\nname: Goblin\nac: 15\n```\n')
    writeFileSync(join(vault, 'Task.md'), '---\ntask:\n  id: letter\n  title: Read the letter\n  due: "2020-01-01"\n  updatedAt: "2020-01-01T00:00:00Z"\n---\n')
    trial = {name, simplified, start: performance.now()}
    const app = spawn(join(lab, mode), {cwd: lab, stdio: 'inherit', timeout: 25000, killSignal: 'SIGKILL'})
    const [status, signal] = await once(app, 'exit')
    assert(!trial.error && trial.done && trial.active && status === 0, `${name}: ${trial.error ?? signal ?? status}`)
    if (r1) assert(trial.diagnostic, 'Settings did not display the optional service mismatch')
    return trial.active
}

try {
    delete process.env.TAURI_CONFIG
    process.env.NUXT_TELEMETRY_DISABLED = '1'
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    prepare()
    let baseline
    for (const mode of r1 ? ['r1'] : ['base', 'candidate']) {
        if (mode === 'candidate') {
            const runtime = join(site, 'app/utils/plugins/runtime.ts')
            patch(runtime, 'createPluginHost(observe(entries()),', 'createPluginHost(adapt(observe(entries()), fn => nuxtApp.runWithContext(fn)),')
            writeFileSync(runtime, "import {adapt} from '~/r0/candidate'\n", {flag: 'a'})
            patch(join(site, 'app/r0/session.js'), 'const candidate = null',
                "const candidate = {...await import('./candidate'), lifecycle: () => import('./lifecycle').then(m => m.lifecycle())}")
        }
        run(site, 'node_modules/.bin/nuxt', 'generate', '--logLevel', 'silent')
        if (mode === 'base') run(site, process.execPath, '--expose-gc', 'heap.mjs')
        if (!r1) console.log(mode, await startup())
        const conf = join(native, 'tauri.conf.json')
        const config = json(conf)
        config.identifier = `${appId}.${mode}`
        config.build.devUrl = `http://127.0.0.1:${server.address().port}`
        save(conf, config)
        run(native, 'cargo', 'build', '--quiet', '--locked', '--offline', '--target-dir', target, '--bin', 'Vertex')
        clone(join(target, 'debug/Vertex'), join(lab, mode))
        const data = join(homedir(), 'Library/Application Support', config.identifier)
        mkdirSync(data)
        try {
            if (r1) {
                await launch(mode, 'desktop', data)
                continue
            }
            for (const start of ['cold', 'warm']) {
                const active = await launch(mode, start, data)
                baseline ??= active
                assert.deepEqual(active, baseline, 'different enabled set')
            }
            if (mode === 'candidate') {
                simplifyTasks()
                assert.deepEqual(await launch(mode, 'simplified', data), baseline)
            }
        } finally {
            rmSync(data, {recursive: true, force: true})
        }
    }
} finally {
    server.close()
    rmSync(lab, {recursive: true, force: true})
}
