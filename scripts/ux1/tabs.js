import {undo} from '@codemirror/commands'

export default async function tabsTrial({pluginSession, editor, find, all, frame, until, check, report, shot, reachable, win, key}, restart) {
    const {tabs, files} = pluginSession()
    const note = tabs.active()
    const current = () => find('[data-part=tab][data-active=true] button[aria-current]')
    const previous = async () => {
        window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Tab', ctrlKey: true, cancelable: true}))
        window.dispatchEvent(new KeyboardEvent('keyup', {key: 'Control'}))
        await frame()
    }
    const reportId = 'ux3-report'
    if (restart) {
        check(tabs.list()[1]?.id === reportId && current()?.ariaLabel === 'The night ferry.md', 'lost plugin position or active document')
        await previous()
        await until(() => find('[data-report]')?.textContent === reportId, 'restart Ctrl+Tab to plugin')
        await previous()
        await until(() => tabs.active() === note && editor(), 'restart Ctrl+Tab back to note')
        return
    }
    const {state} = editor()
    editor().focus()
    const pos = state.doc.toString().indexOf('watching')
    editor().dispatch({changes: {from: pos, insert: 'still '}, selection: {anchor: pos, head: pos + 5}, userEvent: 'input.type'})
    const selection = editor().state.selection
    await tabs.open(reportId, 'ux3')
    await until(() => find('[data-report]'), 'registered tab')
    await until(() => find('[data-part=tab] button[aria-label="The night ferry.md"]'), 'saved inactive note')
    await previous()
    await until(() => tabs.active() === note && editor(), 'editor on tab return')
    await frame()
    check(editor().state.selection.eq(selection), `selection on tab return: ${editor().state.selection.main.head} vs ${selection.main.head}`)
    check(document.activeElement === editor().contentDOM, 'Ctrl+Tab lost editor focus')
    check(undo(editor()) && editor().state.doc.eq(state.doc), 'undo history lost after switching')
    await previous()
    await until(() => find('[data-report]') && find('[data-part=tab] button[aria-label="The night ferry.md"]'), 'reopen plugin after undo')
    const before = await win.outerPosition()
    const order = () => tabs.list().map(t => t.id).join(',')
    const start = order()
    const drag = async cancel => {
        const source = current(), target = find('[data-part=tab] button[aria-label="The night ferry.md"]')
        const box = target.getBoundingClientRect(), dataTransfer = new DataTransfer()
        const send = (el, type) => el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer, clientX: box.right - 2, clientY: box.top + 6}))
        send(source, 'dragstart')
        send(target, 'dragover')
        await frame()
        check(all('[data-tab]').some(el => el.style.translate) && order() === start, 'no room made or premature move')
        if (!cancel) send(target, 'drop')
        send(source, 'dragend')
        await frame()
        check(all('[data-tab]').every(el => !el.style.translate), 'tabs left apart')
    }
    await drag(true)
    check(start === order(), 'cancel changed tab order')
    await drag(false)
    const after = await win.outerPosition()
    check(before.x === after.x && before.y === after.y && tabs.list()[1].id === reportId && tabs.active() === reportId, 'drag moved window or lost tab')
    const long = 'A detailed inventory of the tide charts and cargo carried on the night ferry.md'
    const duplicates = []
    for (const dir of ['Drafts', 'Places']) {
        const file = await files.create(dir, long)
        duplicates.push(file.uuid)
        await tabs.open(file.uuid)
    }
    await until(() => ['Drafts', 'Places'].every(folder => all('[data-part=tab] button[aria-label]').some(b => b.ariaLabel === `${folder}/${long}`)), 'distinct duplicate names')
    for (let i = 0; i < 22; i++) await tabs.open(`log-${i}`, 'ux3')
    await until(() => find('[data-report]')?.textContent === 'log-21' && reachable(current()), 'last virtual tab visible')
    current().focus()
    const close = current().parentElement.querySelector('button:last-child')
    await until(() => getComputedStyle(close).opacity === '1', 'keyboard close visible')
    await shot('tabs')
    close.focus()
    close.click()
    await until(() => tabs.active() === 'log-20' && current() === document.activeElement && reachable(current()), 'focus after closing last tab')
    key('Home')
    await until(() => document.activeElement?.ariaLabel === 'The night ferry.md', 'first virtual tab focused')
    document.activeElement.click()
    await until(() => tabs.active() === note && editor() && reachable(current()), 'back to first document')
    for (const {id} of tabs.list()) if (id.startsWith('log-') || duplicates.includes(id)) await tabs.close(id)
    await tabs.open(reportId)
    await until(() => find('[data-report]'), 'plugin before restart')
    await previous()
    await until(() => tabs.active() === note && editor(), 'most recent file')
    await report({tabs: 'duplicate names, cancel, reorder, focus, history, undo'})
}
