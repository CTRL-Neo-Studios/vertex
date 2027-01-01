// The real keyboard and mouse of a desktop nobody uses, the same way on macOS (`driver.m`), Windows (`driver.ps1`) and X11
// (xdotool). Positions and sizes as the system counts them: points on macOS, pixels elsewhere.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawn} from 'node:child_process'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'

const here = import.meta.dirname, mac = process.platform === 'darwin', windows = process.platform === 'win32'
export const pause = ms => new Promise(done => setTimeout(done, ms))
export const run = async (program, ...args) => (await promisify(execFile)(program, args, {timeout: 30000})).stdout.trim()
export const quietly = (...args) => run(...args).catch(() => '')

export async function until(test, name, ms = 15000) {
    for (const start = Date.now(); Date.now() - start < ms; await pause(80)) {
        const last = await test()
        if (last) return last
    }
    throw new Error(`waited for: ${name}`)
}

// By its place on the keyboard, so the layout in use decides what it writes.
const codes = {escape: 9, enter: 36, ctrl: 37, shift: 50, '\\': 51, ',': 59, alt: 64, space: 65, f11: 95, altgr: 108, up: 111, down: 116}
for (const [first, row] of [[10, '1234567890'], [24, 'qwertyuiop[]'], [38, 'asdfghjkl'], [52, 'zxcvbnm']]) [...row].forEach((key, i) => { codes[key] = first + i })

async function x11(what, {key, x, y, dx, dy, count = 1, pid, name, file}) {
    const tool = (...args) => run('xdotool', ...args.map(String))
    if (what === 'key') return tool('key', '--clearmodifiers', key === 'escape' ? 'Escape' : key.split('+').map(part => codes[part]).join('+'))
    if (what === 'move') return tool('mousemove', x, y)
    // As long as a finger's. Only then a window manager that's told to move the window finds the button still down.
    if (what === 'click') return tool('mousemove', x, y, 'sleep', .15, ...Array(count).fill(['mousedown', 1, 'sleep', .09, 'mouseup', 1, 'sleep', .07]).flat())
    if (what === 'drag') return tool('mousemove', x, y, 'sleep', .15, 'mousedown', 1, 'sleep', .15, 'mousemove', x + Math.round(dx / 2), y + Math.round(dy / 2), 'sleep', .1, 'mousemove', x + dx, y + dy, 'sleep', .15, 'mouseup', 1)
    if (what === 'front') return Number(await quietly('xdotool', 'getactivewindow', 'getwindowpid'))
    if (what === 'layout') return run('setxkbmap', name)
    if (what === 'shot') return run('import', '-window', 'root', file)
    assert.equal(what, 'windows', `no ${what}`)
    const found = []
    for (const line of (await quietly('wmctrl', '-lpG')).split('\n')) {
        const [window, , owner, left, top, w, h, , ...title] = line.split(/\s+/)
        if (Number(owner) !== pid) continue
        const state = await quietly('xprop', '-id', window, '_NET_WM_STATE')
        const at = (await quietly('xwininfo', '-id', window)).match(/upper-left X:\s+(-?\d+)[\s\S]*upper-left Y:\s+(-?\d+)[\s\S]*Relative/)
        found.push({window, title: title.join(' '), x: Number(at?.[1] ?? left), y: Number(at?.[2] ?? top), w: Number(w), h: Number(h), minimized: state.includes('HIDDEN'), maximized: state.includes('MAXIMIZED')})
    }
    return found
}

/** `lab`: a folder for what it builds. */
export function drive(lab) {
    assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted', 'it takes the keyboard and mouse')
    let driver, asks = 0
    const answers = new Map(), binary = join(lab, 'driver')
    if (mac) execFileSync('clang', ['-fobjc-arc', '-fmodules', '-Wno-deprecated-declarations', '-Wl,-undefined,dynamic_lookup', '-framework', 'AppKit', '-framework', 'Carbon', join(here, 'driver.m'), '-o', binary], {stdio: 'inherit'})
    if (mac || windows) {
        driver = mac ? spawn(binary) : spawn('pwsh', ['-NoProfile', '-File', join(here, 'driver.ps1')])
        driver.stderr.pipe(process.stderr)
        createInterface({input: driver.stdout}).on('line', line => { const [answer, n] = JSON.parse(line); answers.set(n, [answer]) })
    }
    /** One request: `key`, `click`, `move`, `drag`, `front` (its process), `windows` (a process's, on the screen), `shot` and more. */
    async function sys(what, more = {}) {
        if (!driver) return x11(what, more)
        if (mac && what === 'shot') return run('screencapture', '-x', more.file)
        const n = ++asks
        driver.stdin.write(JSON.stringify({do: what, n, ...more}) + '\n')
        const answer = await until(() => answers.get(n), `the driver: ${what}`, 20000).then(([answer]) => answer)
        answers.delete(n)
        if (answer?.error) throw new Error(`${what}: ${answer.error}`)
        return answer
    }
    return {sys, binary, close: () => driver?.kill()}
}
