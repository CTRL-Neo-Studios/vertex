import {registeredCommands} from '~/utils/commands'
import {pluginStates} from '~/utils/plugins/runtime'
import {stateClient} from '~/utils/stateClient'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

const status = id => pluginStates().get(id)?.status
const key = (key, metaKey = false) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key, metaKey, bubbles: true, cancelable: true}))

async function filename(name, until) {
    const input = () => document.querySelector('[role="dialog"] form input')
    await until(input, `filename dialog for ${name}`)
    input().value = name
    input().dispatchEvent(new Event('input', {bubbles: true}))
    input().form.requestSubmit()
    await until(() => !input(), `submit ${name}`)
}

export async function navigatorChecks(session, report, until, restored) {
    const {tabs, index, editor, files, views} = session
    const settings = await stateClient.getSettings()
    const enabled = settings.plugins.enabled
    const plain = tabs.active()
    const original = await files.vault().read('Plain.md')
    check(index.byUuid(plain)?.relativePath === 'Plain.md', 'expected Plain before Navigator')
    if (!restored) {
        check(status('navigator') === 'off' && views.show('files'), 'expected Files without Navigator')
        enabled.files = false
        enabled.navigator = true
        await stateClient.setSettings(settings)
        await until(() => status('navigator') === 'active' && registeredCommands.has('navigator:show'), 'enable Navigator')
        check(status('files') === 'active', 'Files stopped before restart')
        registeredCommands.get('navigator:show').run()
    } else {
        check(!enabled.files && enabled.navigator && status('files') === 'off' && !views.show('files') && status('navigator') === 'active', 'wrong file browsers after restart')
        // Do not show Navigator here: both the active panel and its chosen folder must come back on their own.
    }

    const archive = () => document.querySelector('[role="treeitem"][data-key="folder:Archive"]')
    await until(() => globalThis.navigatorProbe?.() && archive(), 'Navigator in restored left pane')
    const sidebar = archive().closest('[id$="-sidebar-left"]')
    const handle = sidebar.nextElementSibling
    check(handle.matches('[role="separator"]'), 'missing sidebar resize handle')
    handle.dispatchEvent(new MouseEvent('mousedown', {clientX: sidebar.getBoundingClientRect().right, cancelable: true}))
    document.dispatchEvent(new MouseEvent('mousemove', {clientX: 0}))
    document.dispatchEvent(new MouseEvent('mouseup'))
    const minimum = 12 * parseFloat(getComputedStyle(document.documentElement).fontSize)
    await until(() => Math.abs(sidebar.getBoundingClientRect().width - minimum) < 1, 'minimum sidebar width')
    const back = () => sidebar.querySelector('button[aria-label="Back"]')
    const path = 'Archive/Navigator.md'
    const note = () => index.byPath(`${session.session.rootPath}/${path}`)
    const row = () => sidebar.querySelector(`[data-id="${note()?.uuid}"]`)
    if (restored) {
        await until(() => back()?.offsetWidth && row()?.offsetWidth && !archive().offsetWidth, 'restored list and created note')
        check(globalThis.navigatorProbe().chosen.path === 'Archive', 'lost the chosen folder on restart')
        back().click()
        await until(() => document.activeElement === archive() && !back(), 'Back to the focused folder')
    } else {
        check(archive().offsetWidth && !back(), 'expected single navigation pane')
        archive().focus()
    }
    key('Enter')
    await until(() => back()?.offsetWidth && !archive().offsetWidth && globalThis.navigatorProbe().chosen.path === 'Archive', 'enter Archive in one pane')
    const list = document.activeElement
    const toolbar = back().parentElement
    check(sidebar.contains(list) && toolbar.scrollWidth <= toolbar.clientWidth && toolbar.querySelector('button[aria-label="New"]')?.offsetWidth, 'clipped Navigator tools or lost focus')
    if (!restored) {
        sidebar.querySelector('[data-panel-action="newNote"]').click()
        await filename('Navigator', until)
    }
    await until(() => row()?.offsetWidth && list.contains(row()), 'Navigator list focused in Archive')
    list.focus()
    key('ArrowDown')
    await until(() => row().getAttribute('aria-selected') === 'true', 'keyboard selection in Navigator')
    const id = note().uuid
    key('Enter')
    await until(() => tabs.active() === id && editor.viewOf(id), 'open selected note with Enter')
    await tabs.close(id)
    await until(() => tabs.active() === plain && editor.viewOf(plain), 'return to Plain')

    row().dispatchEvent(new MouseEvent('contextmenu', {button: 2, bubbles: true, cancelable: true}))
    const rename = () => [...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.trim() === 'Rename')
    await until(rename, 'kernel Rename in Navigator')
    rename().click()
    await filename('Renamed.md', until)
    await until(() => index.byUuid(id)?.relativePath === 'Archive/Renamed.md', 'rename in Archive')
    list.focus()
    key('z', true)
    await until(() => note()?.uuid === id && row()?.offsetWidth, 'Navigator Cmd+Z undid rename')
    check(await files.vault().read(path) === '' && tabs.active() === plain && editor.viewOf(plain).state.doc.toString() === original
        && await files.vault().read('Plain.md') === original, 'Navigator changed Plain or lost the new note')
    await report({r5Navigator: {restored, files: status('files'), width: sidebar.offsetWidth, note: path, commands: 'open, rename, undo'}})
    if (restored) {
        delete enabled.files // Back to the fixture's default Files setting, with Navigator still enabled for R4.
        await stateClient.setSettings(settings)
        await until(() => status('files') === 'active', 'restore Files')
    }
}
