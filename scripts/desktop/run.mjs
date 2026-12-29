// UX0: use the real generated site and native ACL, a unique application ID and disposable session data.
// --input is for an isolated desktop only. Without it, no system input is sent.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {extname, join, resolve, sep} from 'node:path'
import {promisify} from 'node:util'

const input = process.argv[2] === '--input'
assert.equal(process.argv.length, input ? 3 : 2, 'usage: node scripts/desktop/run.mjs [--input]')
const root = resolve(import.meta.dirname, '../..')
const site = join(root, '.output/public')
const lab = realpathSync(mkdtempSync(join(tmpdir(), 'vertex-window-')))
const native = join(lab, 'src-tauri')
// Each segment of the Linux single-instance D-Bus name must start with a non-digit.
const id = `dev.vertex.window.probe${crypto.randomUUID()}`
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const data = join(mac ? join(homedir(), 'Library/Application Support') : windows ? process.env.APPDATA : process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), id)
const configDir = mac || windows ? data : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), id)
const target = process.env.GITHUB_ACTIONS ? resolve(root, 'src-tauri/target') : join(root, 'src-tauri/target/r0')
const read = path => readFileSync(path, 'utf8')
const save = (path, value) => writeFileSync(path, JSON.stringify(value))
const results = new Set()
let app, failure, attempted = false

function fixtures() {
    const vault = join(lab, 'notes')
    mkdirSync(vault)
    const names = Array.from({length: 24}, (_, i) => `Note-${i + 10}.md`)
    for (const name of names) writeFileSync(join(vault, name), `# ${name}\n`)
    const single = join(lab, 'A long single-file title that must leave space to drag the window.md')
    writeFileSync(single, 'Single file\n')
    const session = (uuid, path, openedFilePaths) => ({uuid, sessionType: uuid === 'single' ? 'singlespace' : 'workspace',
        rootFileOrFolderAbsolutePath: path.replaceAll('\\', '/'), context: {openedFilePaths, lastFocusedFilePath: openedFilePaths[0], leftPanelCollapsed: true, rightPanelCollapsed: true}})
    const empty = join(lab, 'empty')
    mkdirSync(empty)
    const plugin = join(data, 'plugins/window-test')
    mkdirSync(plugin, {recursive: true})
    save(join(plugin, 'plugin.json'), {id: 'window-test', name: 'Window test', version: '1.0.0', apiVersion: 1,
        ownWindows: ['frame', 'bare'].map(id => ({id, width: 320, height: 240, bare: id === 'bare'}))})
    writeFileSync(join(plugin, 'main.js'), `export default {setup(ctx) {
        for (const id of ['frame','bare']) ctx.windows.define({id, mount(el) { el.textContent = 'Fixture ' + id }})
    }}`)
    save(join(data, 'sessions.json'), {data: {openedSessions: [session('empty', empty, []), session('single', single, []), session('work', vault, names)]}})
    save(join(data, 'settings.json'), {settings: {language: 'en', recoverSessions: 'none', plugins: {
        checkUpdates: false, enabled: {'window-test': true, git: false, 'now-playing': false}, config: {ai: {enabled: false}},
    }}})
    // Simulate an old Windows user: the size should restore but the frameless bit must not.
    mkdirSync(configDir, {recursive: true})
    save(join(configDir, '.window-state.json'), {settings: {width: 800, height: 520, x: 80, y: 80, prev_x: 80, prev_y: 80,
        maximized: false, visible: true, decorated: false, fullscreen: false}})
}

