import {isolateHistory, undo} from '@codemirror/commands'
import {writeTextFile} from '@tauri-apps/plugin-fs'

// Only the recorder's Estuary. The raw write plays another editor; the group uses the public SDK.
export default async function saves({find, all, part, editor, frame, pause, until, check, shot, report, pluginSession, commandHandlers, reachable, invoke}) {
    const {session, tabs, index, files, documents} = pluginSession()
    const view = editor(), file = index.byUuid(tabs.active()), vault = files.vault()
    const path = 'Drafts/The night ferry.md'
    check(session.rootPath.endsWith('/Estuary') && file.fullPath === `${session.rootPath}/${path}`, 'wrong scratch workspace')
    const original = await vault.read(path), outside = original + '\nOther editor.\n'
    const {selection} = view.state, scroll = view.scrollDOM.scrollTop
    const dirty = () => find('[data-part=tab][data-active=true][data-dirty=true]')
    const status = () => part('save-status')
    check(!dirty() && !status() && view.state.doc.toString() === original, 'save probe needs a clean draft')
    view.focus()
    view.dispatch({changes: {from: view.state.doc.length, insert: '\nLocal draft.\n'}, userEvent: 'input.type', annotations: isolateHistory.of('full')})
    await until(dirty, 'pending edit')
    const draft = view.state.doc.toString()
    check(await vault.read(path) === original && draft !== original, 'pending reported as saved')
    await writeTextFile(file.fullPath, outside)
    try {
        await commandHandlers.value['file.save'].run()
        await until(() => status()?.dataset.state === 'conflict' && reachable(part('save-retry')), 'inline conflict')
        check(dirty() && view.state.doc.toString() === draft && await vault.read(path) === outside, 'conflict lost a version')
        await shot('save-conflict')
        const open = tabs.list()
        for (const command of ['view.closeTab', 'view.closeAllTabs']) {
            await commandHandlers.value[command].run()
            await frame()
            check(dirty() && editor() === view && JSON.stringify(tabs.list()) === JSON.stringify(open), `${command} discarded a conflict`)
        }
        check(!await invoke('plugin:vertex|quit_app', {checkOnly: true}) && dirty() && await vault.read(path) === outside, 'reload accepted a conflict')
    } finally {
        await writeTextFile(file.fullPath, original)
    }
    const retry = part('save-retry')
    retry.focus()
    retry.click()
    await until(() => !dirty() && !status(), 'retry completion')
    check(editor() === view && await vault.read(path) === draft, 'retry lost edit')
    check(undo(view) && view.state.doc.toString() === original, 'retry broke editor undo')
    await frame()
    await until(() => !dirty() && !status(), 'undo save')
    check(await vault.read(path) === original, 'undo did not restore the sample')

    const first = 'Field notes.md', last = 'Research/Interview.md'
    const snapshot = name => documents.read(index.byPath(`${session.rootPath}/${name}`).uuid)
    await report({readOnly: true})
    try {
        await pause(350) // Let the watcher settle the permission change before taking the snapshots.
        const a = await snapshot(first), b = await snapshot(last)
        const changed = a.text + '\nRevised crossing.\n'
        let failure
        try {
            await documents.apply([{snapshot: a, text: changed}, {snapshot: b, text: b.text + '\nNew question.\n'}], 'Revise notes', 'files')
        } catch (error) {
            failure = error
        }
        check(failure?.code === 'write' && failure.uuid === b.uuid && failure.applied.length === 1 && failure.applied[0] === a.uuid, `unexpected group outcome: ${failure}`)
        check(await vault.read(first) === changed && await vault.read(last) === b.text, 'partial ledger disagrees with files')
        const noticeForGroup = () => all('[data-slot=base][data-orientation]').find(el => el.textContent.includes(last) && el.textContent.includes(first))
        const undoButton = () => [...noticeForGroup()?.querySelectorAll('[data-slot=actions] button') ?? []].find(el => el.textContent.trim() === 'Undo')
        await until(() => reachable(undoButton()) && !noticeForGroup().getAnimations().length, 'partial edit Undo')
        const action = undoButton(), notice = noticeForGroup().textContent
        check(notice.includes(first) && !notice.includes(a.uuid), 'partial change did not name the changed note')
        await shot('save-partial')
        action.click()
        await until(async () => await vault.read(first) === a.text, 'Files Undo of partial edit')
        check(await vault.read(last) === b.text && await vault.read(path) === original, 'partial Undo touched another note')
        await report({saveConflict: 'reload vetoed, retried and undone', partial: notice, restored: [path, first, last]})
    } finally {
        await report({readOnly: false})
        view.dispatch({selection})
        view.focus()
        view.scrollDOM.scrollTop = scroll
        await frame()
    }
}
