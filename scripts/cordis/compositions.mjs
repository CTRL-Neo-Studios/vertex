import assert from 'node:assert/strict'
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

const read = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(read(path))

export async function runCompositions({lab, data, vault, plugins, launch, bundle, save}) {
    assert.equal(vault, join(lab, 'vault'))
    const settings = join(data, 'settings.json')
    const trust = join(data, 'trust.json')
    const global = json(settings)
    Object.assign(global.settings.plugins.enabled, {
        'greeting-hello': true, 'greeting-howdy': false, 'greeting-broken': false, 'wide-reader': false,
    })
    save(settings, global)
    const trusted = json(trust)
    trusted.folders[join(vault, 'Studio')] = {trustedAt: new Date().toISOString(), nested: false, files: {}}
    save(trust, trusted)

    // Neither the installed copy requested by an untrusted folder nor an unpinned local entry may even evaluate.
    const permissions = {windows: ['session'], permissions: ['files-outside-workspace']}
    const forbidden = `globalThis.forbiddenEntry = true; throw new Error('composition bypassed trust')`
    bundle(join(plugins, 'wide-reader'), 'wide-reader', permissions, forbidden)
    const preserved = new Map()
    for (const name of ['Studio', 'Guest']) {
        const root = join(vault, name)
        const local = join(root, '.vertex')
        mkdirSync(join(local, 'plugins-data'), {recursive: true})
        const note = join(root, 'Example.md')
        const store = join(local, 'plugins-data/greeting-reader.json')
        writeFileSync(note, `${name} only\n`)
        save(store, {draft: `${name} data`})
        const config = {plugins: {
            enabled: {'greeting-howdy': false, 'greeting-reader': true},
            config: {'greeting-reader': {prompt: `${name} prompt`}},
        }, viewConfig: {panels: {
            style: 'buttons', left: ['files', 'separator', 'search'], right: ['toc', 'backlinks', 'forelinks'],
            bottom: ['writersTools'], hidden: ['chat', 'chats'],
        }}}
        if (name === 'Guest') {
            config.plugins.composition = {enabled: {'greeting-howdy': true, 'wide-reader': true}, hidden: []}
        } else {
            mkdirSync(join(local, 'plugins'))
            bundle(join(local, 'plugins/unpinned'), 'unpinned', permissions, forbidden)
        }
        save(join(local, 'settings.json'), config)
        for (const path of [note, store, join(local, 'settings.json')]) preserved.set(path, read(path))
    }
    const studio = join(vault, 'Studio/.vertex/settings.json')
    async function run(step) {
        await launch(`composition-${step}`, 4)
        assert.deepEqual(json(trust), trusted, 'composition changed trust or pins')
        const user = json(settings).settings.plugins
        assert.deepEqual(user.enabled, global.settings.plugins.enabled)
        assert.deepEqual(user.config['greeting-reader'], global.settings.plugins.config['greeting-reader'])
        assert(!Object.hasOwn(user, 'composition'), 'composition leaked into user settings')
        for (const [path, before] of preserved) {
            if (!path.endsWith('settings.json')) assert.equal(read(path), before, path)
            else {
                const expected = JSON.parse(before)
                if (path === studio && step === 'choose') expected.plugins.composition = {
                    enabled: {'greeting-hello': false, 'greeting-howdy': true}, hidden: ['files'],
                }
                const after = json(path)
                if (path === studio && step === 'minimal') {
                    const {enabled, hidden} = after.plugins.composition
                    assert.deepEqual(Object.keys(enabled).filter(id => enabled[id]).sort(), ['files', 'palette'])
                    assert.deepEqual(hidden, [])
                    delete after.plugins.composition
                }
                assert.deepEqual(after, expected, path)
            }
        }
    }
    await run('choose')
    // Simulate a folder author requesting a new local bundle between launches. Folder trust is not a pin.
    const changed = json(studio)
    changed.plugins.composition.enabled.unpinned = true
    save(studio, changed)
    await run('minimal')
    await run('restore')
    // A synced selection with an unavailable service must be repairable without that service or the palette.
    const missing = json(studio)
    missing.plugins.composition = {enabled: {'greeting-hello': false, palette: false}, hidden: []}
    save(studio, missing)
    await run('missing')
}
