import {readTextFile} from '@tauri-apps/plugin-fs'
import {listen} from '@tauri-apps/api/event'
import {dataStore} from '~/utils/plugins/services'
import {registeredCommands} from '~/utils/commands'
import {workspacePlugins} from '~/utils/plugins/catalog'
import {pluginSession} from '~/utils/plugins/runtime'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

const hello = 'greeting-hello'
const howdy = 'greeting-howdy'
const reader = 'greeting-reader'
const key = 'greeting@1'
const select = target => document.querySelector(`[data-composition${target ? `-${target}` : ''}]`)
const plugin = id => `plugin="${id}"`
const view = 'view="files"'
function control(target) {
    const el = select(target)
    return el?.hasAttribute('aria-checked') ? el : el?.querySelector('[aria-checked]')
}
const checked = (target, on) => control(target)?.getAttribute('aria-checked') === String(on)
const applyReady = () => select('apply')?.matches(':enabled')
const inventory = () => globalThis.vertexPluginInventory()
const status = id => inventory().plugins.find(p => p.id === id)?.status
const service = () => inventory().services.find(s => s.key === key)

function bound(id) {
    const entry = service()
    const expected = `${id === hello ? 'Hello' : 'Howdy'}, private-r8-name`
    const result = globalThis.authorResult
    return entry?.provider === id && entry.consumers.join() === reader && status(reader) === 'active'
        && status(id === hello ? howdy : hello) === 'off' && result?.reply === expected && result.events.join() === expected
}

async function denied(request, pattern, message) {
    const error = await request.then(() => '', String)
    check(pattern.test(error), `${message}: ${error || 'unexpected success'}`)
}

async function boundaries(name, root, outside) {
    const guest = name === 'Guest'
    const record = (await stateClient.getTrust()).folders[root]
    check(guest ? !record : record && !Object.keys(record.files).length, `${name}: changed folder trust or pins`)
    check(!globalThis.forbiddenEntry && status('wide-reader') === 'off', `${name}: forbidden entry started`)
    if (!guest) {
        const own = workspacePlugins().find(p => p.listed.id === 'unpinned')
        check(own?.manifest && own.listed.accepted === false, 'unpinned workspace bundle accepted')
        await denied(vertexInvoke('plugin_read', {id: 'unpinned', workspace: true}), /changed since it was accepted/, 'unpinned entry read')
    }
    const peer = `${root.slice(0, root.lastIndexOf('/'))}/${guest ? 'Studio' : 'Guest'}/Example.md`
    for (const path of [outside, peer]) {
        await denied(readTextFile(path), /not allowed|denied|forbidden/i, `${name}: Tauri read`)
        await denied(vertexInvoke('read_text_files_batch', {paths: [path]}), /outside what this window may reach/, `${name}: kernel read`)
    }
}

async function open(app, until, palette = false) {
    const command = registeredCommands.get('plugins.compose')
    if (palette) {
        await app.callHook('dashboard:search:toggle')
        const item = () => [...document.querySelectorAll('[role="option"]')].find(el => el.innerText.includes(app.$i18n.t(command.label)))
        await until(item, 'composition command in palette')
        item().click()
    } else command.run()
    await until(() => select()?.offsetWidth && select().offsetHeight && select('apply'), 'visible composition dialog')
    const apply = select('apply').getBoundingClientRect()
    check(select('preview').offsetWidth > 0 && apply.width > 0 && apply.right <= innerWidth && apply.bottom <= innerHeight, 'composition preview or action clipped')
}

async function dismiss(until, action) {
    if (action === 'apply') await until(applyReady, 'valid composition to apply')
    select(action).click()
    await until(() => !select(), `composition ${action}`)
}

async function choose(app, until, root) {
    await open(app, until, true)
    check(!applyReady() && checked(plugin(hello), true) && checked(view, true), 'wrong initial composition')
    select('minimal').click()
    await until(() => checked(plugin(reader), false) && applyReady(), 'minimal preview')
    check(checked(plugin('files'), true) && checked(plugin('palette'), true) && bound(hello), 'minimal changed live plugins before Apply')
    await dismiss(until, 'cancel')
    check(!(await stateClient.getWorkspaceSettings(root)).plugins.composition && bound(hello), 'cancel persisted or ran the draft')

    await open(app, until)
    control(plugin(hello)).click()
    await until(() => select('errors')?.innerText.includes(key) && !applyReady(), 'missing greeting dependency blocks Apply')
    check(bound(hello), 'invalid draft interrupted reader')
    control(plugin(howdy)).click()
    await until(() => applyReady() && !select('errors'), 'missing dependency repaired')
    control(view).click()
    await until(() => checked(view, false) && [hello, howdy, key].every(text => select('preview')?.innerText.includes(text)), 'provider diff')
    check(bound(hello), 'preview switched provider')
    await dismiss(until, 'apply')
}

