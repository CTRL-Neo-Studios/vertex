// The command palette: finding, looking inside, actions, cards and what's slow, broken or gone. Synthetic input, scratch vault only.
import {readText} from '@tauri-apps/plugin-clipboard-manager'
import {getAllWindows} from '@tauri-apps/api/window'
import {chatClient} from '../layers/chat/app/lib/client'
import {commandRegistrations} from '~/utils/commands'
import {stateClient} from '~/utils/stateClient'

window.addEventListener('error', event => { if (event.message?.startsWith('ResizeObserver loop')) event.stopImmediatePropagation() }, {capture: true})

const text = el => el?.innerText.replace(/\s+/g, ' ').trim()

export default async function palette(helpers) {
    const {win, root, find, all, part, until, pause, frame, shot, report, size, check, key, strike, pluginSession, editor, update, commandHandlers} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    const config = async () => (await stateClient.getSettings()).plugins.config?.palette
    if (win.label === 'settings') {
        // Opened by a result: at the setting itself.
        await until(() => document.activeElement?.dataset.settingsLabel === 'App language', 'setting shown')
        check(location.pathname.startsWith('/settings/general'), `wrong page: ${location.pathname}`)
        await shot('palette-setting')
        all('[data-settings-nav] a').find(a => a.pathname === '/settings/palette').click()
        const toggle = name => find(`[data-widget="${name}"]`)
        await until(() => toggle('palette:calculator') && toggle('writers-tools:words'), 'a switch for each card')
        check(toggle('palette:calculator').ariaChecked === 'false' && toggle('writers-tools:words').ariaChecked === 'true', 'switches don\'t follow the palette')
        await shot('palette-settings')
        // Opened on the workspace, which can't change it.
        all('button').find(el => text(el) === 'Edit User settings').click()
        await until(() => toggle('palette:calculator') && !toggle('palette:calculator').closest('fieldset:disabled'), 'User settings')
        toggle('palette:calculator').click()
        await until(async () => !(await config())?.off?.['palette:calculator'], 'calculator back on')
        return win.close()
    }

    await until(() => pluginSession() && editor()?.state.doc.length && find('[data-part=files] li'), 'workspace')
    const {files, tabs, index, session, documents} = pluginSession(), vault = files.vault()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    const long = Array.from({length: 400}, (_, i) =>
        i % 20 ? `Paragraph ${i}. The **tide** ran out past the [[Boatsheds]] and nobody hurried to follow it across the wet sand.` : `## Part ${i / 20}`).join('\n\n')
    const made = {
        'Archive/Ferry log 1974.md': '# Ferry log 1974\n\nFog until noon. The bell was heard twice.',
        'Archive/Ferry log 1975.md': '# Ferry log 1975\n\nNew ropes.',
        'Archive/Letters home.md': '# Letters home\n\nWe are all well.',
        'Archive/The lighthouse keeper of the outer channel.md': '# The lighthouse keeper of the outer channel\n\nHe kept a **ledger** of every ship.\n\n## Evening\n\n### Lamp\n\n## Morning\n\n### Lamp\n\nThe second lamp is trimmed at dawn.',
        'Archive/The long winter crossing from North Harbour.md': '# The long winter crossing from North Harbour\n\nIce in the slip.',
        'Atlas/Boatsheds.md': '# Boatsheds\n\nBlue windows.',
        'Atlas/Breakwater.md': '# Breakwater\n\nA man took off his cap.',
        'Atlas/Harbour master plan.md': '# Harbour master plan\n\nTwo berths.',
        'Atlas/Outer islands.md': '# Outer islands\n\nSix houses.',
        'Atlas/Soundings.md': '# Soundings\n\nTen fathoms.',
        'Research/Soundings.md': '# Soundings\n\nFour fathoms.',
        'Atlas/The pier.md': '# The pier\n\nIron and oak.',
        'Atlas/Long crossing.md': long.replace('Paragraph 315.', 'Paragraph 315. A cormorant dried its wings.'),
    }
    const byPath = path => index.byPath(`${session.rootPath}/${path}`)
    for (const folder of ['Archive', 'Atlas']) if (!byPath(folder)) await vault.createFolder(folder)
    for (const [path, body] of Object.entries(made)) await vault.create(path, body)
    await until(() => Object.keys(made).every(byPath), 'indexed')
    await chatClient.write(session.rootPath, 'app', {
        version: 1, id: 'aaaaaaaa-0000-4000-8000-000000000001', title: 'Who rang the bell?', folder: '', created: Date.now(), updated: Date.now(), mode: 'read',
        messages: [{id: 'a', role: 'user', parts: [{type: 'text', text: 'Did a cormorant land on the pier that night?'}]}],
    })
    const ferry = tabs.active()
    for (const name of ['The long winter crossing from North Harbour', 'The lighthouse keeper of the outer channel', 'Letters home', 'Ferry log 1975', 'Ferry log 1974']) {
        await tabs.open(byPath(`Archive/${name}.md`).uuid)
        await pause(120)
    }
    await tabs.open(ferry)
    await until(() => editor()?.state.doc.toString().includes('small brass bell'), 'The night ferry')
    await size(1240, 780)
    await pause(500)

    const box = () => find('[role=dialog][data-state=open] [data-part=palette]')
    const field = () => box()?.querySelector('input')
    const options = () => [...box()?.querySelectorAll('[role=option]') ?? []]
    const section = id => [...box()?.querySelectorAll(`[data-section="${id}"] [role=option]`) ?? []]
    const names = id => section(id).map(row => text(row.querySelector('.name')))
    const picked = () => box()?.querySelector('[role=option][aria-selected=true]')
    const kind = () => text(box()?.querySelector('[role=tab][aria-selected=true]'))
    const status = () => text(box()?.querySelector('[data-palette-status]'))
    const verb = () => text(box()?.querySelector('[data-palette-run]'))
    const press = (name, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true, ...more}))
    const type = value => {
        field().value = value
        field().setSelectionRange(value.length, value.length)
        field().dispatchEvent(new Event('input', {bubbles: true}))
    }
    const open = async () => {
        await strike('cmd+p')
        await until(field, 'palette')
        // The arrows, Tab and Enter are the field's, so it has to have the focus as it appears.
        check(document.activeElement === field() && !field().value, 'field not ready on the first frame')
        await pause(300)
    }
    const closed = name => until(() => !box(), `${name}: closed`)
    const pickRow = async (id, name) => {
        await until(() => names(id).includes(name), `${name} in ${id}`)
        for (let i = 0; i < 60 && text(picked()?.querySelector('.name')) !== name; i++) {
            press('ArrowDown')
            await frame()
        }
        check(text(picked()?.querySelector('.name')) === name, `could not select ${name}`)
    }
    const seen = el => {
        const at = el.getBoundingClientRect(), view = box().querySelector('[role=listbox]').getBoundingClientRect()
        return at.top >= view.top - 1 && at.bottom <= view.bottom - 48
    }
    const lineAt = () => {
        const state = editor()?.state
        return state?.doc.lineAt(state.selection.main.head).text
    }
    const caretShown = () => {
        const caret = editor().coordsAtPos(editor().state.selection.main.head), paper = part('paper').getBoundingClientRect()
        return caret && caret.top >= paper.top + 30 && caret.bottom <= paper.bottom - 30
    }

    // Opening: recent notes, then commands with keys.
    editor().focus()
    const writing = document.activeElement
    await open()
    check(options().length > 6 && names('notes').join() === 'Ferry log 1974,Ferry log 1975,Letters home,The lighthouse keeper of the outer channel,The long winter crossing from North Harbour',
        `recent notes: ${names('notes')}`)
    check(names('commands')[0] === 'New Note' && names('commands')[1] === 'Toggle Left Sidebar' && section('commands')[1].querySelectorAll('kbd').length === 2, `commands: ${names('commands')}`)
    check(field().getAttribute('aria-activedescendant') === picked().id && picked() === section('notes')[0] && verb() === 'Open ↵', `first row: ${verb()}`)
    check(field().closest('[data-part=palette]').getBoundingClientRect().width === 620, 'width')
    await shot('palette-empty')
    // The last row clears the bar.
    for (const row of options()) {
        void row
        press('ArrowDown')
        await frame()
        await frame()
        check(seen(picked()), `selected row out of view: ${text(picked())}`)
    }
    check(picked() === options()[0], 'arrows go round')
    press('ArrowUp')
    await until(() => picked() === options().at(-1), 'up from the first')
    await pause(250)
    await shot('palette-end')

    // Names, text, headings, commands, settings and chats from one field.
    const start = performance.now()
    type('night')
    await until(() => names('notes')[0] === 'The night ferry', 'note by name')
    const nameMs = Math.round(performance.now() - start)
    check(section('notes')[0].querySelector('.mark')?.innerText === 'night', 'matched letters')
    await until(() => names('text').some(name => name.includes('The night boat came')), 'passage')
    const textMs = Math.round(performance.now() - start)
    check(picked() === section('notes')[0], 'text moved the selection')
    await report({nameMs, textMs})
    await pause(250)
    await shot('palette-query')
    type('harb')
    await until(() => names('notes').length > 2 && names('text').length, 'harb')
    check(names('notes')[0] === 'Harbour master plan' && names('notes').includes('North Harbour'), `harb: ${names('notes')}`)
    await pause(300)
    await shot('palette-names')
    type('soundings')
    await until(() => names('notes').length === 2 && names('headings').includes('Soundings'), 'duplicates')
    const metas = section('notes').map(row => text(row.querySelector('.meta')))
    check(new Set(metas).size === 2 && metas.every(Boolean), `duplicate names: ${metas}`)
    type('toggle')
    await until(() => names('commands').includes('Toggle Right Sidebar'), 'command')
    check(picked()?.closest('[data-section=commands]'), 'command not selected')
    type('app language')
    await until(() => names('settings')[0] === 'App language', 'setting')
    type('cormorant')
    await until(() => names('text').length === 1 && names('group:chats').some(name => name.includes('cormorant')), 'chat message and passage')
    type('rang the bell')
    await until(() => names('group:chats')[0] === 'Who rang the bell?', 'chat by title')

    // Categories by Tab, both ways, and by click.
    type('bell')
    await until(() => names('text').length > 1 && names('group:chats').length, 'bell')
    const kinds = []
    for (let i = 0; i < 6; i++) {
        kinds.push(kind())
        press('Tab')
        await frame()
        check(document.activeElement === field(), 'Tab left the field')
    }
    check(kinds.join() === 'All,Notes,Text,Commands,Settings,Chats' && kind() === 'All', `categories: ${kinds}`)
    press('Tab', {shiftKey: true})
    await until(() => kind() === 'Chats', 'back to Chats')
    check(names('group:chats').length && options().every(row => row.closest('[data-section="group:chats"]')), 'Chats shows only chats')
    ;[...box().querySelectorAll('[role=tab]')].find(tab => text(tab) === 'Text').click()
    await until(() => kind() === 'Text' && !names('notes').length && names('text').length > 1, 'Text by click')
    check(document.activeElement === field(), 'a click took the focus')
    await pause(250)
    await shot('palette-text')
    type('zzqx')
    await until(() => status() === 'Nothing in Text matches “zzqx”.', 'no match')
    press('Escape')
    await frame()
    check(document.activeElement === writing, `the focus went back only once the palette had left: ${document.activeElement.outerHTML.slice(0, 160)}, ${box()?.closest('[role=dialog]')?.dataset.state}, tooltips: ${all('[role=tooltip]').map(el => el.innerText)}, ${document.hasFocus()}`)
    await closed('Escape')
    check(document.activeElement === writing, 'focus back in the note')

    // Search beside the Chats view: the same palette, on its chats. The next time it opens on everything again.
    find('[data-panel-list=left] [aria-label=Chats]').click()
    await pause(300)
    find('[data-panel-list=left] [aria-label=Search]').click()
    await until(field, 'the palette from Chats')
    check(kind() === 'Chats' && names('group:chats').length && all('[role=dialog]').length === 1, `Search beside Chats: ${kind()}`)
    await shot('palette-from-chats')
    press('Escape')
    await closed('Chats')
    await open()
    check(kind() === 'All', `opens on ${kind()}`)
    press('Escape')
    await closed('all kinds')
    find('[data-panel-list=left] [aria-label=Files]').click()
    editor().focus()

    // A passage lands on its line, in a note that isn't open.
    await open()
    type('cormorant dried')
    await until(() => names('text').length === 1, 'far passage')
    check(verb() === 'Go to ↵', `verb: ${verb()}`)
    press('Enter')
    await closed('passage')
    await until(() => tabs.active() === byPath('Atlas/Long crossing.md').uuid && lineAt()?.includes('cormorant'), 'line of the passage')
    await until(() => caretShown() && document.activeElement === editor().contentDOM, 'passage in view')
    await shot('palette-landed')

    // What isn't saved yet is found, and what the disk still says isn't.
    editor().dispatch({changes: {from: 0, insert: 'An unsaved zephyrine line.\n\n'}})
    await open()
    type('zephyrine')
    await until(() => names('text').length === 1, 'unsaved text')
    press('Escape')
    await closed('Escape')

    // Looking inside: → on a note, its headings with where they are, and back with everything as it was.
    await tabs.open(ferry)
    await until(() => tabs.active() === ferry, 'The night ferry')
    const before = tabs.list().length
    await open()
    type('keeper')
    await until(() => names('notes').length === 1 && names('text').length, 'keeper')
    press('Tab')
    await until(() => kind() === 'Notes', 'Notes')
    press('ArrowRight')
    await until(() => names('headings').length === 5 && !field().value, 'inside')
    check(kind() === 'All' && text(box().querySelector('[data-palette-scope]')).startsWith('The lighthouse keeper') && tabs.list().length === before, 'inside opened a tab')
    const parents = section('headings').map(row => text(row.querySelector('.meta')))
    check(names('headings')[2] === 'Lamp' && names('headings')[4] === 'Lamp' && parents[2] === 'Evening' && parents[4] === 'Morning', `same headings: ${parents}`)
    await pause(200)
    await shot('palette-inside')
    type('lamp')
    await until(() => names('headings').length === 2 && names('text')[0] === 'The second lamp is trimmed at dawn.', 'search inside')
    press('ArrowLeft')
    check(field().value === 'lamp', 'left arrow in the middle of a query')
    type('')
    await frame()
    press('Backspace')
    await until(() => field().value === 'keeper' && kind() === 'Notes' && text(picked()) === 'The lighthouse keeper of the outer channel Archive', 'back as it was')
    press('ArrowRight')
    await until(() => names('headings').length === 5, 'inside again')
    await pickRow('headings', 'Morning')
    press('ArrowDown')
    await frame()
    press('Enter')
    await closed('heading')
    await until(() => tabs.active() === byPath('Archive/The lighthouse keeper of the outer channel.md').uuid && lineAt() === '### Lamp', 'heading of its note')
    check(editor().state.doc.lineAt(editor().state.selection.main.head).number === 11, 'the other heading of the two')
    await pause(400)

    // Actions: for the row, Escape closes the menu, then the palette.
    await tabs.open(ferry)
    await until(() => tabs.active() === ferry && editor(), 'The night ferry')
    editor().focus()
    await open()
    type('boatsheds')
    await until(() => names('notes')[0] === 'Boatsheds', 'Boatsheds')
    press('k', {metaKey: true})
    const menu = () => find('[role=menu]')
    await until(() => menu()?.contains(document.activeElement), 'Actions')
    const labels = [...menu().querySelectorAll('[role=menuitem]')].map(item => item.innerText.split('\n')[0].trim())
    check(labels[0] === 'Open' && labels[1] === 'Look inside' && labels.includes('Rename') && !labels.some(label => /^New /.test(label)), `actions: ${labels}`)
    await pause(200)
    await shot('palette-actions')
    key('Escape')
    await until(() => !menu() && box() && document.activeElement === field(), 'menu closed, palette open')
    check(field().value === 'boatsheds', 'query lost')
    press('k', {metaKey: true})
    await until(() => menu()?.contains(document.activeElement), 'Actions again')
    ;[...menu().querySelectorAll('[role=menuitem]')].find(item => text(item).startsWith('Rename')).click()
    await until(() => !box() && find('[role=dialog] input')?.value.startsWith('Boatsheds'), 'Rename of the row')
    key('Escape')
    await until(() => !find('[role=dialog]') && document.activeElement === editor().contentDOM, 'focus back past two dialogs')

    // The same menu by right-click, for the row under the pointer; where to look, from the field.
    await open()
    type('harb')
    await until(() => names('notes').length > 2, 'harb')
    section('notes')[1].dispatchEvent(new MouseEvent('contextmenu', {bubbles: true, cancelable: true, button: 2}))
    await until(() => menu()?.contains(document.activeElement) && picked() === section('notes')[1], 'menu of the row clicked')
    key('Escape')
    await until(() => !menu() && document.activeElement === field(), 'menu closed')
    const where = async label => {
        const button = box().querySelector('[data-palette-scope]')
        button.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0, pointerType: 'mouse'}))
        button.click()
        await until(() => menu()?.innerText.includes('This note'), 'where to look')
        await pause(150)
        if (label === 'This note') await shot('palette-where')
        ;[...menu().querySelectorAll('[role=menuitemcheckbox]')].find(item => text(item).startsWith(label)).click()
        await until(() => !menu() && document.activeElement === field(), `${label} chosen`)
    }
    await where('This note')
    await until(() => field().value === 'harb' && names('text').length === 2 && !names('notes').length, 'the open note, with the query')
    check(text(box().querySelector('[data-palette-scope]')) === 'The night ferry', 'scope name')
    await where('This workspace')
    await until(() => field().value === 'harb' && names('notes').length > 2, 'the workspace again')
    press('Escape')
    await closed('Escape')

    // Cards: a sum and a count of words, above the results and never in Enter's way.
    await open()
    type('12*(4+3)')
    const card = () => box()?.querySelector('[data-palette-card]')
    await until(() => text(card())?.includes('84'), 'sum')
    check(picked() === card() && verb() === 'Copy ↵', 'a card alone is selected')
    await pause(200)
    await shot('palette-sum')
    press('Enter')
    await closed('sum')
    // The clipboard can hold something else until then: an image isn't text.
    await until(async () => await readText().catch(() => '') === '84', 'copied')
    await open()
    type('12*')
    await pause(200)
    check(!card(), 'an unfinished sum has an answer')
    type('words in lighthouse')
    await until(() => /The lighthouse keeper.*\d+ words/.test(text(card())), 'words of a note')
    check(verb() === 'Open ↵', `words: ${verb()}`)
    type('words in night')
    await until(() => /The night ferry.*\d+ words.*min to read/.test(text(card())), 'words of the open note')
    const counted = Number(/([\d,]+) words/.exec(text(card()))[1].replace(',', ''))
    check(text(find('[data-part=status], .cm-editor')?.ownerDocument.body).includes(`${counted} Words`), `the status bar has another count than ${counted}`)
    await pause(200)
    await shot('palette-widget')
    type('字数')
    await until(() => text(card())?.includes(`${counted} words`), 'Chinese form')
    // With results, the first of them is Enter's; the card is above it.
    await documents.read(ferry)
    const {uuid} = await vaultNote('Drafts/Words in winter.md', '# Words in winter')
    type('words in winter')
    await until(() => names('notes')[0] === 'Words in winter' && card(), 'card and result')
    await until(() => picked() === section('notes')[0], 'the card took Enter from a result')
    press('ArrowUp')
    await until(() => picked() === card(), 'up to the card')
    press('Escape')
    await closed('Escape')
    await files.remove([uuid])

    // A card can be turned off, from its own menu and in Settings.
    await open()
    type('2+2')
    await until(card, 'sum')
    press('k', {metaKey: true})
    await until(() => menu()?.contains(document.activeElement), 'card actions')
    ;[...menu().querySelectorAll('[role=menuitem]')].find(item => text(item).startsWith('Turn off')).click()
    await until(async () => !card() && (await config())?.off?.['palette:calculator'], 'turned off')
    press('Escape')
    await closed('Escape')
    await open()
    type('app language')
    await until(() => names('settings')[0] === 'App language', 'setting')
    await pickRow('settings', 'App language')
    press('Enter')
    await closed('setting')
    const settings = async () => (await getAllWindows()).some(w => w.label === 'settings')
    for (let i = 0; i < 40 && !await settings(); i++) await pause(250)
    for (let i = 0; i < 80 && await settings(); i++) await pause(250)
    check(!await settings(), 'Settings left open')
    // The menu bar is this window's again some 90 ms later.
    await pause(300)
    await open()
    type('2+2')
    await until(card, 'sum back on')
    press('Escape')
    await closed('Escape')

    // One that's slow, one that throws, one that comes late: each is left out, and the rest stays.
    let ran = 0, aborted = 0
    const bad = [
        commandRegistrations.paletteWidget({id: 'ux:broken', plugin: 'ux', pluginName: 'UX', label: () => 'Broken', answer() { throw new Error('a broken card (expected)') }}),
        commandRegistrations.paletteWidget({id: 'ux:slow', plugin: 'ux', pluginName: 'UX', label: () => 'Slow', answer: async (_, signal) => {
            signal.addEventListener('abort', () => aborted++)
            await pause(1500)
            return {to: {title: 'Too late'}, run: () => ran++}
        }}),
        commandRegistrations.paletteWidget({id: 'ux:drawn', plugin: 'ux', pluginName: 'UX', label: () => 'Drawn', answer: query => query === 'harbour' ? {data: 'its own', run: () => ran++} : undefined,
            mount(el, {answer}) {
                el.dataset.drawn = answer.data
                return () => delete el.dataset.drawn
            }}),
        commandRegistrations.paletteGroup({id: 'ux-broken', label: () => 'Broken', items() { throw new Error('a broken group (expected)') }}),
        commandRegistrations.paletteGroup({id: 'ux-slow', label: () => 'Never', tab: true, items: () => [], search: () => new Promise(() => {})}),
        commandRegistrations.paletteGroup({id: 'ux-old', label: () => 'Old plugin', items: () => [{id: 'a', label: 'Harbour lights', description: 'As before', onSelect: () => ran++}]}),
    ]
    await open()
    type('harbour')
    await until(() => names('notes').length > 1 && names('text').length && names('group:ux-old')[0] === 'Harbour lights' && box().querySelector('[data-drawn="its own"]'), 'the rest of the results')
    check(text(section('group:ux-old')[0]).endsWith('As before'), 'an old item lost its description')
    await pause(1700)
    check(aborted > 0 && !text(box()).includes('Too late') && !names('group:ux-broken').length, 'a slow or broken answer is shown')
    // Taken away between looking and Enter: nothing runs.
    await pickRow('group:ux-old', 'Harbour lights')
    for (const remove of bad) remove()
    press('Enter')
    await pause(100)
    check(!ran && box() && !names('group:ux-old').length, 'ran after its plugin stopped')

    // Typing on while the notes are searched: names at once, one search at a time, only the last one's text.
    const search = index.search
    let running = 0, most = 0
    const asked = []
    index.search = async (query, options) => {
        asked.push(query)
        most = Math.max(most, ++running)
        await pause(600)
        running--
        return search(query, options)
    }
    for (const value of ['b', 'br', 'bra', 'bras', 'brass', 'brass ', 'brass b', 'brass be', 'brass bell']) {
        type(value)
        await pause(160)
    }
    await until(() => box().querySelector('.animate-spin'), 'a sign it\'s searching')
    await until(() => names('text')[0]?.includes('brass bell'), 'last answer')
    check(most === 1 && asked.at(-1) === 'brass bell' && asked.length < 5, `searches: ${asked}, ${most} at once`)
    index.search = async () => { throw new Error('no disk (expected)') }
    type('brass')
    await until(() => text(box()).includes('The text of your notes couldn\'t be searched.'), 'failure said')
    await pause(150)
    await shot('palette-failed')
    index.search = search
    await report({searches: asked, most})

    // A note deleted with Enter already on its way: nothing opens, the list goes on without it.
    const gone = byPath('Atlas/The pier.md').uuid, shown = tabs.active()
    type('the pier')
    await until(() => names('notes')[0] === 'The pier', 'The pier')
    const off = index.on(event => {
        if (event.type !== 'remove') return
        off()
        press('Enter')
    })
    await files.remove([gone])
    await until(() => !names('notes').includes('The pier'), 'left the list')
    await pause(150)
    check(box() && tabs.active() === shown && !tabs.list().some(tab => tab.id === gone), 'opened a deleted note, or another in its place')
    press('Escape')
    await closed('Escape')

    // A command runs once the palette is gone, and one that's off doesn't.
    const left = !!part('left')
    await open()
    type('toggle left')
    await until(() => names('commands')[0] === 'Toggle Left Sidebar', 'command')
    press('Enter')
    await closed('command')
    await until(() => !!part('left') !== left, 'sidebar toggled')
    commandHandlers.value['view.toggleLeftPanel'].run()
    await until(() => !!part('left') === left, 'sidebar back')
    await pause(400)

    // Every tab by itself, a small window, and day.
    await open()
    for (const name of ['notes', 'text', 'commands', 'settings', 'chats']) {
        press('Tab')
        await pause(400)
        check(options().length || status(), `${name}: nothing said`)
        if (name === 'commands' || name === 'settings') await shot(`palette-tab-${name}`)
    }
    press('Escape')
    await closed('Escape')
    await size(720, 480)
    await open()
    const small = box().getBoundingClientRect()
    check(small.top >= 40 && small.bottom <= innerHeight - 16 && small.left >= 16 && small.right <= innerWidth - 16, `small window: ${JSON.stringify(small)}`)
    type('harbour')
    await until(() => names('text').length, 'small window')
    await pause(250)
    await shot('palette-small')
    press('Escape')
    await closed('Escape')
    await size(1240, 780)
    await update(settings => { settings.themeConfig.colorMode = 'light' })
    await until(() => !root.classList.contains('dark'), 'day')
    await pause(300)
    await open()
    await shot('palette-day')
    type('harb')
    await until(() => names('text').length, 'day query')
    await pause(250)
    await shot('palette-day-query')
    type('words in night')
    await until(card, 'day card')
    await pause(200)
    await shot('palette-day-widget')
    press('Escape')
    await closed('Escape')

    // In Chinese, with the longest strings of the bar and tabs.
    await update(settings => {
        settings.language = 'zh-CN'
        settings.themeConfig.colorMode = 'dark'
    })
    await until(() => root.classList.contains('dark'), 'night')
    await pause(700)
    await open()
    type('字数 night')
    await until(() => text(card())?.includes('词'), 'Chinese card')
    await pause(200)
    await shot('palette-zh')
    press('Escape')
    await closed('Escape')
    await report({finished: true, nameMs, textMs})
    await stateClient.quit()

    async function vaultNote(path, body) {
        await vault.create(path, body)
        await until(() => byPath(path), path)
        return byPath(path)
    }
}
