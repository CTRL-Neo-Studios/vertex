// What the system does around Vertex while it has no window: the Dock, the menu bar, a file, a login, a second start.
// Its home folder is the trial's, so no login item of this computer is read or written.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

export function backgroundHost({lab, home, id, data, results, opened, stage}) {
    const agents = join(home, 'Library/LaunchAgents'), item = join(agents, `${id}.plist`)
    const binary = join(lab, 'Vertex'), env = {...process.env, HOME: home}
    const open = () => JSON.parse(readFileSync(join(data, 'sessions.json'), 'utf8')).data.openedSessions.filter(s => s.open).map(s => s.uuid)
    async function until(test, name) {
        for (const start = Date.now(); !await test(); await pause(50)) assert(Date.now() - start < 15000, `${stage()}: ${name}`)
    }
    /** Asks the app itself, which no page of it could: see `asked` in `capture.m`. */
    async function ask(app, what) {
        const answer = join(lab, 'answer')
        rmSync(answer, {force: true})
        writeFileSync(join(lab, 'ask'), what)
        app.kill('SIGUSR1')
        await until(() => existsSync(answer), `answer to ${what}`)
        return JSON.parse(readFileSync(answer, 'utf8'))
    }
    async function empty(app, name) {
        await until(async () => !(await ask(app, 'look')).windows.length, `${name}: no window left`)
        await pause(700)
        assert.equal(app.exitCode, null, `${name}: Vertex quit`)
        const {windows, menu} = await ask(app, 'look')
        assert.deepEqual(windows, [], `${name}: a window came back`)
        assert.deepEqual(menu, ['Open Vertex', 'Settings…⌘,', '', 'Quit Vertex⌘Q'], name)
    }
    async function again(...args) {
        const second = spawn(binary, args, {cwd: lab, env, stdio: 'inherit'})
        assert.equal((await once(second, 'exit'))[0], 0, 'a second process stayed')
    }
    const left = name => until(() => results.some(r => r.launch === name && r.leaving), 'the page is done')
    const ran = name => stage(name)

    return {
        env,
        /** What the login item itself says to start. */
        login() {
            const {Label, ProgramArguments: [program, ...args], RunAtLoad} = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', item], {encoding: 'utf8'}))
            assert.equal(program, binary)
            assert(RunAtLoad && Label === id)
            return args
        },
        /** Estuary was open when the computer was shut down. */
        leftOpen() {
            const file = join(data, 'sessions.json'), sessions = JSON.parse(readFileSync(file, 'utf8'))
            for (const session of sessions.data.openedSessions) session.open = session.uuid === 'estuary'
            writeFileSync(file, JSON.stringify(sessions))
        },
        report(info) {
            if (info.agents) {
                mkdirSync(agents, {recursive: true})
                chmodSync(agents, info.agents === 'refuse' ? 0o500 : 0o700)
            }
            if (info.item) this.login()
            if (info.noItem) assert(!existsSync(item), 'the login item stayed')
        },
        async drive(app, launch) {
            if (launch === 'background') {
                await left('background')
                await empty(app, 'the last window closed')
                const cpu = () => execFileSync('ps', ['-p', String(app.pid), '-o', 'time='], {encoding: 'utf8'}).trim()
                const before = cpu()
                await pause(3000)
                results.push({launch, idleCpu: [before, cpu()]})
                console.log('Without a window, processor time over 3 s:', before, cpu())
                // A second start by the system at login changes nothing.
                await again('--background')
                await empty(app, 'the login item with Vertex here')

                ran('background-dock')
                await ask(app, 'dock')
                await left('background-dock')
                await empty(app, 'Home closed')

                ran('background-file')
                await again(join(lab, 'Estuary/Drafts/Glass beach.md'))
                await left('background-file')
                await empty(app, 'the file closed')

                ran('background-menu')
                await ask(app, 'choose 1')
                await left('background-menu')
                await empty(app, 'Settings closed')

                ran('background-palette')
                await ask(app, 'keys')
                await left('background-palette')
                await empty(app, 'the workspace closed')

                ran('background-command')
                await ask(app, 'keys')
                await left('background-command')
                await empty(app, 'the command\'s window closed')
                results.push({launch: stage(), finished: true})
                await ask(app, 'choose 3')
            }
            if (launch === 'background-login') {
                const pages = opened.length
                // Before it listens, the signal would end it. The palette's page loads a second after the start.
                await pause(4000)
                await empty(app, 'after a login')
                assert(opened.slice(pages).every(path => path === '/desktop'), `opened at login: ${opened.slice(pages)}`)
                assert.deepEqual(open(), ['estuary'], 'recovery lost')
                ran('background-recover')
                // Started by hand.
                await again()
            }
        },
    }
}
