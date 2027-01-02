// The palette over other apps: no, one and two open workspaces with the same paths, results that go stale, a workspace
// that closes, fails or is silent, and where the keyboard goes. The start window directs, the others do what they're told.
import {emit, listen} from '@tauri-apps/api/event'
import {defaultAppSettings} from '#shared/utils/defaults/apps'
import {stateClient} from '~/utils/stateClient'

const text = el => el?.innerText.replace(/\s+/g, ' ').trim()
const AsyncFunction = (async () => {}).constructor
const KEYS = 'CmdOrCtrl+Ctrl+Alt+Shift+F5'

export default async function desktop(helpers) {
    const {win, invoke, check, report, all} = helpers
    // By timers: a hidden window draws no frames.
    const until = async (test, name) => {
        for (const start = performance.now(); !await test(); await helpers.pause(16)) {
            check(performance.now() - start < 10000, `${name}${document.hasFocus() ? '' : ' (this window isn\'t in front)'}: ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 400)}`)
        }
    }
    const box = () => helpers.find('[data-part=palette]'), field = () => box()?.querySelector('input')
    const scope = {
        ...helpers, until, text, emit, listen, stateClient, box, field,
        sections: () => Object.fromEntries(all('[data-section]').map(el => [text(el.firstElementChild).replace(/ \d+ of .*$/, ''), [...el.querySelectorAll('[role=option]')].map(text)])),
        option: (section, name) => all('[data-section]').find(el => text(el.firstElementChild).startsWith(section)) && [...all('[data-section]').find(el => text(el.firstElementChild).startsWith(section)).querySelectorAll('[role=option]')].find(el => text(el).startsWith(name)),
        async type(value) {
            field().value = value
            field().dispatchEvent(new Event('input', {bubbles: true}))
            await helpers.frame()
        },
        toast: () => all('[data-slot=root][data-state=open]').map(text).join(' | '),
    }
    await listen(`desk-${win.label}`, async ({payload: {id, code}}) => {
        const reply = await new AsyncFunction('h', `const {${Object.keys(scope)}} = h; ${code}`)(scope)
            .then(value => ({value}), error => ({error: `${win.label}: ${error?.message ?? error} in ${code.trim().slice(0, 160)}`}))
        await emit(`desk-done-${id}`, reply)
    })
    if (win.label !== 'main') return emit('desk-here', win.label)

    const here = new Map(), arrived = label => here.get(label) ?? here.set(label, Promise.withResolvers()).get(label)
    await listen('desk-here', ({payload}) => arrived(payload).resolve())
    /** Runs `code` in another window, once it's there, and gives what it returns. */
    async function on(label, code) {
        await report({at: `${label}: ${code.trim().replace(/\s+/g, ' ').slice(0, 90)}`})
        await arrived(label).promise
        const id = crypto.randomUUID(), done = Promise.withResolvers()
        const stop = await listen(`desk-done-${id}`, ({payload}) => done.resolve(payload))
        await emit(`desk-${label}`, {id, code})
        const {value, error} = await done.promise
        stop()
        if (error) throw new Error(error)
        return value
    }
    const front = () => invoke('front')
    const shown = (name, query = '') => on('desktop', `
        await until(async () => await win.isVisible() && document.hasFocus() && document.activeElement === field() && field().value === ${JSON.stringify(query)}, ${JSON.stringify(`${name}: the palette with the keyboard`)})`)
    // Hidden, its page stands still: the kernel knows.
    const visible = () => invoke('visible', {label: 'desktop'})
    const gone = name => until(async () => !await visible(), `${name}: the palette hides`)
    const press = () => invoke('press_everywhere', {keys: KEYS})
    async function elsewhere() {
        await invoke('elsewhere')
        await until(async () => await front() === 'com.apple.finder', 'Finder in front')
        // The system says so before this app has heard: its windows lose the keyboard a moment later.
        await helpers.pause(400)
    }
    const summon = async name => {
        await elsewhere()
        await press()
        await shown(name)
        check(await front() === 'com.apple.finder', `${name}: Vertex came forward with the palette`)
    }
    const choose = name => on('desktop', `
        await until(() => text(find('[aria-selected=true][role=option]'))?.startsWith(${JSON.stringify(name)}), ${JSON.stringify(`${name} selected`)})
        await strike('enter')`)

    // None open, and no keys taken.
    check(!(await stateClient.getSettings()).shortcuts, 'keys nobody chose')
    await press()
    await helpers.pause(300)
    check(!here.has('desktop'), 'keys nobody chose opened something')
    await invoke('plugin:vertex|desktop_toggle')
    await shown('from the menu')
    let found = await on('desktop', `await until(() => sections()['Opened before']?.length === 4, 'recent ones'); return sections()`)
    check(!found['Open now'] && found.Vertex.length === 5, `none open: ${JSON.stringify(found)}`)
    found = await on('desktop', `await type('ferry'); await pause(300); return [sections(), text(find('[data-palette-status]'))]`)
    check(JSON.stringify(Object.keys(found[0])) === '["Opened before"]' && found[0]['Opened before'].length === 1, `a closed workspace was searched: ${JSON.stringify(found)}`)
    await on('desktop', `await type(''); await until(() => sections()['Opened before'], 'everything again'); await shot('desktop-none')`)
    // Not allowed anywhere else.
    for (const command of ['desktop_search', 'desktop_places', 'desktop_page']) {
        check(await invoke(`plugin:vertex|${command}`, {search: 'x', query: 'x'}).then(() => false, () => true), `${command} from the start window`)
    }

    // One, opened from here.
    await on('desktop', `await type('estu')`)
    await choose('Estuary')
    await on('session-estuary', `await until(() => pluginSession() && editor()?.state.doc.length, 'Estuary')`)
    await gone('a workspace opened')
    const settings = defaultAppSettings(await stateClient.getSettings())
    await stateClient.setSettings({...settings, shortcuts: {'palette:desktop': KEYS}})
    await helpers.pause(300)
    await summon('one open')
    found = await on('desktop', `await type('ferry'); await until(() => sections().Estuary?.length > 1, 'Estuary answers'); return sections()`)
    check(!found.Harbour && found.Estuary[0].startsWith('The night ferry'), `one open: ${JSON.stringify(found)}`)
    await on('desktop', `await strike('escape')`)
    await gone('Escape')
    check(await front() === 'com.apple.finder', 'Escape left the app that was in front')

    // Two, with the same paths.
    await summon('the second')
    await on('desktop', `await type('harb')`)
    await choose('Harbour')
    await on('session-harbour', `await until(() => pluginSession() && find('[data-part=files], [data-part=left]'), 'Harbour')`)
    await on('session-estuary', `
        window.heard = []
        const {transformCallback} = window.__TAURI_INTERNALS__
        for (const name of ['vertex://desktop-command', 'vertex://sessions-changed']) await listen(name, event => heard.push(event))
        window.before = pluginSession().tabs.active()`)
    await helpers.pause(500)
    await summon('two open')
    const start = performance.now()
    found = await on('desktop', `
        const start = performance.now()
        await type('ferry')
        await until(() => sections().Estuary?.length && sections().Harbour?.length, 'both answer')
        const names = performance.now() - start
        await until(() => sections().Estuary?.length > 1 && sections().Harbour?.length > 1, 'both found text')
        check(text(find('[aria-selected=true][role=option]')).startsWith('The night ferry Drafts'), 'selected: ' + text(find('[aria-selected=true][role=option]')))
        await pause(300)
        await shot('desktop-two')
        return [sections(), Math.round(names), Math.round(performance.now() - start)]`)
    await report({desktopMs: found.slice(1), round: Math.round(performance.now() - start)})
    check(found[0].Estuary[0].startsWith('The night ferry Drafts') && found[0].Harbour[0].startsWith('The night ferry Drafts'), `attribution: ${JSON.stringify(found[0])}`)
    check(!JSON.stringify(found).includes('locker'), 'the closed workspace was searched')
    // Harbour's own, not the one of the same path.
    await on('desktop', `option('Harbour', 'The night ferry').click()`)
    await on('session-harbour', `await until(() => document.hasFocus() && editor()?.state.doc.toString().includes('harbour log'), 'its own note, in front')`)
    await gone('chosen')
    check(await front() !== 'com.apple.finder', 'Vertex didn\'t come forward')
    check(await on('session-estuary', `return pluginSession().tabs.active() === before && !find('[role=dialog]')`), 'the other workspace did something')

    // A passage, by its text, with Enter pressed while the row is still the last letters'.
    await summon('a passage')
    await on('desktop', `await type('mate'); await until(() => option('Harbour', 'The mate'), 'by its text'); await type('sextant'); await strike('enter')`)
    await on('session-harbour', `await until(() => document.hasFocus() && editor()?.state.sliceDoc(editor().state.selection.main.head).startsWith('sextant'), 'the passage')`)
    await gone('a passage chosen')

    // Narrowed to one, and back; the menu of places; the keys a second time.
    await summon('narrowing')
    await on('desktop', `
        await until(() => option('Open now', 'Harbour'), 'switching')
        check(option('Open now', 'Estuary') && sections()['Open now'].length === 2, 'both to switch to')
        for (let i = 0; i < 9 && !text(find('[aria-selected=true][role=option]')).startsWith('Estuary'); i++) { await strike('down'); await frame() }
        await strike('right')
        await until(() => text(find('[data-palette-scope]')) === 'Estuary' && sections()['Recent notes']?.length, 'inside Estuary')
        await pause(300)
        await shot('desktop-inside')
        await type('ferry')
        await until(() => sections().Notes?.length && sections()['In your notes']?.length, 'found inside')
        check(!sections().Harbour && !sections().Vertex, 'only there')
        await type('')
        await strike('backspace')
        await until(() => text(find('[data-palette-scope]')) === 'Every open workspace', 'back')
        find('[data-palette-scope]').click()
        await until(() => find('[role=menu]'), 'places')
        await pause(250)
        await shot('desktop-places')
        await strike('escape')
        await until(() => !find('[role=menu]'), 'Escape closes the menu alone')
        check(await win.isVisible(), 'Escape closed both')
        document.activeElement === field() || field().focus()
        await strike('cmd+w')
        await pause(200)
        check(await win.isVisible(), 'a menu key went through')`)
    await press()
    await gone('the keys again')
    check(await on('session-harbour', `return pluginSession().tabs.list().length`) > 0, '⌘W closed a tab behind the palette')

    // Deleted while it's on screen: said, and nothing opens.
    await summon('deleted')
    await on('desktop', `await type('driftwood'); await until(() => option('Harbour', 'Driftwood'), 'found')`)
    await on('session-harbour', `const {files, index, session} = pluginSession(); void files.remove([index.byPath(session.rootPath + '/Driftwood.md').uuid]); await until(() => !pluginSession().index.byPath(pluginSession().session.rootPath + '/Driftwood.md'), 'gone')`)
    await on('desktop', `option('Harbour', 'Driftwood').click()`)
    await on('session-harbour', `await until(() => document.body.innerText.includes('no longer there'), 'said so')`)
    await gone('deleted')

    // One can't search, then doesn't answer at all: the other does, and it's said whose it is.
    await summon('failing')
    await on('session-harbour', `
        const {index} = pluginSession()
        window.search = index.search
        index.search = () => Promise.reject('disk gone')`)
    await on('desktop', `
        await type('ferry')
        await until(() => box().innerText.includes("couldn't be searched") && sections().Estuary?.length > 1, 'one failed')
        await pause(300)
        await shot('desktop-failed')`)
    await on('session-harbour', `
        pluginSession().index.search = search
        setTimeout(() => { for (const end = Date.now() + 5000; Date.now() < end;); }, 50)`)
    await helpers.pause(200)
    await on('desktop', `
        await type('night')
        await until(() => sections().Estuary?.length, 'the other meanwhile')
        await until(() => box().innerText.includes("isn't answering"), 'one is frozen')
        check(sections().Estuary.length && !sections().Harbour.length, 'the other stays, and nothing old of the frozen one')
        await shot('desktop-frozen')
        await until(() => sections().Harbour?.length && !box().innerText.includes("isn't answering"), 'it answers after all')`)

    // Closed while its results are on screen: they go, and the next window there knows nothing of them.
    await on('desktop', `await type('ferry'); await until(() => sections().Harbour?.length > 1, 'answers again')`)
    here.delete('session-harbour')
    await invoke('close_window', {label: 'session-harbour'})
    await on('desktop', `await until(() => !sections().Harbour, 'closed'); check(sections().Estuary?.length, 'the other stays')`)
    await on('desktop', `await strike('escape')`)
    await gone('closed one')

    // From a workspace's own palette, with what's typed.
    await invoke('show_window', {label: 'session-estuary'})
    await on('session-estuary', `
        await until(() => document.hasFocus(), 'in front')
        // The menu bar becomes this window’s a moment later.
        await pause(500)
        await strike('cmd+p')
        await until(() => field() && document.activeElement === field(), 'its palette')
        await type('bell')
        find('[data-palette-scope]').click()
        await until(() => find('[role=menu]'), 'places')
        await pause(250)
        await shot('desktop-from-palette')
        all('[role=menu] [role^=menuitem]').find(el => text(el).startsWith('Every open workspace')).click()`)
    await shown('handed over', 'bell')
    await on('desktop', `await until(() => sections().Estuary?.length, 'searched'); await strike('escape')`)
    await gone('handed over')
    await on('session-estuary', `await until(() => document.hasFocus(), 'the workspace has the keyboard again'); await until(() => !find('[role=dialog]'), 'its palette gone: ' + find('[role=dialog]')?.dataset.state)`)
    check(!(await on('session-estuary', `return JSON.stringify(heard)`)).includes('harbour log'), 'a workspace heard of another\'s notes')

    // Settings: what the keys do, and other ones.
    await on('session-estuary', `commandHandlers.value['app.settings'].run()`)
    await on('settings', `
        const row = () => find('[data-settings-list-row="palette:desktop"]')
        await until(() => all('[data-settings-nav] a').find(a => a.pathname === '/settings/palette'), 'Settings')
        all('[data-settings-nav] a').find(a => a.pathname === '/settings/palette').click()
        await until(() => find('[data-desktop-keys] kbd'), 'the keys on the palette page')
        await pause(300)
        await shot('desktop-settings')
        find('[data-desktop-keys]').click()
        await until(row, 'Shortcuts')
        all('button').find(el => text(el) === 'Edit User settings')?.click()
        const keys = () => row().querySelector('[data-shortcut-keys]'), note = () => text(row().querySelector('[data-shortcut-note]'))
        await until(() => !keys().closest('fieldset:disabled') && note()?.includes('in every app while Vertex is running'), 'what they do')
        const record = async presses => {
            keys().focus()
            keys().click()
            await until(() => text(keys()) === 'Press keys', 'listens')
            await strike(presses)
        }
        await until(() => document.hasFocus(), 'Settings in front')
        await record('alt+space')
        await until(() => /space/i.test(text(keys())) && note()?.startsWith('⌥Space opens this'), 'Option Space: ' + text(keys()) + note())
        row().scrollIntoView({block: 'center'})
        await pause(300)
        await shot('desktop-keys')
        await record('cmd+space')
        await until(() => note()?.includes('Spotlight'), 'the system has them: ' + note())
        await record('cmd+s')
        await until(() => text(row()).includes('⌘S is Save'), 'another command has them: ' + text(row()))
        ;[...row().querySelectorAll('button')].find(el => text(el) === 'Cancel').click()
        keys().focus()
        keys().click()
        await until(() => row().querySelector('[data-shortcut-clear]'), 'No keys')
        row().querySelector('[data-shortcut-clear]').click()
        await until(() => text(keys()) === 'Add keys' && note()?.startsWith('Keys you give this'), 'none')`)
    await press()
    await helpers.pause(300)
    check(!await visible(), 'keys taken away still work')
    await invoke('close_window', {label: 'settings'})

    // One of Vertex's own commands comes to the start window.
    const ran = Promise.withResolvers()
    helpers.commandHandlers.value['file.openFolder'].run = () => ran.resolve()
    await invoke('plugin:vertex|desktop_toggle')
    await shown('for a command')
    await on('desktop', `await type('open folder')`)
    await choose('Open Folder')
    await ran.promise
    check(await win.isVisible(), 'the start window stayed hidden')

    // The hidden palette alone doesn't keep Vertex running: the tour ends only if it quits by itself.
    await invoke('close_window', {label: 'session-estuary'})
    await until(() => win.isVisible(), 'Home again')
    await report({finished: true})
    await win.close()
}
