// UX15: motion is quick enough not to be noticed. Nothing takes longer than 120 ms, only what gets another place moves, and
// reduced motion moves nothing. Slowed down, no movement jumps when it starts or is turned around. Scratch profile only.
import {foldEffect, foldable, unfoldEffect} from '@codemirror/language'
import {commandHandlers} from '~/utils/commands'
import {stateClient} from '~/utils/stateClient'

export default async function motion(helpers) {
    const {win, root, find, all, part, editor, frame, until, pause, shot, report, size, check, pluginSession, update, key} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    const pace = ms => {
        root.style.setProperty('--vertex-pane-enter', `${ms}ms`)
        root.style.setProperty('--vertex-pane-exit', `${ms}ms`)
    }
    const natural = () => { for (const name of ['enter', 'exit']) root.style.removeProperty(`--vertex-pane-${name}`) }
    const box = el => el?.getBoundingClientRect()
    const running = () => document.getAnimations().filter(a => a.playState === 'running' && !a.timeline?.source && Number.isFinite(a.effect.getComputedTiming().endTime))
    const quiet = () => until(() => !running().length, 'everything at rest')
    const press = (el, type = 'pointerdown') => {
        const {left, top, width, height} = box(el)
        el.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: left + width / 2, clientY: top + height / 2}))
    }
    const click = el => { press(el); el.click() }
    const failures = []
    /** `act` starts, or turns around, a movement: at its very start, what `at` measures is still where it was. */
    async function smooth(name, at, act) {
        const before = at(), known = new Set(document.getAnimations())
        act()
        const fresh = () => document.getAnimations().filter(a => !known.has(a) && (a.id?.startsWith('vertex-') || a.animationName?.startsWith('vertex-')))
        await until(() => fresh().length, `${name}: something moves`)
        await frame()
        for (const animation of fresh()) animation.currentTime = 0
        const after = at(), jumps = Object.keys(before).filter(id => id in after).map(id => [id, Math.round(Math.abs(after[id] - before[id]))]).sort((a, b) => b[1] - a[1])
        const [worst] = jumps
        await report({smooth: name, seen: jumps.length, worst: worst?.join(' ')})
        if (!jumps.length || worst[1] > 5) failures.push(`${name}: ${worst?.join(' ') ?? 'nothing to see'}`)
    }

    if (win.label === 'settings') return settings()
    await until(() => pluginSession() && editor()?.state.doc.length && part('files')?.querySelector('li'), 'workspace')
    const {tabs, index, session, files} = pluginSession()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    await size(1100, 720)
    await document.fonts.ready
    await pause(600)
    const id = path => index.byPath(`${session.rootPath}/${path}`).uuid
    const ferry = id('Drafts/The night ferry.md'), harbour = id('Places/North Harbour.md'), tide = id('Research/Tide tables.md'), winter = id('Drafts/Winter light.md')

    // Tabs
    const tab = uuid => find(`[data-tab="${uuid}"]`)
    const names = () => Object.fromEntries(all('[data-tab]').map(el => [el.dataset.tab.slice(0, 6), box(el).left]))
    pace(1500)
    await smooth('tab opens', names, () => { void tabs.open(winter) })
    await pause(250)
    await shot('motion-tab-opens')
    await smooth('tab closes halfway', names, () => { void tabs.close(harbour) })
    await quiet()
    check(tabs.list().length === 3, 'a closed tab stayed')

    // Dragging one: the others part, and nothing is reordered until it's dropped.
    const send = (el, type, x, y, dataTransfer) => el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer, clientX: x, clientY: y}))
    const list = () => part('tab-list'), order = () => tabs.list().map(tab => tab.id).join()
    {
        const first = all('[data-tab]')[0], last = all('[data-tab]').at(-1), data = new DataTransfer(), was = order(), y = box(first).top + 10
        const x = box(last).right - 8
        send(first.querySelector('button'), 'dragstart', box(first).left + 20, y, data)
        await pause(50)
        check(getComputedStyle(first).opacity === '0', 'the dragged tab still shows in its place')
        await smooth('tabs part', names, () => send(last, 'dragover', x, y, data))
        await quiet()
        check(order() === was && box(last).left < box(first).left + box(first).width + 40 + box(last).width, 'dragging reordered the tabs')
        await shot('motion-tab-drag')
        send(list(), 'drop', x, y, data)
        send(first.querySelector('button'), 'dragend', x, y, data)
        await quiet()
        check(order() !== was && order().endsWith(was.split(',')[0]), `dropped at ${order()}, from ${was}`)
        const back = order(), moved = all('[data-tab]').at(-1)
        const again = new DataTransfer()
        send(moved.querySelector('button'), 'dragstart', box(moved).left + 20, y, again)
        await pause(50)
        send(list(), 'dragover', box(all('[data-tab]')[0]).left + 5, y, again)
        await pause(200)
        send(list(), 'dragleave', 5, 600, again)
        send(moved.querySelector('button'), 'dragend', 5, 600, again)
        await quiet()
        check(order() === back && all('[data-tab]').every(el => !el.style.translate), 'giving up a drag left the tabs apart')
    }

    // Files: rows are drawn again wherever they move, so they're found by name.
    const tree = () => part('files'), row = uuid => tree().querySelector(`li [data-id="${uuid}"]`)
    const rows = () => Object.fromEntries([...tree().querySelectorAll('li [data-id]')].map(el => [index.byUuid(el.dataset.id)?.fileName, box(el.closest('li')).top]))
    const drafts = id('Drafts'), folder = () => row(drafts).closest('[role=treeitem]') ?? row(drafts)
    await smooth('folder closes', () => { const {['Places']: a, ['Research']: b} = rows(); return {a, b} }, () => folder().click())
    await pause(200)
    await shot('motion-folder')
    await smooth('folder turns', () => { const {['Places']: a, ['Research']: b} = rows(); return {a, b} }, () => folder().click())
    await quiet()
    check(row(winter) && !all('[data-part=files]')[1].childElementCount, 'folder left open or something behind')
    {
        const data = new DataTransfer(), from = row(winter), to = row(id('Places')), grab = from.querySelector('[data-grab]'), y = box(to).top + 8
        send(grab, 'dragstart', box(from).left + 40, box(from).top + 8, data)
        send(to, 'dragover', box(to).left + 40, y, data)
        send(to, 'drop', box(to).left + 40, y, data)
        send(grab, 'dragend', box(to).left + 40, y, data)
        await until(() => index.byPath(`${session.rootPath}/Places/Winter light.md`) && row(winter), 'moved file drawn')
        await pause(200)
        await shot('motion-drop')
        check(running().length, 'the rows don\'t part for the dropped file')
        await quiet()
    }

    // Panels
    const view = name => find(`[data-panel-list=left] [aria-label="${name}"]`)
    const names2 = () => Object.fromEntries(all('[data-panel-list=left] [data-panel-slot]').map(el => [el.ariaLabel, box(el).left + box(el).top * 1000]))
    {
        const buttons = all('[data-panel-list=left] [data-panel-slot]'), [first, , third] = buttons, data = new DataTransfer(), before = buttons.map(el => el.ariaLabel).join()
        const at = box(third)
        send(first, 'dragstart', box(first).left + 8, box(first).top + 8, data)
        await pause(50)
        await smooth('buttons part', () => { const rest = names2(); delete rest[first.ariaLabel]; return rest }, () => send(third, 'dragover', at.right - 3, at.top + 8, data))
        await quiet()
        await shot('motion-buttons')
        send(third, 'drop', at.right - 3, at.top + 8, data)
        send(first, 'dragend', at.right - 3, at.top + 8, data)
        const labels = () => all('[data-panel-list=left] [data-panel-slot]').map(el => el.ariaLabel).join()
        await until(() => labels() !== before, 'buttons rearranged')
        await quiet()
        check(all('[data-panel-list=left] [data-panel-slot]').every(el => !el.style.order && !('lifted' in el.dataset)), 'a drag left its order behind')
        await report({buttons: [before, labels()]})
    }

    // The note
    await tabs.open(ferry)
    await until(() => editor()?.state.doc.length > 1000, 'the long note')
    await quiet()
    if (part('bottom')) commandHandlers.value['view.toggleBottomPanel'].run()
    await until(() => !part('bottom'), 'room for the note')
    await quiet()
    const note = editor(), {doc} = note.state, line = [...Array(doc.lines).keys()].map(n => doc.line(n + 1)).find(({text}) => text === '## The crossing')
    const range = foldable(note.state, line.from, line.to)
    const heads = () => Object.fromEntries([...note.contentDOM.children].filter(el => el.innerText.startsWith('Soundings') || el.innerText.startsWith('The crossing')).map(el => [el.innerText.slice(0, 9), box(el).top]))
    check(range, 'nothing to fold')
    await smooth('fold closes', heads, () => note.dispatch({effects: foldEffect.of(range)}))
    await pause(200)
    await shot('motion-fold')
    await smooth('fold turns', heads, () => note.dispatch({effects: unfoldEffect.of(range)}))
    await quiet()
    check(!note.dom.querySelector('.cm-scroller[inert]')?.innerText, 'folded lines left behind')
    await smooth('properties open', () => { const {['The cross']: a} = heads(); return {a} }, () => part('metadata').click())
    await pause(200)
    await shot('motion-properties')
    await quiet()
    part('metadata').click()
    await quiet()
    // As it really is: everything at its own pace.
    natural()
    let longest = ['nothing', 0]
    const time = async (name, act, ms = 250) => {
        act()
        const from = performance.now()
        while (performance.now() - from < ms) {
            for (const {animationName, transitionProperty, id: own, effect} of running()) {
                const {duration, delay} = effect.getComputedTiming()
                if (duration > longest[1] && !(effect.target.closest?.('.cm-cursorLayer'))) longest = [`${name}: ${animationName ?? transitionProperty ?? own} on ${effect.target.dataset?.part ?? effect.target.dataset?.slot ?? effect.target.className}`, duration + delay]
            }
            await frame()
        }
    }
    const layer = () => all('[data-slot=content][data-state], [data-reka-popper-content-wrapper] > [data-state]').at(-1)
    const moving = () => running().filter(({effect}) => effect.getKeyframes().some(({translate, scale, clipPath, transform}) => translate || scale || clipPath || transform)).length
    await time('go to a tab', () => tab(tide).querySelector('button').click())
    await time('go back', () => tab(ferry).querySelector('button').click())
    await time('close a folder', () => folder().click())
    await time('open a folder', () => folder().click())
    await time('close a panel', () => commandHandlers.value['view.toggleLeftPanel'].run())
    await time('open a panel', () => commandHandlers.value['view.toggleLeftPanel'].run())
    await time('open a menu', () => click(part('tabs-menu')))
    check(layer(), 'no menu')
    await time('close a menu', () => key('Escape'))
    check(!layer(), 'the menu stayed')
    await time('open a dialog', () => commandHandlers.value['file.newNote'].run())
    check(layer(), 'no dialog')
    await time('close a dialog', () => key('Escape'))
    check(!layer(), 'the dialog stayed')
    await time('read', () => part('reading').click())
    await time('write', () => part('reading').click())
    pluginSession().commands.list().find(command => command.id === 'palette:open').run()
    await until(() => find('[data-part=palette] input') === document.activeElement, 'palette')
    check(getComputedStyle(layer()).opacity === '1' && !running().some(({effect}) => layer().contains(effect.target) && effect.target === layer()), 'the palette isn\'t just there')
    await shot('motion-palette')
    key('Escape')
    await frame()
    await frame()
    check(!find('[data-part=palette]'), 'the palette takes its time to go')
    await report({longest})
    check(longest[1] <= 120, `slow: ${longest.join(' ')}`)

    // Signs are there at once, and still.
    commandHandlers.value['file.save'].run()
    await until(() => tab(ferry).dataset.saved === 'true', 'saved sign')
    await pause(100)
    await shot('motion-saved')
    await until(() => tab(ferry).dataset.saved === 'false', 'saved sign gone')

    // Reduced: the same result, at once.
    root.setAttribute('data-reduce', '')
    await frame()
    folder().click()
    await frame()
    await frame()
    check(!moving() && !row(winter)?.isConnected, `reduced motion still moves ${moving()}`)
    folder().click()
    click(part('tabs-menu'))
    await until(layer, 'menu')
    check(getComputedStyle(layer()).opacity === '1', 'reduced menu fades')
    key('Escape')
    await until(() => !layer(), 'reduced menu gone')
    root.removeAttribute('data-reduce')

    await report({failures})
    check(!failures.length, `jumps: ${failures.join('; ')}`)
    const done = new Promise(resolve => { void stateClientSettings(resolve) })
    commandHandlers.value['app.settings'].run()
    await done
    await until(() => !root.classList.contains('dark'), 'day here too')
    await pause(300)
    await shot('motion-day')
    await report({finished: true})
    return stateClient.quit()

    /** Settings has done its part once it's day. */
    async function stateClientSettings(resolve) {
        await until(async () => (await stateClient.getSettings()).themeConfig?.colorMode === 'light', 'Settings done')
        resolve()
    }

    async function settings() {
        const link = path => all('[data-settings-nav] a').find(a => a.pathname === path)
        await until(() => link('/settings/view'), 'Settings')
        link('/settings/view').click()
        await until(() => find('[role=switch]'), 'a switch')
        await size(900, 700)
        await pause(300)
        const button = find('[role=switch]'), dot = button.firstElementChild
        const slow = [button, dot].map(el => Math.max(...getComputedStyle(el).transitionDuration.split(',').map(time => parseFloat(time) * (time.trim().endsWith('ms') ? 1 : 1000))))
        await report({switch: slow})
        check(Math.max(...slow) <= 120, `slow switch: ${slow}`)
        await update(settings => { settings.themeConfig.colorMode = 'light' })
        await until(() => !root.classList.contains('dark'), 'day')
    }
}
