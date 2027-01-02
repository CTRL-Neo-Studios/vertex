// What only a whole computer can show, on macOS, Windows and Linux: real keys over another app, full screen, a second
// display, window buttons, other keyboards, an input method, the Dock or tray, and a login.
// On a computer nobody uses: it takes the keyboard and mouse. GitHub's do. `node scripts/desktop/system.mjs`
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir, tmpdir} from 'node:os'
import {extname, join, resolve, sep} from 'node:path'
import {drive, pause, quietly, run, until} from './driver.mjs'
import {notebook} from '../ux1/notebook.mjs'

const here = import.meta.dirname, root = resolve(here, '../..'), site = join(root, '.output/public')
const mac = process.platform === 'darwin', windows = process.platform === 'win32', linux = !mac && !windows
const lab = realpathSync(mkdtempSync(join(tmpdir(), 'vertex-system-'))), native = join(lab, 'src-tauri')
const id = `dev.vertex.system.probe${crypto.randomUUID()}`
const data = join(mac ? join(homedir(), 'Library/Application Support') : windows ? process.env.APPDATA : join(homedir(), '.local/share'), id)
const target = resolve(root, 'src-tauri/target')
const shots = process.env.SHOTS ?? join(root, 'shots')
const bundle = join(lab, 'Vertex.app')
const binary = mac ? join(bundle, 'Contents/MacOS/Vertex') : join(target, windows ? 'debug/Vertex.exe' : 'debug/Vertex')
const KEYS = mac ? 'Alt+Space' : 'CmdOrCtrl+Shift+Space', keys = mac ? 'alt+space' : 'ctrl+shift+space', mod = mac ? 'cmd' : 'ctrl'
const WIDTH = 740 // The palette's, in `desktop.rs`.
const read = path => readFileSync(path, 'utf8')
const save = (path, value) => writeFileSync(path, JSON.stringify(value))
mkdirSync(shots, {recursive: true})

// ---- The app, built as it is, with its own identity and pages that take questions.

