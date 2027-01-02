// Served only in the disposable app. Exercise the shipped routes, grants and native window-state plugin.
const {core, window: windows} = window.__TAURI__
const win = windows.getCurrentWindow()
const {label} = win
const mac = navigator.platform.startsWith('Mac')
const find = selector => document.querySelector(selector)
const report = info => fetch('/probe', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({label, ...info})}).then(r => r.text())
const open = request => core.invoke('plugin:vertex|window_open', {request})
const check = (ok, message) => { if (!ok) throw new Error(message) }
const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
async function until(test, message) {
    const start = performance.now()
    while (!await test()) {
        check(performance.now() - start < 15000, `${message}: ${document.body.innerText.slice(0, 160)}`)
        await new Promise(resolve => setTimeout(resolve, 40))
    }
}

async function visit(request, child) {
    await open(request)
    await until(async () => !(await windows.getAllWindows()).some(w => w.label === child), `waiting for ${child}`)
}

// Find a continuous band of real direct hits, not an ancestor that merely carries the attribute.
function grip() {
    const handle = find('[data-window-grip]')
    if (handle) {
        const rect = handle.getBoundingClientRect()
        const x = Math.round(rect.left + rect.width / 2), y = Math.round(rect.top + rect.height / 2)
        check([-23, 0, 23].every(dx => document.elementFromPoint(x + dx, y) === handle), 'tab strip obscures grip')
        return [x, y]
    }
    for (const y of [22, 14, 32]) {
        let length = 0
        for (let x = innerWidth - 1; x >= 80; x -= 2) {
            const target = document.elementFromPoint(x, y)
            length = target?.matches('[data-tauri-drag-region=""], [data-tauri-drag-region="deep"]') ? length + 2 : 0
            if (length >= 48) return [x + 24, y]
        }
    }
    throw new Error(`Nothing free to drag the window by at ${innerWidth} × ${innerHeight}`)
}

async function inspect(scenario) {
    await frame()
    const bare = label.includes(':bare:')
    const decorated = await win.isDecorated()
    check(decorated === mac, `unexpected frame: ${decorated}`)
    check(!find('[data-tauri-decorum-tb]'), 'an overlay covers the app')
    const point = bare ? undefined : grip()
    await report({scenario, decorated, grip: point, width: innerWidth, height: innerHeight, scale: await win.scaleFactor()})
    return point
}

// Exercise Tauri's installed drag.js hit test, not a copy. Only the second press: a first press
// on a grip would start an OS drag without a real mouse-up. Native input is a separate check.
function secondPress([clientX, clientY]) {
    const el = document.elementFromPoint(clientX, clientY)
    const event = {clientX, clientY, bubbles: true, cancelable: true, detail: 2}
    el.dispatchEvent(new MouseEvent('mousedown', event))
    el.dispatchEvent(new MouseEvent('mouseup', event))
}

async function zoom() {
    if (!mac) return win.toggleMaximize()
    // macOS doesn't cancel mousedown. The native zoom state after mouseup is the assertion.
    secondPress(grip())
}

async function webviewDrags(tab, file) {
    const before = await win.outerPosition()
    for (const [point, dx, dy] of [[tab, 48, 0], [file, 0, 55]]) {
        secondPress(point)
        const [x, y] = point
        const send = (type, clientX, clientY, buttons) => document.elementFromPoint(clientX, clientY)
            .dispatchEvent(new PointerEvent(type, {bubbles: true, clientX, clientY, buttons, pointerType: 'mouse'}))
        send('pointerdown', x, y, 1)
        send('pointermove', x + dx, y + dy, 1)
        await frame()
        send('pointerup', x + dx, y + dy, 0)
        const after = await win.outerPosition()
        check(before.x === after.x && before.y === after.y && !await win.isMaximized(), `press at ${point} moved the window`)
        await report({scenario: point === tab ? 'tab (webview)' : 'Files (webview)', before, after})
    }
}

