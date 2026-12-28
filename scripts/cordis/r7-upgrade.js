import {emit, listen} from '@tauri-apps/api/event'
import {stateClient} from '~/utils/stateClient'
import {vertexInvoke} from '~/utils/vertexInvoke'
import {pluginEntries} from '~/utils/plugins/catalog'
import {pluginSession, pluginStates} from '~/utils/plugins/runtime'

const id = 'test-vertex-plugin'
const previous = '0.1.0'
const current = '0.2.0'
const ready = 'cordis://upgrade-session'
const find = selector => document.querySelector(selector)
function check(ok, message) {
    if (!ok) throw new Error(message)
}

async function install(app, until, path, from, to, accept) {
    const pending = globalThis.cordisInstall({path})
    await until(() => find('[data-plugin-install-confirm]'), `stage ${to}`)
    const confirm = find('[data-plugin-install-confirm]')
    const text = (key, values) => app.$i18n.t(`app.settings.plugins.${key}`, values)
    check(!confirm.disabled && !find('[data-plugin-install-other]'), 'unexpected source change')
    if (from) {
        const up = to === current
        const version = text(`installModal.${up ? 'upgrade' : 'downgrade'}`, {from, to})
        const change = text(`installModal.${up ? 'permissionAdded' : 'permissionRemoved'}`, {permission: text('permission.network')})
        check(find('[data-plugin-install-version]')?.textContent === version, `missing ${version}`)
        check(find('[data-plugin-install-changes]')?.textContent === change, `missing ${change}`)
        check(confirm.innerText.trim() === text('update'), 'not updating the same installation')
    } else {
        check(find('[data-plugin-install]').innerText.includes(text('installModal.noPermissions')), 'unexpected initial permissions')
    }
    const cancel = [...confirm.parentElement.querySelectorAll('button')].find(b => b.innerText.trim() === text('installModal.cancel'))
    ;(accept ? confirm : cancel).click()
    await pending
}

async function settings(app, report, until, path, launch, start) {
    await until(() => globalThis.cordisInstall, 'Settings → Plugins')
    const row = () => [...document.querySelectorAll('[data-plugin-open]')].find(b => b.innerText.includes('Test plugin'))
    async function listed(version, restart) {
        await until(() => row()?.querySelector('[data-plugin-version]')?.textContent === version
            && !!row().querySelector('[data-plugin-restart]') === restart, `Settings ${version}, restart: ${restart}`)
        check((await stateClient.pluginsWaitingRestart()).includes(id) === restart, 'wrong native pending grant')
        const {plugins} = await stateClient.getSettings()
        check(plugins.enabled[id] && plugins.sources[id] === path, 'lost enabled plugin or source')
    }
    if (launch === 'upgrade-install') await install(app, until, path, null, previous, true)
    await listed(start, false)
    let seen
    const off = await listen(ready, ({payload}) => { seen = payload })
    await vertexInvoke('window_open', {request: {kind: 'session', uuid: 'upgrade', title: 'Upgrade'}})
    await until(() => seen === start, `running ${start} before review`)
    if (launch === 'upgrade-decline' || launch === 'upgrade-accept' || launch === 'upgrade-rollback') {
        const next = start === previous ? current : previous
        const accept = launch !== 'upgrade-decline'
        await install(app, until, path, start, next, accept)
        await listed(accept ? next : start, accept)
        if (accept) await until(() => seen === next, `session reload blocked ${next} pending restart`)
    }
    off()
    await report({done: true, installed: seen, waitingRestart: seen !== start})
    await stateClient.quit()
}

async function session(report, until, launch, start) {
    const version = pluginEntries().find(e => e.source === 'global' && e.manifest.id === id)?.manifest.version
    const pending = version !== start
    const state = pluginStates().get(id)
    // The native URL validator rejects this scheme before client creation or DNS; denial happens earlier at the ACL.
    const error = await vertexInvoke('http_fetch', {url: 'about:blank'}).then(() => '', String)
    const network = start === current
    check(network ? error === 'only http and https URLs can be fetched' : /not allowed|denied|forbidden/i.test(error), `wrong network grant: ${error}`)
    await until(() => pluginSession(), 'upgrade session')
    const {tabs, editor, index, views} = pluginSession()
    if (pending) {
        const refused = await vertexInvoke('plugin_read', {id}).then(() => '', String)
        check(refused.includes('needs a restart for its permissions') && state?.status !== 'active'
            && !globalThis.cordisPrevious && !views.show(id), `changed code ran on the old grant: ${refused}`)
    } else {
        check(state?.status === 'active' && !!globalThis.cordisPrevious === (version === previous) && views.show(id), `wrong running bundle ${version}`)
        await until(() => find('.test-vertex-plugin [data-version]')?.textContent === `Test plugin ${version}`, `installed panel ${version}`)
    }
    const file = index.files().find(f => f.relativePath === 'Return.md')?.uuid
    if (launch === 'upgrade-install') {
        await until(() => editor.viewOf(file)?.state.doc.toString() === 'Return here\n', 'initial Markdown tab')
        await views.openInTab('graph')
    }
    await until(() => tabs.active() === 'graph' && find('.graph canvas'), 'focused Graph view')
    const open = tabs.list()
    check(open.length === 2 && file && open.some(t => !t.kind && t.id === file)
        && open.some(t => t.kind === 'view' && t.id === 'graph'), 'file or persistent view lost')
    await report({version, pending, network, tabs: ['Return.md', 'graph']})
    await emit(ready, version)
}

export async function upgrade(app, label, report, until) {
    const {vault, launch} = await report({upgrade: label})
    const workspace = `${vault}/Upgrade`
    const start = launch === 'upgrade-rollback' ? current : previous
    if (label === 'main') {
        if (launch === 'upgrade-install') {
            // Native grants are per window. Remove the two other providers of http_fetch before creating any session.
            const config = await stateClient.getSettings()
            Object.assign(config.plugins.enabled, {chat: false, 'bases-map': false, graph: true, tasks: false, panel: false})
            await stateClient.setSettings(config)
            await stateClient.upsertSession({uuid: 'upgrade', sessionType: 'workspace', rootFileOrFolderAbsolutePath: workspace,
                context: {openedFilePaths: ['Return.md'], lastFocusedFilePath: 'Return.md'}})
        }
        return vertexInvoke('window_open', {request: {kind: 'settings', path: '/settings/plugins'}})
    }
    if (label === 'settings') return settings(app, report, until, `${workspace}/Bundle`, launch, start)
    check(label === 'session-upgrade', `unexpected upgrade window ${label}`)
    await session(report, until, launch, start)
}
