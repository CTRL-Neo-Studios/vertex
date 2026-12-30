// Nuxt client plugin copied only to the disposable --record build.
import {defineNuxtPlugin} from '#app'
import {undo} from '@codemirror/commands'
import {invoke} from '@tauri-apps/api/core'
import {getAllWindows, getCurrentWindow, LogicalSize} from '@tauri-apps/api/window'
import {defaultAppSettings} from '#shared/utils/defaults/apps'
import {commandHandlers} from '~/utils/commands'
import {pluginSession, pluginStates} from '~/utils/plugins/runtime'
import {stateClient} from '~/utils/stateClient'
import home from '~/ux-home'
import filesTrial from '~/ux-files'
import tabsTrial from '~/ux-tabs'
import overlays from '~/ux-overlays'
import savesTrial from '~/ux-saves'
import writingTrial from '~/ux-writing'
import {themes, themeSettings, recovery} from '~/ux-themes'
import runStudio from '~/ux-studio'
import runPackages from '~/ux-packages'
import look from '~/ux-look'
import paletteTrial from '~/ux-palette'
import rest from '~/ux-rest'
import keysTrial from '~/ux-keys'
import motionTrial from '~/ux-motion'

const win = getCurrentWindow()
const root = document.documentElement
const restart = root.dataset.launch === 'restart'
const large = root.hasAttribute('data-large')
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const find = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const part = name => find(`[data-part="${name}"]`)
const control = side => find(`[data-panel-toggle="${side}"]`)
const button = slot => find(`button[data-panel-slot="${slot}"]`)
const editor = () => pluginSession()?.editor.viewOf(pluginSession().tabs.active())
const dirty = () => find('[data-part=tab][data-active=true][data-dirty=true]')
const folder = () => find('[data-key="folder:Drafts"]')
const width = el => Math.round(el?.getBoundingClientRect().width ?? 0)
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
const now = () => performance.now()
const elapsed = start => Math.round(now() - start)
const percentile = values => Math.round([...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1])
const report = info => fetch('/trial', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(info)})
const fail = error => report({error: `${win.label}: ${error} ${error?.stack ?? ''}`})
const key = (key, metaKey = false) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key, metaKey, bubbles: true, cancelable: true}))
/** A real press in this window (`cmd+shift+p`): the page, then the native menu. By the US layout's places. */
const CODES = {a: 0, s: 1, d: 2, f: 3, g: 5, z: 6, c: 8, v: 9, b: 11, w: 13, r: 15, p: 35, l: 37, j: 38, k: 40, f5: 96, escape: 53}
const HELD = {shift: 1 << 17, ctrl: 1 << 18, alt: 1 << 19, cmd: 1 << 20}
async function strike(keys) {
    const held = keys.split('+'), name = held.pop()
    const character = {f5: '\uf708', escape: '\x1b'}[name] ?? (held.includes('shift') ? name.toUpperCase() : name)
    await invoke('strike', {code: CODES[name], typed: character, plain: character, flags: held.reduce((flags, modifier) => flags | HELD[modifier], 0)})
}
function check(ok, message) {
    if (!ok) throw new Error(message)
}
async function until(test, name) {
    const start = now()
    while (!await test()) {
        check(elapsed(start) < 10000, `${name}: ${document.body.innerText.slice(0, 300)}`)
        await frame()
    }
}
async function shot(shot) {
    if (large) return
    await document.fonts.ready
    await frame()
    const result = new Promise(resolve => { window.uxCaptured = resolve })
    await invoke('photograph')
    check(await result, `capture ${shot}`)
    await report({shot, width: innerWidth, height: innerHeight})
}
async function size(w, h) {
    await win.setSize(new LogicalSize(w, h))
    await win.center()
    await until(() => Math.abs(innerWidth - w) <= 1 && Math.abs(innerHeight - h) <= 2, `size ${w}`)
}
function reachable(el) {
    if (!el || el.disabled || el.closest('[inert]')) return false
    const box = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
}
function press(side) {
    const toggle = control(side)
    check(reachable(toggle), `unreachable ${side} toggle`)
    toggle.click()
}
async function settled(side, target) {
    await until(() => target ? part(side)?.dataset.open === 'true' && width(part(side)) === target : !part(side), `${side} → ${target}`)
    await frame()
    check(all(`[data-part=${side}]`).length === Number(!!target) && !document.activeElement.closest('[inert]'), `stale ${side} pane or hidden focus`)
}
async function update(edit) {
    const settings = defaultAppSettings(await stateClient.getSettings())
    edit(settings, settings.viewConfig.panels)
    await stateClient.setSettings(settings)
    await frame()
}

