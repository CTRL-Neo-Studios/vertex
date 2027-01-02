import {emitTo, once} from '@tauri-apps/api/event'
import {getAllWindows} from '@tauri-apps/api/window'
import {stateClient} from '~/utils/stateClient'

// Only the disposable small trial dispatches these three windows here.
export default async function home({find, all, part, frame, pause, until, key, check, shot, report, root, win, reachable}) {
    if (win.label === 'session-shipwreck') {
        // A saved workspace replaced on disk by a regular file. Retry must not reinterpret it as a single file.
        await until(() => part('session-opening')?.querySelector('[role=alert]'), 'failed workspace restore')
        check(!part('workspace') && reachable(part('retry-session')) && reachable(part('close-session')), 'no way out of restore failure')
        if (!sessionStorage.getItem('retried')) {
            await shot('home-failed')
            sessionStorage.setItem('retried', '1')
            part('retry-session').click()
            return
        }
        await report({restoreRetried: part('session-opening').innerText})
        part('close-session').click()
        return
    }
    if (win.label === 'session-harbour') {
        // The disposable kernel delays this folder's real scan by 600ms. Sample before it completes.
        const start = performance.now()
        const dark = root.classList.contains('dark')
        await until(() => part('session-opening')?.innerText.includes('Harbour'), 'named loading surface')
        await pause(120)
        check(dark && root.classList.contains('dark') && !part('workspace') && reachable(part('close-session')), 'wrong theme, empty shell or no close during scan')
        const style = getComputedStyle(root)
        check(style.getPropertyValue('--ui-radius').trim() === '0rem' && style.getPropertyValue('--font-sans').includes('Missing Harbour Font') &&
            style.getPropertyValue('--ui-primary').trim() === style.getPropertyValue('--ui-color-primary-400').trim(), 'legacy workspace theme')
        check(getComputedStyle(document.body).display !== 'none', 'untrusted workspace hid the application')
        await shot('home-opening')
        await until(() => part('empty-workspace') && part('workspace-switcher'), 'empty workspace')
        const elapsed = Math.round(performance.now() - start)
        check(root.classList.contains('dark') && reachable(find('[data-part=empty-workspace] button')), 'no next action in empty workspace')
        part('workspace-switcher').focus()
        key('ArrowDown')
        await until(() => find('[role=menuitem] [title$="/Estuary"]'), 'switcher recents')
        const current = find('[role=menuitem] [title$="/Harbour"]')?.closest('[role=menuitem]')
        check(current?.getAttribute('aria-disabled') === 'true' && find('[role=menu]').innerText.includes('New Workspace'), 'current workspace or New missing from switcher')
        await shot('home-switcher')
        key('Escape')
        await until(() => !find('[role=menu]'), 'switcher dismissal')
        await report({slowOpenMs: elapsed, darkAtMount: dark, emptyWorkspace: true})
        await emitTo('main', 'ux3-harbour-ready')
        return
    }

    const original = await stateClient.listSessions()
    const fixture = original.find(s => s.uuid === 'estuary')?.rootFileOrFolderAbsolutePath
    check(win.label === 'main' && /\/vertex-ux\d+-[^/]+\/Estuary$/.test(fixture) && original.length === 2 && original.every(s => !s.open && ['estuary', 'ferry'].includes(s.uuid)), 'expected only the disposable notebook')
    const focused = document.activeElement
    const recent = name => find(`button[data-part=recent][title$="/${name}"]`)
    try {
        for (const session of original) await stateClient.removeSession(session.uuid)
        await until(() => part('empty-recents'), 'empty Home')
        for (const id of ['newFile', 'newWorkspace', 'openFile', 'openFolder']) {
            const button = find(`[data-home-action="${id}"]`)
            check(reachable(button) && button.innerText.trim(), `empty Home: ${id}`)
        }
        await shot('home-empty')
    } finally {
        for (const session of original) await stateClient.upsertSession(session)
    }
    const lab = fixture.slice(0, fixture.lastIndexOf('/'))
    const seed = (uuid, path) => stateClient.upsertSession({uuid, sessionType: 'workspace', rootFileOrFolderAbsolutePath: path, context: {openedFilePaths: ['Kept.md']}})
    await seed('shoal', `${lab}/Shoal`)
    await until(() => recent('Shoal')?.dataset.problem === 'missing' && recent('Estuary'), 'missing recent')
    recent('Shoal').click()
    recent('Shoal').click()
    const remove = () => all('button').filter(b => b.innerText.trim() === 'Remove from recents')
    await until(() => remove().length && recent('Shoal').getAttribute('aria-busy') === 'false', 'missing recovery action')
    check(remove().length === 1 && !(await getAllWindows()).some(w => w.label === 'session-shoal'), 'duplicate or phantom open')
    await shot('home-missing')
    remove()[0].click()
    await until(() => !recent('Shoal'), 'remove missing recent')

    const closed = Promise.withResolvers()
    let opened = false
    const stop = await stateClient.onSessionsChanged(sessions => {
        const entry = sessions.find(s => s.uuid === 'shipwreck')
        if (entry?.open) opened = true
        else if (opened && entry) closed.resolve(entry)
    })
    await seed('shipwreck', `${fixture}/Research/Tide tables.md`)
    await until(() => recent('Tide tables.md'), 'replaced workspace')
    recent('Tide tables.md').click()
    const kept = await closed.promise
    stop()
    check(kept.context.openedFilePaths[0] === 'Kept.md', 'failed restore erased saved tabs')
    await stateClient.removeSession('shipwreck')
    await seed('harbour', `${lab}/Harbour`)
    await until(() => recent('Harbour'), 'slow workspace')
    const ready = Promise.withResolvers()
    await once('ux3-harbour-ready', ready.resolve)
    recent('Harbour').click()
    await ready.promise
    const harbour = (await getAllWindows()).find(w => w.label === 'session-harbour')
    await win.show()
    await win.setFocus()
    await until(() => recent('Harbour')?.dataset.open === 'true', 'already-open destination')
    check(recent('Harbour').innerText.includes('Switch to Harbour'), 'open window presented as a closed recent')
    const refused = await stateClient.removeSession('harbour').then(() => false, () => true)
    check(refused && (await stateClient.listSessions()).some(s => s.uuid === 'harbour' && s.open), 'stale Remove discarded an open session')
    await harbour.minimize()
    await pause(650)
    const minimized = await harbour.isMinimized()
    await shot('home-switch')
    recent('Harbour').click()
    await pause(750)
    const focusedWindow = await harbour.isFocused()
    check(!await harbour.isMinimized() && (await getAllWindows()).filter(w => w.label === 'session-harbour').length === 1, 'second window or still minimized')
    await report({missingRemoved: true, restoreKeptTabs: true, refusedLiveRemoval: refused, minimized, focusedWindow})
    await harbour.close()
    await until(() => recent('Harbour')?.dataset.open === 'false', 'Home after close')
    await stateClient.removeSession('harbour')
    await frame()
    check(!root.classList.contains('dark') && reachable(recent('Estuary')), 'Home did not regain its own theme and controls')
    focused.focus()
}
