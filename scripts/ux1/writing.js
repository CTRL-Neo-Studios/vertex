import {isolateHistory, undo, undoDepth} from '@codemirror/commands'

// The disposable Estuary notebook only. Exercise the mounted editor and its nested table editor.
export default async function({find, part, editor, frame, pause, until, key, check, shot, report, pluginSession, reachable}) {
    const session = pluginSession(), note = session.tabs.active(), view = editor()
    const {doc, selection} = view.state, original = doc.toString(), depth = undoDepth(view.state)
    const paper = part('paper'), scroll = paper.scrollTop, focus = document.activeElement
    const reading = part('reading'), metadata = part('metadata'), title = 'The night ferry'
    const start = original.indexOf('There was a small'), word = original.indexOf('brass bell')
    check(session.index.byUuid(note)?.fileName === `${title}.md` && original.includes(`# ${title}\n`) && start > 0 && word > start, 'wrong writing fixture')
    const text = () => view.state.doc.toString()
    const select = (anchor, head = anchor) => view.dispatch({selection: {anchor, head}})
    const type = (value, userEvent = 'input.type') => view.dispatch({
        ...view.state.replaceSelection(value), userEvent, annotations: isolateHistory.of('full'),
    })
    function revert(expected, what) {
        check(undo(view) && text() === expected, `${what}: undo failed`)
    }
    function press(el) {
        const {x, y, width, height} = el.getBoundingClientRect()
        el.dispatchEvent(new MouseEvent('mousedown', {clientX: x + width / 2, clientY: y + height / 2, bubbles: true, cancelable: true}))
    }
    async function popup(selector) {
        await until(() => find(selector)?.offsetHeight, selector)
        await pause(180)
        const box = find(selector).getBoundingClientRect(), {from, to} = view.state.selection.main
        const first = view.coordsAtPos(from, 1), last = view.coordsAtPos(to, -1)
        check(box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
            (box.bottom <= first.top || box.top >= last.bottom), `${selector}: offscreen or covering selected text`)
    }
    view.focus()
    select(word)
    paper.scrollTop = 0
    await until(() => !find('.cm-selection-toolbar') && find('.cm-heading-1') && reachable(metadata), 'note title')
    metadata.click()
    await pause(400)
    const heading = find('.cm-heading-1').closest('.cm-line'), body = view.coordsAtPos(start)
    check(heading.textContent.includes(title) && find('.cm-properties').offsetHeight &&
        find('.cm-properties').getBoundingClientRect().bottom <= heading.getBoundingClientRect().top &&
        heading.getBoundingClientRect().bottom <= body.top && text() === original, 'title or metadata displaced the prose')
    const cursor = find('.cm-cursor-primary').getBoundingClientRect()
    check(!cursor.height || Math.abs(cursor.top - view.coordsAtPos(word).top) <= 3, `the cursor is ${Math.round(cursor.top - view.coordsAtPos(word).top)} px off its line`)
    const measure = Math.round(view.contentDOM.getBoundingClientRect().width)
    await shot('writing-properties')
    metadata.click()
    view.focus()
    select(word, word + 'brass bell'.length)
    // The package requires OS focus for the selection and link popovers; offscreen use the header and link keymap.
    const foreground = view.hasFocus
    if (foreground) {
        await popup('.cm-selection-toolbar')
        find('.cm-selection-toolbar [aria-label=Bold]').click()
    } else {
        part('format').click()
        await frame()
        find('[data-part=tools] [aria-label=Bold]').click()
        part('format').click()
    }
    check(text().includes('**brass bell**'), 'formatting missed selection')
    revert(original, 'formatting')
    select(start - 1)
    type('/')
    await popup('.cm-slash-menu')
    await shot('writing-slash')
    const slash = text()
    const composition = (type, data) => view.contentDOM.dispatchEvent(new CompositionEvent(type, {data, bubbles: true}))
    composition('compositionstart', '')
    await frame()
    check(reading.disabled && !reachable(find('.cm-slash-menu [aria-selected=true]')), 'slash menu or reading switch intercepted composition')
    const enter = new KeyboardEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true, cancelable: true})
    view.contentDOM.dispatchEvent(enter)
    check(!enter.defaultPrevented && text() === slash, 'IME Enter ran a slash action')
    composition('compositionupdate', '渡船')
    type('渡船', 'input.type.compose.start')
    composition('compositionend', '渡船')
    await until(() => !reading.disabled && !find('.cm-slash-menu'), 'composition completion')
    check(text().includes('/渡船\n'), 'composition lost text')
    revert(slash, 'composition')
    revert(original, 'slash')
    // WebKit ignores a key immediately following compositionend (the IME confirmation).
    await pause(120)
    select(start - 1)
    type('[[Nor')
    const query = text()
    if (foreground) await popup('.cm-link-suggest')
    key('Enter')
    check(text() === original.slice(0, start - 1) + '[[North Harbour]]' + original.slice(start - 1), 'link completion changed neighbouring text')
    select(word + '[[North Harbour]]'.length)
    const link = () => find('a[data-path="North Harbour"][data-reference-id]')
    await until(() => link() && view.posAtDOM(link()) < word, 'internal link')
    select(start + 3)
    check(!link() || view.posAtDOM(link()) > word, 'click target covers editable link source')
    revert(query, 'link completion')
    revert(original, 'link query')

    const blocks = '| Pier | Time |\n| --- | --- |\n| North | 19:00 |\n\n> [!note] Crossing\n> At dusk.\n\n```text\nBoard at 19:00\n```\n\n```base\nviews:\n  - type: table\n    name: Departures\n    limit: 1\n```\n\n'
    select(start)
    type(blocks, 'input.paste')
    const fixture = text()
    check(fixture === original.slice(0, start) + blocks + original.slice(start), 'block insertion changed note')
    await until(() => find('.cm-embed-widget')?.innerText.includes('Departures') && find('.cm-callout-widget') && find('.cm-table-cell-content'), 'rendered blocks')
    const table = find('.cm-table-widget'), cellEl = table.querySelector('tbody td .cm-table-cell-content')
    press(cellEl)
    const cell = view.constructor.findFromDOM(cellEl.querySelector('.cm-content'))
    check(cell !== view && !cell.state.readOnly, 'table cell not editable')
    cell.dispatch({selection: {anchor: 0, head: cell.state.doc.length}})
    cell.dispatch({...cell.state.replaceSelection('South'), userEvent: 'input.type'})
    check(text() === fixture.replace('| North |', '| South |'), 'cell edit did not reach parent')
    key('Escape')
    revert(fixture, 'table')
    press(find('.cm-callout-widget .edit-block-button'))
    check(view.state.selection.main.head === fixture.indexOf('> [!note]'), 'callout did not reveal source')
    select(fixture.indexOf('dusk'))
    type('late ')
    check(text() === fixture.replace('At dusk', 'At late dusk'), 'callout edit')
    revert(fixture, 'callout')
    select(fixture.indexOf('Board at'))
    type('Please ')
    check(text() === fixture.replace('Board at', 'Please Board at') && !find('.cm-codeblock-copy-button'), 'fence source obstructed')
    revert(fixture, 'fence')
    const embed = find('.cm-embed-widget').getBoundingClientRect()
    check(embed.width <= measure + 1 && embed.bottom <= view.coordsAtPos(start + blocks.length).top, 'embed overlaps following paragraph')
    const position = view.state.selection
    reading.click()
    await until(() => view.state.readOnly && !view.contentDOM.isContentEditable, 'read-only state')
    check(reading.getAttribute('aria-pressed') === 'true' && view.contentDOM.getAttribute('aria-readonly') === 'true' &&
        !find('.cm-properties-add, .cm-callout-widget .edit-block-button, .cm-table-widget [contenteditable=true]') && part('format').disabled,
    'editing controls in read-only mode')
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key: 'b', metaKey: true, bubbles: true, cancelable: true}))
    check(!undo(view) && text() === fixture, 'read-only command changed text')
    view.contentDOM.focus({preventScroll: true})
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key: 'F10', shiftKey: true, bubbles: true, cancelable: true}))
    await until(() => find('[role=menu]')?.contains(document.activeElement), 'reader context menu focus')
    const paste = [...find('[role=menu]').querySelectorAll('[role=menuitem]')].find(el => el.textContent.includes('Paste'))
    check(paste?.getAttribute('aria-disabled') === 'true', 'read-only context menu permits paste')
    key('Escape')
    await until(() => !find('[role=menu]') && document.activeElement === view.contentDOM, 'context menu did not return to reader')
    await shot('writing-reading')
    reading.click()
    await until(() => !view.state.readOnly && view.contentDOM.isContentEditable, 'editing restored')
    check(view.state.selection.eq(position) && document.activeElement === view.contentDOM, 'lost caret on return to editing')
    revert(original, 'all blocks')
    view.dispatch({selection})
    await frame()
    await until(() => !find('[data-part=tab][data-active=true][data-dirty=true]'), 'writing cleanup save')
    check(session.tabs.active() === note && editor() === view, 'writing changed the editor instance')
    check(undoDepth(view.state) === depth, `undo depth ${undoDepth(view.state)} vs ${depth}`)
    check(await session.files.vault().read(`Drafts/${title}.md`) === original, 'writing fixture on disk differs after undo')
    focus.focus({preventScroll: true})
    paper.scrollTop = scroll
    await report({writing: {measure, foreground, formatting: foreground ? 'selection' : 'header', link: foreground ? 'popover' : 'keymap', composition: 'synthetic', undoDepth: depth}})
}