// Same Home-to-Files, palette and CodeMirror samples as UX1.
async function palette() {
    const start = now()
    await strike('cmd+p')
    const input = () => find('[role=dialog] input')
    await until(() => input() && document.activeElement === input(), 'palette focus')
    const focus = elapsed(start)
    const target = input().value === 'Harbour' ? 'Tide' : 'Harbour'
    input().value = target
    input().dispatchEvent(new Event('input', {bubbles: true}))
    await until(() => {
        const notes = all('[role=dialog] [data-section=notes] [role=option]')
        return notes.length === 1 && notes[0].innerText.includes(target) && notes[0].ariaSelected === 'true'
    }, 'filtered file result')
    const result = elapsed(start)
    key('Escape')
    await until(() => !input(), 'palette dismissed')
    return {focus, result}
}

/** Closes at once, also halfway through opening; opens without its content wrapping again on the way. */
async function reverse(side) {
    const widths = [], frames = [], initial = width(part(side)), body = () => part(side)?.querySelector(':scope > [data-slot=body]')
    const intended = width(body())
    const gone = async () => {
        press(side)
        await frame()
        await frame()
        check(!part(side), `${side} took its time to close`)
    }
    await gone()
    press(side)
    for (const start = now(); elapsed(start) < 24;) await frame()
    if (!reduced) check(width(part(side)) > 0 && width(part(side)) < initial, `${side} not opening: ${width(part(side))}`)
    await gone()
    press(side)
    let previous = now()
    for (const start = previous; elapsed(start) < 300;) {
        await frame()
        const current = now()
        frames.push(current - previous)
        previous = current
        widths.push(width(part(side)))
        if (body()) check(width(body()) === intended, `${side} content rewrapped during motion`)
    }
    check(width(part(side)) === initial, `${side} ended at ${width(part(side))}, not ${initial}`)
    return {side, frameP95: percentile(frames), maxFrame: Math.round(Math.max(...frames)), widths}
}

async function writing() {
    const view = editor()
    const session = pluginSession(), id = session.tabs.active()
    const text = view.state.doc.toString(), anchor = text.indexOf('watching a man')
    check(anchor > 0, 'wrong active note')
    view.focus()
    view.dispatch({selection: {anchor}, effects: view.constructor.scrollIntoView(anchor, {y: 'center'})})
    await pause(150)
    const times = [], longTasks = []
    const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
        ? new PerformanceObserver(list => longTasks.push(...list.getEntries().map(entry => entry.duration))) : null
    observer?.observe({type: 'longtask'})
    for (const char of 'quietly ') {
        const start = now()
        view.dispatch({...view.state.replaceSelection(char), userEvent: 'input.type'})
        await frame()
        times.push(elapsed(start))
    }
    const {doc, selection} = view.state
    const top = () => view.coordsAtPos(selection.main.head)?.top
    const before = top()
    check(before > 0 && before < innerHeight && dirty(), 'edit not visible and pending')
    // CodeMirror.hasFocus also requires OS foreground, which an offscreen webview cannot acquire.
    const foreground = document.hasFocus()
    check(document.activeElement === view.contentDOM && view.hasFocus === foreground, 'editor did not take DOM focus')
    const timing = await reverse('left')
    observer?.disconnect()
    const reversalDrift = Math.round(top() - before)
    check(editor() === view && view.state.doc.eq(doc) && view.state.selection.eq(selection), 'reversal lost editor, content or selection')
    check(document.activeElement === view.contentDOM && view.hasFocus === foreground, 'reversal changed editor focus')
    check(Math.abs(reversalDrift) <= 2, `reversal moved the passage ${reversalDrift}px`)
    await report({...timing, foreground, typeP95: percentile(times), reversalDrift, longTasks: observer ? longTasks : 'unsupported'})
    const disk = () => session.files.vault().read('Drafts/The night ferry.md')
    await until(() => !dirty(), 'pending Markdown save')
    check(await disk() === doc.toString() && doc.toString().includes('quietly watching'), 'pending Markdown did not reach disk')
    check(undo(view) && view.state.doc.toString() === text, 'CodeMirror undo history lost')
    await frame()
    await until(() => !dirty(), 'undo autosave')
    check(await disk() === text, 'undo did not reach disk')
    await report(await reverse('right'))
    check(editor() === view && session.tabs.active() === id, 'right pane replaced editor')
}

