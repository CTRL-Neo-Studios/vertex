// node scripts/ux1/run.mjs [--record] [--large | --settings | --packages | --look | --palette | --rest | --keys | --motion | --silent | --desktop | --background | --hands | --workflows] · macOS, local dependencies and built sibling Navigator.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {extname, join, resolve, sep} from 'node:path'
import {backgroundHost} from './backgroundHost.mjs'
import {notebook} from './notebook.mjs'
import {fixturePaths, packages, publish} from './packageFixture.mjs'
import restFiles from './restFiles.mjs'

assert.equal(process.platform, 'darwin', 'UX2 uses APFS clones and macOS application data paths')
assert(process.argv.slice(2).every(arg => ['--record', '--large', '--settings', '--packages', '--author', '--look', '--palette', '--rest', '--keys', '--motion', '--silent', '--desktop', '--background', '--hands', '--workflows'].includes(arg)), 'usage: node scripts/ux1/run.mjs [--record] [--large | --settings | --packages | --look | --palette | --rest | --keys | --motion | --silent | --desktop | --background | --hands | --workflows]')
const record = process.argv.includes('--record')
const large = process.argv.includes('--large')
const settings = process.argv.includes('--settings')
const author = process.argv.includes('--author'), reader = process.argv.includes('--packages')
const only = ['look', 'palette', 'rest', 'keys', 'motion', 'silent', 'desktop', 'background', 'hands', 'workflows'].find(name => process.argv.includes(`--${name}`))
assert(!only || (record && !settings && !author && !reader), 'use --look, --palette, --rest, --keys, --motion, --silent, --desktop, --background, --hands or --workflows with --record')
assert(!(author || reader) || (record && !large && !settings && author !== reader))
assert(!settings || (record && !large), 'use --settings with --record on the small fixture')
const here = import.meta.dirname
const root = resolve(here, '../..')
const navigator = resolve(root, '../vertex-plugin-navigator/dist')
assert(existsSync(join(navigator, 'main.js')), 'Build the sibling vertex-plugin-navigator first')
const temp = () => realpathSync(mkdtempSync(join(tmpdir(), 'vertex-ux2-')))
const lab = temp(), site = join(lab, 'site'), native = join(site, 'src-tauri'), files = join(site, '.output/public')
const id = `dev.vertex.study.ux${crypto.randomUUID()}`
const home = only === 'background' ? join(lab, 'home') : homedir()
const data = join(home, 'Library/Application Support', id)
const output = record && temp()
const fixture = (author || reader) && packages(lab, output, author)
const read = path => readFileSync(path, 'utf8')
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2))
const run = (cwd, program, ...args) => execFileSync(program, args, {cwd, stdio: 'inherit'})
function patch(file, before, after) {
    const path = join(site, file), source = read(path)
    assert.equal(source.split(before).length, 2, `Probe needs updating: ${file} / ${before}`)
    writeFileSync(path, source.replace(before, () => after))
}

