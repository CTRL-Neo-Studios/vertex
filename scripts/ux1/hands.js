// What only hands do: everything by keys alone, other keyboard layouts, an input method, and choosing while things change.
// Presses are real ones given to this app's own windows. Nothing on the computer is switched to another layout or input method.
import {emit, listen} from '@tauri-apps/api/event'
import {registeredCommands} from '~/utils/commands'
import {getAllWindows} from '@tauri-apps/api/window'
import {rename} from '@tauri-apps/plugin-fs'
import {stateClient} from '~/utils/stateClient'

const text = el => el?.innerText.replace(/\s+/g, ' ').trim()
const HELD = {shift: 1 << 17, ctrl: 1 << 18, alt: 1 << 19, cmd: 1 << 20}

export default async function hands(helpers) {
    const {win, invoke, find, all, part, editor, until, pause, shot, report, size, check, pluginSession, update} = helpers
    /** Someone at the computer may have gone to another window: the keys need this one, and the menu follows a moment later. */
    const inFront = async () => {
        if (document.hasFocus()) return
        await report({lostFront: win.label})
        await win.setFocus()
        await until(() => document.hasFocus(), 'in front')
        await pause(500)
    }
    const strike = async keys => {
        await inFront()
        await helpers.strike(keys)
    }
    /** `cmd+z` on a layout: the key that says z there. `#18` is a place: the one that's 1 on a US keyboard. */
    const on = layout => async keys => {
        await inFront()
        const held = keys.split('+'), name = held.pop()
        await invoke('strike_on', {layout: `com.apple.keylayout.${layout}`, key: name, flags: held.reduce((flags, modifier) => flags | HELD[modifier], 0)})
    }
    const us = on('US')
    const write = async (word, press = us) => { for (const letter of word) await press(letter) }
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    if (win.label === 'settings') return settings()

    await until(() => pluginSession() && editor()?.state.doc.length && registeredCommands.has('ux2:count') && find('[data-part=files] li'), 'workspace')
    const {files, tabs, index, session, documents} = pluginSession(), vault = files.vault()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    const byPath = path => index.byPath(`${session.rootPath}/${path}`)
    await vault.createFolder('Archive')
    for (const [path, body] of Object.entries({
        'Archive/The lighthouse keeper.md': '# The lighthouse keeper\n\nHe kept a ledger of every ship.\n\n## Evening\n\n### Lamp\n\n## Morning\n\n### Lamp\n\nThe second lamp is trimmed at dawn.',
        'Archive/Boatsheds.md': '# Boatsheds\n\nBlue windows.',
        'Archive/The pier.md': '# The pier\n\nIron and oak.',
    })) await vault.create(path, body)
    await until(() => byPath('Archive/The pier.md') && byPath('Archive/The lighthouse keeper.md') && byPath('Archive/Boatsheds.md'), 'indexed')
    const ferry = tabs.active()
    await size(1240, 780)
    const field = () => find('[role=dialog][data-state=open] [data-part=palette] input')
    const picked = () => find('[data-part=palette] [role=option][aria-selected=true]')
    const names = id => all(`[data-part=palette] [data-section="${id}"] [role=option] .name`).map(text)
    const line = () => editor().state.doc.lineAt(editor().state.selection.main.head)
    const inNote = async name => {
        await inFront()
        await until(() => document.activeElement === editor()?.contentDOM, `${name}: back in the note`)
    }
    const open = async () => {
        await strike('cmd+p')
        await until(() => field() && document.activeElement === field(), 'palette')
        await pause(150)
    }
    const closed = name => until(() => !field(), `${name}: closed`)
    const to = async name => {
        for (let i = 0; i < 40 && !text(picked())?.startsWith(name); i++) {
            await strike('down')
            await pause(20)
        }
        check(text(picked())?.startsWith(name), `can't get to ${name}: ${text(picked())}`)
    }
    editor().focus()
    await pause(500)

    // An input method. Enter keeps the letters, Escape drops them, and neither does anything else.
    const problems = []
    const expect = (ok, name) => { if (!ok) problems.push(name) }
    await invoke('compose', {on: true})
    await open()
    await write('ferry')
    await until(() => field().value === 'ferry' && names('notes').length, 'found while composing')
    await strike('enter')
    await pause(400)
    expect(field()?.value === 'ferry' && tabs.active() === ferry, `Enter in the palette ran a result: ${field()?.value}`)
    if (!field()) await open()
    await write('ni')
    await strike('escape')
    await pause(400)
    expect(field() && !field().value.endsWith('ni'), `Escape closed the palette: ${field()?.value}`)
    if (!field()) await open()
    field().select()
    await write('ni')
    await strike('space')
    await until(() => field()?.value === '你好', `chosen characters: ${field()?.value}`)
    await shot('hands-composed')
    await strike('escape')
    await closed('Escape')
    await inNote('Escape')

    // A dialog with a field, reached by keys: Rename, from the palette's actions.
    const renaming = () => find('[role=dialog][data-state=open] form input')
    await invoke('compose', {on: false})
    await open()
    await write('boatsheds')
    await until(() => names('notes')[0] === 'Boatsheds', 'Boatsheds')
    await strike('cmd+k')
    await until(() => find('[role=menu]')?.contains(document.activeElement), 'Actions')
    for (let i = 0; i < 20 && !text(document.activeElement).startsWith('Rename'); i++) await strike('down').then(() => pause(20))
    await strike('enter')
    await until(() => !field() && renaming() && document.activeElement === renaming(), 'Rename')
    await invoke('compose', {on: true})
    renaming().select()
    await write('shed')
    await strike('enter')
    await pause(500)
    expect(renaming()?.value.startsWith('shed'), 'Enter in a dialog sent it')
    if (renaming()) {
        await write('ni')
        await strike('escape')
        await pause(400)
        expect(renaming(), 'Escape closed the dialog')
    }
    // Any field's own keys, a plugin's too.
    const own = Object.assign(document.createElement('input'), {onkeydown: event => own.heard.push(event.key), heard: []})
    ;(renaming()?.closest('[role=dialog]') ?? document.body).append(own)
    own.focus()
    await write('ni')
    await strike('enter')
    await pause(100)
    expect(!own.heard.length && own.value === 'ni', `a field heard ${own.heard} while composing`)
    await strike('enter')
    await until(() => own.heard.join() === 'Enter', 'the next Enter is the field\'s')
    own.remove()
    renaming()?.focus()
    await report({composing: problems})
    check(!problems.length, `the input method's keys did more: ${problems.join(' · ')}`)
    await strike('enter')
    await until(() => !renaming() && byPath('Archive/shed.md'), 'renamed by the next Enter')
    await inNote('Rename')

    // In a note.
    const view = editor(), before = view.state.doc.toString(), lines = view.state.doc.lines
    view.dispatch({selection: {anchor: view.state.doc.line(7).to}})
    await write('ni')
    await until(() => editor().state.doc.toString().includes('cap.ni') || editor().state.doc.line(7).text.endsWith('ni'), 'composing in a note')
    await strike('enter')
    await pause(200)
    check(editor().state.doc.lines === lines && line().text.endsWith('ni'), `Enter also broke the line: ${line().text.slice(-20)}`)
    await write('ni')
    await strike('space')
    await until(() => line().text.endsWith('ni你好'), `characters in the note: ${line().text.slice(-20)}`)
    await invoke('compose', {on: false})
    for (let i = 0; i < 12 && editor().state.doc.toString() !== before; i++) {
        await strike('cmd+z')
        await pause(60)
    }
    check(editor().state.doc.toString() === before, 'Undo after an input method')

    // Other layouts: letters and keys are where that keyboard has them. The menu bar goes by a key's place in the layout
    // the Mac is on, which isn't this one: there, only the keys both have in the same place.
    const counting = async (press, keys, name) => {
        const before = globalThis.uxCounted ?? 0
        await press(keys)
        await until(() => globalThis.uxCounted === before + 1, `${name}: ${keys}`)
    }
    for (const [layout, ...menu] of [['German', 'p', 'w'], ['French', 'p'], ['Dvorak']]) {
        const press = on(layout)
        await report({layout})
        await counting(press, 'cmd+shift+g', layout)
        await open()
        await write('quizzawy', press)
        await until(() => field().value === 'quizzawy', `${layout}: wrote ${field()?.value}`)
        await strike('escape')
        await closed(layout)
        if (menu.includes('p')) {
            await press('cmd+p')
            await until(field, `${layout}: ⌘P`)
            await pause(150)
            await press('cmd+p')
            await closed(`${layout}: ⌘P again`)
        }
        await inNote(layout)
        editor().dispatch({selection: {anchor: line().to}})
        await write('zaw', press)
        await until(() => line().text.endsWith('zaw'), `${layout}: in the note: ${line().text.slice(-12)}`)
        await press('cmd+z')
        await until(() => editor().state.doc.toString() === before, `${layout}: ⌘Z`)
        if (!menu.includes('w')) continue
        await tabs.open(byPath('Archive/The pier.md').uuid)
        await until(() => tabs.active() !== ferry && editor()?.state.doc.toString().includes('Iron'), 'a second tab')
        const count = tabs.list().length
        // The menu bar is the new tab's some 100 ms later.
        await pause(300)
        await press('cmd+w')
        await until(() => tabs.list().length === count - 1, `${layout}: ⌘W`)
        await tabs.open(ferry)
        await until(() => tabs.active() === ferry && editor(), 'the note')
        editor().focus()
        await pause(100)
    }

    // By keys alone: one of two same headings, its parents, back, the right place.
    await open()
    await write('keeper')
    await until(() => names('notes')[0] === 'The lighthouse keeper', 'keeper')
    await to('The lighthouse keeper')
    await strike('right')
    await until(() => names('headings').length === 5, 'inside')
    const parents = all('[data-part=palette] [data-section=headings] [role=option]').filter(row => text(row).startsWith('Lamp')).map(text)
    check(parents.join() === 'Lamp Evening,Lamp Morning', `same headings: ${parents}`)
    await strike('backspace')
    await until(() => field().value === 'keeper' && text(picked())?.startsWith('The lighthouse keeper'), 'back')
    await strike('right')
    await until(() => names('headings').length === 5, 'inside again')
    await to('Lamp Morning')
    await shot('hands-heading')
    await strike('enter')
    await closed('heading')
    await until(() => tabs.active() === byPath('Archive/The lighthouse keeper.md').uuid && editor() && line().text === '### Lamp' && line().number === 11, 'the second Lamp')
    await inNote('heading')
    // A selection is still there after looking something up, and the next command is for it.
    await strike('down')
    await strike('down')
    for (let i = 0; i < 3; i++) await strike('shift+right')
    const chosen = () => editor().state.sliceDoc(editor().state.selection.main.from, editor().state.selection.main.to)
    await until(() => chosen() === 'The', `selected: ${chosen()}`)
    await open()
    await write('pier')
    await until(() => names('notes').length, 'looking something up')
    // One level at a time: a menu, then the palette.
    await strike('cmd+k')
    await until(() => find('[role=menu]')?.contains(document.activeElement), 'Actions')
    await strike('escape')
    await until(() => !find('[role=menu]') && document.activeElement === field() && field().value === 'pier', 'the menu alone')
    await strike('escape')
    await closed('palette')
    await inNote('the palette')
    check(chosen() === 'The', `the selection is gone: ${chosen()}`)
    await strike('cmd+b')
    await until(() => line().text.startsWith('**The** second'), `Bold: ${line().text}`)
    await strike('cmd+z')
    await until(() => line().text.startsWith('The second'), 'Undo')

    // Settings from there, a command's keys on two layouts, and back.
    await open()
    await write('shortcuts')
    await until(() => names('settings').length, 'Settings in the palette')
    await to(names('settings')[0])
    const ready = new Promise(resolve => listen('hands-chosen', resolve, {once: true}))
    await strike('enter')
    await closed('Settings')
    await ready
    await until(async () => !(await getAllWindows()).some(w => w.label === 'settings'), 'Settings closed by its keys')
    await pause(300)
    await inNote('Settings')
    await pause(500)
    for (const layout of ['German', 'French', 'Dvorak', 'US']) await counting(on(layout), 'cmd+alt+z', layout)
    const bottom = !!part('bottom')
    await on('French')('cmd+shift+#18')
    await until(() => !!part('bottom') !== bottom, '⇧⌘1 on a French keyboard')
    await pause(400)
    await on('French')('cmd+shift+#18')
    await until(() => !!part('bottom') === bottom, '⇧⌘1 again')

    // Renamed while Enter is on its way: that note opens, by its new name. Nothing else does.
    await open()
    await write('the pier')
    await until(() => names('notes')[0] === 'The pier', 'The pier')
    const pier = byPath('Archive/The pier.md').uuid
    const renamed = files.relocate([{uuid: pier, to: 'Archive/The long jetty.md'}])
    await strike('enter')
    await renamed
    await until(() => byPath('Archive/The long jetty.md'), 'renamed')
    await pause(400)
    const opened = tabs.active()
    check([pier, byPath('Archive/The long jetty.md').uuid, byPath('Archive/The lighthouse keeper.md').uuid].includes(opened), `another note opened: ${opened}`)
    await report({renamedOpened: opened === byPath('Archive/The long jetty.md').uuid, stillOpen: !!field()})
    if (field()) {
        check(!names('notes').includes('The pier') || names('notes').includes('The long jetty'), `the old name stays: ${names('notes')}`)
        await strike('escape')
        await closed('rename')
    }

    // The same by another app: the disk has the new name before Vertex hears of it.
    await open()
    await write('shed')
    await until(() => names('notes')[0] === 'shed', 'shed')
    await rename(`${session.rootPath}/Archive/shed.md`, `${session.rootPath}/Archive/hut.md`)
    await strike('enter')
    await until(() => byPath('Archive/hut.md') && tabs.active() === byPath('Archive/hut.md').uuid && editor()?.state.doc.toString().includes('Blue windows'), 'the note renamed by another app')
    check(!editor().state.readOnly, 'it can\'t be written in')

    // Closed while it searches: the answer comes to nobody, and the next palette starts afresh.
    const search = index.search
    let running = 0, rows = 0
    index.search = async (...asked) => {
        running++
        await pause(700)
        const found = await search(...asked)
        running--
        return found
    }
    const watching = new MutationObserver(() => { rows = Math.max(rows, all('[data-part=palette] [role=option]').length) })
    watching.observe(document.body, {childList: true, subtree: true})
    await open()
    await write('the')
    await until(() => running === 1, 'searching')
    await strike('escape')
    await closed('while it searches')
    await until(() => running === 0, 'the search over')
    await pause(200)
    check(!find('[data-part=palette]'), 'its answer brought the palette back')
    index.search = search
    await open()
    check(!field().value && !names('text').length, 'something of the last search is there')
    await write('e')
    await until(() => names('notes').length, 'e')
    await pause(500)
    watching.disconnect()
    check(rows && rows < 60, `${rows} rows at once`)
    await report({rows})
    await strike('escape')
    await closed('rows')

    // With most plugins off and an edit in a plugin's editor that isn't saved yet.
    await update(settings => { Object.assign(settings.plugins.enabled, {chat: false, ai: false, git: false, 'writers-tools': false, navigator: false}) })
    await pause(600)
    const log = await files.create('', 'Log.ux2')
    await tabs.open(log.uuid)
    await until(() => find('[data-draft]'), 'a plugin\'s editor')
    const draft = () => find('[data-draft]')
    draft().focus()
    await write('heron')
    await until(async () => draft().value === 'heron' && (await documents.read(log.uuid)).text === 'heron', 'the draft')
    await open()
    check(!names('group:chats').length, 'chats, with Chat off')
    await write('ferry')
    await until(() => names('notes').includes('The night ferry') && names('text').length, 'finds with plugins off')
    await strike('escape')
    await closed('over a draft')
    await until(() => document.activeElement === draft() && draft().value === 'heron', 'back in the draft')
    await open()
    await write('ferry')
    await until(() => names('notes')[0] === 'The night ferry', 'the other note')
    await strike('enter')
    await closed('to another note')
    await until(() => tabs.active() === ferry && editor(), 'the other note')
    await tabs.open(log.uuid)
    await until(() => draft()?.value === 'heron', `the draft after looking elsewhere: ${draft()?.value}`)
    await report({finished: true})
    await stateClient.quit()

    async function settings() {
        const row = id => find(`[data-settings-list-row="${id}"]`), button = id => find(`[data-shortcut-keys="${id}"]`)
        await until(() => location.pathname === '/settings/shortcuts' && row('view.toggleBottomPanel') && document.hasFocus(), 'Shortcuts')
        await pause(600)
        // Past the last control the keys leave the page
        // for a press, so what has the focus isn't looked at.
        const tab = async test => {
            for (let i = 0; i < 400 && !test(document.activeElement); i++) await helpers.strike('tab').then(() => pause(8))
            check(test(document.activeElement), `no way there by keys; on ${document.activeElement?.outerHTML.slice(0, 160)}`)
        }
        if (button('view.toggleBottomPanel').closest('fieldset:disabled')) {
            await tab(el => text(el) === 'Edit User settings')
            await strike('space')
            await until(() => !button('view.toggleBottomPanel').closest('fieldset:disabled'), 'User settings')
        }
        const caps = id => [...button(id).querySelectorAll('kbd')].map(text).join('')
        const listens = async id => {
            await tab(el => el === button(id))
            await strike('space')
            await until(() => text(button(id)) === 'Press keys', `${id} listens`)
        }
        await listens('ux2:count')
        // ü is where [ is on a US keyboard. It's no key the menu could hold.
        await on('German')('cmd+ü')
        await pause(300)
        check(text(button('ux2:count')) === 'Press keys' && !caps('ux2:count'), `ü was taken: ${caps('ux2:count')}`)
        await shot('hands-layout')
        await on('German')('cmd+alt+z')
        await until(() => /Z$/.test(caps('ux2:count')), `⌥⌘Z on a German keyboard: ${text(row('ux2:count'))}`)
        await listens('view.toggleBottomPanel')
        await on('French')('cmd+shift+#18')
        await until(() => /1$/.test(caps('view.toggleBottomPanel')), `⇧⌘1 on a French keyboard: ${text(row('view.toggleBottomPanel'))}`)
        const {shortcuts} = await stateClient.getSettings()
        check(shortcuts['ux2:count'] === 'CmdOrCtrl+Alt+Z' && shortcuts['view.toggleBottomPanel'] === 'CmdOrCtrl+Shift+1', `saved: ${JSON.stringify(shortcuts)}`)
        await emit('hands-chosen')
        await pause(200)
        await strike('cmd+alt+w')
    }
}
