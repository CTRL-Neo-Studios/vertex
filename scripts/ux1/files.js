import {undo} from '@codemirror/commands'

// Only Estuary's disposable session. The right-hand Navigator and the scratch trash policy arrive together.
export default async function filesTrial({find, all, part, editor, frame, until, key, check, shot, report, pluginSession, press, settled, update}) {
    const {files, index, tabs, views, session} = pluginSession()
    const vault = files.vault(), view = editor(), {doc, selection} = view.state, focus = document.activeElement
    const folders = files.openFolders.value, active = tabs.active(), before = tabs.list(), scroll = view.scrollDOM.scrollTop
    const byPath = path => index.byPath(`${session.rootPath}/${path}`)
    const tree = () => part('files'), nav = () => part('navigator'), list = () => part('navigator-list')
    const row = (pane, id) => pane()?.querySelector(`[data-id="${id}"]`)
    const chosen = el => el?.closest('[aria-selected]')?.getAttribute('aria-selected') === 'true'
    const source = 'Transfer', dest = 'Research'
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath) && byPath('Drafts/The night ferry.md')?.uuid === active && !byPath(source), 'not a fresh Estuary fixture')
    const treeScroll = tree().scrollTop, initial = tree().querySelector('[aria-selected=true] [data-id], [data-id][aria-selected=true]')?.dataset.id
    const closeToasts = () => all('[data-orientation][data-slot=base] > [data-slot=actions] [data-slot=close]')
    const existingToasts = new Set(closeToasts())
    const dismissToasts = () => {
        for (const close of closeToasts()) if (!existingToasts.has(close)) close.click()
    }
    const toggle = el => el.dispatchEvent(new MouseEvent('click', {bubbles: true, cancelable: true, metaKey: true}))
    let saved
    await update((settings, panels) => {
        saved = {left: panels.left, right: panels.right, policy: settings.fileConfig.deletedFiles}
        settings.fileConfig.deletedFiles = 'workspaceTrash'
        panels.left = panels.left.filter(id => id !== 'navigator')
        panels.right = ['navigator', ...panels.right]
    })
    await until(() => part('right').querySelector('button[aria-label=Navigator]'), 'scratch settings applied')
    check(views.show('navigator'), 'Navigator unavailable')
    await until(() => part('right').contains(nav()) && nav()?.querySelector('[data-key="folder:Research"]'), 'Navigator on right')
    check(row(tree, active)?.getAttribute('aria-current') === 'page' && nav().querySelector(`[data-uuid="${active}"][aria-current=page]`), 'missing open-document marks')
    await vault.createFolder(source)
    for (let i = 0; i < 32; i++) await vault.create(`${source}/Slip ${String(i).padStart(2, '0')}.md`, `Sample ${i}`)
    files.openFolders.value = [...folders, byPath(source).uuid]
    await until(() => tree().scrollHeight > tree().clientHeight && row(tree, byPath('Transfer/Slip 00.md').uuid), 'virtual Files rows')
    const send = (el, type, dataTransfer, altKey = false) => {
        const box = el.getBoundingClientRect()
        return el.dispatchEvent(new DragEvent(type, {bubbles: true, cancelable: true, dataTransfer, altKey,
            clientX: box.left + box.width / 2, clientY: box.top + box.height / 2}))
    }
    const leftTarget = () => row(tree, byPath(dest).uuid)
    const rightTarget = () => nav().querySelector(`[data-key="folder:${dest}"]`)
    const back = () => nav().querySelector('[aria-label=Back]')
    const clear = pane => {
        const el = pane().querySelector('[role=treeitem], [role=option]')
        el.focus({preventScroll: true})
        if (pane().querySelector('[aria-selected=true]')) key('Escape')
    }
    for (const fromTree of [true, false]) {
        const pane = fromTree ? tree : list, target = fromTree ? rightTarget : leftTarget
        const side = fromTree ? 'left' : 'right', label = fromTree ? 'Files' : 'Navigator'
        if (!fromTree) {
            tree().scrollTop = 0
            nav().querySelector(`[data-key="folder:${source}"]`).click()
            await until(() => list()?.querySelector('[data-id]') && leftTarget(), 'open Transfer list')
        }
        clear(pane)
        const ids = fromTree ? [0, 31].map(i => byPath(`${source}/Slip ${String(i).padStart(2, '0')}.md`).uuid)
            : [...list().querySelectorAll('[data-id]')].map(el => el.dataset.id).filter((_, i, a) => !i || i === a.length - 1)
        const names = ids.map(id => index.byUuid(id).fileName)
        const first = () => row(pane, ids[0]), last = () => row(pane, ids[1])
        first().scrollIntoView({block: 'nearest'})
        toggle(first())
        await until(() => chosen(first()), `${label} toggle`)
        const top = pane().scrollTop
        pane().scrollTop = pane().scrollHeight
        await until(() => last() && pane().scrollTop > top, `${label} scrolled`)
        toggle(last())
        await until(() => chosen(last()), `${label} select across scroll`)
        const end = pane().scrollTop
        press(side)
        await settled(side, 0)
        press(side)
        await settled(side, fromTree ? 240 : 208)
        await until(() => chosen(last()) && pane().scrollTop > top, `${label} retained selection and scroll`)
        const drag = () => {
            const transfer = new DataTransfer()
            send(last().querySelector('[data-grab]'), 'dragstart', transfer)
            const rows = files.drag.rows(transfer)
            check(rows?.length === 2 && names.every(name => rows.includes(`${source}/${name}`)), `${label} drag lost rows`)
            return transfer
        }
        const over = async (transfer, mode) => {
            send(target(), 'dragover', transfer, mode === 'copy')
            await frame()
            const panel = fromTree ? nav() : tree()
            const hints = part(fromTree ? 'right' : 'left').querySelectorAll('[role=status]')
            check(panel.dataset.drop === mode && [...hints].some(el => el.innerText.includes(dest)), `${label} ${mode} destination`)
        }
        const cancel = drag()
        send(last(), 'dragover', cancel)
        await frame()
        check((fromTree ? tree() : nav()).dataset.drop === 'none', `${label} invalid destination accepted`)
        send(last(), 'dragleave', cancel)
        await over(cancel, 'move')
        await shot(fromTree ? 'files-move' : 'navigator-move')
        send(last(), 'dragend', cancel)
        await frame()
        check(!tree().dataset.drop && !nav().dataset.drop && names.every(name => byPath(`${source}/${name}`)), `${label} cancel changed rows`)
        const intoNote = drag()
        send(view.contentDOM, 'dragover', intoNote)
        check(view.dom.dataset.fileDrop === 'link', `${label} editor refused links`)
        send(view.contentDOM, 'drop', intoNote)
        send(last(), 'dragend', intoNote)
        check(names.every(name => view.state.doc.toString().includes(`[[${name.slice(0, -3)}]]`)), `${label} did not link both notes`)
        check(undo(view) && view.state.doc.eq(doc), `${label} editor drop Undo`)
        const copy = drag()
        await over(copy, 'copy')
        send(target(), 'drop', copy, true)
        send(last(), 'dragend', copy)
        await until(() => names.every(name => byPath(`${dest}/${name}`)), `${label} copies indexed`)
        for (const [i, name] of names.entries()) {
            check(byPath(`${source}/${name}`)?.uuid === ids[i] && byPath(`${dest}/${name}`).uuid !== ids[i]
                && await vault.read(`${source}/${name}`) === await vault.read(`${dest}/${name}`), `${label} wrong copy contents`)
        }
        const conflict = drag()
        await over(conflict, 'move')
        send(target(), 'drop', conflict)
        send(last(), 'dragend', conflict)
        const cancelButton = () => all('[role=dialog] button').find(button => button.textContent.trim() === 'Cancel')
        await until(cancelButton, `${label} clash`)
        cancelButton().click()
        // Not any dialog: with the Mac's focus, the editor can show its own popup for the text dropped above.
        await until(() => !cancelButton(), `${label} clash cancelled`)
        check(names.every(name => byPath(`${source}/${name}`)), `${label} Cancel moved a file`)
        await files.undo()
        check(names.every(name => !byPath(`${dest}/${name}`)), `${label} copy Undo`)
        const move = drag()
        await over(move, 'move')
        send(target(), 'drop', move)
        send(last(), 'dragend', move)
        await until(() => names.every((name, i) => byPath(`${dest}/${name}`)?.uuid === ids[i] && !byPath(`${source}/${name}`)), `${label} move identity`)
        await frame()
        await files.undo()
        await until(() => names.every((name, i) => byPath(`${source}/${name}`)?.uuid === ids[i]) && chosen(last()), `${label} move Undo selection`)
        const renamed = `${source}/Renamed ${label}.md`
        await files.relocate([{uuid: ids[1], to: renamed}])
        await until(() => chosen(last()) && last().textContent.includes(`Renamed ${label}`), `${label} rename selection`)
        last().focus()
        key('z', true)
        await until(() => byPath(`${source}/${names[1]}`)?.uuid === ids[1] && chosen(last()), `${label} keyboard Undo rename`)
        clear(pane)
        dismissToasts()
        // APFS refuses the second name. Exercise both actual drop targets, not a synthetic error handler.
        if (!fromTree) {
            tree().scrollTop = 0
            await until(leftTarget, 'Research in Files')
        }
        const transfer = new DataTransfer(), tooLong = 'x'.repeat(260) + '.md', arrived = `Arrived ${label}.md`
        transfer.items.add(new File(['good'], arrived))
        transfer.items.add(new File(['retry'], tooLong))
        await over(transfer, 'copy')
        send(target(), 'drop', transfer)
        const warning = () => all('[data-slot=base][data-orientation]').find(el => el.textContent.includes(arrived) && el.textContent.includes(tooLong))
        await until(warning, `${label} named partial import feedback`)
        check(await vault.read(`${dest}/${arrived}`) === 'good', 'wrong partial result')
        const undoPartial = [...warning().querySelectorAll('button')].find(button => button.textContent.trim() === 'Undo')
        check(undoPartial, 'partial import lacks Undo')
        undoPartial.click()
        await until(() => !byPath(`${dest}/${arrived}`), 'partial import Undo')
        const retry = new DataTransfer()
        retry.items.add(new File(['retry'], `Recovered ${label}.md`))
        send(target(), 'drop', retry)
        const recovered = `${dest}/Recovered ${label}.md`
        await until(() => byPath(recovered) && all('[data-slot=title]').some(el => el.textContent.includes('Added 1')), 'retry indexed and undoable')
        check(await vault.read(recovered) === 'retry', 'retry missing on disk')
        await frame()
        await files.undo()
        check(!byPath(recovered), 'retry Undo')
        await report({fileBrowser: label, selected: names, scroll: [top, end], drop: 'refused / cancelled / linked / copied / moved / undo / rename / named partial import / toast Undo / retry'})
    }
    // A blocked undo is not permission for Redo to trash the new occupant of the old path.
    const blocked = `${source}/Slip 00.md`
    await files.remove([byPath(blocked).uuid])
    await vault.create(blocked, 'replacement')
    const occupant = byPath(blocked).uuid
    await files.undo()
    await files.redo()
    check(byPath(blocked)?.uuid === occupant && await vault.read(blocked) === 'replacement', 'redo removed a replacement')
    await report({fileRecovery: 'blocked undo/redo kept replacement'})
    dismissToasts()
    back().click()
    await until(() => !list(), 'Navigator Back')
    clear(tree)
    files.openFolders.value = folders
    await vault.move(source, '.vertex/trash/ux3-transfer')
    check(views.show('toc'), 'Outline unavailable')
    await update((settings, panels) => {
        panels.left = saved.left
        panels.right = saved.right
        settings.fileConfig.deletedFiles = saved.policy
    })
    await until(() => tree() && find('[data-heading]') && !nav(), 'Files and Outline restored')
    tree().scrollTop = treeScroll
    if (initial) toggle(row(tree, initial))
    view.dispatch({selection})
    view.scrollDOM.scrollTop = scroll
    if (focus.isConnected) focus.focus({preventScroll: true})
    else view.focus()
    check(view === editor() && view.state.doc.eq(doc) && tabs.active() === active && JSON.stringify(tabs.list()) === JSON.stringify(before), 'file trial disturbed note or tabs')
}
