// UX15: motion isn't noticed. What opens is still within 120 ms of the click and moves for no more than 80, never at a
// constant speed; everything else is there at once. No element on any screen has a time of its own beyond that. What opens
// or parts starts from where it was. Reduced motion moves nothing. Nothing is slowed down here: these windows can be seen.
// Scratch profile only.
import {foldEffect, foldable, unfoldEffect} from '@codemirror/language'
import {commandHandlers} from '~/utils/commands'
import {stateClient} from '~/utils/stateClient'

const MOVES = 80, STILL = 120

export default async function motion(helpers) {
    const {win, root, find, all, part, editor, frame, until, pause, shot, report, size, check, pluginSession, update, key} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    const box = el => el.getBoundingClientRect()
    const running = () => document.getAnimations().filter(a => a.playState === 'running' && !a.timeline?.source && Number.isFinite(a.effect.getComputedTiming().endTime) && !a.effect.target?.closest('.cm-cursorLayer'))
    const nameOf = el => `${el.localName}${el.dataset?.part ? `[${el.dataset.part}]` : el.dataset?.slot ? `[${el.dataset.slot}]` : ''}.${String(el.className?.baseVal ?? el.className).slice(0, 40)}`
    const quiet = () => until(() => !running().length, 'everything at rest')
    const click = el => {
        const {left, top, width, height} = box(el)
        el.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', clientX: left + width / 2, clientY: top + height / 2}))
        el.click()
    }
    const run = command => commandHandlers.value[command].run()
    const median = list => Math.round([...list].sort((a, b) => a - b)[list.length >> 1])
    const failures = []

    /** What's on screen at 16 x 12 points: which element, where, and its colours. */
    const seen = () => Array.from({length: 192}, (_, i) => {
        const el = document.elementFromPoint((i % 16 + .5) * innerWidth / 16, (Math.floor(i / 16) + .5) * innerHeight / 12)
        if (!el) return
        const {left, top, width, height} = box(el), {color, backgroundColor, opacity} = getComputedStyle(el)
        return [el.localName, el.dataset.part, left | 0, top | 0, width | 0, height | 0, color, backgroundColor, opacity].join()
    }).join('|')
    const even = ({effect}) => effect.getTiming().easing === 'linear' && effect.getKeyframes().every(({easing}) => easing === 'linear')
    const results = {}
    /** `opens`: it may move, briefly. Anything else may not at all. */
    async function measure(what, act, opens = false) {
        await quiet()
        await pause(120)
        await frame()
        let last = seen(), still = 0
        const start = performance.now(), result = results[what] ??= {opens, times: [], moved: new Map()}
        act()
        while (performance.now() - start < 450) {
            await frame()
            const at = performance.now() - start, live = running(), look = seen()
            for (const animation of live) {
                const {animationName, transitionProperty, id, effect} = animation, name = `${animationName ?? transitionProperty ?? id} on ${nameOf(effect.target)}`
                result.moved.set(name, effect.getComputedTiming().duration)
                if (even(animation)) result.even = name
            }
            if (look !== last || live.length) still = at
            last = look
        }
        result.times.push(still)
    }
    async function tell() {
        const times = {}
        for (const [what, {opens, times: list, moved, even}] of Object.entries(results)) {
            if (even) failures.push(`${what}: constant speed, ${even}`)
            times[what] = median(list)
            const [worst] = [...moved].sort((a, b) => b[1] - a[1])
            if (worst && worst[1] > (opens ? MOVES : 0)) failures.push(`${what}: ${worst.join(' ')}`)
            if (opens && !worst) failures.push(`${what}: doesn't move`)
            if (opens && times[what] > STILL) failures.push(`${what}: still after ${times[what]}`)
        }
        await report({window: win.label, still: times})
    }

    const longest = time => Math.max(...time.split(',').map(one => parseFloat(one) * (one.trim().endsWith('ms') ? 1 : 1000)))
    const slow = new Map()
    let looked = 0
    const places = []
    /** Every element's own times, and those of its ::before and ::after. */
    async function audit(where) {
        await quiet()
        places.push(where)
        const loose = document.getAnimations().find(({animationName, timeline}) => animationName?.startsWith('vertex-fade') && !(timeline instanceof ScrollTimeline))
        if (loose) failures.push(`${where}: an edge fades by the clock on ${nameOf(loose.effect.target)}`)
        for (const el of document.querySelectorAll('body, body :not(.cm-cursorLayer)')) for (const pseudo of [null, '::before', '::after']) {
            const style = getComputedStyle(el, pseudo)
            if (pseudo && style.content === 'none') continue
            looked++
            const opens = el.matches('[data-slot=content][data-state], [data-swipe-direction]') ? MOVES : 0
            const waits = style.animationIterationCount === 'infinite' || style.animationName.includes('vertex-fade')
            const changes = style.transitionProperty === 'none' ? 0 : longest(style.transitionDuration), moves = waits || style.animationName === 'none' ? 0 : longest(style.animationDuration)
            if (changes > 0 || moves > opens) slow.set(`${nameOf(el)}${pseudo ?? ''} ${changes || moves}`, slow.get(`${nameOf(el)}${pseudo ?? ''} ${changes || moves}`) ?? where)
        }
    }
    async function tellAudit() {
        await report({window: win.label, places, looked, slow: [...slow].map(([what, where]) => `${where}: ${what}`).slice(0, 60)})
        if (slow.size) failures.push(`${slow.size} elements with times of their own`)
    }

    if (win.label === 'settings') return settings()
    await until(() => pluginSession() && editor()?.state.doc.length && part('files')?.querySelector('li'), 'workspace')
    const {tabs, index, session} = pluginSession()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    await size(1240, 800)
    await document.fonts.ready
    await pause(600)
    const id = path => index.byPath(`${session.rootPath}/${path}`).uuid
    const ferry = id('Drafts/The night ferry.md'), tide = id('Research/Tide tables.md'), winter = id('Drafts/Winter light.md')
    const tab = uuid => find(`[data-tab="${uuid}"]`), row = uuid => part('files')?.querySelector(`li [data-id="${uuid}"]`)
    const folder = () => row(id('Drafts')).closest('[role=treeitem]') ?? row(id('Drafts'))
    const layer = () => all('[data-slot=content][role=dialog], [data-reka-popper-content-wrapper] > [data-state]').at(-1)
    const view = name => find(`[data-panel-list=left] [aria-label="${name}"]`)
    const palette = () => pluginSession().commands.list().find(command => command.id === 'palette:open').run()
    const messages = () => all('[data-swipe-direction]')
    const toast = await find('#__nuxt').__vue_app__.$nuxt.runWithContext(() => useToast())
    const say = title => toast.add({title, color: 'success', icon: 'i-lucide-circle-check'})
    const heading = () => {
        const note = editor(), {doc} = note.state, line = [...Array(doc.lines).keys()].map(n => doc.line(n + 1)).find(({text}) => text === '## The crossing')
        return foldable(note.state, line.from, line.to)
    }

    // What opens, and what parts, starts from where it was: held at its start, looked at, and finished.
    async function smooth(name, at, act) {
        await quiet()
        const before = at()
        act()
        const ours = () => document.getAnimations().filter(({id}) => id === 'vertex-moving')
        const hold = time => {
            for (const animation of ours()) {
                animation.pause()
                animation.currentTime = time
            }
            return ours().length
        }
        await until(() => hold(0), `${name}: something moves`)
        await frame()
        hold(0)
        const after = at(), jumps = Object.keys(before).filter(it => it in after).map(it => [it, Math.round(Math.abs(after[it] - before[it]))]).sort((a, b) => b[1] - a[1])
        await report({smooth: name, seen: jumps.length, worst: jumps[0]?.join(' ')})
        if (!jumps.length || jumps[0][1] > 5) failures.push(`${name}: jumps ${jumps[0]?.join(' ') ?? 'nothing to see'}`)
        hold(16)
        await shot(`motion-${name.replaceAll(' ', '-')}`)
        for (const animation of ours()) animation.finish()
        await frame()
    }
    const send = (el, type, x, y, dataTransfer) => el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer, clientX: x, clientY: y}))
    await tabs.open(tide)
    await tabs.open(winter)
    await tabs.open(ferry)
    await until(() => editor()?.state.doc.length > 1000, 'the long note')
    await quiet()
    const list = () => part('tab-list'), order = () => tabs.list().map(tab => tab.id).join()
    {
        const names = () => Object.fromEntries(all('[data-tab]').slice(1).map(el => [el.dataset.tab.slice(0, 6), box(el).left]))
        const first = all('[data-tab]')[0], last = all('[data-tab]').at(-1), data = new DataTransfer(), was = order(), y = box(first).top + 10, x = box(last).right - 8
        send(first.querySelector('button'), 'dragstart', box(first).left + 20, y, data)
        await pause(50)
        check(getComputedStyle(first).opacity === '0', 'the dragged tab still shows in its place')
        await smooth('tabs part', names, () => send(last, 'dragover', x, y, data))
        check(order() === was, 'dragging reordered the tabs')
        send(list(), 'drop', x, y, data)
        send(first.querySelector('button'), 'dragend', x, y, data)
        await frame()
        await frame()
        check(!running().length && all('[data-tab]').every(el => !el.style.translate), 'the dropped tab isn\'t just there')
        check(order() !== was && order().endsWith(was.split(',')[0]), `dropped at ${order()}, from ${was}`)
        const back = order(), moved = all('[data-tab]').at(-1), again = new DataTransfer()
        send(moved.querySelector('button'), 'dragstart', box(moved).left + 20, y, again)
        await pause(50)
        send(list(), 'dragover', box(all('[data-tab]')[0]).left + 5, y, again)
        await pause(200)
        send(list(), 'dragleave', 5, 600, again)
        send(moved.querySelector('button'), 'dragend', 5, 600, again)
        await quiet()
        check(order() === back && all('[data-tab]').every(el => !el.style.translate), 'giving up a drag left the tabs apart')
    }
    {
        const slots = () => all('[data-panel-list=left] [data-panel-slot]'), [first, , third] = slots(), data = new DataTransfer(), labels = () => slots().map(el => el.ariaLabel).join(), before = labels(), at = box(third)
        send(first, 'dragstart', box(first).left + 8, box(first).top + 8, data)
        await pause(50)
        await smooth('buttons part', () => Object.fromEntries(slots().filter(el => el !== first).map(el => [el.ariaLabel, box(el).left + box(el).top * 1000])), () => send(third, 'dragover', at.right - 3, at.top + 8, data))
        send(third, 'drop', at.right - 3, at.top + 8, data)
        send(first, 'dragend', at.right - 3, at.top + 8, data)
        await until(() => labels() !== before, 'buttons rearranged')
        await frame()
        check(!running().length && slots().every(el => !el.style.order && !('lifted' in el.dataset)), 'a drag left its order behind')
    }
    {
        const below = () => Object.fromEntries(['Places', 'Research'].map(name => [name, box(row(id(name)).closest('li')).top]))
        folder().click()
        await until(() => !row(winter), 'folder closed')
        await smooth('folder opens', below, () => folder().click())
        check(row(winter), 'folder left closed')
        const lines = names => Object.fromEntries([...editor().contentDOM.children].filter(el => names.some(name => el.innerText.startsWith(name))).map(el => [el.innerText.slice(0, 9), box(el).top]))
        const range = heading()
        check(range, 'nothing to fold')
        editor().dispatch({effects: foldEffect.of(range)})
        await pause(100)
        await smooth('section opens', () => lines(['The crossing', 'Soundings']), () => editor().dispatch({effects: unfoldEffect.of(range)}))
        await smooth('properties open', () => lines(['The crossing']), () => part('metadata').click())
        part('metadata').click()
    }
    {
        // Moving a file: its row is where it went, and nothing slides.
        const data = new DataTransfer(), from = row(winter), to = row(id('Places')), grab = from.querySelector('[data-grab]'), y = box(to).top + 8
        send(grab, 'dragstart', box(from).left + 40, box(from).top + 8, data)
        send(to, 'dragover', box(to).left + 40, y, data)
        send(to, 'drop', box(to).left + 40, y, data)
        send(grab, 'dragend', box(to).left + 40, y, data)
        const slid = new Set(), look = () => { for (const {id, animationName, transitionProperty, effect} of running()) if (!effect.target.closest('[data-swipe-direction]')) slid.add(`${id || animationName || transitionProperty} on ${nameOf(effect.target)}`) }
        await until(() => { look(); return index.byPath(`${session.rootPath}/Places/Winter light.md`) && row(winter) }, 'moved file drawn')
        await frame()
        look()
        check(!slid.size, `a dropped file moves ${[...slid].slice(0, 5).join('; ')}`)
        for (const message of messages()) message.querySelector('[data-slot=close]').click()
        await until(() => !messages().length, 'no message left')
    }

    // Closing halfway through opening wins at once.
    run('view.toggleLeftPanel')
    await until(() => !part('left'), 'closed sidebar')
    run('view.toggleLeftPanel')
    await until(() => part('left') && running().length, 'opening sidebar')
    run('view.toggleLeftPanel')
    await frame()
    await frame()
    check(!part('left') && !running().length, 'closing waited for opening')
    run('view.toggleLeftPanel')
    await until(() => row(tide), 'files again')

    // As it really is, from the click until nothing changes any more.
    const other = part('bottom') ? [] : [run('view.toggleBottomPanel')]
    await pause(300)
    for (let round = 0; round < 3; round++) {
        await measure('Go to a tab', () => tab(tide).querySelector('button').click())
        await measure('Go to a long note\'s tab', () => tab(ferry).querySelector('button').click())
        await measure('Close a tab', () => { void tabs.close(winter) })
        await measure('Open a file', () => { void tabs.open(winter) })
        await tabs.open(ferry)
        await measure('Close a folder', () => folder().click())
        await measure('Open a folder', () => folder().click(), true)
        await measure('Close a sidebar', () => run('view.toggleLeftPanel'))
        await measure('Open a sidebar', () => run('view.toggleLeftPanel'), true)
        await measure('Close the bottom panel', () => run('view.toggleBottomPanel'))
        const range = heading()
        await measure('Fold a section', () => editor().dispatch({effects: foldEffect.of(range)}))
        await measure('Unfold a section', () => editor().dispatch({effects: unfoldEffect.of(range)}), true)
        await measure('Open Properties', () => part('metadata').click(), true)
        await measure('Close Properties', () => part('metadata').click())
        await measure('Open the bottom panel', () => run('view.toggleBottomPanel'), true)
        await measure('Another panel view', () => view('Chats').click())
        await measure('And back', () => view('Files').click())
        await measure('Open a menu', () => click(part('tabs-menu')))
        check(layer(), 'no menu')
        await measure('Close a menu', () => key('Escape'))
        check(!layer(), 'the menu stayed')
        await measure('Open a dialog', () => run('file.newNote'))
        check(layer(), 'no dialog')
        await measure('Close a dialog', () => key('Escape'))
        check(!layer(), 'the dialog stayed')
        await measure('Open the palette', palette)
        await measure('Close the palette', () => key('Escape'))
        await measure('Reading mode', () => part('reading').click())
        await measure('Back to writing', () => part('reading').click())
        await measure('A message comes', () => say(`Estuary ${round}`), true)
        check(messages().length === 1, 'no message')
        await measure('And goes', () => messages()[0].querySelector('[data-slot=close]').click())
        check(!messages().length, 'the message stayed')
    }
    // The cursor is drawn where its line ends up, not where it set out from.
    const soundings = editor().state.doc.toString().indexOf('## Soundings'), range = heading()
    editor().dispatch({selection: {anchor: soundings}})
    for (const [what, open, close] of [
        ['Properties', () => part('metadata').click(), () => part('metadata').click()],
        ['a section', () => editor().dispatch({effects: unfoldEffect.of(range)}), () => editor().dispatch({effects: foldEffect.of(range)})],
    ]) {
        const off = () => parseFloat(find('.cm-cursorLayer .cm-cursor-primary').style.top) - editor().coordsAtPos(soundings).top
        if (what === 'a section') close()
        await pause(250)
        const before = off()
        open()
        await pause(250)
        const by = Math.round(off() - before)
        await report({cursorOff: what, by})
        if (by) failures.push(`${what}: the cursor is ${by} px off its line`)
        if (what === 'Properties') close()
        await pause(250)
    }
    for (const mode of ['light', 'dark', 'light', 'dark']) await measure('Day or night', () => { void update(settings => { settings.themeConfig.colorMode = mode }) })
    await tell()

    // Every element, on every kind of screen.
    await audit('a note')
    part('metadata').click()
    await audit('properties')
    part('metadata').click()
    for (const button of all('[data-panel-list] [data-part=panel-button]').map(el => el.ariaLabel)) {
        find(`[data-panel-list] [data-part=panel-button][aria-label="${button}"]`)?.click()
        await pause(400)
        await audit(`panel ${button}`)
    }
    const kinds = new Map(index.files().filter(file => !file.isFolder).map(file => [file.fullPath.split('.').at(-1), file]))
    for (const [kind, file] of kinds) {
        await tabs.open(file.uuid)
        await pause(700)
        await audit(`a ${kind} file`)
    }
    await tabs.open(ferry)
    await until(() => editor()?.state.doc.length > 1000, 'the note again')
    click(part('tabs-menu'))
    await until(layer, 'menu')
    await audit('a menu')
    key('Escape')
    run('file.newNote')
    await until(layer, 'dialog')
    await audit('a dialog')
    key('Escape')
    await until(() => !layer(), 'dialog gone')
    palette()
    await until(() => find('[data-part=palette] input') === document.activeElement, 'palette')
    await audit('the palette')
    key('Escape')
    say('Estuary')
    await until(() => messages().length, 'message')
    await audit('a message')
    messages()[0].querySelector('[data-slot=close]').click()
    await tellAudit()

    // Signs are there at once, and still.
    run('file.save')
    await until(() => tab(ferry).dataset.saved === 'true', 'saved sign')
    await shot('motion-saved')
    await until(() => tab(ferry).dataset.saved === 'false', 'saved sign gone')

    // Reduced: the same result, at once.
    pluginSession().views.show('files')
    await until(() => row(tide), 'Files')
    await quiet()
    root.setAttribute('data-reduce', '')
    if (row(id('Places/Winter light.md'))) row(id('Places')).click()
    for (const [what, act] of Object.entries({
        'a folder': () => folder().click(), 'a folder again': () => folder().click(), 'a sidebar': () => run('view.toggleRightPanel'), 'Properties': () => part('metadata').click(),
        'a message': () => say('Estuary'), 'a menu': () => click(part('tabs-menu')),
    })) {
        await frame()
        act()
        await frame()
        await frame()
        check(!running().length, `reduced motion still moves ${what}: ${running().map(({effect}) => nameOf(effect.target))}`)
    }
    key('Escape')
    root.removeAttribute('data-reduce')

    run('app.settings')
    for (const from = performance.now(); (await stateClient.getSettings()).themeConfig?.colorMode !== 'light';) {
        check(performance.now() - from < 90000, 'Settings never finished')
        await pause(500)
    }
    await until(() => !root.classList.contains('dark'), 'day here too')
    await pause(300)
    await shot('motion-day')
    await report({failures})
    check(!failures.length, failures.join('; '))
    await report({finished: true})
    return stateClient.quit()

    /** Measures and audits Settings, then says it's done by making it day. */
    async function settings() {
        const link = path => all('[data-settings-nav] a').find(a => a.pathname === path)
        await until(() => link('/settings/view'), 'Settings')
        await size(1000, 750)
        await pause(700)
        for (let round = 0; round < 3; round++) {
            await measure('Another page', () => link('/settings/view').click())
            await measure('A switch', () => find('[role=switch]').click())
            await measure('And back', () => find('[role=switch]').click())
            await measure('The Theme page', () => link('/settings/theme').click())
        }
        await tell()
        for (const path of all('[data-settings-nav] a').map(a => a.pathname)) {
            link(path)?.click()
            await pause(500)
            await audit(path)
            const menu = all('main [aria-haspopup=listbox], main [aria-haspopup=menu]').find(el => !el.disabled && el.offsetHeight)
            if (!menu) continue
            click(menu)
            await pause(150)
            await audit(`${path}, a menu`)
            key('Escape')
            await pause(50)
        }
        await tellAudit()
        await report({settingsFailures: failures})
        check(!failures.length, failures.join('; '))
        await update(settings => { settings.themeConfig.colorMode = 'light' })
    }
}