async function wrapping() {
    await size(900, 600)
    const view = editor()
    const anchor = view.state.doc.toString().indexOf('watching a man')
    view.focus()
    view.dispatch({selection: {anchor, head: anchor + 8}, effects: view.constructor.scrollIntoView(anchor, {y: 'center'})})
    const {selection} = view.state
    const line = () => view.coordsAtPos(selection.main.head)?.top
    const live = document.createElement('style')
    live.textContent = '[data-part=page] {width:100% !important}'
    check(part('page'), 'missing editor page')
    for (const comparison of ['live', 'production']) {
        if (comparison === 'live') document.head.append(live)
        else live.remove()
        await pause(300)
        for (const target of [0, 240]) {
            const before = line(), pageWidths = [], frames = []
            let previous = now()
            const start = previous
            press('left')
            while (elapsed(start) < 330) {
                await frame()
                const current = now()
                frames.push(current - previous)
                previous = current
                pageWidths.push(width(view.contentDOM))
            }
            await settled('left', target)
            const drift = Math.round(line() - before)
            const paper = part('paper')
            await report({comparison, target, pageWidths, distinct: new Set(pageWidths).size, frameP95: percentile(frames), drift,
                before, after: line(), scroll: paper.scrollTop, maxScroll: paper.scrollHeight - paper.clientHeight})
            check(editor() === view && view.state.selection.eq(selection), `${comparison} replaced selection`)
            if (comparison === 'production') {
                check(Math.abs(drift) <= 2 && line() > 0 && line() < innerHeight, `passage moved ${drift}px`)
                check(new Set(pageWidths).size <= 2, `intermediate wrapping: ${pageWidths}`)
            }
        }
    }
}

