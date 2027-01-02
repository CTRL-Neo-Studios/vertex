// Vertex without a window: what its pages do. `backgroundHost.mjs` does the rest from outside, where no page is left.
import {getAllWindows} from '@tauri-apps/api/window'
import {stateClient} from '~/utils/stateClient'

const KEYS = 'CmdOrCtrl+Ctrl+Alt+Shift+F5'
const text = el => el?.innerText.replace(/\s+/g, ' ').trim()

export default async function background(helpers) {
    const {win, invoke, check, report, all, find, pause, editor, root, shot, commandHandlers} = helpers
    // By timers: a hidden window draws no frames.
    const until = async (test, name) => {
        for (const start = performance.now(); !await test(); await pause(16)) {
            check(performance.now() - start < 10000, `${name}: ${document.body.innerText.replace(/\s+/g, ' ').slice(0, 300)}`)
        }
    }
    const open = async label => (await getAllWindows()).some(w => w.label === label)
    const estuary = () => find('button[data-part=recent][title$="/Estuary"]')
    /** Nothing is left after this one; the host goes on. */
    const leave = async () => {
        await report({leaving: true})
        await win.close()
    }
    const turn = selector => find(selector).getAttribute('aria-checked')

    // Its page stays from the first stage on, hidden: what to do is the host's stage.
    if (win.label === 'desktop') {
        const field = () => find('[data-part=palette] input')
        const choose = async (typed, name) => {
            await until(async () => await win.isVisible() && document.activeElement === field(), 'the palette')
            field().value = typed
            field().dispatchEvent(new Event('input', {bubbles: true}))
            await until(() => text(find('[aria-selected=true][role=option]'))?.startsWith(name), name)
            await helpers.strike('enter')
            await until(async () => !await win.isVisible(), 'the palette gone')
        }
        for (const [stage, ...chosen] of [['background-palette', 'estu', 'Estuary'], ['background-command', 'open fold', 'Open Folder']]) {
            while (await (await fetch('/trial')).text() !== stage || !await win.isVisible()) await pause(50)
            await choose(...chosen)
        }
        return
    }

    await ({
        async 'background main'() {
            const settings = await stateClient.getSettings()
            check(settings.keepRunning === undefined, 'it stays without being asked to')
            await stateClient.setSettings({...settings, recoverSessions: 'workspaces', shortcuts: {'palette:desktop': KEYS}})
            commandHandlers.value['app.settings'].run()
            await until(() => open('settings'), 'Settings')
            await until(async () => !await open('settings'), 'Settings closed')
            check((await stateClient.getSettings()).keepRunning === true, 'not saved')
            // Keys for every app, given to this app alone: its window is there for the first press.
            await until(() => open('desktop'), 'the palette loaded')
            await pause(1500)
            await invoke('press_everywhere', {keys: KEYS})
            await until(() => invoke('visible', {label: 'desktop'}), 'the keys')
            await invoke('press_everywhere', {keys: KEYS})
            await until(async () => !await invoke('visible', {label: 'desktop'}), 'the keys again')
            estuary().click()
            await until(() => open('session-estuary'), 'Estuary')
            await until(async () => !await open('session-estuary') && await win.isVisible(), 'Home after the last workspace')
            await leave()
        },
        async 'background settings'() {
            await until(() => all('[data-settings-nav] a').some(a => a.pathname === '/settings/general'), 'Settings')
            all('[data-settings-nav] a').find(a => a.pathname === '/settings/general').click()
            await until(() => find('[data-open-at-login]'), 'General')
            check(turn('[data-keep-running]') === 'false' && turn('[data-open-at-login]') === 'false', 'on by itself')
            const row = selector => text(find(selector).closest('[data-settings-row]'))
            check(row('[data-open-at-login]').includes('Vertex opens when you log in'), row('[data-open-at-login]'))
            find('[data-keep-running]').click()
            await until(() => turn('[data-keep-running]') === 'true' && row('[data-open-at-login]').includes('without a window'), 'keeps running')
            await report({agents: 'refuse'})
            find('[data-open-at-login]').click()
            await until(() => row('[data-open-at-login]').includes('The system refused'), 'said why')
            check(turn('[data-open-at-login]') === 'false', 'on though refused')
            await pause(300)
            await shot('background-refused')
            await report({agents: 'allow'})
            find('[data-open-at-login]').click()
            await until(() => turn('[data-open-at-login]') === 'true' && !row('[data-open-at-login]').includes('refused'), 'opens at login')
            await pause(300)
            await shot('background-settings')
            await report({item: true})
            await win.close()
        },
        // The window's own yellow button, the Dock, and the red one. A minimised page's timers stand still: it asks instead.
        async 'background session-estuary'() {
            await until(() => editor()?.state.doc.length > 1000, 'the note')
            check(await invoke('light', {which: 1}), 'the yellow button is covered')
            for (let i = 0; i < 20000 && !await win.isMinimized(); i++);
            check(await win.isMinimized(), 'not minimised')
            await invoke('dock')
            for (let i = 0; i < 20000 && await win.isMinimized(); i++);
            check(!await win.isMinimized() && await win.isVisible(), 'the Dock left it minimised')
            check(await invoke('light', {which: 0}), 'the red button is covered')
        },
        // The Dock's icon.
        async 'background-dock main'() {
            await until(async () => await win.isVisible() && estuary(), 'Home from the Dock')
            await pause(600)
            check(!await open('session-estuary'), 'a workspace closed by hand came back')
            await leave()
        },
        // A file from Finder: the start window only opens it.
        async 'background-file main'() {
            await until(async () => (await getAllWindows()).some(w => w.label.startsWith('session-')), 'the file\'s window')
            await until(async () => !await win.isVisible(), 'the start window goes back')
            await until(async () => !(await getAllWindows()).some(w => w.label.startsWith('session-')) && await win.isVisible(), 'Home again')
            await leave()
        },
        async 'background-menu settings'() {
            await until(() => find('[data-settings-nav]'), 'Settings from the menu')
            check((await getAllWindows()).every(w => ['settings', 'desktop'].includes(w.label)), 'more than Settings opened')
            await leave()
        },
        async 'background-palette session-estuary'() {
            await until(() => editor()?.state.doc.length > 1000 && document.hasFocus(), 'the workspace from the palette')
            check(!await open('main'), 'the start window came along')
            await leave()
        },
        // One of Vertex's own commands, with neither a window nor Home.
        async 'background-command main'() {
            await until(() => globalThis.uxRan === 1 && win.isVisible(), 'the command ran in the start window')
            await pause(400)
            check(globalThis.uxRan === 1 && !await open('session-estuary'), 'ran twice, or last time\'s windows came too')
            await leave()
        },
        // After a login: what was open last time comes with the first Home, not before.
        async 'background-recover main'() {
            await until(() => open('session-estuary'), 'last time\'s workspace')
        },
        async 'background-recover session-estuary'() {
            await until(() => editor()?.state.doc.length > 1000, 'the recovered workspace')
            await report({finished: true})
            await stateClient.quit()
        },
        // The same arguments, but started by Vertex: a reload or an update.
        async 'background-again main'() {
            await until(() => open('session-estuary'), 'its windows after a reload')
            await until(async () => !await open('session-estuary') && await win.isVisible(), 'Home')
            commandHandlers.value['app.settings'].run()
            await until(() => open('settings'), 'Settings')
            await until(async () => !await open('settings'), 'Settings closed')
            await report({finished: true})
            // No longer asked to stay: the tour ends only if it quits by itself.
            await win.close()
        },
        async 'background-again session-estuary'() {
            await until(() => editor()?.state.doc.length > 1000, 'the note')
            await win.close()
        },
        async 'background-again settings'() {
            await until(() => all('[data-settings-nav] a').some(a => a.pathname === '/settings/general'), 'Settings')
            all('[data-settings-nav] a').find(a => a.pathname === '/settings/general').click()
            await until(() => find('[data-open-at-login]') && turn('[data-open-at-login]') === 'true', 'what the system has')
            find('[data-open-at-login]').click()
            find('[data-keep-running]').click()
            await until(() => turn('[data-open-at-login]') === 'false' && turn('[data-keep-running]') === 'false', 'both off')
            await until(async () => (await stateClient.getSettings()).keepRunning === false, 'saved')
            await report({noItem: true})
            await win.close()
        },
    }[`${root.dataset.launch} ${win.label}`] ?? (async () => {
        // The file's own window: named by a new session.
        check(root.dataset.launch === 'background-file' && win.label.startsWith('session-'), `unexpected window: ${root.dataset.launch} ${win.label}`)
        await until(() => editor()?.state.doc.toString().includes('glassworks'), 'the file')
        await win.close()
    }))()
}
