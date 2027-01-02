import {redo, undo} from '@codemirror/commands'
import {nextTick} from 'vue'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

async function taskRace({files, documents, index, tabs}, feed, note, until) {
    const {uuid} = await files.create('', 'Race.task')
    const task = {id: 'race', title: 'Pending title', notes: 'See [[Plain]]', due: '2020-01-01', updatedAt: '2020-01-01T00:00:00Z'}
    await files.write(uuid, JSON.stringify({version: '1.1', tasks: [task]}))
    const item = () => feed.items().find(i => i.title === task.title)
    await until(item, 'new .task in Furball')
    const capabilities = index.capabilities(uuid)
    check(capabilities.text && capabilities.links && index.forelinks(uuid).includes(note), 'missing .task capabilities or link')
    const {id} = item()
    feed.open(id)
    const input = () => document.querySelector('[data-task="race"] input[placeholder]')
    await until(() => input()?.value === task.title, 'Furball opened the task title editor')
    const title = 'Renamed before completion'
    input().value = title
    input().dispatchEvent(new Event('input', {bubbles: true}))
    // Start both reads in the input turn, before Tasks can emit its debounced model update.
    const [pending] = await Promise.all([documents.read(uuid), feed.done(id)])
    const record = text => JSON.parse(text).tasks[0]
    check(pending.source === 'viewer' && record(pending.text).title === title && !record(pending.text).completedAt, 'pending title not in viewer snapshot')
    await until(() => !feed.items().some(i => i.id === id), 'completion removed the Furball item')
    const current = await documents.read(uuid)
    const saved = record(current.text)
    check(saved.title === title && saved.values?.status === 'done' && saved.completedAt && saved.notes === task.notes, 'viewer lost rename, completion or link')
    await tabs.close(uuid)
    check(await files.vault().read('Race.task') === current.text, 'viewer and saved task differ after close')
    return uuid
}

async function noteRace({tabs, views, editor, files, documents}, note, task, changes, until) {
    await tabs.open(note)
    await until(() => editor.viewOf(note), 'mounted Markdown editor')
    check(views.show('navigator') && views.show('graph-local'), 'Navigator or local Graph unavailable')
    const graph = () => globalThis.graphProbe?.()
    await until(() => globalThis.navigatorProbe?.() && graph()?.links.some(l => l.source === task && l.target === note), '.task → Plain in Graph')
    const color = () => graph().nodes.find(n => n.id === note)?.color
    check(!color(), 'unexpected initial group colour')
    const nav = globalThis.navigatorProbe().state
    const view = editor.viewOf(note)
    const append = insert => view.dispatch({changes: {from: view.state.doc.length, insert}})
    const text = () => view.state.doc.toString()
    const disk = await files.vault().read('Plain.md')
    const draft = disk + 'Not saved yet\n'
    append('Not saved yet\n')
    const [pending] = await Promise.all([documents.read(note), nav.addTag([note], 'idea')])
    check(pending.source === 'editor' && pending.text === draft, 'snapshot missed unsaved Markdown')
    const tagged = text()
    check(tagged.includes('idea') && tagged.endsWith(draft), 'Navigator lost tag or unsaved text')
    check(undo(view) && text() === draft && redo(view) && text() === tagged, 'tag was not a separate editor undo step')
    await until(() => color() === 'green' && changes(note).some(c => c.text && c.properties && c.tags), 'tag colour and editor save')
    check(!graph().nodes.some(n => n.kind === 'tag') && await files.vault().read('Plain.md') === tagged, 'visible tag node or missing save')
    const {whole} = graph()
    const count = changes(note).length
    append('Only prose\n')
    await until(() => changes(note).slice(count).some(c => c.text), 'prose editor save')
    await nextTick()
    check(changes(note).slice(count).every(c => !c.properties && !c.tags && !c.links && !c.unresolved), 'prose flagged a structural change')
    check(graph().whole === whole && await files.vault().read('Plain.md') === tagged + 'Only prose\n', 'prose rebuilt Graph or failed to save')
    return nav
}