async function geometry(label) {
    await pause(300)
    const paper = part('paper')
    const active = find('[data-part=tab][data-active=true] button:first-child')
    const pane = paper.getBoundingClientRect(), tab = active.getBoundingClientRect()
    const result = {label, width: innerWidth, height: innerHeight, pane: width(paper), line: width(editor().contentDOM),
        grip: !!document.elementFromPoint(tab.left + tab.width / 2, 3)?.closest('[data-tauri-drag-region=deep]'), tab: reachable(active) && tab.left >= pane.left - 1 && tab.right <= pane.right + 1,
        overflow: paper.scrollWidth - paper.clientWidth}
    await report({geometry: result})
    check(result.grip && result.tab && result.overflow <= 1, `crowded workspace: ${label}`)
    await shot(label)
}
async function surfaces() {
    for (const colorMode of ['light', 'dark']) {
        await update(settings => { settings.themeConfig.colorMode = colorMode })
        await until(() => root.classList.contains('dark') === (colorMode === 'dark'), colorMode)
        for (const [w, h] of [[1440, 900], [720, 480], [900, 600]]) {
            await size(w, h)
            await geometry(`${colorMode}-${w}`)
        }
        for (const [side, state, target] of [['right', 'left', 0], ['left', 'closed', 0], ['right', 'right', 208], ['left', 'both', 240]]) {
            press(side)
            await settled(side, target)
            await pause(240)
            const desk = part('desk'), ground = part('workspace')
            const sheet = desk.querySelector(':scope > [data-slot=body]')
            const style = getComputedStyle(sheet), closed = state === 'closed'
            check((style.backgroundColor === getComputedStyle(ground).backgroundColor) === closed, `wrong ${state} surface`)
            check((style.boxShadow === 'none') === closed, `wrong ${state} elevation`)
            if (closed) check(style.borderRadius === '0px' && width(sheet) === width(ground) && getComputedStyle(desk).padding === '0px', 'edge when closed')
            await shot(`${colorMode}-${state}`)
        }
    }
    await invoke('page_zoom', {factor: 1.25})
    await until(() => Math.abs(innerWidth - 720) <= 1, '125% page zoom')
    await geometry('zoom-125')
    await invoke('page_zoom', {factor: 1})
    await until(() => Math.abs(innerWidth - 900) <= 1, 'reset page zoom')
    await update(settings => { settings.themeConfig.colorMode = 'light' })
}

async function settingsWindow() {
    for (const [name, value] of [['Buttons per row', '2'], ['Left panel buttons', 'Labelled list']]) {
        const trigger = () => find(`[data-settings-label="${name}"] [role=combobox]`)
        await until(trigger, `View: ${name}`)
        trigger().focus()
        key('Enter')
        const option = () => all('[role=option]').find(el => el.textContent.trim() === value)
        await until(option, `${name}: ${value}`)
        option().focus()
        key('Enter')
        await until(() => !option() && trigger()?.textContent.includes(value), `saved ${name}`)
    }
    await win.close()
}
async function navigation() {
    const items = () => all('[data-panel-list=left][data-panel-variant=grid] button[data-panel-slot]')
    const firstRow = () => items().filter(el => el.offsetTop === items()[0].offsetTop).length
    check(firstRow() === 3, 'expected three-column navigation')
    for (const el of items()) {
        check(el.draggable && el.getAttribute('aria-label'), 'missing button name or drag')
        check((getComputedStyle(el).boxShadow !== 'none') === (el.getAttribute('aria-pressed') === 'true'), 'only selected navigation has a ring')
    }
    await invoke('plugin:vertex|window_open', {request: {kind: 'settings', path: '/settings/view'}})
    await until(async () => !(await getAllWindows()).some(w => w.label === 'settings'), 'View settings')
    await win.setFocus()
    await until(() => find('[data-panel-list=left][data-panel-variant=list]') && button('left:0')?.innerText.includes('Files'), 'labelled Files')
    for (const el of all('[data-panel-list=left][data-panel-variant=list] button[aria-pressed]')) {
        check((getComputedStyle(el).boxShadow !== 'none') === (el.getAttribute('aria-pressed') === 'true'), 'inactive list outline')
    }
    await shot('list')
    await update((_, panels) => {
        check(panels.navigation === 'list' && panels.columns === 2, 'View choices not saved')
        panels.navigation = 'grid'
    })
    await until(() => firstRow() === 2, 'two-column navigation')
    const from = items().find(el => el.getAttribute('aria-label') === 'Navigator')
    const to = items()[0], box = to.getBoundingClientRect()
    const dataTransfer = new DataTransfer()
    const send = (el, type, clientX = box.left + 2, clientY = box.top + box.height / 2) =>
        el.dispatchEvent(new DragEvent(type, {dataTransfer, bubbles: true, cancelable: true, clientX, clientY}))
    send(from, 'dragstart')
    const list = to.closest('[data-panel-list]')
    send(list, 'dragover', box.right + 1)
    check(from.style.order === '1', `grid gap must precede next item: ${from.style.order}`)
    send(list, 'dragover', box.right - 1, box.bottom + 1)
    check(from.style.order === '1', `row gap must keep it last in the row: ${from.style.order}`)
    send(to, 'dragover')
    await frame()
    check(from.style.order === '0' && !to.dataset.panelDrop, `not first in the grid: ${from.style.order}`)
    await shot('reorder')
    send(to, 'drop')
    send(from, 'dragend')
    await until(() => items()[0]?.getAttribute('aria-label') === 'Navigator', 'Navigator reordered')
    check((await stateClient.getSettings()).viewConfig.panels.left[0] === 'navigator', 'reorder not persisted')
    const navigator = items()[0]
    navigator.focus()
    navigator.dispatchEvent(new KeyboardEvent('keydown', {key: 'F10', shiftKey: true, bubbles: true, cancelable: true}))
    await until(() => find('[role=menu] [role=menuitem]'), 'keyboard panel menu')
    key('Escape')
    await until(() => !find('[role=menu]'), 'dismiss panel menu')
    const search = side => find(`[data-panel-list=${side}] button[aria-label=Search]`)
    for (const [source, destination, before] of [
        ['left', 'right', find('[data-panel-list=right] button[data-panel-slot]')],
        ['right', 'left', items()[1]],
    ]) {
        const item = search(source), rect = before.getBoundingClientRect()
        send(item, 'dragstart')
        const x = destination === 'left' ? rect.right - 2 : rect.left + 2
        send(before, 'dragover', x, rect.top + 5)
        send(before, 'drop', x, rect.top + 5)
        send(item, 'dragend')
        await until(() => search(destination) && !search(source), `Search moved to ${destination}`)
    }
}

