import {readYaml} from '@type32/obsidian-bases-parser'
import {baseViews} from '#layers/bases/app/lib/views'
import {chatTools, pluginTools} from '#layers/chat/app/lib/tools'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {trialHost} from '~/utils/plugins/runtime'
import {stateClient} from '~/utils/stateClient'
import {feeds} from './observe'

const layouts = ['tasks-calendar', 'tasks-timeline']
const tools = ['tasks_list', 'tasks_add', 'tasks_update', 'tasks_delete']
const providers = ['bases', 'chat']
const inbox = 'R7 Inbox.task'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

// The same tool set Chat hands to the SDK, without a model, transport or conversation.
const toolSet = (session, mode) => chatTools({session, mode}, new Set(tools))
const call = (tool, input) => tool.execute(input, {toolCallId: crypto.randomUUID(), messages: []})

async function rebind(app, session, feed, until) {
    const host = trialHost()
    const active = [...host.states].filter(([, state]) => state.status === 'active').map(([id]) => id)
    const registrations = () => [...layouts.map(type => baseViews.get(type)), ...tools.map(name => pluginTools.get(name))]
    const before = registrations()
    check(before.every(Boolean), 'Tasks integrations did not start')
    const retained = toolSet(session, 'read').tasks_add
    try {
        for (const id of providers) await host.stopPlugin(id)
        await until(() => registrations().every(entry => !entry), 'Tasks layouts and tools withdrawn')
        check(host.states.get('tasks')?.status === 'active' && feeds.has(feed) && feed.items().some(item => item.title === 'Revised'),
            'missing optional services interrupted Tasks')
        const result = await call(retained, {title: 'Retired call'})
        check(result.error && !session.files.vault().entry('Inbox.task'), 'disposed Read tool wrote a task')
    } finally {
        await app.runWithContext(() => host.apply(manifest => active.includes(manifest.id)))
    }
    await until(() => active.every(id => host.states.get(id)?.status === 'active')
        && registrations().every((entry, i) => entry && entry !== before[i]), 'fresh Tasks integrations and active dependents')
    check(tools.every(name => pluginTools.get(name).plugin.source === 'workspace'), 'Chat tools not from workspace Tasks')
}

async function bases({files, tabs, editor}, until) {
    const original = tabs.active()
    const note = await files.create('', 'R7Meeting.md')
    const base = await files.create('', 'R7.base')
    const today = new Date().toISOString().slice(0, 10) // Tasks uses UTC in this workspace.
    const text = `---\nbooked: "${today}"\n---\nMeeting notes\n`
    await files.write(note.uuid, text)
    for (const type of layouts) {
        const calendar = type === 'tasks-calendar'
        const item = () => document.querySelector(calendar
            ? '[data-item][data-task="R7Meeting.md"]' : '[data-row][data-task="R7Meeting.md"] [data-title]')
        await files.write(base.uuid, `views:\n  - type: ${type}\n    name: Schedule\n    start: note.booked\n    scale: week\n`)
        await tabs.open(base.uuid)
        await until(() => item()?.offsetWidth && item().innerText.includes('R7Meeting') && (calendar
            ? document.querySelector('[data-calendar-title]') : document.querySelector('[data-task="R7Meeting.md"] [data-bar]')), `${type}: dated note`)
        if (calendar) {
            // Calendar distinguishes a press from a drag on pointer release.
            for (const event of ['pointerdown', 'pointerup']) item().dispatchEvent(new PointerEvent(event, {bubbles: true, button: 0}))
        } else item().click()
        await until(() => tabs.active() === note.uuid && editor.viewOf(note.uuid)?.state.doc.toString() === text, `${type}: opened source note`)
        await tabs.open(original)
        await tabs.close(note.uuid)
        await tabs.close(base.uuid)
    }
}

async function chat(session, feed, until) {
    const vault = session.files.vault()
    const read = toolSet(session, 'read'), suggest = toolSet(session, 'suggest'), write = toolSet(session, 'write')
    let readDenied = 0, approvals = 0
    async function approved(name, input) {
        const before = vault.entry(inbox) && await vault.read(inbox)
        const refused = await call(read[name], input)
        check(refused.error?.includes('Read mode') && !read[name].needsApproval(input), `${name}: not refused in Read`)
        readDenied++
        check(suggest[name].needsApproval(input) && write[name].needsApproval(input), `${name}: missing approval requirement`)
        check((vault.entry(inbox) && await vault.read(inbox)) === before, `${name}: write before approval`)
        approvals++
        const result = await call(write[name], input)
        check(!result.error, `${name}: ${result.error}`)
        return result
    }
    const list = async () => (await call(read.tasks_list, {file: inbox, closed: true})).tasks
    const shown = title => feed.items().some(item => item.title === title)
    const title = 'R7 draft', renamed = 'R7 approved'
    const {added} = await approved('tasks_add', {title, due: '2020-01-01'})
    check(added?.file === inbox && added.id && !vault.entry('Inbox.task'), 'tasks_add ignored the workspace inbox')
    await until(() => shown(title), 'added task indexed')
    const [task] = await list()
    check(task?.id === added.id && task.file === inbox && task.title === title, 'tasks_list did not read the new task')
    const target = {file: task.file, id: task.id}
    const {updated} = await approved('tasks_update', {...target, title: renamed})
    await until(() => shown(renamed) && !shown(title), 'renamed task indexed')
    check(updated?.id === target.id && (await list())[0]?.title === renamed, 'tasks_update did not rename the listed task')
    const {deleted} = await approved('tasks_delete', target)
    await until(() => !shown(renamed), 'deleted task left the agenda')
    const saved = readYaml(await vault.read(inbox)).tasks[0]
    check(deleted?.id === target.id && !(await list()).length && saved.id === target.id && saved.title === renamed && saved.deletedAt,
        'tasks_delete did not persist a tombstone and remove the task from Chat')
    return {readDenied, approvals}
}

export async function installedTasks(app, session, report, until) {
    const feed = feeds.values().next().value
    await rebind(app, session, feed, until)
    await bases(session, until)
    const scope = app.runWithContext(() => useSettingsScope())
    const path = 'plugins.config.tasks.inbox'
    check(scope.root.value === session.session.rootPath && !scope.overridden(path), 'unexpected Tasks workspace scope')
    const globalInbox = async () => (await stateClient.getSettings()).plugins.config.tasks.inbox
    const previous = await globalInbox()
    let result
    try {
        await scope.set({[path]: inbox})
        await until(() => scope.effective.value.plugins.config.tasks.inbox === inbox, 'workspace inbox applied')
        check(await globalInbox() === previous, 'Tasks override leaked into global settings')
        result = await chat(session, feed, until)
    } finally {
        await scope.reset([path])
        await until(() => !scope.overridden(path), 'workspace inbox reset')
    }
    await report({r7Tasks: {layouts, tools, inbox, ...result, rebound: providers}})
}
