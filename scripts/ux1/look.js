// What a person sees at an edge, a line, a scrollbar and a highlight. Reads the rendered app; changes only the scratch vault.
import {getAllWindows} from '@tauri-apps/api/window'
import {stateClient} from '~/utils/stateClient'
import {officialThemes, themeSides} from '#shared/utils/officialThemes'
import controls from '~/ux-controls'

const shown = el => {
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && box.right > 0 && box.bottom > 0 && box.left < innerWidth && box.top < innerHeight
        && el.checkVisibility({opacityProperty: true, visibilityProperty: true})
}
const name = el => el.dataset.part || el.dataset.slot || el.getAttribute('role') || el.tagName.toLowerCase()
const where = el => {
    const parts = []
    for (let at = el; at && at !== document.body && parts.length < 4; at = at.parentElement) {
        if (at === el || at.dataset.part || at.dataset.panelId || at.dataset.settingsTitle || at.dataset.settingsNav !== undefined) {
            parts.unshift(at.dataset.settingsTitle ? 'section' : at.dataset.settingsNav !== undefined ? 'settings-nav' : name(at))
        }
    }
    return parts.join(' > ')
}
const alpha = color => {
    const number = /\/\s*([\d.]+)\)|rgba\([^)]*,\s*([\d.]+)\)/.exec(color)
    return color === 'transparent' ? 0 : number ? Number(number[1] ?? number[2]) : 1
}
/** The app's side of an edge: a mask on the area, or the gradient drawn over a note or a Settings page. */
const faded = (el, side) => {
    const drawn = [...el.parentElement.children].find(edge => edge.matches(`.edge-${side}`))
    return drawn ? drawn.dataset.shown === 'true' : parseFloat(getComputedStyle(el).getPropertyValue(`--fade-${side}`)) > 0
}

/** A scroller whose content continues past an edge without fading there, and the width its scrollbar takes. */
export function edges() {
    const cuts = [], bars = []
    for (const el of document.querySelectorAll('body *')) {
        const style = getComputedStyle(el)
        const y = /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4
        const x = /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 4
        const needless = ['left', 'right'].filter(side => !x && parseFloat(style.getPropertyValue(`--fade-${side}`)) > 1)
        if (needless.length && shown(el)) cuts.push(`${where(el)}: fades ${needless.join(' ')} for nothing`)
        if ((!y && !x) || !shown(el)) continue
        const cut = []
        if (y && el.scrollTop > 4 && !faded(el, 'top')) cut.push('top')
        if (y && el.scrollTop + el.clientHeight < el.scrollHeight - 4 && !faded(el, 'bottom')) cut.push('bottom')
        if (el.dataset.part === 'files') {
            // The fill and the tag run to the edge; a name that continues past it fades by itself.
            const box = el.getBoundingClientRect(), right = box.left + el.clientWidth
            const sharp = [...el.querySelectorAll('[data-grab]')].filter(grab => {
                const at = grab.getBoundingClientRect()
                return (at.right > right + 1 || at.left < box.left - 1) && !grab.closest('[data-clip]')
            })
            if (sharp.length) cut.push(`${sharp.length} names`)
        } else {
            if (x && el.scrollLeft > 4 && !faded(el, 'left')) cut.push('left')
            if (x && el.scrollLeft + el.clientWidth < el.scrollWidth - 4 && !faded(el, 'right')) cut.push('right')
        }
        if (cut.length) cuts.push(`${where(el)}: ${cut.join(' ')}`)
        const bar = Math.max(y ? el.offsetWidth - el.clientWidth : 0, x ? el.offsetHeight - el.clientHeight : 0)
        if (bar > 12) bars.push(`${where(el)}: ${bar}px`)
    }
    return {cuts, bars}
}

