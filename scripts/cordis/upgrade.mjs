import assert from 'node:assert/strict'
import {cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const id = 'test-vertex-plugin'
const json = file => JSON.parse(readFileSync(file, 'utf8'))

export function prepareUpgrade({site, patch}) {
    cpSync(join(import.meta.dirname, 'r7-upgrade.js'), join(site, 'app/cordis-trial/r7-upgrade.js'))
    // Start just after the OS picker. Settings still stages, validates, prompts, installs or discards, and saves.
    const installs = 'const installs = usePluginInstalls({updates: updates.updates, offerRestart: switches.offerRestart})'
    patch(join(site, 'app/pages/settings/plugins/index.vue'), installs, `${installs}
if (import.meta.client && document.documentElement.hasAttribute('data-upgrade')) globalThis.cordisInstall = installs.stageAndInstall`)
}

export async function runUpgrade({root, lab, vault, data, snapshot, sources, run, launch}) {
    const project = join(lab, id)
    snapshot(join(root, '../text-vertex-plugin'), project, [...sources, 'public'])
    run(project, 'bun', 'run', 'typecheck')
    run(project, 'bun', 'run', 'build')
    const current = join(project, 'dist')
    const manifest = json(join(current, 'plugin.json'))
    assert.equal(manifest.id, id)
    assert.equal(manifest.version, '0.2.0')
    assert.deepEqual(manifest.permissions, ['network'])

    // Keep the rollback package separate from both the watched folder and the native installation.
    const previous = join(project, 'previous')
    cpSync(current, previous, {recursive: true})
    writeFileSync(join(previous, 'plugin.json'), JSON.stringify({...manifest, version: '0.1.0', permissions: []}))
    writeFileSync(join(previous, 'main.js'), '\n;globalThis.cordisPrevious = true\n', {flag: 'a'})
    const workspace = join(vault, 'Upgrade')
    mkdirSync(workspace)
    const note = join(workspace, 'Return.md')
    writeFileSync(note, 'Return here\n')
    const source = join(workspace, 'Bundle')
    const installed = join(data, 'plugins', id)
    async function check(step, expected) {
        await launch(`upgrade-${step}`, 4)
        for (const file of ['plugin.json', 'main.js']) {
            assert(readFileSync(join(installed, file)).equals(readFileSync(join(expected, file))), `${step}: wrong installed ${file}`)
        }
        const record = json(join(installed, '.install.json'))
        assert.equal(record.source, source)
        assert.equal(record.version, json(join(expected, 'plugin.json')).version)
        assert.deepEqual(readdirSync(join(data, 'plugins-staging')), [], `${step}: abandoned stage`)
        const {context} = json(join(data, 'sessions.json')).data.openedSessions.find(s => s.uuid === 'upgrade')
        assert.deepEqual(context.openedFilePaths, ['Return.md'])
        assert.deepEqual(context.openedTabs, [{kind: 'view', id: 'graph'}])
        assert.deepEqual(context.lastFocusedTab, context.openedTabs[0])
        assert.equal(readFileSync(note, 'utf8'), 'Return here\n')
    }

    // Change the same origin only while Vertex is stopped; no automatic development recopy.
    cpSync(previous, source, {recursive: true})
    await check('install', previous)
    cpSync(current, source, {recursive: true})
    await check('decline', previous)
    await check('accept', current)
    cpSync(previous, source, {recursive: true})
    await check('rollback', previous)
    await check('restored', previous)
}