async function workspace() {
    await until(() => find('.cm-content') && find('[data-tauri-drag-region="false"] button'), 'restored tab strip')
    check(!find('[id$="-sidebar-left"], [id$="-sidebar-right"]'), 'sidebars not collapsed')
    await win.setSize(new windows.LogicalSize(720, 480))
    await until(() => Math.abs(innerWidth - 720) < 2, 'narrow window')
    document.documentElement.style.fontSize = '150%'
    await inspect('crowded, sidebars closed, 150% text')
    document.documentElement.style.removeProperty('font-size')
    await frame()
    await zoom()
    await until(() => win.isMaximized(), 'maximize')
    await inspect('maximized')
    await zoom()
    await until(async () => !await win.isMaximized(), 'restore')
    await inspect('restored')
    await win.setSize(new windows.LogicalSize(900, 600))
    await win.center()
    await until(() => find('[data-panel-toggle="left"]:enabled'), 'left sidebar toggle')
    find('[data-panel-toggle="left"]').click()
    await until(() => find('[data-grab]'), 'Files')
    for (const id of ['frame', 'bare']) await visit({kind: 'plugin', plugin: 'window-test', id}, `plugin:window-test:${id}:work`)
    await win.setTitle('Vertex UX0')
    await win.setFocus()
    await document.fonts.ready
    const handle = await inspect('crowded with Files')
    const center = r => [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
    const tab = [...document.querySelectorAll('[data-tauri-drag-region="false"] button')].find(button =>
        button.innerText.includes('Note-') && button.contains(document.elementFromPoint(...center(button.getBoundingClientRect()))))
    check(tab, 'no unobstructed tab')
    const grab = find('[data-grab]')
    const row = grab.closest('[data-id]')
    const file = [Math.round(grab.getBoundingClientRect().right + 18), center(row.getBoundingClientRect())[1]]
    check(row.contains(document.elementFromPoint(...file)) && !document.elementFromPoint(...file).closest('[data-grab]'), 'no blank Files target')
    const targets = new Set()
    document.addEventListener('pointerdown', e => {
        if (!e.isTrusted) return
        // Any of them: both lists draw theirs again meanwhile.
        for (const {dataset} of e.composedPath()) {
            if (dataset?.part === 'tab') targets.add('tab')
            if (dataset?.id) targets.add('file')
        }
    }, true)
    const point = center(tab.getBoundingClientRect())
    const input = await report({tab: point, file, grip: handle, origin: await win.innerPosition(), scale: await win.scaleFactor()})
    if (input === 'passed') check(targets.has('tab') && targets.has('file'), `missed webview input: ${[...targets]}`)
    else await webviewDrags(point, file)
    const selected = document.querySelectorAll('[role="treeitem"][aria-selected="true"]').length
    check(selected > 1, 'Files did not box-select rows')
    await report({input, targets: [...targets], selected})
    await core.invoke('plugin:vertex|quit_app')
}

async function run() {
    if (label === 'main') {
        await until(() => find('[data-part=home] button[data-home-action]:enabled'), 'Home')
        await inspect('Home')
        for (const kind of ['settings', 'about']) await visit({kind}, kind)
        for (const uuid of ['empty', 'single']) await visit({kind: 'session', uuid, title: uuid}, `session-${uuid}`)
        return open({kind: 'session', uuid: 'work', title: 'Work'})
    }
    if (label === 'session-work') return workspace()
    if (label.startsWith('plugin:')) {
        await until(() => document.body.innerText.includes('Fixture '), 'plugin view')
        check(!!find('[data-tauri-drag-region]') === label.includes(':frame:'), 'wrong plugin header')
    } else {
        const selector = {settings: '[data-settings-search]', about: 'h1', 'session-single': '.cm-content', 'session-empty': '[data-tauri-drag-region="deep"]'}[label]
        await until(() => find(selector), label)
        if (label === 'settings') {
            await until(async () => Math.abs((await win.innerSize()).width - 800) <= 1, 'restore old window size')
        }
    }
    await inspect(label)
    await win.close()
}
run().catch(error => report({error: `${error} ${error?.stack ?? ''}`}))
