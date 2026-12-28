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
let claims = 0
let agenda
let retired
let stalePosts = 0

export async function checkAgenda(report) {
    const command = registeredCommands.get('tasks:open-window')
    const listeners = globalThis.cordisListeners = new Set()
    for (let i = 0; i < 3; i++) {
        agenda = undefined
        await command.run()
        if (!agenda) throw new Error('Tasks window failed to open')
        await agenda.closed
        if (!agenda.signal.aborted || listeners.size || await agenda.ready !== (i !== 0)) throw new Error(`Tasks window ${i} readiness or cleanup`)
        if (!i && !/closed/i.test(await retired)) throw new Error('startup request was not cancelled')
    }
    delete globalThis.cordisListeners
    await report({r6Agenda: {cancelledBeforeReady: true, listeners: listeners.size, reopened: 2}})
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
        // Count completed claims and skips, not timer ticks that may never reach the store.
        const global = ctx.data.global
        return {
            ...ctx,
            windows: {...ctx.windows, async open(...args) {
                const handle = await ctx.windows.open(...args)
                if (handle.signal.aborted || globalThis.cordisListeners?.size !== 2) throw new Error('missing native window listeners')
                agenda = handle
                retired ??= handle.post({type: 'retired'}).then(() => '', String)
                return {...handle, post(message) {
                    if (handle.signal.aborted) stalePosts++
                    return handle.post(message)
                }}
            }},
            data: {...ctx.data, global: {...global, async update(...args) {
                const result = await global.update(...args)
                checks++
                if (result.changed) claims++
                return result
            }}},
            onSession: fn => ctx.onSession((...args) => observeSession(fn, ...args)),
        }
    })
}

export async function live(number, until) {
    if (stores !== number || subscriptions !== 1 || polls.size !== 1) throw new Error(`inactive or duplicate Tasks store in session ${number}`)
    const before = checks
    await until(() => checks >= before + 2, `reminder polling in session ${number}`)
    const alerts = globalThis.cordisAlerts
    if (claims !== 1 || alerts?.length !== 1 || alerts[0].plugin !== 'tasks' || alerts[0].title !== 'Read the letter') throw new Error(`wrong reminder claims or sends in session ${number}`)
}

export async function idle(until) {
    await until(() => ended === stores, 'Tasks session scope disposal')
    if (polls.size) throw new Error('stale Tasks reminder poll')
    if (subscriptions) throw new Error('stale Tasks index subscription')
    if (stalePosts) throw new Error('Tasks sent to a closed window')
}

export function contributions(id, active, commandsActive = active) {
    const commands = [...registeredCommands.values()].some(command => command.plugin === id)
    const styles = document.querySelectorAll(`style[data-plugin="${id}"]`).length
    if (commands !== commandsActive || styles !== Number(active)) throw new Error(`${id}: commands=${commands}, styles=${styles}`)
    if (id === 'tasks' && !!fileTypes.get('task') !== active) throw new Error('Tasks file type lifetime')
}
