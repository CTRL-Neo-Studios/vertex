import {onScopeDispose} from 'vue'
import {registeredCommands} from '~/utils/commands'
import {fileTypes} from '~/utils/contributions'
import {observe as observeFeeds} from './observe'

let stores = 0
let subscriptions = 0
const polls = new Set()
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
    if (document.documentElement.hasAttribute('data-timing')) return fn(session, ...args)
    stores++
    onScopeDispose(() => ended++)
    // The store and mounted viewer must receive the same session object. Observe only synchronous setup.
    const {onChange} = session.index
    session.index.onChange = listener => {
        const stop = onChange(listener)
        subscriptions++
        return () => {
            subscriptions--
            stop()
        }
    }
    // Keep real browser handles and verify cancellation itself, not a quiet period after disposal.
    const {setTimeout, setInterval, clearInterval} = window
    window.setTimeout = (fn, ms, ...args) => setTimeout(fn, Math.min(ms, period), ...args)
    window.setInterval = (fn, ms, ...args) => {
        const handle = setInterval(fn, Math.min(ms, period), ...args)
        polls.add(handle)
        return handle
    }
    window.clearInterval = handle => {
        if (polls.delete(handle) && !polls.size) window.clearInterval = clearInterval
        clearInterval(handle)
    }
    try {
        return fn(session, ...args)
    } finally {
        session.index.onChange = onChange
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
    if (stores !== number || subscriptions !== 1 || polls.size !== 1) throw new Error(`inactive or duplicate Tasks store in session ${number}`)
    const before = checks
    await until(() => checks >= before + 2, `reminder polling in session ${number}`)
}

export async function idle(until) {
    await until(() => ended === stores, 'Tasks session scope disposal')
    if (polls.size) throw new Error('stale Tasks reminder poll')
    if (subscriptions) throw new Error('stale Tasks index subscription')
}

export function contributions(id, active) {
    const commands = [...registeredCommands.values()].some(command => command.plugin === id)
    const styles = document.querySelectorAll(`style[data-plugin="${id}"]`).length
    if (commands !== active || styles !== Number(active)) throw new Error(`${id}: commands=${commands}, styles=${styles}`)
    if (id === 'tasks' && !!fileTypes.get('task') !== active) throw new Error('Tasks file type lifetime')
}
