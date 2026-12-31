// UX16: what you do moves, both ways, for at most 300 ms, never at a constant speed, from where things were. The sides and
// the bottom panel move without laying out the page along the way, and turn around halfway. Nuxt UI's parts have their own
// motion back. The system's Reduce Motion is ignored. Nothing is slowed down here: these windows can be seen.
// Scratch profile only.
import {foldEffect, foldable, unfoldEffect} from '@codemirror/language'
import {commandHandlers} from '~/utils/commands'
import {stateClient} from '~/utils/stateClient'
import {railPreset} from '#shared/utils/themePreset'

const LONGEST = 300

export default async function motion(helpers) {
    const {win, root, find, all, part, editor, frame, until, pause, shot, report, size, check, pluginSession, update, key} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    const box = el => el.getBoundingClientRect()
    const running = () => document.getAnimations().filter(a => a.playState === 'running' && !a.timeline?.source && Number.isFinite(a.effect.getComputedTiming().endTime) && !a.effect.target?.closest('.cm-cursorLayer, [data-slot=progress]') && a.transitionProperty !== 'outline-color')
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

    /** At a constant speed. Something that turns round and round, or goes with the scroll, may. */
    const even = ({effect}) => effect.getTiming().easing === 'linear' && effect.getKeyframes().every(({easing}) => easing === 'linear')
    /** Once a picture is drawn, with all that was still to do in it. */
    const drawn = async () => {
        await frame()
        await new Promise(resolve => {
            const {port1, port2} = new MessageChannel()
            port1.onmessage = resolve
            port2.postMessage(0)
        })
    }
    const results = {}
    /** What moves after `act`, when it starts, for how long, and the frames drawn meanwhile. */
    async function measure(what, act) {
        await quiet()
        await pause(120)
        await frame()
        const start = performance.now(), result = results[what] ??= {starts: [], times: [], gaps: [], skipped: [], moved: new Map()}, met = new WeakSet()
        let last = start, first = 0, end = 0, gap = 0, skipped = 0
        act()
        while (performance.now() - start < 700) {
            await drawn()
            // Without a button's hover colour: the real pointer can rest on one here.
            const at = performance.now(), live = running().filter(({transitionProperty}) => !/color/.test(transitionProperty ?? ''))
            for (const animation of live) {
                const {animationName, transitionProperty, id, effect} = animation, name = `${animationName ?? transitionProperty ?? id} on ${nameOf(effect.target)}`
                result.moved.set(name, effect.getComputedTiming().duration)
                // How far along it is in the first picture there is of it.
                if (!met.has(animation)) skipped = Math.max(skipped, animation.currentTime - effect.getTiming().delay)
                met.add(animation)
                if (even(animation)) result.even = name
            }
            if (live.length) {
                if (first) gap = Math.max(gap, at - last)
                first ||= at
                end = at
                result.last = [...live].map(({animationName, transitionProperty, id, effect}) => `${animationName ?? transitionProperty ?? id} on ${nameOf(effect.target)}`)
            } else if (first) break
            last = at
        }
        result.starts.push(first ? first - start : 0)
        result.times.push(first ? end - first : 0)
        result.gaps.push(gap)
        result.skipped.push(skipped)
    }
    async function tell() {
        const table = {}
        for (const [what, {starts, times, gaps, skipped, moved, even, last}] of Object.entries(results)) {
            table[what] = moved.size ? `moves after ${median(starts)} ms, for ${median(times)}, longest frame ${median(gaps)}, first picture ${median(skipped)} ms in, ${moved.size} parts${median(times) > 230 ? `, last ${last}` : ''}` : 'nothing moves'
            if (even) failures.push(`${what}: ${even} at a constant speed`)
            if (median(skipped) > 20) failures.push(`${what}: its first ${median(skipped)} ms aren't seen`)
            const long = [...moved].filter(([, time]) => time > LONGEST)
            if (long.length || median(times) > LONGEST + 20) failures.push(`${what}: moves for ${median(times)} ms, ${long.slice(0, 3)}`)
        }
        await report({window: win.label, measured: table})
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
            const waits = style.animationIterationCount === 'infinite' || style.animationName.includes('vertex-fade')
            const changes = style.transitionProperty === 'none' ? 0 : longest(style.transitionDuration), moves = waits || style.animationName === 'none' ? 0 : longest(style.animationDuration)
            const constant = changes && style.transitionTimingFunction.includes('linear') || moves && style.animationTimingFunction.includes('linear')
            if (changes > LONGEST || moves > LONGEST || constant) slow.set(`${nameOf(el)}${pseudo ?? ''} ${changes || moves}`, slow.get(`${nameOf(el)}${pseudo ?? ''} ${changes || moves}`) ?? where)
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

    const ours = () => document.getAnimations().filter(({id}) => id === 'vertex-moving')
    const hold = (time, held = ours()) => {
        for (const animation of held) {
            animation.pause()
            animation.currentTime = time
        }
        return ours().length
    }
    // What moves starts from where it was: held at its start, looked at, held on its way for a picture, and finished.
    async function smooth(name, at, act, picture = 16) {
        await quiet()
        const before = at()
        act()
        await until(() => hold(0), `${name}: something moves`)
        await frame()
        hold(0)
        const after = at(), jumps = Object.keys(before).filter(it => it in after).map(it => [it, Math.round(Math.abs(after[it] - before[it]))]).sort((a, b) => b[1] - a[1])
        await report({smooth: name, seen: jumps.length, worst: jumps[0]?.join(' ')})
        if (!jumps.length || jumps[0][1] > 5) failures.push(`${name}: jumps ${jumps[0]?.join(' ') ?? 'nothing to see'}`)
        hold(picture)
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
        check(all('[data-tab]').every(el => !el.style.translate), 'the dropped tab isn\'t in its place')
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
    // Another tab: the mark slides over from the last one, the note comes in from the side its tab is on, and the others make
    // way for what opens and close up after what goes.
    const markOf = selector => ours().find(({effect}) => effect.pseudoElement === '::before' && effect.target.matches(selector))
    const cameFrom = animation => {
        const {e, f} = new DOMMatrix(animation.effect.getKeyframes()[0].transform), {left, top} = box(animation.effect.target)
        return {left: left + e, top: top + f}
    }
    const coming = holder => ours().find(({effect}) => !effect.pseudoElement && effect.target.contains(holder()) && effect.getKeyframes()[0].opacity === '0')
    for (const id of [tide, ferry, tabs.list()[0].id, ferry]) {
        if (tabs.active() === id) continue
        await quiet()
        const last = tabs.active(), was = box(tab(last)), at = one => tabs.list().findIndex(tab => tab.id === one), side = Math.sign(at(id) - at(last))
        tab(id).querySelector('button').click()
        await until(() => markOf('[data-tab]'), 'the mark sliding')
        const from = cameFrom(markOf('[data-tab]'))
        if (Math.abs(from.left - was.left) > 3) failures.push(`the mark came from ${from.left}, not ${was.left}`)
        await until(() => coming(() => part('paper')), 'the note coming in')
        const [start] = coming(() => part('paper')).effect.getKeyframes()
        if (Math.sign(parseFloat(start.translate)) !== side) failures.push(`the note came from ${start.translate}, with its tab at ${side}`)
        hold(40)
        await shot(`motion-to-tab-${side > 0 ? 'right' : 'left'}`)
        for (const animation of ours()) animation.finish()
        await until(() => editor()?.state.doc.length, 'the note')
    }
    {
        const places = without => () => Object.fromEntries(all('[data-tab]').filter(el => el.dataset.tab !== without).map(el => [el.dataset.tab.slice(0, 6), box(el).left]))
        const third = tabs.list()[1].id
        await smooth('tabs close up', places(third), () => { void tabs.close(third) })
        await smooth('tabs make room', places(third), () => { void tabs.open(third) })
        await tabs.open(ferry)
        await until(() => editor()?.state.doc.length > 1000, 'the long note again')
        // More tabs than fit: closing the last one leaves less to scroll, and the strip follows.
        await size(620, 600)
        const last = tabs.list().at(-1).id
        await tabs.open(last)
        await pause(600)
        check(list().scrollLeft > 20, `the strip isn't full: ${list().scrollLeft}`)
        await smooth('full strip closes up', places(last), () => { void tabs.close(last) })
        await tabs.open(last)
        await tabs.open(ferry)
        await size(1240, 800)
        await pause(400)
    }
    for (const name of ['Chats', 'Files']) {
        await quiet()
        const was = box(find('[data-panel-list=left] [aria-pressed=true]'))
        view(name).click()
        await until(() => markOf('.panel-button') && coming(() => find('[data-panel-list=left]').parentElement.querySelector('[data-slot=root]:last-child, [role=tree]')), `${name} coming in`)
        const from = cameFrom(markOf('.panel-button'))
        if (Math.abs(from.left - was.left) + Math.abs(from.top - was.top) > 3) failures.push(`${name}: the mark came from ${from.left}, ${from.top}`)
        hold(40)
        await shot(`motion-view-${name.toLowerCase()}`)
        for (const animation of ours()) animation.finish()
    }
    await until(() => row(tide), 'Files again')
    {
        const slots = () => all('[data-panel-list=left] [data-panel-slot]'), [first, , third] = slots(), data = new DataTransfer(), labels = () => slots().map(el => el.ariaLabel).join(), before = labels(), at = box(third)
        send(first, 'dragstart', box(first).left + 8, box(first).top + 8, data)
        await pause(50)
        await smooth('buttons part', () => Object.fromEntries(slots().filter(el => el !== first).map(el => [el.ariaLabel, box(el).left + box(el).top * 1000])), () => send(third, 'dragover', at.right - 3, at.top + 8, data))
        send(third, 'drop', at.right - 3, at.top + 8, data)
        send(first, 'dragend', at.right - 3, at.top + 8, data)
        await until(() => labels() !== before, 'buttons rearranged')
        await frame()
        check(slots().every(el => !el.style.order && !('lifted' in el.dataset)), 'a drag left its order behind')
        // Into another side's buttons, which make room too.
        const shown = !part('right') || part('right').inert
        if (shown) find('[data-panel-toggle=right]').click()
        await until(() => find('[data-panel-list=right] [data-panel-slot]'), 'right side')
        await quiet()
        const there = () => all('[data-panel-list=right] [data-panel-slot]'), source = slots()[0], to = box(there()[0]), name = source.ariaLabel, move = new DataTransfer()
        const places = () => Object.fromEntries(there().filter(el => el.ariaLabel !== name).map(el => [el.ariaLabel, box(el).left]))
        source.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, button: 0, pointerType: 'mouse'}))
        send(source, 'dragstart', box(source).left + 8, box(source).top + 8, move)
        await pause(50)
        await smooth('other buttons make room', places, () => send(there()[0], 'dragover', to.left + 2, to.top + 8, move))
        await until(() => there()[0].previousElementSibling, 'a place for the button')
        send(there()[0], 'drop', to.left + 2, to.top + 8, move)
        send(source, 'dragend', to.left + 2, to.top + 8, move)
        await until(() => there()[0].ariaLabel === name, 'the button in the other side')
        await quiet()
        check(there()[0].parentElement.children.length === there().length, 'the empty place stayed')
        const back = there()[0], home = slots()[0], at2 = box(home), again = new DataTransfer()
        send(back, 'dragstart', box(back).left + 8, box(back).top + 8, again)
        send(home, 'dragover', at2.left + 2, at2.top + 8, again)
        send(home, 'drop', at2.left + 2, at2.top + 8, again)
        send(back, 'dragend', at2.left + 2, at2.top + 8, again)
        await until(() => slots()[0].ariaLabel === name, 'the button back')
        if (shown) find('[data-panel-toggle=right]').click()
        await quiet()
        view('Files').click()
        await until(() => row(tide), 'Files after the drag')
        await quiet()
    }
    {
        const below = () => Object.fromEntries(['Places', 'Research'].map(name => [name, box(row(id(name)).closest('li')).top]))
        folder().click()
        await until(() => !row(winter), 'folder closed')
        await smooth('folder opens', below, () => folder().click())
        check(row(winter), 'folder left closed')
        // Not those further down than one sees: they come only from the edge.
        const lines = names => Object.fromEntries([...editor().contentDOM.children].filter(el => box(el).top < box(part('paper')).bottom && names.some(name => el.innerText.startsWith(name))).map(el => [el.innerText.slice(0, 9), box(el).top]))
        const range = heading()
        check(range, 'nothing to fold')
        editor().dispatch({effects: foldEffect.of(range)})
        await pause(100)
        await smooth('section opens', () => lines(['The crossing', 'Soundings']), () => editor().dispatch({effects: unfoldEffect.of(range)}))
        await smooth('section closes', () => lines(['The crossing', 'Soundings']), () => editor().dispatch({effects: foldEffect.of(range)}))
        await quiet()
        check(!find('.cm-scroller[inert] .cm-line'), 'a picture of a line stayed')
        editor().dispatch({effects: unfoldEffect.of(range)})
        await quiet()
        await smooth('properties open', () => lines(['The crossing']), () => part('metadata').click())
        {
            const rows = () => ({...lines(['The night', 'There was']), ...Object.fromEntries(all('.cm-properties > *').map(el => [el.innerText.trim().slice(0, 9), box(el).top]))})
            await quiet()
            await smooth('a property comes', rows, () => find('.cm-properties-add').click())
            await until(() => find('.cm-property-draft input'), 'draft')
            const field = find('.cm-property-draft input')
            field.focus()
            await quiet()
            await smooth('a property goes', rows, () => field.dispatchEvent(new FocusEvent('focusout', {bubbles: true})))
            await quiet()
            check(!find('.cm-property-draft'), 'the draft stayed')
            // They don't close around the focus; a real press takes it away.
            document.activeElement.blur()
            await quiet()
        }
        await smooth('properties close', () => lines(['The crossing']), () => part('metadata').click())
        await smooth('folder closes', below, () => folder().click())
        folder().click()
        await until(() => row(winter), 'folder open again')
        await quiet()
    }
    // What changes in an element marked `data-flow`, whatever made the change.
    {
        const block = document.createElement('div'), made = name => Object.assign(document.createElement('div'), {textContent: name, className: 'flowing', style: 'height: 32px'})
        Object.assign(block.style, {position: 'fixed', left: '420px', top: '120px', width: '320px', zIndex: '99', background: 'var(--ui-bg-elevated)'})
        block.dataset.flow = ''
        const [a, b, c, d] = ['Marram', 'Kittiwake', 'Dunlin', 'Saltire'].map(made)
        block.append(a, b, c, d)
        document.body.append(block)
        await frame()
        await pause(60)
        const at = () => Object.fromEntries([a, c, d].map(el => [el.textContent, box(el).top])), touch = () => document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))
        touch()
        await smooth('a row goes', at, () => b.remove())
        await quiet()
        check(!b.isConnected && box(c).top === box(a).bottom && block.children.length === 3, 'a row that went is still there')
        touch()
        const again = made('Kittiwake')
        await smooth('a row comes', at, () => a.after(again))
        await quiet()
        touch()
        await smooth('rows trade places', at, () => a.before(d))
        await quiet()
        check([...block.children].map(el => el.textContent).join() === 'Saltire,Marram,Kittiwake,Dunlin', 'wrong order')
        touch()
        again.remove()
        await frame()
        for (let i = 0; i < 2; i++) { hold(60); await frame() }
        const half = box(c).top
        a.after(made('Kittiwake'))
        await frame()
        hold(0, ours().filter(animation => animation.playState === 'running'))
        if (Math.abs(box(c).top - half) > 2) failures.push(`a row coming back halfway: jumps ${box(c).top - half}`)
        for (const animation of ours()) animation.finish()
        await frame()
        await pause(30)
        check(block.children.length === 4 && box(c).top === box(block.children[2]).bottom, 'not at rest after turning around')
        block.remove()
    }
    // To a heading: the note is there at once, and starts from where it was.
    {
        const paper = part('paper'), was = paper.scrollTop, heading = () => all('[data-heading]').at(-1)
        if (!heading()) pluginSession().views.show('toc')
        await until(heading, 'outline')
        await quiet()
        heading().click()
        await until(() => paper.scrollTop !== was && ours().some(({effect}) => effect.target === paper.firstElementChild), 'the note glides')
        await quiet()
        paper.scrollTop = 0
        await pause(200)
    }
    {
        const from = row(winter), data = new DataTransfer(), to = row(id('Places')), grab = from.querySelector('[data-grab]'), y = box(to).top + 8
        send(grab, 'dragstart', box(from).left + 40, box(from).top + 8, data)
        send(to, 'dragover', box(to).left + 40, y, data)
        send(to, 'drop', box(to).left + 40, y, data)
        send(grab, 'dragend', box(to).left + 40, y, data)
        await until(() => index.byPath(`${session.rootPath}/Places/Winter light.md`) && row(winter), 'moved file drawn')
        for (const message of messages()) message.querySelector('[data-slot=close]').click()
        await until(() => !messages().length, 'no message left')
    }

    // The sides and the bottom panel: from where things were, both ways, and turned around halfway.
    {
        const workspace = part('workspace')
        const sheet = () => part('back').offsetParent ? part('back') : part('bottom') ? part('sheet') : part('desk').querySelector(':scope > [data-slot=body]')
        const seen = () => {
            const {left, right, top, bottom} = box(sheet()), at = {left, right, top, bottom, text: box(editor().contentDOM).left, line: editor().coordsAtPos(0)?.top}
            for (const name of ['workspace-switcher', 'tabs-menu', 'metadata', 'format', 'side-status']) if (part(name)?.offsetWidth) at[name] = box(part(name)).left
            for (const el of all('[data-tab]')) at[el.dataset.tab.slice(0, 6)] = box(el).left
            for (const side of ['left', 'right']) if (part(side)) at[`the ${side} side`] = box(part(side)).left
            if (part('bottom')) at['the bottom panel'] = box(part('bottom')).top
            for (const [i, el] of all('[data-part=bottom-row] > :not(.flex-1)').entries()) at[`bottom row ${i}`] = box(el).left
            return at
        }
        const rest = async what => {
            await until(() => !workspace.hasAttribute('data-moving'), `${what} at rest`)
            const left = ['--side-width', '--reveal-height'].filter(name => all('[data-part]').some(el => el.style.getPropertyValue(name)))
            check(!left.length && !part('back').offsetParent, `${what} left ${left} behind`)
        }
        if (!part('bottom')) run('view.toggleBottomPanel')
        if (!part('right')) run('view.toggleRightPanel')
        await pause(400)
        for (const [w, h] of [[1240, 800], [820, 600]]) {
            await size(w, h)
            await pause(300)
            for (const [name, command] of [['left', 'view.toggleLeftPanel'], ['right', 'view.toggleRightPanel'], ['bottom', 'view.toggleBottomPanel']]) for (const way of ['closes', 'opens']) {
                await smooth(`${name} ${way} ${w}`, seen, () => run(command), 40)
                await rest(`${name} ${way}`)
                const props = new Set()
                run(command)
                await until(ours().length ? () => true : () => ours().length, `${name} moving`)
                // What loads inside it may fade in.
                const panels = ours().filter(({effect}) => !effect.target.parentElement.closest(`[data-part=${name}]`))
                for (const {effect} of panels) for (const frame of effect.getKeyframes()) for (const key of Object.keys(frame)) props.add(`${nameOf(effect.target)} ${key}`)
                check(![...props].some(key => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'translate', 'clipPath'].includes(key.split(' ').at(-1))), `${name} moves by ${[...props]}`)
                for (let i = 0; i < 3; i++) {
                    hold(50, ours().filter(animation => animation.playState === 'running'))
                    await frame()
                }
                hold(50, ours().filter(animation => animation.playState === 'running'))
                const before = seen()
                run(command)
                await until(() => ours().some(animation => animation.playState === 'running'), `${name} turning around`)
                // Tabs whose width goes by the strip's set out once they're measured.
                for (let i = 0; i < 2; i++) {
                    hold(0, ours().filter(animation => animation.playState === 'running'))
                    await frame()
                }
                // What was on its way and goes on is held where it was.
                hold(0, ours().filter(animation => animation.playState === 'running'))
                const after = seen(), jumps = Object.keys(before).filter(it => it in after).map(it => [it, Math.round(Math.abs(after[it] - before[it]))]).filter(([, by]) => by > 3)
                if (jumps.length) failures.push(`${name} ${way} at ${w}, turned around: jumps ${jumps.join('; ')}`)
                for (const animation of ours()) animation.finish()
                await rest(`${name} turned around`)
            }
        }
        await size(1240, 800)
        await pause(300) // A movement ends at once where the window changes size.
        // The bottom panel on its own, whose going takes the page's edges with it.
        for (const side of ['Left', 'Right']) run(`view.toggle${side}Panel`)
        await until(() => ours().length, 'both sides closing')
        await rest('both sides shut')
        for (const way of ['closes', 'opens']) {
            await smooth(`bottom ${way} alone`, seen, () => run('view.toggleBottomPanel'), 40)
            await rest(`bottom ${way} alone`)
        }
        for (const side of ['Left', 'Right']) run(`view.toggle${side}Panel`)
        await until(() => ours().length, 'both sides opening')
        await rest('both sides open')
        // The same with the views in strips, which a side slides under, and with the tabs along the side.
        const {preset} = (await stateClient.getSettings()).advancedThemeConfig ?? {}
        for (const [layout, change, back] of [
            ['strips', (_, panels) => { panels.style = 'strip' }, (_, panels) => { panels.style = 'buttons' }],
            ['tabs at the side', settings => { settings.advancedThemeConfig.preset = JSON.stringify(railPreset) }, settings => { settings.advancedThemeConfig.preset = preset ?? '' }],
        ]) {
            await update(change)
            await pause(600)
            for (const [name, command] of [['left', 'view.toggleLeftPanel'], ['right', 'view.toggleRightPanel']]) for (const way of ['closes', 'opens']) {
                await smooth(`${name} ${way} with ${layout}`, seen, () => run(command), 40)
                await rest(`${name} ${way} with ${layout}`)
            }
            await update(back)
            await pause(600)
        }
    }

    // Frames, as they come: from the click to the first one that moves, and the longest wait after that. Reads nothing else.
    {
        const paces = {}
        for (let round = 0; round < 3; round++) for (const [what, command] of [['nothing'], ['left closes', 'view.toggleLeftPanel'], ['left opens', 'view.toggleLeftPanel'], ['right closes', 'view.toggleRightPanel'],
            ['right opens', 'view.toggleRightPanel'], ['bottom closes', 'view.toggleBottomPanel'], ['bottom opens', 'view.toggleBottomPanel']]) {
            await quiet()
            await pause(350)
            await frame()
            const start = performance.now(), at = []
            if (command) run(command)
            while (performance.now() - start < 300) {
                await frame()
                if (!command || part('workspace').hasAttribute('data-moving')) at.push(performance.now())
            }
            const gaps = at.slice(1).map((time, i) => time - at[i]), row = paces[what] ??= {starts: [], frames: [], longest: []}
            row.starts.push(at[0] - start)
            row.frames.push(1000 * gaps.length / (at.at(-1) - at[0]))
            row.longest.push(Math.max(...gaps))
        }
        await report({pace: Object.fromEntries(Object.entries(paces).map(([what, {starts, frames, longest}]) => [what, `${median(starts)} ms to the first, ${median(frames)} a second, longest ${longest.map(Math.round).join(' ')}`]))})
    }

    // From the click until nothing moves any more.
    for (let round = 0; round < 3; round++) {
        await measure('Close a sidebar', () => run('view.toggleLeftPanel'))
        await measure('Open a sidebar', () => run('view.toggleLeftPanel'))
        await measure('Close the bottom panel', () => run('view.toggleBottomPanel'))
        await measure('Open the bottom panel', () => run('view.toggleBottomPanel'))
        await measure('Close a folder', () => folder().click())
        await measure('Open a folder', () => folder().click())
        const range = heading()
        await measure('Fold a section', () => editor().dispatch({effects: foldEffect.of(range)}))
        await measure('Unfold a section', () => editor().dispatch({effects: unfoldEffect.of(range)}))
        await measure('Open Properties', () => part('metadata').click())
        await measure('Close Properties', () => part('metadata').click())
        await measure('Go to a tab', () => tab(tide).querySelector('button').click())
        await measure('Go to a long note\'s tab', () => tab(ferry).querySelector('button').click())
        await measure('Another panel view', () => view('Chats').click())
        await measure('And back', () => view('Files').click())
        await measure('Open a menu', () => click(part('tabs-menu')))
        check(layer(), 'no menu')
        await measure('Close a menu', () => key('Escape'))
        await until(() => !layer(), 'menu gone')
        await measure('Open a file\'s menu', () => row(tide).dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, clientX: box(row(tide)).left + 40, clientY: box(row(tide)).top + 8})))
        check(layer(), 'no file menu')
        await measure('Close a file\'s menu', () => key('Escape'))
        await until(() => !layer(), 'file menu gone')
        await measure('Open a dialog', () => run('file.newNote'))
        check(layer(), 'no dialog')
        await measure('Close a dialog', () => key('Escape'))
        await until(() => !layer(), 'dialog gone')
        await measure('Open the palette', palette)
        await measure('Close the palette', () => key('Escape'))
        await until(() => !layer(), 'palette gone')
        await measure('A message comes', () => say(`Estuary ${round}`))
        check(messages().length === 1, 'no message')
        await measure('And goes', () => messages()[0].querySelector('[data-slot=close]').click())
        await until(() => !messages().length, 'message gone')
    }
    // Only what's covered so far; what still switches at once is UX16.3 to UX16.5's.
    for (const what of ['Go to a tab', 'Go to a long note\'s tab', 'Another panel view', 'And back', 'Close a sidebar', 'Open a sidebar', 'Close the bottom panel', 'Open the bottom panel', 'Open a folder', 'Unfold a section', 'Open Properties', 'Open a menu', 'Close a menu', 'Open a file\'s menu', 'Close a file\'s menu',
        'Open a dialog', 'Close a dialog', 'Open the palette', 'Close the palette', 'A message comes', 'And goes']) if (!results[what].moved.size) failures.push(`${what}: nothing moves`)

    // The system's Reduce Motion changes nothing: no style asks for it.
    {
        const asks = rules => [...rules].flatMap(rule => [...rule.media?.mediaText.includes('prefers-reduced-motion') ? [rule.media.mediaText] : [], ...rule.cssRules ? asks(rule.cssRules) : []])
        const found = [...document.styleSheets].flatMap(sheet => asks(sheet.cssRules))
        if (found.length) failures.push(`${found.length} styles follow Reduce Motion`)
    }

    // The cursor waits, unseen, where its line ends up.
    const soundings = editor().state.doc.toString().indexOf('## Soundings'), range = heading()
    for (const [what, open, close] of [
        ['Properties', () => part('metadata').click(), () => part('metadata').click()],
        ['a section', () => editor().dispatch({effects: unfoldEffect.of(range)}), () => editor().dispatch({effects: foldEffect.of(range)})],
    ]) {
        const at = what === 'Properties' ? editor().state.doc.toString().indexOf('## The crossing') : soundings
        editor().dispatch({selection: {anchor: at}})
        // Not by `coordsAtPos`: it makes the editor measure, and what it's in the middle of shows.
        const lineTop = () => {
            const {node} = editor().domAtPos(at)
            return box((node.nodeType === 1 ? node : node.parentElement).closest('.cm-line')).top
        }
        // The cursor itself isn't drawn in a window that isn't in front, its place is.
        const off = () => box(find('.cm-cursorLayer')).top + parseFloat(find('.cm-cursorLayer .cm-cursor-primary').style.top) - lineTop()
        if (what === 'a section') close()
        await quiet()
        await pause(250)
        const line = () => Math.round(lineTop()), was = line(), path = new Set(), before = off()
        let under = 0, again = false
        const when = []
        open()
        for (const from = performance.now(); performance.now() - from < 350;) {
            await drawn()
            // Halfway, the editor draws its cursor again, as it does when you go to another window.
            if (!again && line() - was > 30) {
                again = true
                editor().dispatch({selection: {anchor: at}})
                await drawn()
            }
            // Below what's in view a line stops at the edge.
            const unseen = getComputedStyle(find('.cm-cursorLayer')).opacity < .5 || lineTop() > box(part('paper')).bottom
            const away = unseen ? 0 : Math.round(Math.abs(off() - before))
            under = Math.max(under, away)
            if (away > 3) when.push(`${away} at ${Math.round(performance.now() - from)} ms, line at ${line() - was}, drawn again ${again}`)
            path.add(line())
        }
        await quiet()
        await pause(50)
        const by = Math.round(off() - before)
        await report({cursorOff: what, under, by})
        // In real time: held still, a movement that something else ends at once looks fine.
        const stops = [...path].filter(top => top > was && top < line()).length
        if (stops < 8) failures.push(`${what}: only ${stops} pictures between shut and open`)
        if (by || under > 3) failures.push(`${what}: the cursor is ${under} px off its line on the way, ${by} after: ${when.join('; ')}`)
        if (what === 'Properties') close()
        await quiet()
        await pause(250)
    }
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

    run('file.save')
    await until(() => tab(ferry).dataset.saved === 'true', 'saved sign')
    await shot('motion-saved')
    await until(() => tab(ferry).dataset.saved === 'false', 'saved sign gone')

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
        link('/settings/view').click()
        await until(() => find('[role=switch]'), 'View settings')
        await pause(700)
        for (let round = 0; round < 3; round++) {
            await measure('A switch', () => find('[role=switch]').click())
            await measure('And back', () => find('[role=switch]').click())
            check(results['A switch'].moved.size && results['And back'].moved.size, 'a switch doesn\'t move')
        }
        await tell()
        const moving = (el, pseudo = null) => document.getAnimations().find(({id, effect}) => id === 'vertex-moving' && effect.target === el && effect.pseudoElement === pseudo)
        const start = animation => animation.effect.getKeyframes()[0]
        await quiet()
        const from = box(link('/settings/view')).top, to = link('/settings/general')
        to.click()
        await until(() => moving(to, '::before'), 'the mark sliding in Settings')
        const at = box(to).top + new DOMMatrix(start(moving(to, '::before')).transform).f
        if (Math.abs(at - from) > 3) failures.push(`the mark in Settings came from ${at}, not ${from}`)
        // Narrow, the list and the page slide over each other.
        await size(600, 750)
        await until(() => find('[data-settings-back]'), 'narrow Settings')
        await pause(400)
        find('[data-settings-back]').click()
        const list = () => find('[data-settings-nav]').parentElement, page = () => find('#settings-content')
        await until(() => moving(list()), 'the list sliding in')
        if (!start(moving(list())).translate.startsWith('-24px')) failures.push(`the list came from ${start(moving(list())).translate}`)
        await quiet()
        link('/settings/view').click()
        await until(() => moving(page()), 'the page sliding in')
        if (!start(moving(page())).translate.startsWith('24px')) failures.push(`the page came from ${start(moving(page())).translate}`)
        await quiet()
        await size(1000, 750)
        await pause(400)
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