export async function compositions(app, label, report, until) {
    const {vault, outside, launch} = await report({composition: label})
    const first = launch === 'composition-choose'
    const channel = new BroadcastChannel(launch)
    const received = new Set()
    channel.onmessage = ({data}) => received.add(data)
    if (label === 'main') {
        // The observer is already bound and listening before the editor starts changing its own workspace.
        for (const name of ['Guest', 'Studio']) {
            const uuid = name.toLowerCase()
            if (first) await stateClient.upsertSession({uuid, sessionType: 'workspace', rootFileOrFolderAbsolutePath: `${vault}/${name}`,
                context: {openedFilePaths: ['Example.md'], lastFocusedFilePath: 'Example.md'}})
            await vertexInvoke('window_open', {request: {kind: 'session', uuid, title: name}})
            if (name === 'Guest') await until(() => received.has('ready'), 'Guest ready')
        }
        channel.close()
        return
    }
    check(['session-guest', 'session-studio'].includes(label), `unexpected composition window ${label}`)
    const name = label === 'session-guest' ? 'Guest' : 'Studio'
    const root = `${vault}/${name}`
    const filesButton = () => document.querySelector(`[data-panel-slot][aria-label="${app.$i18n.t('plugins.files.name')}"]`)
    const note = () => pluginSession()?.editor.viewOf(pluginSession().tabs.active())?.state.doc.toString().trim()
    await until(() => registeredCommands.has('plugins.compose') && note() === `${name} only`, `${name} note and command`)
    await boundaries(name, root, outside)
    const events = []
    const data = dataStore('composition-probe', root, () => {})
    const stop = data.onChange(value => events.push(value))
    await data.get()
    if (name === 'Guest') {
        await stateClient.onWorkspaceSettingsChanged(() => events.push('settings'))
        await listen('vertex://workspace-settings-changed', () => events.push('broadcast'))
        await listen('vertex://plugin-data-changed', ({payload}) => {
            if (payload?.root || payload === 'composition-probe') events.push('broadcast')
        })
        const original = globalThis.authorResult
        check(bound(hello) && filesButton(), 'untrusted workspace changed providers or views')
        await open(app, until)
        check(checked(plugin(howdy), false) && control(plugin(howdy)).matches(':disabled,[aria-disabled="true"]'), 'untrusted enable offered')
        await dismiss(until, 'cancel')
        channel.onmessage = async ({data}) => {
            await boundaries(name, root, outside)
            check(bound(hello) && globalThis.authorResult === original && filesButton() && note() === 'Guest only', `Studio leaked into Guest at ${data}`)
            check(!events.length, `Studio notifications reached Guest: ${events}`)
            await report({guest: data, provider: hello, foreignEvents: events.length})
            channel.postMessage(`${data}:isolated`)
        }
        channel.postMessage('ready')
        return
    }
    await data.set(launch)
    await until(() => events.includes(launch), 'Studio data notification')
    stop()
    async function compare(step) {
        channel.postMessage(step)
        await until(() => received.has(`${step}:isolated`), `concurrent Guest at ${step}`)
    }
    if (first) {
        await until(() => bound(hello) && filesButton(), 'initial Studio provider and Files')
        await choose(app, until, root)
        // Like an ordinary switch, a disabled live plugin keeps its grant and service until restart.
        await until(() => !filesButton() && status(howdy) === 'waiting', 'Studio view mask and pending switch')
        check(service()?.provider === hello, 'replacement took over a retained grant')
        await compare('pending')
    } else if (launch === 'composition-minimal') {
        await until(() => bound(howdy) && !filesButton(), 'Studio provider and hidden Files')
        await compare('howdy')
        await open(app, until)
        select('minimal').click()
        await dismiss(until, 'apply')
        await until(filesButton, 'minimal restored Files visibility')
        await compare('pending-minimal')
    } else {
        const minimal = launch === 'composition-restore'
        if (minimal) {
            check(!service() && status(reader) === 'off' && status(howdy) === 'off'
                && status('palette') === 'active' && status('files') === 'active', 'minimal runtime')
            await compare('minimal')
        } else {
            check(!service() && status(reader) === 'waiting' && status('palette') === 'off', 'missing service should leave the reader waiting')
            await until(() => document.body.innerText.includes(app.$i18n.t('app.composition.unavailable')), 'workspace recovery warning')
            check(registeredCommands.get('plugins.compose').menu?.section === 'view', 'no recovery command without palette')
        }
        await open(app, until, minimal)
        if (!minimal) check(select('errors')?.innerText.includes(key), 'missing service not identified')
        select('default').click()
        await until(() => checked(view, true) && checked(plugin(hello), true), 'default preview')
        await dismiss(until, 'apply')
        await until(() => bound(hello) && filesButton() && note() === 'Studio only', 'restored Studio')
        await compare('default')
    }
    await boundaries(name, root, outside)
    channel.close()
    await report({done: true, studio: service().provider, files: !!filesButton(), outside: 'denied'})
    await stateClient.quit()
}