async function drag(side, target) {
    const el = part(side), left = side === 'left'
    const handle = left ? el.nextElementSibling : el.previousElementSibling
    check(handle.matches('[role=separator]'), `missing ${side} resize handle`)
    const rect = el.getBoundingClientRect()
    // WebKit quantizes mouse coordinates, but an animated edge can be on a fractional pixel.
    const x = Math.round(rect[left ? 'right' : 'left'])
    const delta = (target - Math.round(rect.width)) * (left ? 1 : -1)
    handle.dispatchEvent(new MouseEvent('mousedown', {clientX: x, cancelable: true}))
    check(width(el) === Math.round(rect.width), `${side} edge jumped on press`)
    document.dispatchEvent(new MouseEvent('mousemove', {clientX: x + delta}))
    await frame()
    check(width(el) === target, `${side} drag lagged: ${width(el)} vs ${target}`)
    document.dispatchEvent(new MouseEvent('mouseup'))
    await frame()
}
async function interactions() {
    for (const [side, target] of [['left', 240], ['right', 208]]) {
        const inside = part(side).querySelector('button[aria-pressed=true]')
        inside.focus()
        check(document.activeElement === inside, `focus ${side}`)
        press(side)
        await frame()
        check(document.activeElement === control(side) && (!part(side) || part(side).inert), `lost focus on ${side} exit`)
        await settled(side, 0)
        press(side)
        await frame()
        press(side)
        await frame()
        press(side)
        await settled(side, target)
    }
    press('left')
    await settled('left', 0)
    press('left')
    await until(() => width(part('left')), 'left side opening')
    if (!reduced) check(width(part('left')) < 240, 'resize missed transition')
    const resizing = size(1100, 700)
    check(pluginSession().views.show('navigator'), 'Navigator unavailable')
    await resizing
    await settled('left', 240)
    await until(folder, 'Navigator after resize')
    press('left')
    await settled('left', 0)
    press('left')
    // Mounting Navigator on a large index can take longer than the first few frames. Usually it's still opening here.
    await until(() => width(part('left')) >= 192, 'reveal reached minimum drag width')
    await drag('left', 224)
    await pause(225)
    check(width(part('left')) === 224, 'transition overrode pointer resize')
    await drag('left', 192)
    await until(folder, 'Navigator remounted')
    await drag('right', 272)
    folder().focus()
    key('Enter')
    const back = () => part('left').querySelector('button[aria-label=Back]')
    await until(() => back()?.offsetWidth && !folder().offsetWidth, 'single-pane Navigator')
    const tools = back().parentElement
    check(tools.scrollWidth <= tools.clientWidth && part('left').contains(document.activeElement), 'Navigator controls clipped or focus lost at 192px')
    await shot('navigator-192')
    back().click()
    await until(() => document.activeElement === folder(), 'Navigator Back')
    root.setAttribute('data-reduce', '')
    await frame()
    for (const [side, target] of [['left', 192], ['right', 272]]) {
        press(side)
        await frame()
        check(!width(part(side)), `reduced motion: ${side} exit`)
        press(side)
        await frame()
        check(width(part(side)) === target, `reduced motion: ${side} entry`)
    }
    root.removeAttribute('data-reduce')
    await report({focus: 'both', navigator: 192, reducedMotion: true})
}