/** Lines that divide the layout. Fields, tables, floating surfaces, focus and real controls keep theirs. */
export function lines() {
    const found = {}
    const keep = 'input, textarea, table, button, [role=combobox], [role=switch], [role=checkbox], [role=dialog], [role=menu], [role=listbox], .cm-content *, kbd'
    for (const el of document.querySelectorAll('body *')) {
        if (el.closest(keep) || !shown(el)) continue
        const style = getComputedStyle(el), box = el.getBoundingClientRect()
        const sides = ['Top', 'Right', 'Bottom', 'Left'].filter(side => parseFloat(style[`border${side}Width`]) > 0
            && style[`border${side}Style`] !== 'none' && alpha(style[`border${side}Color`]) > .03
            && (/Top|Bottom/.test(side) ? box.width : box.height) > 60)
        const ring = /(^|, )(rgb|oklch|oklab|color)[^,]*\([^)]*\) 0px 0px 0px 1px/.test(style.boxShadow) && !/\/ 0\)/.test(style.boxShadow.split(' 0px 0px 0px 1px')[0])
        const thin = (box.height <= 1.5 && box.width > 60 || box.width <= 1.5 && box.height > 60) && alpha(style.backgroundColor) > .03
        if (!sides.length && !ring && !thin) continue
        const curved = sides.length && sides.length < 4 && parseFloat(style.borderBottomLeftRadius) > 0
        const key = `${where(el)}: ${ring ? 'ring' : thin ? 'rule' : sides.join('').toLowerCase()}${curved ? ' (curved ends)' : ''}`
        found[key] = (found[key] ?? 0) + 1
    }
    return found
}

// WebKit's notice that sizes changed while they were being reported: harmless, and older than these fades with many tabs open.
window.addEventListener('error', event => { if (event.message?.startsWith('ResizeObserver loop')) event.stopImmediatePropagation() }, {capture: true})

const percentile = values => values.toSorted((a, b) => a - b)[Math.floor(values.length * .95)]