function build(origin) {
    const run = (cwd, command, args) => execFileSync(command, args, {cwd, stdio: 'inherit'})
    run(root, 'bun', ['run', 'generate', '--logLevel', 'silent'])
    // Do not change the normal build's identity, dev URL, or output files.
    for (const name of ['src', 'crates', 'icons', 'Cargo.toml', 'Cargo.lock', 'build.rs', 'Info.plist', 'Entitlements.plist']) {
        cpSync(join(root, 'src-tauri', name), join(native, name), {recursive: true})
    }
    for (const layer of readdirSync(join(root, 'layers'))) {
        const file = join('layers', layer, 'plugin.json')
        if (existsSync(join(root, file))) cpSync(join(root, file), join(lab, file))
    }
    cpSync(join(root, 'shared/plugin/permissions.json'), join(lab, 'shared/plugin/permissions.json'))
    mkdirSync(join(lab, '.output/public'), {recursive: true})
    const config = JSON.parse(read(join(root, 'src-tauri/tauri.conf.json')))
    config.identifier = id
    config.build.devUrl = origin
    save(join(native, 'tauri.conf.json'), config)
    run(native, 'cargo', ['build', '--quiet', '--locked', '--offline', '--target-dir', target, '--bin', 'Vertex'])
}

async function pointer({tab, file, scale, height, grip}) {
    assert(!attempted && app && app.exitCode === null)
    attempted = true
    if (!input) return 'not requested'
    const [program, ...args] = windows ? ['pwsh', '-NoProfile', '-File', 'windows.ps1'] : mac ? ['swift', 'macos.swift'] : ['bash', 'linux.sh']
    const coordinates = mac ? [...grip, ...tab, ...file] : [...tab, ...file, scale]
    assert(coordinates.every(n => Number.isFinite(n) && n > 0) && Number.isInteger(height))
    try {
        const {stdout} = await promisify(execFile)(program, [...args, String(app.pid), 'Vertex UX0', ...coordinates.map(String)], {
            cwd: import.meta.dirname, timeout: 45000, env: {...process.env, VERTEX_WEBVIEW_HEIGHT: String(height)},
        })
        console.log(stdout)
        return 'passed'
    } catch (error) {
        console.error(error.stdout, error.stderr)
        if (error.code !== 77) throw error
        console.warn('::warning::Native input unavailable. Manual verification required.')
        return 'manual'
    }
}

const types = {'.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml'}
const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0]
    if (`http://${req.headers.host}` !== origin) return res.writeHead(403).end()
    if (path === '/probe' && req.method === 'POST' && req.headers.origin === origin) {
        try {
            let body = ''
            for await (const chunk of req) body += chunk
            const info = JSON.parse(body)
            if (info.error) throw new Error(`${info.label}: ${info.error}`)
            if (info.tab) return res.end(await pointer(info))
            console.log('Desktop:', info)
            results.add(info.label)
            return res.end()
        } catch (error) {
            failure ??= error
            res.writeHead(500).end()
            app.kill()
            return
        }
    }
    const file = resolve(site, '.' + (extname(path) ? path : '/index.html'))
    const type = types[extname(file)]
    if (!file.startsWith(site + sep) || !type || !existsSync(file)) return res.writeHead(404).end()
    res.setHeader('Content-Type', type)
    res.setHeader('Content-Security-Policy', "connect-src 'self' ipc: http://ipc.localhost blob: data: vertex-plugin:")
    if (type === 'text/html') return res.end(read(file).replace('</body>', () => `<script type="module">${read(join(import.meta.dirname, 'probe.js'))}</script></body>`))
    res.end(readFileSync(file))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`
try {
    delete process.env.TAURI_CONFIG
    process.env.NUXT_TELEMETRY_DISABLED = '1'
    build(origin)
    fixtures()
    app = spawn(join(target, windows ? 'debug/Vertex.exe' : 'debug/Vertex'), [], {cwd: lab, stdio: 'inherit', timeout: 100000, killSignal: 'SIGKILL'})
    const [status, signal] = await once(app, 'exit')
    if (failure) throw failure
    assert.equal(status, 0, `Vertex exited: ${signal ?? status}`)
    assert(attempted, 'workspace probe did not run')
    assert.deepEqual(results, new Set(['main', 'settings', 'about', 'session-empty', 'session-single', 'session-work', 'plugin:window-test:frame:work', 'plugin:window-test:bare:work']))
} finally {
    server.close()
    for (const dir of new Set([lab, data, configDir])) rmSync(dir, {recursive: true, force: true, maxRetries: 5})
}