function build(origin) {
    const go = (cwd, command, args) => execFileSync(command, args, {cwd, stdio: 'inherit'})
    if (!existsSync(join(site, 'index.html'))) go(root, 'bun', ['run', 'generate', '--logLevel', 'silent'])
    for (const name of ['src', 'crates', 'icons', 'Cargo.toml', 'Cargo.lock', 'build.rs', 'Info.plist', 'Entitlements.plist']) cpSync(join(root, 'src-tauri', name), join(native, name), {recursive: true})
    for (const layer of readdirSync(join(root, 'layers'))) {
        const file = join('layers', layer, 'plugin.json')
        if (existsSync(join(root, file))) cpSync(join(root, file), join(lab, file))
    }
    for (const path of ['shared/plugin/permissions.json', 'i18n/locales']) cpSync(join(root, path), join(lab, path), {recursive: true})
    mkdirSync(join(lab, '.output/public'), {recursive: true})
    const config = JSON.parse(read(join(root, 'src-tauri/tauri.conf.json')))
    config.identifier = id
    config.build.devUrl = origin
    save(join(native, 'tauri.conf.json'), config)
    // It asks the server above for its pages, so it's a development app. At login it's treated as an installed one.
    const background = join(native, 'crates/tauri-plugin-vertex/src/background.rs'), source = read(background)
    assert(source.includes('if tauri::is_dev() {'))
    writeFileSync(background, source.replace('if tauri::is_dev() {', 'if false {'))
    go(native, 'cargo', ['build', '--quiet', '--locked', '--offline', '--target-dir', target, '--bin', 'Vertex'])
    if (!mac) return
    mkdirSync(join(bundle, 'Contents/MacOS'), {recursive: true})
    mkdirSync(join(bundle, 'Contents/Resources'))
    cpSync(join(target, 'debug/Vertex'), binary)
    cpSync(join(native, 'icons/icon.icns'), join(bundle, 'Contents/Resources/icon.icns'))
    writeFileSync(join(bundle, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
        <key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleName</key><string>Vertex</string><key>CFBundleExecutable</key><string>Vertex</string>
        <key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1.0</string>
        <key>NSHighResolutionCapable</key><true/><key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict>
        <key>CFBundleDocumentTypes</key><array><dict><key>CFBundleTypeExtensions</key><array><string>md</string></array><key>CFBundleTypeRole</key><string>Editor</string></dict></array>
    </dict></plist>`)
    go(lab, 'codesign', ['--force', '--sign', '-', bundle])
}

function settle(settings = {}) {
    mkdirSync(data, {recursive: true})
    const sessions = notebook(lab, false).map(session => ({...session, rootFileOrFolderAbsolutePath: session.rootFileOrFolderAbsolutePath.replaceAll('\\', '/')}))
    save(join(data, 'sessions.json'), {data: {openedSessions: sessions}})
    save(join(data, 'settings.json'), {settings: {language: 'en', recoverSessions: 'workspaces', keepRunning: true, themeConfig: {colorMode: 'dark'}, shortcuts: {'palette:desktop': KEYS},
        plugins: {checkUpdates: false, enabled: {git: false, 'now-playing': false, ai: false, chat: false}}, ...settings}})
}

/** In every page: runs what `on` sends, in the order it's sent. */
async function listener() {
    const {core, window: {getCurrentWindow, getAllWindows}} = window.__TAURI__, win = getCurrentWindow()
    const find = selector => document.querySelector(selector), all = selector => [...document.querySelectorAll(selector)]
    const text = el => el?.innerText.replace(/\s+/g, ' ').trim()
    const pause = ms => new Promise(done => setTimeout(done, ms))
    const until = async (test, name) => {
        for (const start = performance.now(); !await test(); await pause(40)) if (performance.now() - start > 12000) throw new Error(`waited for: ${name}: ${text(document.body).slice(0, 200)}`)
    }
    window.heard = []
    for (const type of ['compositionstart', 'compositionend', 'keydown']) addEventListener(type, e => window.heard.push(type === 'keydown' ? [type, e.key, e.code, e.isComposing, e.keyCode] : [type, e.data]), true)
    const page = crypto.randomUUID(), h = {core, win, getAllWindows, find, all, text, pause, until, invoke: (name, args) => core.invoke(`plugin:vertex|${name}`, args)}
    for (;; await pause(60)) {
        const ask = await fetch(`/next?label=${encodeURIComponent(win.label)}&page=${page}`).then(r => r.json()).catch(() => undefined)
        if (!ask?.code) continue
        const reply = await (async () => new Function('h', 'arg', `return (${ask.code})(h, arg)`)(h, ask.arg))().then(value => ({value: value ?? null}), error => ({error: String(error?.message ?? error)}))
        await fetch('/done', {method: 'POST', body: JSON.stringify({id: ask.id, ...reply})})
    }
}

const asked = new Map(), waiting = new Map(), seen = new Map()
/** Runs `does` in the page of a window, once it's there. */
async function on(label, does, arg, ms = 25000) {
    const question = {id: crypto.randomUUID(), code: does.toString(), arg}, answer = Promise.withResolvers()
    asked.set(label, [...asked.get(label) ?? [], question])
    waiting.set(question.id, answer)
    const late = setTimeout(() => answer.resolve({error: `no answer from ${label}; here: ${[...seen].filter(([, at]) => Date.now() - at < 3000).map(([name]) => name)}`}), ms)
    const {value, error} = await answer.promise
    clearTimeout(late)
    asked.set(label, (asked.get(label) ?? []).filter(other => other !== question))
    if (error) throw new Error(`${label}: ${error}\n    in ${question.code.replace(/\s+/g, ' ').slice(0, 140)}`)
    return value
}
const types = {'.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml'}
const server = createServer(async (req, res) => {
    const {pathname, searchParams} = new URL(req.url, origin)
    if (`http://${req.headers.host}` !== origin) return res.writeHead(403).end()
    if (pathname === '/next') {
        const label = searchParams.get('label')
        seen.set(label, Date.now())
        return res.end(JSON.stringify(asked.get(label)?.shift() ?? null))
    }
    if (pathname === '/done') {
        let body = ''
        for await (const chunk of req) body += chunk
        const {id, ...reply} = JSON.parse(body)
        waiting.get(id)?.resolve(reply)
        waiting.delete(id)
        return res.end()
    }
    const file = resolve(site, '.' + (extname(pathname) ? pathname : '/index.html')), type = types[extname(file)]
    if (!file.startsWith(site + sep) || !type || !existsSync(file)) return res.writeHead(404).end()
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', 'no-store')
    if (type === 'text/html') return res.end(read(file).replace('</body>', () => `<script type="module">(${listener})()</script></body>`))
    res.end(readFileSync(file))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = `http://127.0.0.1:${server.address().port}`

// ---- The computer.

const {sys, binary: driver, close} = drive(lab)
const press = async (...combos) => { for (const combo of combos) { await sys('key', {key: combo}); await pause(60) } }
const type = word => press(...word.split('').map(letter => letter === ' ' ? 'space' : letter))
async function shot(name) {
    const file = join(shots, `${process.platform}-${String(++shot.count).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.png`)
    await sys('shot', {file}).catch(error => console.log('no picture:', error.message.slice(0, 120)))
}
shot.count = 0
/** Where an element is on the screen, as the system counts. */
async function spot(label, selector) {
    const at = await on(label, async ({win, find, pause}, selector) => {
        find(selector).scrollIntoView({block: 'center'})
        await pause(200)
        const box = find(selector).getBoundingClientRect(), scale = await win.scaleFactor(), {x, y} = await win.innerPosition(), {height} = await win.innerSize()
        return {x, y, scale, left: box.left + box.width / 2, top: box.top + box.height / 2 + height / scale - innerHeight}
    }, selector)
    return mac ? {x: at.x / at.scale + at.left, y: at.y / at.scale + at.top} : {x: Math.round(at.x + at.left * at.scale), y: Math.round(at.y + at.top * at.scale)}
}
const click = async (label, selector) => sys('click', await spot(label, selector))

/** Another app, with a page to write in. */
let other
const script = join(lab, 'other.txt'), written = () => existsSync(script) ? read(script) : ''
async function stage(whole) {
    other?.kill()
    rmSync(script, {force: true})
    if (linux) await pause(300)
    other = mac ? spawn(driver, ['stage', script]) : windows ? spawn('pwsh', ['-NoProfile', '-File', join(here, 'driver.ps1'), '-Stage', script, ...whole ? ['-Whole'] : []])
        : spawn('xterm', ['-T', 'Stage', '-geometry', '60x10+120+840', '-e', 'bash', '-c', `while IFS= read -rn1 letter; do printf %s "\${letter:- }" >> '${script}'; done`])
    other.on('error', error => console.log('the other app:', error.message))
    const at = (await until(async () => { const found = await sys('windows', {pid: other.pid}); return found.length && found }, 'the other app'))[0]
    if (whole && mac) {
        await pause(700)
        other.kill('SIGUSR1')
        await until(async () => (await sys('windows', {pid: other.pid})).some(w => w.y === 0 && w.h > 700), 'the other app in full screen')
        await pause(1500)
    }
    if (whole && linux) await run('wmctrl', '-r', 'Stage', '-b', 'add,fullscreen')
    if (!whole || !mac) await sys('click', {x: Math.round(at.x + Math.min(at.w, 600) / 2), y: Math.round(at.y + Math.min(at.h, 400) / 2)})
    await until(async () => await sys('front') === other.pid, 'the other app in front')
    await type('a')
    await until(() => written().includes('a'), 'the other app hears the keys')
}

// ---- Vertex.

let app, pid
const alive = () => { try { return process.kill(pid, 0) } catch { return false } }
async function start(...args) {
    app = spawn(binary, args, {cwd: lab, stdio: 'inherit'})
    pid = app.pid
    app.on('exit', (code, signal) => console.log(`Vertex ended: ${signal ?? code}`))
}
const mine = async () => (await sys('windows', {pid})).filter(w => w.minimized || (w.w > 100 && w.h > 60))
const scaled = w => Math.abs(w.w - WIDTH * (w.dpi ?? 96) / 96) < 24
const palette = async () => (await mine()).find(scaled)
const open = label => on(label, () => true)
const windowed = async () => (await mine()).filter(w => !scaled(w))
async function shown(name) {
    await until(palette, `${name}: the palette on the screen`)
    await until(() => on('desktop', ({find}) => document.hasFocus() && document.activeElement === find('[data-part=palette] input')), `${name}: the palette has the keyboard`)
}
const gone = name => until(async () => !await palette(), `${name}: the palette is gone`)
const typed = () => on('desktop', ({find}) => find('[data-part=palette] input').value)
const ask = request => on('main', ({invoke}, request) => void invoke('window_open', {request}), request)

const results = []
async function test(name, does) {
    const from = Date.now()
    try {
        // A system that never answers says so, and the next test gets its turn.
        const said = await Promise.race([does(), pause(120000).then(() => { throw new Error('no end to it after two minutes') })])
        results.push({name, ok: true, said})
        console.log(`PASS ${name} (${Date.now() - from} ms)`, said ?? '')
    } catch (error) {
        results.push({name, ok: false, said: error.message})
        console.log(`::error::FAIL ${name}: ${error.message}`)
        await shot(`failed ${name}`)
        console.log('  in front:', await sys('front').catch(String), 'Vertex:', pid, alive(), JSON.stringify(await sys('windows', {pid}).catch(String)))
    }
}

/** The palette with real keys over what's in front, which goes on afterwards as if nothing had been. */
async function over(name) {
    const before = written()
    await press(keys)
    await shown(name)
    const front = await sys('front')
    if (mac) assert.equal(front, other.pid, 'Vertex came forward with its palette')
    await type('ferry')
    await until(async () => await typed() === 'ferry', `${name}: what's typed is in the palette, which has “${await typed()}”`)
    await until(() => on('desktop', ({all}) => all('[role=option]').length > 0), `${name}: finds something`)
    await shot(name)
    const at = await palette()
    await press('escape')
    await gone(name)
    await until(async () => await sys('front') === other.pid, `${name}: the other app is in front again`)
    await type('on')
    await until(() => written() === before + 'on', `${name}: the other app has “${written()}”`)
    return `${at.w}×${at.h} at ${at.x},${at.y}`
}

async function overOtherApps() {
    // Two displays side by side, before Vertex asks what there is.
    if (linux) {
        await quietly('xrandr', '--addmode', 'DUMMY1', '1920x1080')
        console.log(await quietly('xrandr', '--output', 'DUMMY1', '--mode', '1920x1080', '--right-of', 'DUMMY0'), await run('xrandr', '--listmonitors'), (await run('xrandr')).split('\n').filter(line => / connected|DUMMY1/.test(line)))
    }
    await start()
    await open('main')
    await pause(4000) // The palette's page is there for the first press.
    await test('keys over another app', async () => { await stage(); return over('over another app') })
    await test('the same keys close it, and a click elsewhere', async () => {
        await press(keys)
        await shown('again')
        await press(keys)
        await gone('the keys again').catch(async error => { throw new Error(`${error.message}; its page heard ${JSON.stringify(await on('desktop', () => window.heard.slice(-8)))}`) })
        await press(keys)
        await shown('a third time')
        const at = (await sys('windows', {pid: other.pid}))[0]
        await sys('click', {x: at.x + 60, y: at.y + at.h - 20})
        await gone('a click elsewhere')
        await until(async () => await sys('front') === other.pid, 'the other app is in front')
    })
    await test('keys over an app in full screen', async () => { await stage(true); return over('over full screen') })
    await test('on the display with the pointer', async () => {
        await stage()
        let displays
        if (mac) displays = await sys('display', {on: true})
        else if (linux) displays = [...(await run('xrandr', '--listmonitors')).matchAll(/ (\d+)\/\d+x(\d+)\/\d+\+(\d+)\+(\d+)/g)].map(([, w, h, x, y], i) => ({x: +x, y: +y, w: +w, h: +h, second: i > 0}))
        else return 'not tried: this Windows has one display and no way to add one'
        if (!displays.some?.(d => d.second)) return `not tried: no second display here (${JSON.stringify(displays)})`
        const places = []
        for (const display of [displays.find(d => d.second), displays.find(d => !d.second)]) {
            await sys('move', {x: display.x + 300, y: display.y + 300})
            await pause(400)
            await press(keys)
            await shown('on a display')
            await pause(300)
            const at = await palette()
            assert(at.x >= display.x && at.x + at.w <= display.x + display.w && at.y >= display.y && at.y + at.h <= display.y + display.h, `at ${JSON.stringify(at)}, not on ${JSON.stringify(display)}`)
            assert(Math.abs(at.x + at.w / 2 - display.x - display.w / 2) < 20, `not in the middle: ${JSON.stringify(at)} on ${JSON.stringify(display)}`)
            await shot(`on display ${display.x}`)
            await press('escape')
            await gone('on a display')
            places.push(`${at.x},${at.y}`)
        }
        if (mac) await sys('display', {on: false})
        return places.join(' and ')
    })
    await test('a workspace opens from it, in front', async () => {
        await pause(800)
        await press(keys)
        await shown('to open')
        await type('estu')
        await until(() => on('desktop', ({find, text}) => text(find('[aria-selected=true][role=option]'))?.startsWith('Estuary')), 'Estuary found')
        await press('enter')
        await gone('Estuary chosen')
        await on('session-estuary', ({find, until}) => until(() => document.hasFocus() && find('.cm-content')?.innerText.includes('brass bell'), 'Estuary with the keyboard'))
        assert.equal(await sys('front'), pid, 'Vertex isn\'t in front')
        await shot('a workspace')
    })
}

const state = (label = 'session-estuary') => on(label, async ({win}) => {
    const {x, y} = await win.outerPosition(), {width, height} = await win.outerSize()
    return {x, y, width, height, maximized: await win.isMaximized(), fullscreen: await win.isFullscreen(), scale: await win.scaleFactor()}
})
/** Its caption's button, where the system has it. */
async function light(name, more) {
    const window = (await windowed()).find(w => !w.minimized && w.h > 200)
    assert(window, 'a window with buttons')
    const from = {close: 14, minimize: 34, maximize: 54}, back = {close: 23, maximize: 69, minimize: 115}, k = (window.dpi ?? 96) / 96
    const at = mac ? {x: window.x + from[name], y: window.y + 21} : {x: Math.round(window.x + window.w - back[name] * k), y: Math.round(window.y + 24 * k)}
    await sys('click', {...at, ...more})
}
/** macOS lets scripts click its own Dock and menus. */
const mouse = line => run('osascript', '-e', `tell application "System Events" to ${line}`)
const dock = () => mouse('tell process "Dock" to click (first UI element of list 1 whose name is "Vertex")')
async function windowButtons() {
    const normal = async () => { const now = await state(); return !now.maximized && !now.fullscreen && now }
    await test(mac ? 'the green button: full screen and back' : 'the maximize button and back', async () => {
        const before = await normal()
        await light('maximize')
        const now = await until(async () => { const now = await state(); return (mac ? now.fullscreen : now.maximized) && now }, 'it fills the screen')
        await pause(1500)
        await shot('filled')
        if (mac) await press('ctrl+cmd+f')
        else await light('maximize')
        const after = await until(normal, 'it is as before')
        await pause(1500)
        assert.deepEqual([after.width, after.height], [before.width, before.height])
        return `${before.width}×${before.height} → ${now.width}×${now.height} → ${after.width}×${after.height}`
    })
    await test('the minimize button, and back', async () => {
        const count = (await windowed()).length
        await light('minimize')
        await until(async () => mac ? (await windowed()).length < count : (await windowed()).some(w => w.minimized && /Estuary/.test(w.title)), 'minimized')
        await pause(800)
        await shot('minimized')
        if (mac) await dock()
        else if (linux) await run('wmctrl', '-i', '-a', (await windowed()).find(w => w.minimized).window)
        else {
            const bar = await sys('named', {pattern: '^Vertex'})
            console.log('in the taskbar:', JSON.stringify(bar))
            await sys('click', bar.find(el => /Taskbar|TaskListButton/i.test(el.class)) ?? bar[0])
        }
        await until(async () => (await windowed()).some(w => !w.minimized && /Estuary/.test(w.title)) && await sys('front') === pid, 'back, in front')
        await pause(800)
        await press(`${mod}+p`)
        await until(() => on('session-estuary', ({find}) => !!find('[data-part=palette]')), 'it hears the keys')
        await press('escape')
        await pause(800)
    })
    await test('every edge and corner resizes', async () => {
        const window = async () => (await windowed()).find(w => w.h > 200 && !w.minimized)
        const said = []
        const k = (await state()).scale, pull = Math.round(40 * (mac ? 1 : k))
        for (const [name, across, down] of [['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1], ['top left', -1, -1], ['top right', 1, -1], ['bottom left', -1, 1], ['bottom right', 1, 1]]) {
            // Away from the screen's edges first.
            await on('session-estuary', async ({win}) => { await win.setSize(new window.__TAURI__.window.LogicalSize(800, 520)); await win.center() })
            await pause(600)
            const a = await window(), edge = mac ? 0 : 2
            const x = across < 0 ? a.x + edge : across > 0 ? a.x + a.w - edge - 1 : a.x + a.w / 2
            const y = down < 0 ? a.y + edge : down > 0 ? a.y + a.h - edge - 1 : a.y + a.h * .6
            await sys('drag', {x: Math.round(x), y: Math.round(y), dx: across * pull, dy: down * pull})
            await pause(400)
            const b = await window(), grew = [b.w - a.w, b.h - a.h]
            said.push(`${name} ${grew}`)
            const fine = (wanted, got) => wanted ? got >= pull * .5 : Math.abs(got) <= 2
            if (!fine(across, grew[0]) || !fine(down, grew[1])) throw new Error(`${name}: grew by ${grew}; before ${JSON.stringify([a.x, a.y, a.w, a.h])}; ${said}`)
        }
        return said.join(' · ')
    })
}

/** ☰ and the shortcuts of what's in it: off macOS the page does both. */
async function menu() {
    const side = () => on('session-estuary', ({find}) => find('[data-part=workspace]').dataset.left)
    await test('files are listed once, also what another app makes', async () => {
        const rows = () => on('session-estuary', ({all, text}) => all('[role=treeitem]').map(text))
        const before = await rows()
        assert.deepEqual(before.length, new Set(before).size, `twice: ${before}`)
        writeFileSync(join(lab, 'Estuary/Drafts/Low tide.md'), '# Low tide\n')
        await until(async () => (await rows()).filter(name => name.startsWith('Low tide')).length === 1, 'a new file')
        const at = await on('session-estuary', ({all, text}) => ['Low tide', 'Glass beach'].map(name => all('[role=treeitem]').find(el => text(el).startsWith(name)).getAttribute('aria-level')))
        assert.equal(at[0], at[1], 'it isn\'t beside the others of its folder')
        renameSync(join(lab, 'Estuary/Drafts/Low tide.md'), join(lab, 'Estuary/Drafts/Slack water.md'))
        await until(async () => { const now = await rows(); return !now.some(name => name.startsWith('Low tide')) && now.filter(name => name.startsWith('Slack water')).length === 1 }, 'renamed by another app')
        return (await rows()).join(' · ')
    })
    if (mac) return
    await test('the menu, with the mouse', async () => {
        const before = await side()
        const pick = async name => {
            await on('session-estuary', async ({all, text, until}, name) => {
                await until(() => all('[role=menuitem]').some(el => text(el).startsWith(name)), name)
                document.querySelector('[data-picked]')?.removeAttribute('data-picked')
                all('[role=menuitem]').find(el => text(el).startsWith(name)).dataset.picked = ''
            }, name)
            await click('session-estuary', '[data-picked]')
        }
        await click('session-estuary', '.cm-content .cm-line')
        await click('session-estuary', '[data-part=window-menu]')
        await pick('View')
        await pause(500)
        await shot('the menu')
        const said = await on('session-estuary', ({all, text}) => all('[role=menuitem]').map(text).join(' · '))
        await pick('Toggle Left')
        await until(async () => await side() !== before, 'the left side toggled')
        await until(() => on('session-estuary', ({find}) => document.activeElement === find('.cm-content')), 'the keyboard is back in the note')
        return said
    })
    await test('the keys of what\'s in the menu', async () => {
        await pause(600)
        const before = await side()
        await press('ctrl+\\')
        await until(async () => await side() !== before, 'Ctrl+\\')
        if (before === 'true') await press('ctrl+\\')
        await press('f11')
        await until(async () => (await state()).fullscreen, 'F11')
        await pause(1000)
        await shot('full screen')
        await press('f11')
        await until(async () => !(await state()).fullscreen, 'F11 again')
        await pause(800)
        await press('ctrl+,')
        await on('settings', ({until, find}) => until(() => document.hasFocus() && find('[data-settings-nav]'), 'Settings'))
        await pause(1200)
        await shot('Settings')
        await press('ctrl+alt+w')
        await until(async () => !(await windowed()).some(w => /Settings/.test(w.title)), 'Settings closed by its keys')
    })
}

/** Pictures of the header where it's tight. Nothing of the page may lie under the window's own buttons. */
async function header() {
    if (mac) return
    const change = with_ => on('session-estuary', async ({invoke}, with_) => {
        const settings = await invoke('settings_get')
        await invoke('settings_set', {settings: {...settings, ...with_, viewConfig: {...settings.viewConfig, ...with_.viewConfig}}})
    }, with_)
    const size = (label, width, height) => on(label, ({win}, [w, h]) => win.setSize(new window.__TAURI__.window.LogicalSize(w, h)), [width, height])
    const clear = label => on(label, ({all}) => {
        const own = all('[data-part=window-buttons], [data-part=window-menu]').map(el => el.getBoundingClientRect())
        return all('button, input, h1, [data-part=tab-list]').filter(el => !el.parentElement.closest('[data-part=window-buttons], [data-part=window-menu], [data-part=tab-list]') && !el.matches('[data-part=window-menu]') && el.checkVisibility({opacityProperty: true}))
            .filter(el => { const a = el.getBoundingClientRect(); return a.width && a.right > 0 && a.left < innerWidth && own.some(b => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1) }).map(el => el.ariaLabel || el.innerText.slice(0, 40) || el.dataset.part)
    })
    const look = async (label, name) => {
        await pause(900)
        await shot(name)
        assert.deepEqual(await clear(label), [], `${name}: under the window's buttons`)
    }
    await test('nothing lies under the window\'s buttons', async () => {
        await press('ctrl+shift+\\')
        await look('session-estuary', 'both sides')
        await size('session-estuary', 640, 480)
        await look('session-estuary', 'small')
        await size('session-estuary', 900, 600)
        await change({viewConfig: {panels: {style: 'strip'}}})
        await look('session-estuary', 'strips')
        await press('ctrl+shift+\\', 'ctrl+\\')
        await look('session-estuary', 'strips alone')
        await press('ctrl+\\')
        await change({viewConfig: {panels: {style: 'buttons'}}, themeConfig: {colorMode: 'light'}})
        await look('session-estuary', 'by day')
        for (const request of [{kind: 'settings', path: '/settings/theme'}, {kind: 'about'}]) {
            await on('session-estuary', ({invoke}, request) => void invoke('window_open', {request}), request)
            await on(request.kind, ({until}) => until(() => document.hasFocus(), 'in front'))
            await pause(1200)
            await look(request.kind, request.kind)
            if (request.kind === 'settings') {
                await size('settings', 560, 560)
                await look('settings', 'settings small')
            }
            await on(request.kind, ({win}) => void win.close())
            await pause(700)
        }
        await change({themeConfig: {colorMode: 'dark'}})
        await pause(1000) // The old colours fade away over the page.
    })
}

async function keyboards() {
    const note = () => on('session-estuary', ({find}) => find('.cm-content').innerText)
    const focus = async () => {
        await on('session-estuary', ({find}) => find('.cm-content').focus())
        await click('session-estuary', '.cm-content .cm-line')
        await pause(200)
    }
    // `[` on a US keyboard is ü on a German one; AltGr+Q is @ there, and never a shortcut.
    await test('a German keyboard', async () => {
        await focus()
        if (mac) assert.equal((await sys('input', {name: 'com.apple.keylayout.German'})).now, 'com.apple.keylayout.German')
        else await sys('layout', {name: windows ? '00000407' : 'de'})
        await pause(600)
        const tabs = await on('session-estuary', ({all}) => all('[data-part=tab]').length)
        await press('[', 'y')
        await press(mac ? 'alt+l' : 'altgr+q')
        await until(async () => /(üz|[üz]{2})@/.test(await note()), `üz@ in the note: ${(await note()).slice(0, 80)}`).catch(async error => {
            throw new Error(`${error.message}; heard ${JSON.stringify(await on('session-estuary', () => window.heard.slice(-12)))}`)
        })
        assert.equal(await on('session-estuary', ({all}) => all('[data-part=tab]').length), tabs)
        await press(`${mod}+y`) // The key that says Z there.
        await until(async () => !(await note()).includes('@'), 'Undo on the key that says Z')
        await shot('German')
    })
    if (mac) await sys('input', {name: 'com.apple.keylayout.US'})
    else await sys('layout', {name: windows ? '00000409' : 'us'})
    await pause(500)
    if (mac) await test('writing Chinese with Pinyin', async () => {
        // An app hears of another input source when it comes to the front.
        await stage()
        for (const name of ['com.apple.inputmethod.SCIM', 'com.apple.inputmethod.SCIM.ITABC']) console.log(name, JSON.stringify(await sys('input', {name})))
        await pause(3000)
        await type('nihao')
        await pause(800)
        await press('space')
        await pause(800)
        console.log('another app, with Pinyin, got:', written())
        await dock()
        await focus()
        await pause(1500)
        await on('session-estuary', () => { window.heard.length = 0 })
        await type('nihao')
        await pause(1200)
        await shot('Pinyin in a note')
        const events = await on('session-estuary', () => window.heard)
        assert(events.some(([type]) => type === 'compositionstart'), `nothing was composed: ${JSON.stringify(events)}`)
        await press('space')
        await until(async () => (await note()).includes('你好'), '你好 in the note')
        // In Vertex's palette: Escape drops the letters first, and only then closes it. Enter keeps them.
        await press('cmd+p')
        const field = () => on('session-estuary', ({find}) => find('[data-part=palette] input')?.value ?? null)
        await until(async () => await field() === '', 'the palette')
        await type('ni')
        await until(async () => await field(), 'letters being composed')
        await press('escape')
        await pause(500)
        assert.equal(await field(), '', 'Escape closed the palette or left the letters')
        await type('ni')
        await pause(600)
        await press('enter')
        await pause(600)
        assert.equal(await field(), 'ni', 'Enter did something else than keep the letters')
        await press('escape')
        await until(async () => await field() === null, 'Escape closes it')
        // The same in the palette over other apps.
        await press(keys)
        await shown('with Pinyin')
        await type('chuan')
        await pause(600)
        await shot('Pinyin in the palette')
        await press('escape')
        await pause(600)
        assert(await palette(), 'Escape closed the palette over other apps while composing')
        assert.equal(await typed(), '')
        await press('escape')
        await gone('with Pinyin')
    })
    if (mac) console.log(JSON.stringify(await sys('input', {name: 'com.apple.keylayout.US'})))
}

/** The ways back from no window at all: the Dock's icon or the tray's, a second start, a file. */
async function background() {
    const quiet = async name => {
        await until(async () => !(await mine()).length, `${name}: no window left`)
        await pause(1200)
        assert(alive(), `${name}: Vertex quit`)
    }
    const shut = async name => {
        for (let i = 0; i < 6 && (await windowed()).length; i++) { await light('close'); await pause(1200) }
        await quiet(name)
    }
    await test('the close button, down to no window', () => shut('the last window closed'))
    await shot('no window')
    /** Windows tells where its tray's icons are. */
    const tray = async () => {
        if (windows) {
            let found = (await sys('named', {pattern: '^Vertex'}))[0]
            if (!found) {
                const more = (await sys('named', {pattern: 'hidden icons'}))[0]
                assert(more, `no tray: ${JSON.stringify(await sys('named', {pattern: '.'}))}`)
                await sys('click', more)
                await pause(1200)
                found = (await sys('named', {pattern: '^Vertex'}))[0]
            }
            assert(found, `no icon: ${JSON.stringify(await sys('named', {pattern: '.'}))}`)
            return sys('click', found)
        }
        const items = await run('gdbus', 'call', '--session', '--dest', 'org.kde.StatusNotifierWatcher', '--object-path', '/StatusNotifierWatcher', '--method', 'org.freedesktop.DBus.Properties.Get', 'org.kde.StatusNotifierWatcher', 'RegisteredStatusNotifierItems')
        assert(/StatusNotifierItem|ayatana|appindicator/i.test(items), `no icon: ${items}`)
        const panel = (await run('xwininfo', '-root', '-tree')).split('\n').find(line => /xfce4-panel/.test(line) && /\d{2,}x\d{2,}\+/.test(line))
        console.log('the panel:', panel?.trim(), items)
        return items
    }
    await test(mac ? 'the Dock\'s icon opens Home' : 'the tray\'s icon opens Home', async () => {
        if (mac) await dock()
        else if (linux) return `in the tray: ${await tray()}`
        else await tray()
        await home('the icon')
        assert.equal((await windowed()).length, 1, 'more than Home')
        await shot('the icon')
        await shut('Home closed')
    })
    if (mac) await test('the menu bar with no window', async () => {
        const items = await mouse('get name of every menu item of menu 1 of menu bar item 2 of menu bar 1 of process "Vertex"')
        assert.match(items, /Open Vertex.*Settings….*Quit Vertex/)
        await mouse('click menu item "Settings…" of menu 1 of menu bar item 2 of menu bar 1 of process "Vertex"')
        await on('settings', ({until, all}) => until(() => all('[data-settings-nav] a').length, 'Settings'))
        await shut('Settings closed')
        return items
    })
    await test('a second start opens Home and quits', async () => {
        const second = spawn(binary, [], {cwd: lab, stdio: 'inherit'})
        const [code] = await once(second, 'exit')
        assert.equal(code, 0)
        await home('a second start')
        await shut('Home closed')
    })
    await test('a file from outside opens', async () => {
        const file = join(lab, 'Estuary/Drafts/Glass beach.md')
        if (mac) await run('open', '-a', bundle, file)
        else await once(spawn(binary, [file], {cwd: lab, stdio: 'inherit'}), 'exit')
        await until(async () => (await windowed()).length, 'its window')
        await pause(3000)
        await shot('a file')
        await shut('the file closed')
    })
    await test('the keys work with no window', async () => {
        await stage()
        return over('with no window')
    })
}

async function home(name) {
    await open('main')
    await until(async () => (await windowed()).length, `${name}: Home`)
    await until(async () => await sys('front') === pid, `${name}: in front`)
}

async function login() {
    const agent = join(homedir(), 'Library/LaunchAgents', `${id}.plist`), run_ = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', desktop = join(homedir(), '.config/autostart/Vertex.desktop')
    const item = async () => mac ? existsSync(agent) && read(agent) : windows ? (await quietly('reg', 'query', run_, '/v', 'Vertex')) : existsSync(desktop) && read(desktop)
    const isOn = () => on('settings', ({find}) => find('[data-open-at-login]').getAttribute('aria-checked') === 'true')
    const general = async () => {
        await once(spawn(binary, [], {cwd: lab, stdio: 'inherit'}), 'exit')
        await home('to open Settings')
        await pause(1500)
        await ask({kind: 'settings', path: '/settings/general'})
        await on('settings', ({until, find}) => until(() => find('[data-open-at-login]') && !find('[data-open-at-login]').closest('fieldset:disabled'), 'the switch'))
        await pause(800)
    }
    await test('Open at login, switched on with the mouse', async () => {
        await general()
        assert(!await item(), 'there before it was switched on')
        await click('settings', '[data-open-at-login]')
        const has = await until(item, 'the system has it')
        await until(isOn, 'the switch is on')
        await shot('at login')
        return has.replace(/\s+/g, ' ')
    })
    await test('a workspace is open when the user logs out', async () => {
        await ask({kind: 'session', uuid: 'estuary', title: 'Estuary'})
        await on('session-estuary', ({find, until}) => until(() => find('.cm-content'), 'Estuary'))
        await on('session-estuary', ({invoke}) => void invoke('quit_app'))
        await until(() => !alive(), 'quit')
    })
    await test('the keys do nothing once Vertex has quit', async () => {
        await stage()
        await press(keys)
        await pause(1000)
        assert.equal(await sys('front'), other.pid)
    })
    await test('a login starts it with no window, and the keys work', async () => {
        const process_ = async () => windows ? Number((await quietly('pwsh', '-NoProfile', '-Command', '(Get-Process Vertex -ErrorAction SilentlyContinue).Id')).split('\n')[0]) : Number((await quietly('pgrep', '-f', `^${binary}`)).split('\n')[0])
        assert(!await process_(), 'still running')
        // What the system does when someone logs in: launchd loads the agent, Explorer runs what's under Run, the
        // session starts what's in autostart.
        if (mac) await run('launchctl', 'bootstrap', `gui/${process.getuid()}`, agent)
        else if (windows) {
            other.kill()
            // Explorer runs them once a session, unless it forgets that it did.
            for (let i = 0; i < 3 && !await process_(); i++) {
                await run('pwsh', '-NoProfile', '-Command', `Stop-Process -Name explorer -Force; Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\SessionInfo -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item "$($_.PSPath)\\RunStuffHasBeenRun" -ErrorAction SilentlyContinue }; Start-Sleep 3; if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) { Start-Process explorer }`)
                await until(process_, 'Explorer', 20000).catch(() => {})
            }
        } else await session.again()
        pid = await until(process_, 'the system started Vertex', 60000)
        const command = windows ? await quietly('pwsh', '-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`) : await run('ps', '-o', 'args=', '-p', String(pid))
        assert(command.includes('--background'), `started as ${command}`)
        await pause(6000)
        assert.deepEqual(await mine(), [], 'a window came at login')
        await shot('after the login')
        if (windows) await press('win+m') // A development build brings a console window.
        await stage()
        await over('after a login')
        return command
    })
    await test('opening Vertex brings the workspace back', async () => {
        await once(spawn(binary, [], {cwd: lab, stdio: 'inherit'}), 'exit')
        await on('session-estuary', ({find, until}) => until(() => find('.cm-content'), 'Estuary again'), undefined, 40000)
        await shot('brought back')
    })
    await test('switched off, nothing of it is left', async () => {
        await general()
        await until(isOn, 'it says what the system has')
        await click('settings', '[data-open-at-login]')
        await until(async () => !await item(), 'gone from the system')
        await until(async () => !await isOn(), 'the switch is off')
    })
}

// A Linux desktop of its own: window manager, panel with a tray, and a session that starts what's in autostart.
const session = {
    async start() {
        this.shell = spawn('xfce4-session', [], {stdio: ['ignore', 'ignore', 'ignore']})
        await until(async () => /window id #/.test(await quietly('xprop', '-root', '_NET_SUPPORTING_WM_CHECK')) && await quietly('pgrep', '-x', 'xfce4-panel'), 'the desktop', 40000)
        await pause(4000)
    },
    async again() {
        other?.kill()
        await quietly('xfce4-session-logout', '--logout', '--fast')
        await Promise.race([once(this.shell, 'exit'), pause(15000)])
        if (this.shell.exitCode === null) throw new Error('the session didn\'t end')
        await pause(1500)
        await this.start()
    },
}

try {
    process.env.NUXT_TELEMETRY_DISABLED = '1'
    build(origin)
    settle()
    if (linux) await session.start()
    // Away with the window GitHub's own program is in: a new one would open behind it.
    if (windows) await press('win+m')
    if (mac) console.log('allowed:', JSON.stringify(await sys('may')))
    await shot('the desktop')
    // PARTS=overOtherApps,header: only those. The first opens the workspace the others need.
    for (const part of [overOtherApps, menu, header, windowButtons, keyboards, background, login].filter(part => !process.env.PARTS || process.env.PARTS.split(',').includes(part.name))) {
        console.log(`\n== ${part.name}`)
        await part().catch(error => { results.push({name: part.name, ok: false, said: error.message}); console.log(`::error::${part.name} stopped: ${error.stack}`) })
    }
} finally {
    other?.kill()
    if (pid && alive()) process.kill(pid, 'SIGKILL')
    close()
    session.shell?.kill()
    server.close()
    console.log('\n' + results.map(({name, ok, said}) => `${ok ? 'pass' : 'FAIL'}  ${name}${said ? `: ${String(said).slice(0, 300)}` : ''}`).join('\n'))
    rmSync(data, {recursive: true, force: true, maxRetries: 5})
}
process.exit(results.every(r => r.ok) ? 0 : 1)
