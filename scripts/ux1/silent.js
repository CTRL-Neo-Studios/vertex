// Presses every control in every view, dialog and Settings page, and lists what then appears, disappears or jumps without a
// movement of its own. Scratch vault only; the native file dialogs and the browser are stubs in this build.
import {registeredCommands} from '~/utils/commands'
import {stateClient} from '~/utils/stateClient'
import rest from '~/ux-rest'

/** They'd leave the place, or can't be undone here. */
const LEAVES = /delete|remove|trash|clear|discard|create|install|uninstall|clone|sign (in|out)|save|apply|approve|reject|undo|restore|import|export|share|publish|relaunch|reload|restart|check for|update|quit|close|cancel|done|continue|next|finish|set up|sync|commit|stage|push|pull|run|stop|send|retry|regenerate|allow|deny|trust|open|reveal|locate|choose|browse|from file|review|move to|new (chat|folder|note|file|workspace)|full ?screen|stock appearance|turn (on|off)|enable|disable/i
const PRESSED = 'button, [role=button], [role=switch], [role=checkbox], [role=radio], [role=tab], [role=combobox], summary, a[href], [data-commit], [data-commit-file], [data-git-file]'
const ELSEWHERE = '.workflow-viewer *, .jc-controls *, [data-part=tab], [data-part=tabs-menu], [data-part=workspace-switcher], [data-panel-toggle], [data-panel-list], [data-part=breadcrumbs], [data-part=files], [data-settings-nav], [data-settings-scope], [data-part=palette], .cm-content a'
const MOVES = /^(transform|translate|scale|rotate|opacity|clip-path|clipPath|height|width|max-height|top|left|right|bottom|margin.*|padding.*|flex.*|grid.*)$/

const ROOT = '[role=dialog], [data-part=sheet], [data-part=left], [data-part=right], [data-part=bottom], #settings-content, body'

const text = el => (el.ariaLabel || el.innerText || el.title || '').trim().replace(/\s+/g, ' ')
const place = el => {
    const at = el.closest('[data-settings-title], [data-part], [data-slot], [role]')
    return at?.dataset.settingsTitle ?? at?.dataset.part ?? at?.dataset.slot ?? at?.getAttribute('role') ?? 'body'
}
const says = el => text(el).slice(0, 34) || [...el.classList].find(name => name.startsWith('i-'))?.slice(2) || el.tagName.toLowerCase()