function prepare() {
    mkdirSync(site)
    for (const file of ['app', 'layers', 'modules', 'packages', 'public', 'shared', 'i18n', 'nuxt.config.ts', 'tsconfig.json', 'package.json', 'node_modules']) {
        run(lab, '/bin/cp', '-cR', join(root, file), join(site, file))
    }
    // UX_LOCAL=../one,../two: the packages built there, not yet released, instead of the installed ones.
    for (const folder of (process.env.UX_LOCAL ?? '').split(',').filter(Boolean)) {
        const from = resolve(root, folder), to = join(site, 'node_modules', JSON.parse(read(join(from, 'package.json'))).name, 'dist')
        rmSync(to, {recursive: true})
        cpSync(join(from, 'dist'), to, {recursive: true})
    }
    for (const name of ['src', 'crates', 'icons', 'Cargo.toml', 'Cargo.lock', 'build.rs', 'Info.plist', 'Entitlements.plist', 'tauri.conf.json']) {
        cpSync(join(root, 'src-tauri', name), join(native, name), {recursive: true})
    }
    patch('nuxt.config.ts', "priority: ['local', 'google']", "priority: ['local']")
    patch('src-tauri/Cargo.toml', 'crate-type = ["staticlib", "cdylib", "rlib"]', 'crate-type = ["rlib"]')
    const config = join(native, 'tauri.conf.json')
    const conf = JSON.parse(read(config))
    conf.identifier = id
    conf.build.devUrl = origin
    save(config, conf)
    patch('src-tauri/src/lib.rs', 'let mut builder = tauri::Builder::default()', `let context = context(); assert_eq!(context.config().identifier, "${id}");\n    let mut builder = tauri::Builder::default()`)
    patch('src-tauri/src/lib.rs', '.build(context())', '.build(context)')
    if (record) {
        cpSync(join(here, 'record.js'), join(site, 'app/plugins/ux2.client.js'))
        if (fixture) fixturePaths(patch, lab)
        if (only === 'background') {
            patch('src-tauri/crates/tauri-plugin-vertex/src/background.rs', 'if tauri::is_dev() {', 'if false {')
            patch('app/app.vue', 'run: () => $act.openWorkspaceAction()', 'run: () => { (globalThis as any).uxRan = ((globalThis as any).uxRan ?? 0) + 1 }')
        }
        if (only === 'silent') {
            // It presses everything: no native dialog, browser or Finder may come of it.
            const stubs = {dialog: ['ask', 'confirm', 'message', 'open', 'save'], opener: ['openPath', 'openUrl', 'revealItemInDir']}
            for (const [plugin, names] of Object.entries(stubs)) {
                writeFileSync(join(site, `node_modules/@tauri-apps/plugin-${plugin}/dist-js/index.js`), `const nothing = async () => null\nexport {${names.map(name => `nothing as ${name}`).join(', ')}}\n`)
            }
        }
        for (const name of ['home', 'tabs', 'files', 'overlays', 'saves', 'writing', 'themes', 'studio', 'design', 'settingsFlow', 'packages', 'look', 'controls', 'palette', 'rest', 'keys', 'motion', 'silent', 'desktop', 'background', 'hands', 'workflows']) {
            cpSync(join(here, `${name}.js`), join(site, `app/ux-${name}.js`))
        }
        patch('src-tauri/crates/tauri-plugin-vertex/src/lib.rs', 'let root = Path::new(&root_path);', `let root = Path::new(&root_path);
    if root.ends_with("Harbour") { std::thread::sleep(std::time::Duration::from_millis(600)); }`)
        run(native, 'clang', '-fobjc-arc', '-fmodules', '-c', join(here, 'capture.m'), '-o', 'capture.o')
        patch('src-tauri/build.rs', 'plugin_manifests();', `plugin_manifests(); println!("cargo:rustc-link-arg=${native}/capture.o"); println!("cargo:rustc-link-lib=framework=Carbon");`)
        patch('src-tauri/crates/tauri-plugin-vertex/src/api.rs', 'use crate::state::AppState;', `use crate::state::AppState;
pub fn keys_id(keys: &str) -> u32 { keys.parse::<tauri_plugin_global_shortcut::Shortcut>().unwrap().id() }`)
        patch('src-tauri/src/lib.rs', 'use url::Url;', `use url::Url;
#[tauri::command]
fn render_window(window: tauri::WebviewWindow) {
    unsafe extern "C" { fn render_offscreen(view: *mut std::ffi::c_void); }
    window.with_webview(|view| unsafe { render_offscreen(view.inner().cast()) }).unwrap();
}
#[tauri::command]
fn photograph(window: tauri::WebviewWindow) {
    unsafe extern "C" { fn capture(view: *mut std::ffi::c_void); }
    window.with_webview(|view| unsafe { capture(view.inner().cast()) }).unwrap();
}
#[tauri::command]
fn strike(window: tauri::WebviewWindow, code: u16, typed: String, plain: String, flags: u64) {
    unsafe extern "C" { fn strike(view: *mut std::ffi::c_void, code: u16, typed: *const std::ffi::c_char, plain: *const std::ffi::c_char, flags: u64); }
    let (typed, plain) = (std::ffi::CString::new(typed).unwrap(), std::ffi::CString::new(plain).unwrap());
    window.with_webview(move |view| unsafe { strike(view.inner().cast(), code, typed.as_ptr(), plain.as_ptr(), flags) }).unwrap();
}
#[tauri::command]
fn strike_on(window: tauri::WebviewWindow, layout: String, key: String, flags: u64) {
    unsafe extern "C" { fn strike_on(view: *mut std::ffi::c_void, layout: *const std::ffi::c_char, key: *const std::ffi::c_char, flags: u64); }
    let (layout, key) = (std::ffi::CString::new(layout).unwrap(), std::ffi::CString::new(key).unwrap());
    window.with_webview(move |view| unsafe { strike_on(view.inner().cast(), layout.as_ptr(), key.as_ptr(), flags) }).unwrap();
}
#[tauri::command]
fn compose(window: tauri::WebviewWindow, on: bool) {
    unsafe extern "C" { fn compose(on: bool); }
    window.with_webview(move |_| unsafe { compose(on) }).unwrap();
}
#[tauri::command]
fn page_zoom(window: tauri::WebviewWindow, factor: f64) {
    window.set_zoom(factor).unwrap();
}
#[tauri::command]
fn press_everywhere(keys: String) {
    unsafe extern "C" { fn press_everywhere(id: u32); }
    unsafe { press_everywhere(api::keys_id(&keys)) }
}
#[tauri::command]
fn light(webview: tauri::WebviewWindow, which: i32) -> bool {
    unsafe extern "C" { fn light(view: *mut std::ffi::c_void, which: i32) -> bool; }
    let (tell, told) = std::sync::mpsc::channel();
    webview.with_webview(move |view| tell.send(unsafe { light(view.inner().cast(), which) }).unwrap()).unwrap();
    told.recv().unwrap()
}
#[tauri::command]
fn dock() {
    unsafe extern "C" { fn dock(); }
    unsafe { dock() }
}
#[tauri::command]
fn elsewhere() {
    unsafe extern "C" { fn elsewhere(); }
    unsafe { elsewhere() }
}
#[tauri::command]
fn front() -> String {
    unsafe extern "C" { fn front() -> *const std::ffi::c_char; }
    unsafe { std::ffi::CStr::from_ptr(front()) }.to_string_lossy().into_owned()
}
#[tauri::command]
fn close_window(app: tauri::AppHandle, label: String) {
    tauri::Manager::get_webview_window(&app, &label).unwrap().close().unwrap();
}
#[tauri::command]
fn visible(app: tauri::AppHandle, label: String) -> bool {
    tauri::Manager::get_webview_window(&app, &label).is_some_and(|window| window.is_visible().unwrap())
}
#[tauri::command]
fn show_window(app: tauri::AppHandle, label: String) {
    tauri::Manager::get_webview_window(&app, &label).unwrap().set_focus().unwrap();
}`)
        patch('src-tauri/src/lib.rs', 'tauri::Builder::default()', 'tauri::Builder::default().invoke_handler(tauri::generate_handler![photograph, page_zoom, render_window, strike, strike_on, compose, light, dock, press_everywhere, elsewhere, front, close_window, show_window, visible])')
    }
    run(site, 'node_modules/.bin/nuxt', 'generate', '--logLevel', 'silent')
    const target = join(root, 'src-tauri/target/r0')
    run(native, 'cargo', 'build', '--quiet', '--locked', '--offline', '--target-dir', target, '--bin', 'Vertex')
    run(lab, '/bin/cp', '-c', join(target, 'debug/Vertex'), join(lab, 'Vertex'))
}

