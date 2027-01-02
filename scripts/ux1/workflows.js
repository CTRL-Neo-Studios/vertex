// Workflows: one built from nothing by keys alone, previewed, run, undone, stopped and failing, and the same file as a canvas. Scratch vault only.
import {stateClient} from '~/utils/stateClient'

const text = el => el?.innerText.replace(/\s+/g, ' ').trim()
const node = (id, type, literals, more) => ({id, type, version: 1, ...literals && {literals}, ...more})
const go = (from, port, to) => ({id: `${from}-${port}-${to}`, from: {node: from, port}, to: {node: to, port: 'exec'}})
const give = (from, port, to, input) => ({id: `${from}.${port}-${to}.${input}`, from: {node: from, port}, to: {node: to, port: input}})
const file = (nodes, edges) => JSON.stringify({format: 1, language: {id: 'vertex', version: 1}, program: {graph: {nodes, edges}, variables: [], functions: []}, view: {positions: {}, groups: []}}, null, 2) + '\n'
const STRING = {typeArgs: {T: {kind: 'con', id: 'string'}}}
const FILES = {
    'Boards/Archive drafts.workflow': file([node('s', 'vertex.onManual'), node('notes', 'vertex.queryByTag', {tag: 'draft'}), node('each', 'std.forEach'), node('prop', 'vertex.getProperty', {key: 'state'}), node('same', 'std.equals', {b: 'done'}, STRING),
        node('if', 'std.if'), node('name', 'vertex.fileName'), node('join', 'std.concat', {arg1: ' (old)'}, {variadic: 2}), node('rename', 'vertex.rename'), node('move', 'vertex.move', {folder: 'Research'}), node('tag', 'vertex.addTag', {tag: 'later'})],
    [go('s', 'then', 'each'), go('each', 'body', 'if'), go('if', 'then', 'rename'), go('rename', 'then', 'move'), go('if', 'else', 'tag'),
        give('notes', 'files', 'each', 'list'), give('each', 'item', 'prop', 'file'), give('prop', 'value', 'same', 'a'), give('same', 'result', 'if', 'condition'), give('each', 'item', 'name', 'file'), give('name', 'name', 'join', 'arg0'),
        give('join', 'out', 'rename', 'newName'), give('each', 'item', 'rename', 'file'), give('rename', 'file', 'move', 'file'), give('each', 'item', 'tag', 'note')]),
    'Boards/It fails.workflow': file([node('s', 'vertex.onManual'), node('tag', 'vertex.addTag', {tag: 'seen', note: 'Log/One.md'}), node('rename', 'vertex.rename', {file: 'Log/One.md', newName: 'Two'}, {typeArgs: {T: {kind: 'con', id: 'vertex.Note'}}})], [go('s', 'then', 'tag'), go('tag', 'then', 'rename')]),
    'Boards/Controls.workflow': file([node('s', 'vertex.onManual'), node('choice', 'vertex.askChoice', {question: 'Which boat?', choices: ['Marram', 'Dunlin']}), node('form', 'vertex.form', {title: 'A crossing', field0: 'From', field1: 'To'}, {variadic: 2}),
        node('folder', 'vertex.listFolder', {folder: 'Log', recursive: true}), node('each', 'std.forEach'), node('open', 'vertex.open')],
    [go('s', 'then', 'choice'), go('choice', 'then', 'form'), go('form', 'then', 'each'), go('each', 'body', 'open'), give('folder', 'entries', 'each', 'list')]),
    'Log/One.md': '---\ntags: [draft]\nstate: done\n---\n# One\n', 'Log/Two.md': '---\ntags: [draft]\n---\n# Two\n', 'Log/Three.md': '---\ntags: [draft]\nstate: done\n---\n# Three\n',
}

