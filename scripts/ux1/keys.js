// Shortcuts: real presses inside this app's own windows, through the page and the native menu. Scratch profile only.
import {commandHandlers, registeredCommands} from '~/utils/commands'
import {emit, listen} from '@tauri-apps/api/event'
import {stateClient} from '~/utils/stateClient'

const text = el => el?.innerText.replace(/\s+/g, ' ').trim()

export default async function keys(helpers) {
    const {win, root, find, all, editor, until, pause, shot, report, size, check, strike, pluginSession, update} = helpers
    const restart = root.dataset.launch === 'keys-restart'
    const chosen = async () => (await stateClient.getSettings()).shortcuts ?? {}
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    if (win.label === 'settings') return settings()

    await until(() => pluginSession() && editor()?.state.doc.length && (restart || registeredCommands.has('ux2:count')) && registeredCommands.has('palette:open'), 'workspace')
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(pluginSession().session.rootPath), 'not the disposable vault')
    const field = () => find('[data-part=palette] input')
    const counted = () => globalThis.uxCounted ?? 0
    const hint = () => pluginSession().commands.list().find(command => command.id === 'palette:open')?.accelerator
    /** Nothing happens, for long enough that it would have. */
    const nothing = async (presses, state, name) => {
        const before = state()
        await strike(presses)
        await pause(400)
        check(state() === before, `${name}: ${presses} did something`)
    }
    const toggle = async (presses, name) => {
        await strike(presses)
        await until(() => field() && document.activeElement === field(), `${name}: ${presses} opens the palette`)
        await pause(250)
        check(field(), `${name}: ${presses} ran twice`)
        await strike(presses)
        await until(() => !field(), `${name}: ${presses} closes it`)
        await pause(250)
        check(!field(), `${name}: ${presses} ran twice`)
    }
    const count = async (presses, name) => {
        const before = counted()
        await strike(presses)
        await until(() => counted() > before, `${name}: ${presses}`)
        await pause(250)
        check(counted() === before + 1, `${name}: ${presses} ran ${counted() - before} times`)
    }
    editor().focus()
    // The native menu follows the commands a moment later.
    await pause(500)

    const plugin = on => update(settings => { settings.plugins.enabled.ux2 = on })
    if (restart) {
        await until(() => hint() === 'CmdOrCtrl+Shift+K', 'choice after restart')
        await toggle('cmd+shift+k', 'after restart')
        await nothing('cmd+p', () => !!field(), 'after restart')
        // Without its plugin the choice waits and does nothing; with it again, it works.
        check(!registeredCommands.has('ux2:count') && (await chosen())['ux2:count'] === 'F5', `plugin off: ${JSON.stringify(await chosen())}`)
        await nothing('f5', counted, 'plugin off')
        await plugin(true)
        await until(() => registeredCommands.has('ux2:count'), 'plugin on')
        await pause(300)
        await count('f5', 'plugin back')
        await report({finished: true})
        return stateClient.quit()
    }

    // As they come: the menu's, a plugin's that isn't in the menu, and an editor's own.
    await toggle('cmd+p', 'default')
    await count('cmd+shift+g', 'default')
    const view = editor(), before = view.state.doc.toString()
    view.dispatch({changes: {from: before.length, insert: ' lantern'}, userEvent: 'input.type'})
    await strike('cmd+z')
    await until(() => editor().state.doc.toString() === before, 'native Undo in the note')
    // While an input method composes, its keys are the text's.
    const composing = counted()
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {key: 'g', keyCode: 71, metaKey: true, shiftKey: true, isComposing: true, bubbles: true, cancelable: true}))
    check(counted() === composing, 'fired while composing')

    let next = () => {}
    await listen('keys-settings', ({payload}) => next(payload))
    const settingsSay = said => new Promise(resolve => { next = payload => payload === said && resolve() })
    const changed = settingsSay('changed')
    commandHandlers.value['app.settings'].run()
    await changed
    await until(() => hint() === 'CmdOrCtrl+Shift+K', 'the palette\'s new keys reach the window')
    // The menu is still the Settings window's, in front: a change every window hears of leaves it so.
    await nothing('cmd+shift+k', () => !!field(), 'behind Settings')
    await win.setFocus()
    await until(() => document.hasFocus(), 'workspace in front')
    await pause(400)
    await toggle('cmd+shift+k', 'changed')
    await nothing('cmd+p', () => !!field(), 'old keys')
    await count('f5', 'changed')
    await nothing('cmd+shift+g', counted, 'old keys')
    // In a text field, and with the palette's dialog open.
    await strike('cmd+shift+k')
    await until(() => document.activeElement === field(), 'palette for typing')
    await count('f5', 'over a dialog')
    check(all('[data-part=palette] kbd').length > 3, 'the palette shows keys')
    await strike('cmd+shift+k')
    await until(() => !field(), 'palette closed')
    // Turned off now, gone from the next start: Settings keeps its keys.
    const kept = settingsSay('kept')
    await plugin(false)
    await emit('keys-check', 'kept')
    await kept
    await report({finished: true, chosen: await chosen()})
    return stateClient.quit()

    async function settings() {
        const link = () => all('[data-settings-nav] a').find(a => a.pathname === '/settings/shortcuts')
        await until(link, 'Settings')
        link().click()
        const row = id => find(`[data-settings-list-row="${id}"]`)
        const button = id => find(`[data-shortcut-keys="${id}"]`)
        const caps = id => [...row(id).querySelectorAll('[data-shortcut-keys] kbd')].map(text).join('')
        const answer = id => text(row(id).querySelector('[data-shortcut-answer]'))
        const note = id => text(row(id).querySelector('[data-shortcut-note]'))
        await until(() => row('ux2:count') && row('palette:open') && row('file.save'), 'every command, the session\'s too')
        await size(900, 700)
        // Opened on the workspace, which can't change them.
        all('button').find(el => text(el) === 'Edit User settings').click()
        await until(() => button('palette:open') && !button('palette:open').closest('fieldset:disabled'), 'User settings')
        // Leaving the window ends a recording; opening it still moves the focus about.
        await until(() => document.hasFocus(), 'Settings in front')
        await pause(500)
        await shot('keys-page')
        const record = async (id, presses) => {
            button(id).focus()
            button(id).click()
            await until(() => text(button(id)) === 'Press keys', `${id} listens`)
            await strike(presses)
        }
        check(caps('palette:open') === '⌘P' && caps('ux2:count') === '⌘⇧G', `defaults: ${caps('palette:open')} ${caps('ux2:count')}`)

        // Refused, with the reason; the row goes on listening.
        await record('palette:open', 'cmd+c')
        await until(() => answer('palette:open') === '⌘C is always Copy.', `reserved: ${answer('palette:open')}`)
        await strike('g')
        await until(() => answer('palette:open')?.startsWith('You type with that.'), `plain letter: ${answer('palette:open')}`)
        await shot('keys-refused')
        // Someone else's: asked first. The menu must not close this window meanwhile.
        await strike('cmd+w')
        await until(() => answer('palette:open')?.startsWith('⌘W is Close Tab. Use it here instead?'), `conflict: ${answer('palette:open')}`)
        await shot('keys-conflict')
        ;[...row('palette:open').querySelectorAll('button')].find(el => text(el) === 'Cancel').click()
        await until(() => !answer('palette:open') && document.activeElement === button('palette:open'), 'cancel gives the focus back')
        check(caps('palette:open') === '⌘P' && !(await chosen())['palette:open'], 'cancel changed something')
        await record('palette:open', 'escape')
        await until(() => caps('palette:open') === '⌘P', 'Escape')

        // Taken: the other says who has them, and gets them back.
        await record('file.newNote', 'cmd+w')
        await until(() => row('file.newNote').querySelector('[data-shortcut-take]'), 'take')
        check(document.activeElement === row('file.newNote').querySelector('[data-shortcut-take]'), 'answer not focused')
        document.activeElement.click()
        await until(() => caps('file.newNote') === '⌘W' && !caps('view.closeTab'), 'taken')
        check(note('view.closeTab') === 'No keys: New Note has ⌘W.', `loser: ${note('view.closeTab')}`)
        await shot('keys-taken')
        row('file.newNote').querySelector('[data-shortcut-reset]').click()
        await until(() => !caps('file.newNote') && caps('view.closeTab') === '⌘W', 'given back')
        // Same keys as an editor's own: allowed, and said.
        await record('file.newNote', 'cmd+b')
        await until(() => caps('file.newNote') === '⌘B', 'an editor\'s keys')
        check(note('file.newNote') === 'In a note, ⌘B is still Bold.', `overlap: ${note('file.newNote')}`)
        // None at all.
        button('file.newNote').focus()
        button('file.newNote').click()
        await until(() => row('file.newNote').querySelector('[data-shortcut-clear]'), 'No keys')
        row('file.newNote').querySelector('[data-shortcut-clear]').click()
        await until(() => !caps('file.newNote'), 'cleared')

        await record('palette:open', 'cmd+shift+k')
        await until(() => caps('palette:open') === '⌘⇧K', 'palette keys')
        await record('ux2:count', 'f5')
        await until(() => caps('ux2:count') === 'F5', 'plugin keys')
        check(JSON.stringify(Object.entries(await chosen()).sort()) === JSON.stringify([['palette:open', 'CmdOrCtrl+Shift+K'], ['ux2:count', 'F5']]), `saved: ${JSON.stringify(await chosen())}`)

        // Found by name, plugin and keys.
        const search = find('[data-settings-list-search] input') ?? find('input[data-settings-list-search]')
        const shownFor = async (value, id) => {
            search.value = value
            search.dispatchEvent(new Event('input', {bubbles: true}))
            await until(() => row(id) && all('[data-settings-list-row]').length < 12, `search ${value}`)
        }
        for (const value of ['cmd shift k', '⌘⇧K', '⇧⌘K', 'command palette']) await shownFor(value, 'palette:open')
        await shownFor('ux2', 'ux2:count')
        await shownFor('bold', 'app.settings.shortcuts.inNote:app.editor.labels.bold')
        await shot('keys-search')
        search.value = ''
        search.dispatchEvent(new Event('input', {bubbles: true}))
        await until(() => row('file.save'), 'search cleared')
        all('[data-settings-list-row]').at(-1).scrollIntoView()
        await pause(300)
        await shot('keys-fixed')
        await update(settings => { settings.themeConfig.colorMode = 'light' })
        row('palette:open').scrollIntoView({block: 'center'})
        await pause(400)
        await shot('keys-day')
        await update(settings => { settings.themeConfig.colorMode = 'dark' })
        await listen('keys-check', async () => {
            await until(() => row('ux2:count') && text(row('ux2:count')).includes('Its plugin is off or missing'), 'kept keys')
            row('ux2:count').scrollIntoView({block: 'center'})
            await pause(300)
            await shot('keys-kept')
            await emit('keys-settings', 'kept')
        })
        await emit('keys-settings', 'changed')
    }
}