/** What one sees: text, icons, pictures and fields, and where. */
function scan() {
    const seen = new Map()
    for (const el of document.body.querySelectorAll('*')) {
        if (el.childElementCount && ![...el.childNodes].some(node => node.nodeType === 3 && node.data.trim())) continue
        if (!el.childElementCount && !el.textContent.trim() && !el.matches('img, input, textarea, canvas, [class*="i-lucide"], [class*="i-simple"]')) continue
        if (el.closest('svg, .cm-layer, [role=checkbox], [data-slot=viewport][role=region]')) continue
        const {left, top, width, height} = el.getBoundingClientRect()
        if (width < 2 || height < 2 || left + width < 0 || top + height < 0 || left > innerWidth || top > innerHeight) continue
        if (!el.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue
        seen.set(el, {left, top, width, height, says: el.childElementCount ? '' : el.textContent.trim(), root: el.closest(ROOT)})
    }
    return seen
}
/** What's moving now. */
const moving = () => document.getAnimations().flatMap(animation => {
    const {effect, playState} = animation
    if (playState === 'idle' || !effect?.target || effect.getComputedTiming().iterations === Infinity) return []
    return effect.getKeyframes().some(frame => Object.keys(frame).some(key => MOVES.test(key))) ? [effect.target] : []
})

export default async function silent(helpers) {
    const {win, find, all, until, pause, frame, report, key} = helpers
    const pressed = new Set(), found = new Map()
    /** What has moved since the last thing done: looking takes long, and a short movement can be over by then. */
    const touched = new Set(), {animate} = Element.prototype
    Element.prototype.animate = function (...args) {
        touched.add(this)
        return animate.apply(this, args)
    }
    for (const type of ['animationstart', 'transitionrun']) document.addEventListener(type, ({target, propertyName}) => { if (!propertyName || MOVES.test(propertyName)) touched.add(target) }, true)
    const drawn = async () => {
        await frame()
        await new Promise(resolve => {
            const {port1, port2} = new MessageChannel()
            port1.onmessage = resolve
            port2.postMessage(0)
        })
    }

    /** Does something and follows every frame of what comes of it. */
    async function watch(at, act) {
        // What has just stopped may only now be taken away.
        const recent = [moving()]
        let last = scan()
        const came = new Set(), gone = new Set(), jumps = new Map()
        touched.clear()
        await act()
        for (const from = performance.now(); performance.now() - from < 550;) {
            await drawn()
            const now = scan(), current = moving(), movers = [...recent.flat(), ...touched], carried = (el, list) => list.some(target => target.contains(el))
            const fresh = [...now].filter(([el]) => !last.has(el)), lost = [...last].filter(([el]) => !now.has(el))
            const boxes = current.map(target => target.getBoundingClientRect())
            // At first it's too faint to be seen.
            const swapped = new Set(current.filter(target => !recent.flat().includes(target)).map(target => target.closest(ROOT)))
            // Drawn again, or its text replaced.
            const again = (a, list) => list.some(([, b]) => Math.abs(a.left - b.left) < 3 && Math.abs(a.top - b.top) < 3)
            for (const [el, spot] of fresh) if (!carried(el, movers) && !again(spot, lost)) came.add(says(el))
            for (const [el, spot] of lost) {
                if (carried(el, movers) || again(spot, fresh)) continue
                // Only the new one moves where one takes the other's place. A library's own folding ends when it's covered.
                if (swapped.has(spot.root) || el.closest('[style*="--reka-"][data-state=closed]')) continue
                const x = spot.left + spot.width / 2, y = spot.top + spot.height / 2
                if (boxes.some(box => x > box.left - 24 && x < box.right + 24 && y > box.top - 24 && y < box.bottom + 24)) continue
                gone.add(spot.says.slice(0, 34) || says(el))
            }
            for (const [el, spot] of now) {
                const was = last.get(el)
                if (was && Math.abs(was.left - spot.left) + Math.abs(was.top - spot.top) > 3 && !carried(el, current) && !carried(el, movers)) jumps.set(el, (jumps.get(el) ?? 0) + 1)
            }
            last = now
            recent.push(current)
            if (recent.length > 4) recent.shift()
        }
        // Moved in many frames, it goes along with something whose size changes.
        const all = {came, gone, jumped: new Set([...jumps].filter(([, times]) => times < 4).map(([el]) => says(el)))}
        for (const kind of Object.keys(all)) if (!all[kind].size) delete all[kind]
        if (!Object.keys(all).length) return
        const what = Object.entries(all).map(([kind, set]) => `${kind}: ${[...set].slice(0, 5).join(' | ')}${set.size > 5 ? ` +${set.size - 5}` : ''}`).join('; ')
        found.set(at, what)
        await report({silent: at, what})
    }

    const press = el => {
        const init = {bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', pointerId: 1, isPrimary: true}
        const box = el.getBoundingClientRect(), at = {clientX: box.left + box.width / 2, clientY: box.top + box.height / 2}
        el.dispatchEvent(new PointerEvent('pointerdown', {...init, ...at}))
        el.dispatchEvent(new MouseEvent('mousedown', {...init, ...at}))
        el.dispatchEvent(new PointerEvent('pointerup', {...init, ...at}))
        el.dispatchEvent(new MouseEvent('mouseup', {...init, ...at}))
        el.click()
    }
    const popups = () => all('[data-reka-popper-content-wrapper] > *, [role=dialog][data-state=open]')
    const state = el => ['aria-expanded', 'aria-pressed', 'aria-checked', 'aria-selected', 'data-state'].map(name => el.getAttribute(name)).join()

    /** Every control in the topmost layer that wasn't pressed before. */
    async function probe(at, within) {
        const layer = () => within?.isConnected ? within : popups().at(-1) ?? document.body
        for (let i = 0; i < 60; i++) {
            const el = [...layer().querySelectorAll(PRESSED)].find(el => {
                if (el.disabled || el.ariaDisabled === 'true' || el.closest(ELSEWHERE) || !el.checkVisibility({visibilityProperty: true})) return false
                const {left, top, width, height} = el.getBoundingClientRect()
                if (!width || !height || top < 0 || top > innerHeight - 4 || left < 0 || left > innerWidth - 4) return false
                if (LEAVES.test(text(el)) || el.innerHTML.includes('external-link') || /^https?:/.test(el.getAttribute('href') ?? '')) return false
                const same = [...layer().querySelectorAll(el.tagName)].filter(other => other.className === el.className).length > 3
                const id = `${place(el)}|${same ? el.className : text(el).replace(/\b[\da-f]{7}\b|\d+/g, '#') || el.className}`
                if (pressed.has(id)) return false
                pressed.add(id)
                return true
            })
            if (!el) return
            const name = `${at} · ${place(el)} · ${says(el)}`, before = popups().length, was = state(el), path = location.pathname
            await watch(name, () => press(el))
            if (popups().length > before) {
                if (popups().at(-1)?.matches('[role=dialog]')) await probe(`${name} ▸`)
                await watch(`${name}, closed`, () => key('Escape'))
                for (let i = 0; i < 40 && popups().length > before; i++) {
                    if (i % 10 === 9) key('Escape')
                    await pause(50)
                }
            } else if (location.pathname !== path) {
                history.back()
                await pause(600)
            } else if (el.isConnected && state(el) !== was) await watch(`${name}, again`, () => press(el))
        }
    }

    if (win.label === 'main') return rest(helpers)
    if (win.label === 'settings') {
        await until(() => all('[data-settings-row]').length > 3, 'Settings')
        await pause(600)
        for (const path of all('[data-settings-nav] a').map(a => a.pathname)) {
            const link = () => all('[data-settings-nav] a').find(a => a.pathname === path)
            if (!link()) continue
            await watch(`settings · to ${path}`, () => link().click())
            await until(() => location.pathname.replace(/\/$/, '') === path.replace(/\/$/, ''), path)
            const page = find('[data-settings-heading]').closest('header').nextElementSibling.querySelector('[data-slot=viewport], [data-slot=root]') ?? find('#settings-content')
            for (let step = 0; step < 4; step++) {
                await probe(`settings${path.replace('/settings', '')}`)
                const area = [page, ...page.querySelectorAll('*'), page.closest('[data-slot=root]')].find(el => el && el.scrollHeight > el.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(el).overflowY))
                if (!area || area.scrollTop + area.clientHeight >= area.scrollHeight - 4) break
                area.scrollTop += area.clientHeight - 60
                await pause(250)
            }
        }
        await report({found: Object.fromEntries(found)})
        await report({finished: true})
        return stateClient.quit()
    }
    await rest(helpers, probe)
    await report({found: Object.fromEntries(found)})
    registeredCommands.get('app.settings')?.run() ?? helpers.commandHandlers.value['app.settings'].run()
}