const split = () => find('[data-panel-id=left-pane-0]')
const ratio = () => Math.round(100 * split().offsetHeight / (split().offsetHeight + find('[data-panel-id=left-pane-1]').offsetHeight))
async function arrangement() {
    const view = editor()
    await update((_, panels) => {
        panels.left.push('split', 'ux2')
        panels.hidden = panels.hidden.filter(id => id !== 'ux2')
        panels.right = panels.right.filter(id => id !== 'links')
        panels.bottom = ['links']
    })
    await until(() => find('[data-witness]') && part('bottom') && find('[data-bottom-close]'), 'stack and bottom')
    const divider = split().nextElementSibling
    check(divider.hasAttribute('data-panel-resize-handle-id'), 'missing stacked pane divider')
    await until(() => ratio() === 50, 'initial even split')
    divider.focus()
    check(document.activeElement === divider, 'stacked divider not focusable')
    const handled = !key('ArrowDown')
    await frame()
    await shot('stacked')
    check(handled && ratio() === 60, `stacked resize: handled=${handled}, ratio=${ratio()}`)
    await until(() => !part('bottom').getAnimations().length, 'bottom entered')
    const bottom = part('bottom')
    check(bottom.offsetHeight > 0, 'bottom collapsed unexpectedly')
    const height = bottom.offsetHeight
    bottom.previousElementSibling.focus()
    key('ArrowUp')
    await until(() => bottom.offsetHeight > height, 'bottom keyboard resize')
    const resized = bottom.offsetHeight
    // Reka saves a size 100 ms after it changed.
    await pause(200)
    const close = find('[data-bottom-close]')
    close.focus()
    close.click()
    await until(() => !part('bottom') && find('[data-bottom-toggle]'), 'bottom closed')
    check(document.activeElement === find('[data-bottom-toggle]'), 'bottom lost focus')
    find('[data-bottom-toggle]').click()
    await until(() => part('bottom')?.offsetHeight === resized, 'bottom reopened at saved height')
    await update((_, panels) => { panels.style = 'strip' })
    await until(() => find('[data-panel-list=left][data-panel-variant=strip]'), 'strips')
    await shot('strips')
    for (const side of ['bottom', 'right', 'left']) {
        const active = find(`[data-panel-list=${side}] button[aria-pressed=true]`)
        check(reachable(active), `${side} strip button`)
        active.focus()
        active.click()
        await settled(side, 0)
        check(document.activeElement === active && active.getAttribute('aria-pressed') === 'false', `hidden ${side} strip focus`)
        if (side === 'bottom') continue
        active.click()
        await settled(side, side === 'left' ? 192 : 272)
    }
    check(view === editor() && ratio() === 60, 'strip switch lost editor or split')
    await update((_, panels) => { panels.style = 'buttons' })
    await until(() => control('left') && find('[data-bottom-toggle]'), 'return to buttons')
}