export default async function workflows(helpers) {
    const {win, root, invoke, commandHandlers, find, all, part, until, pause, shot, report, size, check, pluginSession, update, strike: press} = helpers
    if (win.label === 'main') {
        const recent = () => find('button[data-part=recent][title$="/Estuary"]')
        await until(recent, 'Home')
        return recent().click()
    }
    await until(() => pluginSession() && part('files'), 'workspace')
    const {files, tabs, index, session} = pluginSession(), vault = files.vault()
    check(/\/vertex-ux\d+-[^/]+\/Estuary$/.test(session.rootPath), 'not the disposable vault')
    const fileOf = path => index.byPath(`${session.rootPath}/${path}`)
    const open = async path => {
        await until(() => fileOf(path), path)
        await tabs.open(fileOf(path).uuid)
        await until(() => tabs.active() === fileOf(path).uuid && find('.wf-page, .wf-canvas'), `${path} open`)
        await pause(300)
    }
    const strike = async keys => {
        if (!document.hasFocus()) {
            await win.setFocus()
            await until(() => document.hasFocus(), 'in front')
            await pause(400)
        }
        await press(keys)
        await pause(40)
    }
    const write = async words => {
        for (const letter of words) {
            if (letter === ' ') await strike('space')
            else await invoke('strike_on', {layout: 'com.apple.keylayout.US', key: letter, flags: 0})
            await pause(25)
        }
    }
    const tab = async (test, what) => {
        for (let i = 0; i < 200 && !test(document.activeElement); i++) await strike('tab')
        check(test(document.activeElement), `no way to ${what} by keys; on ${document.activeElement?.outerHTML.slice(0, 160)}`)
    }
    const button = (label, within = document) => [...within.querySelectorAll('button')].find(el => text(el) === label || el.ariaLabel === label)
    const menu = () => find('.wf-menu input')
    const choose = async words => {
        await until(() => menu() && document.activeElement === menu(), `a list for "${words}"`)
        await write(words)
        await pause(300)
        await strike('enter')
        await until(() => !menu(), `"${words}" chosen`)
        await pause(250)
    }
    const steps = () => all('.wf-step .wf-sentence').map(text)
    const reported = () => text(part('workflow-report'))
    for (const folder of ['Boards', 'Log']) await vault.createFolder(folder)
    for (const [path, body] of Object.entries(FILES)) await vault.create(path, body)
    await size(1240, 780)
    if (part('bottom')) commandHandlers.value['view.toggleBottomPanel'].run()
    await pause(500)

    // Yours, from nothing, by keys alone: ask for a file, move it to the trash, say so.
    await vault.create('Boards/Delete a file.workflow', '')
    await open('Boards/Delete a file.workflow')
    await shot('workflows-empty')
    await tab(el => el?.matches('.wf-add'), 'Add a step')
    await strike('enter')
    await until(() => menu(), 'steps')
    await pause(300)
    await shot('workflows-add')
    await choose('ask for a file')
    await strike('enter')
    await choose('trash')
    await strike('enter')
    await choose('show')
    await until(() => document.activeElement?.matches('.wf-text'), 'the message')
    await write('the file ')
    await tab(el => el?.matches('.wf-insert'), 'Insert a value')
    await strike('enter')
    await until(() => menu(), 'values')
    await pause(300)
    await shot('workflows-values')
    await choose('name')
    await write(' is gone')
    await pause(900)
    await shot('workflows-built')
    const blank = all('.wf-page .iconify, [data-part=workflow-run] .iconify').filter(el => !/url|data/.test(getComputedStyle(el).webkitMaskImage)).map(el => el.className)
    check(!blank.length, `icons that don't show: ${blank}`)
    await report({built: steps()})
    const written = await vault.read('Boards/Delete a file.workflow')
    check(JSON.parse(written).program.graph.nodes.length === 6 && !Object.keys(JSON.parse(written).view.positions).length, `built: ${written}`)

    // One with a loop and a question of its own, both ways, and a small window. Looking writes nothing.
    const archive = 'Boards/Archive drafts.workflow'
    await open(archive)
    await shot('workflows-steps')
    await size(900, 600)
    await pause(400)
    await shot('workflows-small')
    const page = find('.wf-scroll')
    const wide = all('.wf-page *').filter(el => el.getBoundingClientRect().right > page.getBoundingClientRect().right + 1).map(el => el.className)
    check(page.scrollWidth <= page.clientWidth && !wide.length, `cut off at 900 × 600: ${wide.slice(0, 5)}`)
    await size(1240, 780)
    button('Canvas').click()
    await until(() => all('.wf-node').length === 11, 'canvas')
    await pause(900)
    await shot('workflows-canvas')
    button('Steps').click()
    await until(() => find('.wf-page'), 'steps again')
    await pause(900)
    check(await vault.read(archive) === FILES[archive], 'looking changed the file')

    // What's picked rather than typed: a file, choices, a form's fields, and a step's settings.
    await open('Boards/Controls.workflow')
    find('[data-step=open] .wf-gap').click()
    await until(() => find('.wf-menu'), 'values for a file')
    button('Always the same').click()
    await until(() => find('.wf-menu [data-part=vault-picker] [role=treeitem]'), 'files to pick')
    await pause(400)
    await shot('workflows-pick')
    ;[...all('.wf-menu [role=treeitem]')].find(el => text(el) === 'Field notes.md').click()
    await until(() => text(find('[data-step=open] .wf-set')) === 'Field notes', 'the picked file')
    find('[data-step=form] .wf-dot').click()
    await pause(400)
    await shot('workflows-form')
    find('[data-step=choice] .wf-dot').click()
    await pause(300)
    await shot('workflows-choices')
    await report({controls: steps()})
    await open(archive)

    // Preview touches no file; a run does, after asking, and its undo puts all back.
    const all_ = async () => JSON.stringify(await Promise.all(vault.entries().filter(e => !e.isFolder && /^(Log|Research|Drafts)/.test(e.path)).map(async e => [e.path, await vault.read(e.path)])).then(read => read.sort()))
    const before = await all_()
    button('Preview').click()
    await until(() => reported(), 'preview')
    await pause(400)
    await shot('workflows-preview')
    await report({preview: reported()})
    check(await all_() === before && /Would make 5 changes/.test(reported()), `preview: ${reported()}`)
    button('Run', part('workflow-run')).click()
    await until(() => find('[role=dialog]'), 'trust')
    await pause(400)
    await shot('workflows-trust')
    button('Trust this file and run').click()
    await until(() => /Made/.test(reported()), 'run')
    await pause(700)
    await shot('workflows-ran')
    await report({ran: reported(), results: all('.wf-got').map(text)})
    check(fileOf('Research/One (old).md') && await all_() !== before, 'nothing ran')
    button('Undo', part('workflow-report')).click()
    await until(() => /Undid/.test(reported()), 'undo')
    await pause(700)
    await report({undone: reported()})
    check(await all_() === before, `undo left something: ${reported()}`)

    // Step by step, stopped halfway: what was done says so, and can be undone.
    button('More ways to run').click()
    await until(() => find('[role=menuitem]'), 'run menu')
    find('[role=menuitem]').click()
    await until(() => find('.wf-paused'), 'paused')
    for (let i = 0; i < 4; i++) {
        button('Do it').click()
        await pause(350)
    }
    await shot('workflows-stepping')
    button('Stop').click()
    await until(() => reported(), 'stopped')
    await report({stopped: reported()})
    check(/^Stopped\. Made/.test(reported()), `stopped: ${reported()}`)
    button('Undo', part('workflow-report')).click()
    await until(() => /Undid/.test(reported()), 'undo')
    await pause(500)
    check(await all_() === before, 'undo after a stop left something')

    // A step that can't: in words, on the step and in the line below, in both languages.
    await open('Boards/It fails.workflow')
    button('Run', part('workflow-run')).click()
    await until(() => find('[role=dialog]'), 'trust')
    button('Trust this file and run').click()
    await until(() => /Stopped at/.test(reported()), 'fault')
    await pause(500)
    await shot('workflows-fault')
    await report({fault: reported(), step: text(find('.wf-help[data-fault]'))})
    check(!/E_|rename:|"/.test(reported()), `code on screen: ${reported()}`)
    await update(settings => { settings.language = 'zh-CN' })
    await until(() => /停/.test(reported()), 'Chinese')
    await open('Boards/Delete a file.workflow')
    await pause(500)
    await shot('workflows-chinese')
    await update(settings => { settings.language = 'en'; settings.themeConfig.colorMode = 'light' })
    await until(() => !root.classList.contains('dark') && button('Canvas'), 'day')
    await open(archive)
    await pause(600)
    await shot('workflows-day')
    button('Canvas').click()
    await until(() => find('.wf-node'), 'canvas by day')
    await pause(900)
    await shot('workflows-canvas-day')
    await report({finished: true})
    await stateClient.quit()
}