const mime = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png'}
let app, error, start, launch, host
const results = [], opened = []
const server = createServer(async (req, res) => {
    if (`http://${req.headers.host}` !== origin) return res.writeHead(403).end()
    if (reader && fixture.serve(req, res)) return
    if (record && req.url === '/trial' && req.method === 'GET') return res.end(launch)
    if (record && req.url === '/trial' && req.method === 'POST' && req.headers.origin === origin) {
        try {
            let body = ''
            for await (const chunk of req) body += chunk
            const info = JSON.parse(body)
            if (info.error) throw new Error(info.error)
            if (fixture) fixture.report(info, data)
            host?.report(info)
            if (settings && typeof info.appearanceWritable === 'boolean') {
                const folder = join(lab, 'Estuary/.vertex')
                assert.equal(realpathSync(folder), folder)
                chmodSync(folder, info.appearanceWritable ? 0o700 : 0o500)
            }
            if (typeof info.readOnly === 'boolean') {
                const note = join(lab, 'Estuary/Research/Interview.md')
                assert.equal(realpathSync(note), note)
                chmodSync(note, info.readOnly ? 0o400 : 0o600)
            }
            if (settings && launch === 'settings-studio' && info.beginPreview) beforePreview = appearanceFiles()
            if (info.idle) {
                const cpu = () => execFileSync('ps', ['-p', String(app.pid), '-o', 'time='], {encoding: 'utf8'}).trim()
                const before = cpu()
                await new Promise(resolve => setTimeout(resolve, 1000))
                info.hostCpuTime = [before, cpu()]
            }
            if (info.reopen) start = performance.now()
            if (info.ready) info.reopenMs = Math.round(performance.now() - start)
            if (info.shot) {
                assert(output && /^[a-z0-9-]+$/.test(info.shot))
                renameSync(join(lab, 'capture.png'), join(output, `${info.shot}.png`))
            }
            console.log(launch, info)
            results.push({launch, ...info})
            save(join(output, 'measurements.json'), results)
            res.end()
            if (settings && launch === 'settings-studio' && info.abandonPreview) app.kill('SIGKILL')
        } catch (e) {
            error ??= e
            res.writeHead(500).end()
            app.kill()
        }
        return
    }
    const path = req.url.split('?')[0]
    const file = resolve(files, '.' + (extname(path) ? path : '/index.html'))
    const type = mime[extname(file)]
    if (!file.startsWith(files + sep) || !type || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, {'Content-Type': type, 'Cache-Control': 'no-store', 'Content-Security-Policy': "connect-src 'self' ipc: http://ipc.localhost blob: data: vertex-plugin:"})
    if (record && type === 'text/html') {
        console.log('Opening', path)
        opened.push(path)
        return res.end(read(file).replace('<html', `<html data-launch="${launch}" ${large ? 'data-large' : ''}`))
    }
    res.end(readFileSync(file))
})
let beforePreview
const appearanceFiles = () => [read(join(data, 'settings.json')), read(join(lab, 'Estuary/.vertex/settings.json'))]
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`
try {
    delete process.env.TAURI_CONFIG
    process.env.NUXT_TELEMETRY_DISABLED = '1'
    if (reader) publish(lab, output)
    prepare()
    const openedSessions = notebook(lab, large)
    mkdirSync(data, {recursive: only === 'background'})
    if (only === 'background') host = backgroundHost({lab, home, id, data, results, opened, stage: to => to ? launch = to : launch})
    cpSync(navigator, join(data, 'plugins/navigator'), {recursive: true})
    const enabled = {navigator: true, git: false, 'now-playing': false, workflows: false, ai: false, chat: false, 'ai-assistant': false, 'bases-map': false}
    // UX_PLUGINS=../one/dist,../two/dist: more built plugins.
    for (const folder of (process.env.UX_PLUGINS ?? '').split(',').filter(Boolean)) {
        const {id} = JSON.parse(read(join(resolve(root, folder), 'plugin.json')))
        cpSync(resolve(root, folder), join(data, 'plugins', id), {recursive: true})
        enabled[id] = true
    }
    if (only) {
        Object.assign(enabled, {ai: true, chat: true, git: true})
        if (only === 'rest' || only === 'silent') {
            Object.assign(enabled, {workflows: true, 'ai-assistant': true})
            restFiles(lab, join(root, 'public/icon.png'))
        } else run(join(lab, 'Estuary'), 'git', 'init', '--quiet')
        if (only === 'workflows') enabled.workflows = true
        if (only === 'desktop') {
            // Harbour has notes at the same paths as Estuary, and one of its own. The Locker is never opened.
            for (const [path, body] of Object.entries({
                'Harbour/Drafts/The night ferry.md': '# The night ferry\n\nThe harbour log says the ferry was late.\n\nThe mate had left his sextant on the rail.\n',
                'Harbour/Driftwood.md': '# Driftwood\n\nPiled against the slip.\n',
                'Locker/Drafts/The night ferry.md': '# The night ferry\n\nFrom the locker: a ferry ticket, never used.\n',
            })) {
                mkdirSync(join(lab, path, '..'), {recursive: true})
                writeFileSync(join(lab, path), body)
            }
            for (const name of ['Harbour', 'Locker']) openedSessions.push({uuid: name.toLowerCase(), sessionType: 'workspace', rootFileOrFolderAbsolutePath: join(lab, name), context: {openedFilePaths: [], openedFolderPaths: []}})
        }
    }
    if (record) {
        console.log('Recording:', output)
        mkdirSync(join(lab, 'Harbour/.vertex'), {recursive: true})
        save(join(lab, 'Harbour/.vertex/settings.json'), {
            themeConfig: {colorMode: 'dark', primaryColor: 'emerald', roundedRadius: 0, appFont: 'Missing Harbour Font'},
            advancedThemeConfig: {customCss: 'body{display:none!important}', preset: '{"version":1,"palette":{"mode":"light"}}',
                ...reader && {themePackages:[JSON.stringify({source:`${origin}/studio/coast`, theme:JSON.parse(read(join(lab,'theme.json')))})]}},
        })
        if (settings) {
            const workspace = join(lab, 'Estuary')
            mkdirSync(join(workspace, '.vertex'), {recursive:true})
            save(join(data, 'trust.json'), {folders:{[workspace]:{trustedAt:'2026-12-29',nested:false,files:{}}}, files:{}})
        }
        if (settings || reader) {
            openedSessions.push({uuid:'harbour', sessionType:'workspace', rootFileOrFolderAbsolutePath:join(lab,'Harbour'), context:{openedFilePaths:[], openedFolderPaths:[]}})
        }
        const plugin = join(data, 'plugins/ux2')
        mkdirSync(plugin)
        save(join(plugin, 'plugin.json'), {id: 'ux2', name: 'UX2', version: '1.0.0', apiVersion: 1, windows: ['session']})
        cpSync(join(here, 'fixture.js'), join(plugin, 'main.js'))
        enabled.ux2 = true
    }
    save(join(data, 'sessions.json'), {data: {openedSessions}})
    const privateStyles = {customCss: ':root { --private: 1; }', snippets:[
        {name:'private title', css:'[data-part="editor"] { font-style: italic; }', enabled:false},
        {name:'private css', css:'body { --private: 2; }', enabled:false},
    ]}
    save(join(data, 'settings.json'), {settings: {language: 'en', recoverSessions: 'none', themeConfig: only ? {colorMode: 'dark', primaryColor: 'violet'} : {colorMode: 'light'}, plugins: {enabled, checkUpdates: false},
        ...author && {advancedThemeConfig:privateStyles}}})
    // Relaunch the same binary on the same origin without reseeding native state or WebKit storage.
    const launches = only ? [only, ...only === 'keys' ? ['keys-restart'] : only === 'background' ? ['background-login', 'background-again'] : []] : author ? ['package-author'] : reader ? ['package-install','package-restart']
        : settings ? ['settings-flow', 'settings-studio', 'settings-restart'] : record ? ['workspace', 'restart', ...large ? [] : ['recovery']] : ['preview']
    let searchError
    for (launch of launches) {
        const bypass = launch === 'recovery'
        if (bypass) {
            save(join(data, 'settings.json'), {settings: {
                language: 'en', openLastOpenedWindows: false, plugins: {enabled, checkUpdates: false},
                themeConfig: {roundedRadius: 0, appFont: 'Not installed'},
                advancedThemeConfig: {customCss: 'body{display:none!important}'},
            }})
        }
        const launched = performance.now(), later = host && launch !== 'background'
        if (launch === 'background-login') host.leftOpen()
        app = spawn(join(lab, 'Vertex'), bypass ? ['--safe-theme'] : later ? host.login() : [], {cwd: lab, stdio: 'inherit', timeout: only === 'silent' ? 1200000 : record ? 300000 : 0, killSignal: 'SIGKILL',
            ...host && {env: {...host.env, ...launch === 'background-again' && {VERTEX_STARTED: '1'}}}})
        host?.drive(app, launch).catch(e => {
            error ??= e
            app.kill('SIGKILL')
        })
        if (!record) console.log('Vertex preview. Open Estuary. Edit only the samples; ⌘Q discards this workspace.')
        const [code, signal] = await once(app, 'exit')
        if (error && launch === 'settings-flow') {
            searchError = error
            console.error(error)
            error = undefined
            continue
        }
        if (error) throw error
        if (launch === 'settings-studio') {
            assert.equal(signal, 'SIGKILL')
            assert(results.some(r => r.launch === launch && r.abandonPreview))
            assert.deepEqual(appearanceFiles(), beforePreview, 'unapplied preview changed saved appearance')
        } else assert.equal(code, 0, `Unexpected exit: ${signal ?? code} after ${Math.round(performance.now() - launched)} ms`)
        if (record) assert(results.some(r => r.launch === launch && r.finished), `Incomplete ${launch} trial`)
    }
    if (searchError) throw searchError
} finally {
    server.close()
    const folder = join(lab, 'Estuary/.vertex')
    if (settings && existsSync(folder) && realpathSync(folder) === folder) chmodSync(folder, 0o700)
    for (const path of [lab, data]) rmSync(path, {recursive: true, force: true})
}