async function pendingViewer() {
    const {tabs, files, documents} = pluginSession()
    const activity = globalThis.ux2Activity
    const note = tabs.active(), selection = editor().state.selection
    const file = await files.create('', 'Log.ux2')
    await until(() => activity.changes > 0, 'mounted index observer')
    await tabs.open(file.uuid)
    await until(() => find('[data-draft]'), 'installed viewer')
    const field = find('[data-draft]'), draft = 'A light in the tower.'
    field.focus()
    field.value = draft
    field.dispatchEvent(new Event('input', {bubbles: true}))
    const pending = await documents.read(file.uuid)
    check(pending.source === 'viewer' && pending.text === draft, 'private draft not registered')
    for (const side of ['left', 'right']) {
        press(side)
        await settled(side, 0)
    }
    const changes = activity.changes
    check(!activity.mounted && !find('[data-witness]') && !folder(), 'hidden view still mounted')
    check(document.activeElement === field && find('[data-draft]') === field && (await documents.read(file.uuid)).text === draft, 'pane change lost pending viewer')
    check(await files.vault().read('Log.ux2') === '', 'draft published before Save')
    await commandHandlers.value['file.save'].run()
    check(await files.vault().read('Log.ux2') === draft && activity.changes === changes, 'lost viewer save or notified hidden observer')
    // Closing the last tab would select its neighbour. Use the note's actual tab and only observe its selection.
    find('[data-part=tab] button[aria-label="The night ferry.md"]').click()
    await until(() => tabs.active() === note && editor()?.state.doc.length > 1000, 'return from installed viewer')
    await tabs.close(file.uuid)
    await pause(400)
    const request = window.requestAnimationFrame
    let frames = 0
    window.requestAnimationFrame = callback => { frames++; return request.call(window, callback) }
    const animations = document.getAnimations().filter(a => a.playState === 'running')
    await report({idle: true, animations: animations.map(a => a.animationName ?? a.transitionProperty ?? a.effect.target.className),
        editors: all('.cm-editor').length, trees: all('[role=tree]').length, activity})
    window.requestAnimationFrame = request
    await report({idleFrameRequests: frames, tabKept: editor().state.selection.eq(selection)})
    check(editor().state.selection.eq(selection), 'return from custom viewer lost Markdown selection')
    check(frames < 15 && activity.peak === 1 && !activity.mounted && activity.changes === changes, `hidden work: ${frames} frame requests`)
    for (const [side, target] of [['left', 192], ['right', 272]]) {
        press(side)
        await settled(side, target)
    }
    await until(() => folder() && find('[data-heading]'), 'restored panels')
    check(activity.mounted === 1 && activity.peak === 1 && ratio() === 60, 'duplicate mount or lost split')
}

const helpers = {find, all, part, editor, frame, pause, until, key, strike, check, shot, report, pluginSession, root, win,
    invoke, commandHandlers, button, press, settled, update, reachable, size}