export default async function look(helpers) {
    const {win, root, find, all, part, until, pause, frame, shot, report, invoke, size, check, pluginSession, editor, update} = helpers
    const problems = []
    const audit = async at => {
        await pause(350)
        const {cuts, bars} = edges(), found = lines()
        await report({audit: at, cuts, bars, lines: found})
        await shot(`look-${at}`)
        const curls = Object.keys(found).filter(key => key.includes('curved'))
        if (cuts.length || bars.length || curls.length) problems.push({at, cuts, bars, curls})
    }
    const settled = () => check(!problems.length, `edges, scrollbars or curled lines: ${JSON.stringify(problems)}`)
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        await audit('home')
        await size(900, 400)
        await audit('home-short')
        settled()
        return recent().click()
    }
    if (win.label === 'settings') {
        await until(() => all('[data-settings-row]').length > 3, 'Settings')
        for (const path of all('[data-settings-nav] a').map(a => a.pathname)) {
            all('[data-settings-nav] a').find(a => a.pathname === path).click()
            await until(() => location.pathname.replace(/\/$/, '') === path.replace(/\/$/, '') && find('[data-settings-row]'), path)
            const page = find('[data-settings-heading]').closest('header').nextElementSibling
            find('[data-settings-nav]').scrollTop = 90
            page.scrollTop = 160
            await audit(`settings${path.replace('/settings', '').replaceAll('/', '-') || '-about'}`)
        }
        // A long list's search stays where it is while the list scrolls under it.
        all('[data-settings-nav] a').find(a => a.pathname === '/settings/plugins').click()
        const tools = () => find('[data-settings-list-tools]')
        await until(() => tools() && all('[data-settings-list-row]').length > 8, 'plugin list')
        const page = tools().closest('[data-slot=root]')
        page.scrollTop = 500
        await pause(400)
        const box = tools().getBoundingClientRect(), field = tools().querySelector('input'), at = field.getBoundingClientRect()
        check(Math.abs(box.top - page.getBoundingClientRect().top) <= 1 && field.contains(document.elementFromPoint(at.left + 40, at.top + at.height / 2)), 'list search scrolled away')
        await shot('look-settings-list')
        check(getComputedStyle(find('#settings-sidebar')).backgroundColor !== getComputedStyle(find('#settings-content > div')).backgroundColor, 'Settings columns share one tone')
        settled()
        return win.close()
    }
    await until(() => pluginSession() && find('[data-part=files] li'), 'workspace')
    const {files, tabs, index, session} = pluginSession(), vault = files.vault()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    const made = []
    await vault.createFolder('Logbook')
    for (const [folder, names] of Object.entries({
        'Logbook/Crossings': ['The long winter crossing from North Harbour', 'Ferry log 1974', 'Ferry log 1975', 'Ferry log 1976', 'Letters home'],
        'Logbook/People': ['The deckhand', 'The lighthouse keeper of the outer channel', 'Woman with an orange', 'A man taking off his cap'],
        'Logbook/Weather': ['Fog', 'Low cloud over the slip', 'Rain at a quarter to eleven', 'Squall', 'Still water', 'Wind from the north-west'],
        'Atlas': ['Boatsheds', 'Breakwater', 'Central channel layout diagram', 'Harbour master plan', 'Outer islands', 'Soundings', 'The pier'],
    })) {
        await vault.createFolder(folder)
        for (const title of names) {
            await vault.create(`${folder}/${title}.md`, `# ${title}\n\nA note.`)
            made.push(`${folder}/${title}.md`)
        }
    }
    await vault.create('Atlas/Long crossing.md', Array.from({length: 400}, (_, i) =>
        i % 20 ? `Paragraph ${i}. The **tide** ran out past the [[Boatsheds]] and nobody hurried to follow it across the wet sand.` : `## Part ${i / 20}`).join('\n\n'))
    made.push('Atlas/Long crossing.md')
    const byPath = path => index.byPath(`${session.rootPath}/${path}`)
    await until(() => made.every(byPath), 'indexed')
    const ferry = tabs.active(), tree = () => part('files'), rowOf = id => tree()?.querySelector(`[data-id="${id}"]`)?.closest('[role=treeitem]')
    const fill = row => getComputedStyle(row, '::before').backgroundColor
    const open = made.map(path => byPath(path).uuid)
    await size(1100, 700)

    // The open file's row says so, in the accent and in view, however its tab came to the front.
    const marked = async how => {
        const id = tabs.active()
        await until(() => rowOf(id)?.matches('[aria-current=page][aria-selected=true]'), `${how}: open file's row`)
        await pause(200)
        const box = rowOf(id).getBoundingClientRect(), view = tree().getBoundingClientRect()
        check(box.top >= view.top + (faded(tree(), 'top') ? 31 : 0) && box.bottom <= view.bottom - (faded(tree(), 'bottom') ? 31 : 0), `${how}: row under an edge`)
        const accent = fill(rowOf(id)), current = tree().querySelectorAll('[aria-current=page]')
        check(alpha(accent) > .1 && current.length === 1, `${how}: ${current.length} open rows, ${accent}`)
        check([...tree().querySelectorAll('[role=treeitem]')].every(row => row === rowOf(id) || (fill(row) !== accent && row.getAttribute('aria-selected') !== 'true')), `${how}: another row is marked`)
        const drawn = getComputedStyle(rowOf(id), '::before')
        check(Math.abs(parseFloat(drawn.width) - tree().clientWidth) <= 1, `${how}: fill is ${drawn.width} of ${tree().clientWidth}px`)
        await report({marked: how})
    }
    files.openFolders.value = []
    for (const id of open) await tabs.open(id)
    await marked('opened inside closed folders')
    // Springing back from an edge, the tree reports a scroll position past its end. Its rows must not follow it.
    const wide = tree().scrollWidth
    tree().style.setProperty('--view-x', `${wide}px`)
    check(tree().scrollWidth === wide, `overscroll widened Files from ${wide} to ${tree().scrollWidth}px`)
    const tag = tree().querySelector('[data-tail]').getBoundingClientRect(), edge = tree().getBoundingClientRect().left + tree().clientWidth
    check(Math.abs(edge - tag.right - 10) <= 1, `tag ${edge - tag.right}px from the edge`)
    tree().style.setProperty('--view-x', '0px')
    rowOf(byPath('Atlas/Boatsheds.md').uuid).click()
    await until(() => tabs.active() === byPath('Atlas/Boatsheds.md').uuid, 'open from Files')
    await marked('clicked in Files')
    const strip = () => part('tab-list'), tabOf = label => all('[data-part=tab] > button:first-child').find(el => el.ariaLabel?.startsWith(label))
    strip().scrollLeft = 0
    await until(() => tabOf('The night ferry'), 'first tab')
    tabOf('The night ferry').click()
    await until(() => tabs.active() === ferry, 'change tab')
    await marked('clicked in the tab strip')
    await tabs.open(open[1])
    await tabs.close(open[1])
    await until(() => tabs.active() !== open[1], 'close tab')
    await marked('neighbour after closing')
    // Hidden while the tab changes, then shown again.
    find('[data-panel-toggle=left]').click()
    await until(() => !tree(), 'Files hidden')
    await tabs.open(byPath('Logbook/People/The deckhand.md').uuid)
    find('[data-panel-toggle=left]').click()
    await until(tree, 'Files shown')
    await marked('changed while Files was hidden')
    // Several selected rows are kept, and the open one still shows which it is.
    const several = ['Atlas/The pier.md', 'Atlas/Soundings.md'].map(path => byPath(path).uuid)
    await tabs.open(several[0])
    await marked('before selecting several')
    rowOf(several[1]).dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, metaKey: true}))
    await until(() => tree().querySelectorAll('[aria-selected=true]').length === 2, 'two rows selected')
    await pause(200)
    check(fill(rowOf(several[0])) !== fill(rowOf(several[1])), 'open and selected rows look alike')
    await shot('look-several')
    await tabs.open(ferry)
    await pause(200)
    check(rowOf(several[0]).getAttribute('aria-selected') === 'true' && rowOf(several[1]).getAttribute('aria-selected') === 'true', 'tab change dropped a selection of several')
    tree().querySelector('[role=treeitem]').focus({preventScroll: true})
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))

    // Every tab, brought to the front, stops clear of the fades, also in a narrower window.
    const clear = async how => {
        let tab, view
        for (let i = 0; i < 20; i++) {
            tab = find('[data-part=tab][data-active=true]')?.getBoundingClientRect(); view = strip().getBoundingClientRect()
            const fade = side => Math.ceil(parseFloat(getComputedStyle(strip()).getPropertyValue(`--fade-${side}`))) - 1
            if (tab && tab.left >= view.left + fade('left') && tab.right <= view.right - fade('right')) return
            await pause(50)
        }
        check(false, `${how}: open tab under a fade: ${tab?.left}–${tab?.right} in ${view.left}–${view.right}`)
    }
    // Every third, from both ends: WebKit reloads a page that navigates 100 times in half a minute.
    await pause(10000)
    const some = tabs.list().filter((_, i) => i % 3 === 0)
    for (const tab of some.flatMap((tab, i) => i < some.length / 2 ? [tab, some.at(-1 - i)] : [])) {
        await tabs.open(tab.id, tab.kind)
        await pause(260)
        await clear(tab.id)
    }
    await report({tabs: tabs.list().length, clear: true})
    await size(820, 700)
    await pause(300)
    await clear('narrower window')
    find('[data-panel-toggle=right]').click()
    await size(720, 480)
    await pause(600)
    await clear('narrowest strip')
    await shot('look-narrow')
    find('[data-panel-toggle=right]').click()
    await size(1100, 700)

    // The caret, brought into view, stops clear of the note's fades.
    const long = byPath('Atlas/Long crossing.md').uuid
    await tabs.open(long)
    await until(() => tabs.active() === long && editor()?.state.doc.lines > 700, 'long note')
    await marked('long note')
    await pause(900) // The editor estimates lines it hasn't drawn; a jump in the first moments lands by the estimate.
    const paper = () => part('paper')
    for (const line of [300, 420, 120]) {
        const view = editor(), at = view.state.doc.line(line).from
        view.focus()
        view.dispatch({selection: {anchor: at}, scrollIntoView: true})
        await pause(350)
        const caret = editor().coordsAtPos(at), box = paper().getBoundingClientRect()
        check(caret.top >= box.top + 40 && caret.bottom <= box.bottom - 46, `caret under a fade at line ${line}: ${caret.top}–${caret.bottom} in ${box.top}–${box.bottom}`)
    }

    // The scrollbar is what's under the pointer, and it drags. A scripted pointer can't be captured, so capture is skipped.
    const area = paper().parentElement.parentElement
    area.dispatchEvent(new PointerEvent('pointerenter'))
    const bar = () => [...paper().parentElement.querySelectorAll('[data-orientation=vertical]')].find(el => el.firstElementChild && el !== paper())
    await until(bar, 'note scrollbar')
    await pause(100)
    const thumb = bar().querySelector('.thumb'), grab = thumb.getBoundingClientRect(), track = bar().getBoundingClientRect()
    const x = track.left + 1, y = grab.top + grab.height / 2
    check(bar().contains(document.elementFromPoint(x, y)) && track.width === 12, `scrollbar target: ${document.elementFromPoint(x, y)?.className}, ${track.width}px`)
    bar().setPointerCapture = bar().releasePointerCapture = () => {}
    bar().hasPointerCapture = () => true
    const from = paper().scrollTop, pointer = (type, clientY) => thumb.dispatchEvent(new PointerEvent(type, {bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, clientX: x, clientY}))
    check(!thumb.dispatchEvent(new MouseEvent('mousedown', {bubbles: true, cancelable: true, button: 0})), 'a scrollbar press would select text')
    pointer('pointerdown', y)
    pointer('pointermove', y + 120)
    pointer('pointerup', y + 120)
    await pause(100)
    check(paper().scrollTop > from + 400, `scrollbar drag moved ${paper().scrollTop - from}px`)
    await report({scrollbar: {target: track.width, drag: Math.round(paper().scrollTop - from)}})

    // What the fades cost while a long note scrolls.
    const hide = document.createElement('style')
    const scroll = async () => {
        paper().scrollTop = 1000
        await pause(400)
        // With the display asleep a frame comes once a second or so: nothing to measure.
        const begun = performance.now()
        await frame()
        await frame()
        if (performance.now() - begun > 300) return 'display asleep'
        const frames = []
        for (let i = 0, last = performance.now(); i < 180; i++) {
            paper().scrollTop += 24
            await frame()
            const now = performance.now()
            frames.push(now - last)
            last = now
        }
        return {p95: percentile(frames), worst: Math.max(...frames)}
    }
    const timing = {warmup: await scroll(), fades: await scroll()}
    hide.textContent = '.edge { display: none }'
    document.head.append(hide)
    timing.none = await scroll()
    hide.remove()
    timing.fadesAgain = await scroll()
    await report({scrolling: timing})

    await controls(helpers)

    // The fold arrows show when Settings → View says, and the text stays where it is.
    await tabs.open(ferry)
    await until(() => tabs.active() === ferry && all('.cm-foldGutter .cm-fold-arrow').length > 1, 'fold arrows')
    paper().scrollTop = 0
    const arrows = () => all('.cm-foldGutter .cm-gutterElement').filter(el => shown(el) && el.querySelector('.cm-fold-arrow') && getComputedStyle(el.querySelector('.cm-fold-arrow')).opacity === '1').length
    const textAt = () => editor().contentDOM.getBoundingClientRect().left
    const point = to => {
        const at = editor().coordsAtPos(editor().state.doc.toString().indexOf(to))
        editor().contentDOM.dispatchEvent(new MouseEvent('mousemove', {bubbles: true, clientX: at.left + 5, clientY: (at.top + at.bottom) / 2}))
    }
    const every = arrows(), left = textAt(), seen = {}
    check(every > 1, `fold arrows by default: ${every}`)
    for (const [when, over] of [['folded'], ['editor'], ['block', 'The crossing'], ['never', 'The crossing'], ['always']]) {
        await update(settings => { settings.viewConfig.editorPanel.foldArrows = when })
        await until(() => (editor().dom.dataset.foldArrows ?? 'none') === (['always', 'never'].includes(when) ? 'none' : when), when)
        await pause(200)
        const before = arrows()
        if (over) point(over)
        if (when === 'block') await until(() => arrows() === 1, 'the arrow of the block pointed at')
        else await pause(200)
        seen[when] = [before, arrows(), Math.round(textAt() - left)]
        await shot(`look-fold-${when}`)
    }
    await report({foldArrows: {every, ...seen}})
    check(seen.block.join() === '0,1,0' && seen.folded.join() === '0,0,0' && seen.never.join() === '0,0,0' && seen.always.join() === `${every},${every},0`, `fold arrows: ${JSON.stringify(seen)}`)

    // A code file has the same choice.
    await vault.create('Atlas/bell.ts', 'export function bell() {\n    return "ring"\n}\n')
    await until(() => byPath('Atlas/bell.ts'), 'code file')
    await tabs.open(byPath('Atlas/bell.ts').uuid)
    await until(() => arrows() === 1, 'arrow of the function')
    await update(settings => { settings.viewConfig.editorPanel.foldArrows = 'folded' })
    await until(() => find('[data-part=paper] .cm-editor')?.dataset.foldArrows === 'folded' && !arrows(), 'no arrow on what isn\'t folded')
    await update(settings => { settings.viewConfig.editorPanel.foldArrows = 'always' })
    await until(() => arrows() === 1, 'arrow of the function again')
    await tabs.close(byPath('Atlas/bell.ts').uuid)
    await tabs.open(ferry)

    // The crowded workspace, scrolled everywhere, by night and day.
    await pause(300)
    for (const colorMode of ['dark', 'light']) {
        await update(settings => { settings.themeConfig.colorMode = colorMode })
        await until(() => root.classList.contains('dark') === (colorMode === 'dark'), colorMode)
        paper().scrollTop = 420
        tree().scrollTop = 60
        strip().scrollLeft = 140
        await audit(`workspace-${colorMode}`)
    }
    // The colour themes in a whole window, each by its own day or night.
    for (const [id, side] of [...Object.entries(themeSides), ['flexoki', 'dark'], ['flexoki', 'light']]) {
        await update(settings => {
            settings.themeConfig.colorMode = side
            settings.advancedThemeConfig.preset = JSON.stringify(officialThemes[id])
        })
        await until(() => getComputedStyle(root).getPropertyValue('--vertex-surface').trim() === officialThemes[id].palette[side].surface, id)
        await audit(`theme-${id}-${side}`)
    }
    await update(settings => {
        settings.themeConfig.colorMode = 'dark'
        settings.advancedThemeConfig.preset = ''
    })
    find('[data-panel-toggle=right]').click()
    await pause(500)
    await audit('workspace-both')
    settled()
    // The tab menu's closing items, on the open tab: those after it, then the others.
    const pick = async label => {
        const tab = find('[data-part=tab][data-active=true] > button')
        const box = tab.getBoundingClientRect()
        tab.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2, clientX: box.left + 20, clientY: box.top + 10}))
        const item = () => all('[role=menuitem]').find(el => el.innerText.startsWith(label))
        await until(item, label)
        item().click()
    }
    strip().scrollLeft = 0
    const at = tabs.list().findIndex(tab => tab.id === tabs.active()), kept = tabs.active()
    if (!at) await tabs.open(tabs.list()[1].id)
    await until(() => find('[data-part=tab][data-active=true] > button'), 'open tab drawn')
    const place = tabs.list().findIndex(tab => tab.id === tabs.active())
    await pick('Close Tabs After This One')
    await until(() => tabs.list().length === place + 1, 'tabs after it closed')
    await pick('Close Other Tabs')
    await until(() => tabs.list().length === 1 && tabs.active() === tabs.list()[0].id, 'other tabs closed')
    await pause(500)
    await shot('look-one-tab')
    const only = find('[data-part=tab-title]')
    check(only.scrollWidth <= only.clientWidth + 1, `a lone tab cuts its name: ${only.innerText}`)
    await tabs.open(kept)
    await invoke('plugin:vertex|window_open', {request: {kind: 'settings', path: '/settings/plugins'}})
    const settings = async () => (await getAllWindows()).some(w => w.label === 'settings')
    for (let i = 0; i < 40 && !await settings(); i++) await pause(250)
    for (let i = 0; i < 240 && await settings(); i++) await pause(250)
    check(!await settings(), 'Settings pages audited')
    await report({finished: true, theme: root.className})
    await stateClient.quit()
}
