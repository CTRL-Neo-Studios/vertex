import {nextTick, onScopeDispose, ref} from 'vue'
import {registeredCommands} from '~/utils/commands'
import {fileTypes} from '~/utils/contributions'
import {observe as observeFeeds} from './observe'

const stores = []
let ended = 0
let checks = 0
const period = 25
let agendaClosed

export async function checkAgenda() {
    const command = registeredCommands.get('tasks:open-window')
    for (let i = 0; i < 2; i++) {
        agendaClosed = undefined
        await command.run()
        if (!agendaClosed) throw new Error('Tasks window failed to open')
        await agendaClosed
    }
}

function observeSession(fn, session, ...args) {
    onScopeDispose(() => ended++)
    // Invalidate just Tasks' index dependency, even after the real workspace index has been cleared.
    const revision = ref(0)
    let reads = 0
    const index = {...session.index, files() {
        void revision.value
        reads++
        return session.index.files()
    }}
    stores.push(async () => {
        const before = reads
        revision.value++
        await nextTick()
        return reads - before
    })
    // Accelerate only the timers started synchronously by Tasks. Keep browser handles and real cancellation.
    const {setTimeout, setInterval} = window
    window.setTimeout = (fn, ms, ...args) => setTimeout(fn, Math.min(ms, period), ...args)
    window.setInterval = (fn, ms, ...args) => setInterval(fn, Math.min(ms, period), ...args)
    try {
        return fn({...session, index}, ...args)
    } finally {
        window.setTimeout = setTimeout
        window.setInterval = setInterval
    }
}

export function observe(entries) {
    return observeFeeds(entries, ctx => {
        // The reminder check reads its history. The date-only fixture cannot emit a desktop notification.
        const global = ctx.data.global
        return {
            ...ctx,
            windows: {...ctx.windows, async open(...args) {
                const handle = await ctx.windows.open(...args)
                agendaClosed = handle.closed
                return handle
            }},
            data: {...ctx.data, global: {...global, get() {
                checks++
                return global.get()
            }}},
            onSession: fn => ctx.onSession((...args) => observeSession(fn, ...args)),
        }
    })
}

export async function live(number, until) {
    if (stores.length !== number || !await stores.at(-1)()) throw new Error(`inactive Tasks store in session ${number}`)
    const before = checks
    await until(() => checks >= before + 2, `reminder polling in session ${number}`)
}

export async function idle(until) {
    await until(() => ended === stores.length, 'Tasks session scope disposal')
    const before = checks
    await new Promise(resolve => setTimeout(resolve, 3 * period))
    if (checks !== before) throw new Error('stale Tasks reminder poll')
    for (const pulse of stores) if (await pulse()) throw new Error('stale Tasks index watcher')
}

export function contributions(id, active) {
    const commands = [...registeredCommands.values()].some(command => command.plugin === id)
    const styles = document.querySelectorAll(`style[data-plugin="${id}"]`).length
    if (commands !== active || styles !== Number(active)) throw new Error(`${id}: commands=${commands}, styles=${styles}`)
    if (id === 'tasks' && !!fileTypes.get('task') !== active) throw new Error('Tasks file type lifetime')
}