async function groupedWrites({documents, files}, first, second, external, changes, report, until) {
    const edit = async uuid => ({snapshot: await documents.read(uuid), text: 'Changed by group\n'})
    const a = await edit(first), b = await edit(second), stale = await edit(external)
    await report({external: true})
    await until(() => changes(external).some(c => c.text && c.unresolved), 'external edit with unresolved link')
    const apply = last => documents.apply([a, last], 'Scratch group').then(() => undefined, error => error)
    const conflict = await apply(stale)
    check(conflict?.code === 'conflict' && conflict.uuid === external && !conflict.applied.length && !changes(first).length, 'stale preflight wrote the first file')
    const failure = await apply(b)
    check(failure?.code === 'write' && failure.uuid === second && failure.applied.join() === first, `wrong partial failure: ${failure}`)
    const read = edit => files.vault().read(edit.snapshot.path)
    check(await read(a) === a.text && await read(b) === b.snapshot.text, 'wrong partial write on disk')
    await files.undo()
    await until(() => changes(first).filter(c => c.text).length >= 2, 'partial write and Files undo batches')
    check(await read(a) === a.snapshot.text && await read(b) === b.snapshot.text, 'Files undo failed to recover partial write')
}

export async function workspace(session, feed, report, until) {
    const {files, index} = session
    const uuid = path => index.byPath(`${session.session.rootPath}/${path}`).uuid
    const note = uuid('Plain.md'), folder = uuid('Collection'), first = uuid('Collection/First.md'), second = uuid('Collection/Second.md')
    const batches = []
    const stop = index.onChange(batch => batches.push(batch))
    const changes = id => batches.flat().filter(c => c.uuid === id)
    try {
        const task = await taskRace(session, feed, note, until)
        const nav = await noteRace(session, note, task, changes, until)
        await groupedWrites(session, first, second, uuid('External.md'), changes, report, until)
        await nav.pin(['Collection/First.md'], true)
        nav.request.value = {chosen: {kind: 'folder', path: 'Collection'}}
        await until(() => nav.device.value.chosen === 'folder:Collection', 'Navigator folder selection')
        const to = 'Archive/Collection'
        await files.relocate([{uuid: folder, to}])
        await until(() => globalThis.navigatorProbe().chosen.path === to && nav.device.value.chosen === `folder:${to}`
            && nav.vault.value.pinned.includes(`${to}/First.md`), 'Navigator selection and pin followed folder move')
        const moves = batches.find(batch => batch.some(c => c.type === 'rename' && c.uuid === folder))?.filter(c => c.type === 'rename')
        check(moves?.[0].uuid === folder && moves[0].isFolder && moves.length === 3, 'folder must lead its descendants in one batch')
        for (const [id, suffix] of [[folder, ''], [first, '/First.md'], [second, '/Second.md']]) {
            const change = moves.find(c => c.uuid === id)
            check(change?.oldPath === `Collection${suffix}` && change.path === to + suffix && uuid(change.path) === id, 'move lost a path or identity')
        }
        const [created, write] = changes(task)
        check(created?.type === 'create' && write?.type === 'modify' && write.text && write.links, 'missing ordered .task creation and link change')
        const revisions = new Map()
        for (const change of batches.flat()) {
            check(change.revision > (revisions.get(change.uuid) ?? 0), `out-of-order revision: ${change.path}`)
            revisions.set(change.uuid, change.revision)
        }
        for (const [id, revision] of revisions) check(index.revision(id) === revision, `missing change for ${id}`)
        await report({r4: {batches: batches.length, viewer: 'renamed and completed', note: 'tagged, undo, redo', graph: '.task edge, hidden tag colour, same topology on prose', group: 'conflict, partial write, undo', moved: moves.map(c => c.path)}})
    } finally {
        stop()
    }
}
