import {onScopeDispose} from 'vue'
import {dataStore} from '~/utils/plugins/services'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

// Hold the mounted Navigator's first compare-write while a separate SDK client commits to the same document.
// Both clients read and write through Rust. A timing-dependent Promise.all might never exercise a stale write.
async function race(root, edit, competingEdit) {
    const peer = dataStore('navigator', root, onScopeDispose)
    const attempts = []
    globalThis.cordisCommit = async ({plugin, root: target, expected}, commit) => {
        if (plugin !== 'navigator' || target !== root) return commit()
        const attempt = {expected}
        attempts.push(attempt)
        if (attempts.length === 1) await peer.update(competingEdit)
        attempt.written = await commit()
        return attempt.written
    }
    try {
        await edit()
    } finally {
        delete globalThis.cordisCommit
    }
    const [first, other, retry] = attempts
    check(attempts.length === 3 && typeof first.expected === 'string' && first.expected === other.expected
        && first.written === false && other.written === true && retry.expected !== first.expected && retry.written === true,
        `Navigator did not retry a stale ${root ? 'workspace' : 'device'} write: ${JSON.stringify(attempts)}`)
    return peer.get()
}

export async function persistence(report, until) {
    const {state} = globalThis.navigatorProbe()
    const {root, ctx: {data}} = state
    const pins = ['Plain.md', 'Task.md']
    const workspace = await race(root, () => state.pin([pins[0]], true),
        current => ({...current, pinned: [...(current?.pinned ?? []), pins[1]]}))
    const hasPins = value => pins.every(path => value.pinned.includes(path))
    check(hasPins(workspace), 'lost a concurrent pin on disk')
    await until(() => hasPins(state.vault.value), 'both concurrent pins in Navigator')

    const folded = ['folder:Archive', 'folder:Collection']
    const device = await race(null, () => state.updateDevice(current => ({folded: [...current.folded, folded[0]]})),
        current => ({...current, [root]: {...current[root], folded: [...(current[root].folded ?? []), folded[1]]}}))
    const hasFolds = value => folded.every(key => value.folded.includes(key)) && value.chosen === 'folder:Archive'
    check(hasFolds(device[root]), 'lost concurrent device changes or the restored folder')
    await until(() => hasFolds(state.device.value), 'both device changes in Navigator')

    // A failed read must not allow defaults to replace the pins. A failed write must leave the old file intact.
    const change = current => ({...current, pinned: [...(current?.pinned ?? []), 'Note.md']})
    for (const [fault, reason] of [['lock', /locked/i], ['readOnly', /permission denied/i]]) {
        await report({storeFault: fault})
        try {
            if (fault === 'lock') check(reason.test(await data.workspace.get().then(() => '', String)), 'locked Navigator read succeeded')
            else check(hasPins(await data.workspace.get()), 'read-only Navigator document should still be readable')
            const error = await data.workspace.update(change).then(() => '', String)
            check(reason.test(error), `${fault}: ${error || 'unexpected persistence success'}`)
        } finally {
            await report({storeFault: 'restore'})
        }
        const preserved = await data.workspace.get()
        check(hasPins(preserved) && !preserved.pinned.includes('Note.md'), `${fault} changed the stored pins`)
        await state.pin(['Note.md'], true)
        const saved = await data.workspace.get()
        check(hasPins(saved) && saved.pinned.includes('Note.md'), `Navigator did not recover from ${fault}`)
        await state.pin(['Note.md'], false)
        await until(() => !state.vault.value.pinned.includes('Note.md'), 'remove recovery pin')
    }
    await report({r6Store: {workspace: workspace.pinned, device: device[root].folded, recovered: ['locked read', 'failed write']}})
}