async function workspace() {
    await until(() => editor()?.state.doc.length > 1000 && find('[data-grab]') && find('.cm-properties, [data-part=metadata]'), 'restored workspace')
    const files = pluginSession().index.files().filter(f => !f.isFolder).length
    check(files === (large ? 10000 : 9), `unexpected sample: ${files}`)
    await report({ready: true, files, prefersReducedMotion: reduced})
    await size(900, 600)
    await settled('left', 240)
    await document.fonts.ready
    await shot('rest')
    const view = editor()
    const metadata = part('metadata'), format = part('format')
    check(!find('.cm-properties').offsetHeight && metadata.getAttribute('aria-expanded') === 'false', 'properties covering document')
    metadata.click()
    await frame()
    check(find('.cm-properties').offsetHeight > 0 && editor() === view, 'cannot inspect properties')
    metadata.click()
    format.click()
    await frame()
    check(find('[aria-label=Bold]')?.offsetWidth && editor() === view, 'missing format controls')
    find('[aria-label=Bold]').focus()
    key('Escape')
    await frame()
    check(document.activeElement === format && !find('[aria-label=Bold]'), 'format dismissal lost focus')
    await report({cold: await palette(), warm: await palette()})
    check(pluginSession().views.show('toc'), 'Outline unavailable')
    await until(() => find('[data-heading]'), 'Outline mounted')
    await settled('right', 208)
    if (!large) await surfaces()
    await size(1440, 900)
    await pause(300)
    await writing()
    await wrapping()
    if (!large) {
        await size(1100, 700)
        for (const [surface, trial] of Object.entries({writing: writingTrial, overlays, files: filesTrial, saves: savesTrial})) {
            await report({surface})
            await trial(helpers)
        }
        await size(900, 600)
    }
    await navigation()
    await interactions()
    await arrangement()
    await pendingViewer()
    if (!large) await themes(helpers)
    await tabsTrial(helpers, false)
    await update(settings => { settings.plugins.enabled.files = false })
    await pause(350)
    press('right')
    await pause(55)
    check(!part('right'), 'right side took its time to close')
    await report({split: ratio()})
    await win.close()
}
async function restored() {
    await until(() => editor()?.state.doc.length > 1000 && folder() && find('[data-witness]'), 'restart in Navigator')
    await settled('left', 192)
    check(pluginStates().get('files')?.status === 'off' && !pluginSession().views.show('files'), 'Files still available')
    check(!part('right') && !part('bottom') && ratio() === 60 && button('left:0')?.getAttribute('aria-pressed') === 'true', 'restart lost arrangement or last intent')
    check(await pluginSession().files.vault().read('Log.ux2') === 'A light in the tower.', 'viewer edit missing after restart')
    await shot('restart')
    await tabsTrial(helpers, true)
    press('right')
    await settled('right', 272)
    await until(() => find('[data-heading]'), 'restored Outline')
    await report({finished: true, filesOff: true, left: width(part('left')), right: width(part('right')), split: ratio()})
    await stateClient.quit()
}
async function run() {
    if (root.dataset.launch === 'look') return look(helpers)
    if (root.dataset.launch === 'palette') return paletteTrial(helpers)
    if (root.dataset.launch === 'rest') return rest(helpers)
    if (root.dataset.launch.startsWith('keys')) return keysTrial(helpers)
    if (root.dataset.launch === 'motion') return motionTrial(helpers)
    if (root.dataset.launch.startsWith('package-')) return runPackages(helpers)
    if (root.dataset.launch.startsWith('settings-')) return runStudio(helpers)
    if (win.label === 'settings') return location.pathname === '/settings/theme' ? themeSettings(helpers) : settingsWindow()
    if (root.dataset.launch === 'recovery') return recovery(helpers)
    if (win.label === 'session-estuary') return restart ? restored() : workspace()
    if (!large && !restart && ['main', 'session-harbour', 'session-shipwreck'].includes(win.label)) {
        await home(helpers)
        if (win.label !== 'main') return
    }
    check(win.label === 'main', `unexpected window: ${win.label}`)
    const recent = () => find('button[data-part=recent][title$="/Estuary"]')
    await until(recent, 'Home recent workspace')
    await frame()
    await frame()
    if (!restart) {
        let opened = false
        await stateClient.onSessionsChanged(async sessions => {
            const session = sessions.find(entry => entry.uuid === 'estuary')
            if (session?.open) opened = true
            else if (opened && session) {
                opened = false
                await report({finished: true, closed: session.context})
                await stateClient.quit()
            }
        })
        await report({reopen: true})
    }
    recent().click()
}
export default defineNuxtPlugin(app => {
    app.hook('vue:error', error => { void fail(error) })
    app.hook('app:error', error => { void fail(error) })
    window.addEventListener('error', event => fail(event.error ?? event.message))
    window.addEventListener('unhandledrejection', event => fail(event.reason))
    app.hook('app:mounted', async () => {
        const offscreen = document.hidden
        if (offscreen) await invoke('render_window')
        void report({mounted: win.label, offscreen})
        void run().catch(fail)
    })
})
