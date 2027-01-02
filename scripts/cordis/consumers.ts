// bun scripts/cordis/consumers.ts — release workspace with sibling checkouts, not required for a core-only build.
import assert from 'node:assert/strict'
import {existsSync, readdirSync, readFileSync} from 'node:fs'
import {join, resolve} from 'node:path'
import {baseCompile} from '@intlify/message-compiler'
import {API_VERSION, parseRequirement, pluginWindows, validateManifest, WINDOW_KINDS, type PluginManifest} from '../../shared/plugin/manifest'
import {checkPluginMessages, messageLeaves} from '../../shared/plugin/messages'
import {resolvePlugins} from '../../shared/plugin/resolve'

const root = resolve(import.meta.dirname, '../..')
const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const app = json(join(root, 'src-tauri/tauri.conf.json')).version
const sdk = json(join(root, 'packages/vertex-plugin/package.json'))
const catalog = new Map<string, PluginManifest>()

function inspect(dir: string, scope: 'core' | 'local' | 'published') {
    const raw = json(join(dir, 'plugin.json'))
    const result = validateManifest(raw, app)
    if (!result.ok) throw new Error(`${dir}: ${result.errors.join('; ')}`)
    const manifest = result.manifest
    const {id, version, apiVersion, minAppVersion, requires, provides} = manifest
    assert(!catalog.has(id), `duplicate plugin id ${id}`)
    catalog.set(id, manifest)
    const pkg = json(join(dir, 'package.json'))
    const dependency = pkg.devDependencies?.[sdk.name]
    if (scope !== 'core') {
        assert(dependency && !pkg.dependencies?.cordis && !pkg.devDependencies?.cordis, `${id}: use the SDK, not the host runtime`)
        if (scope === 'local') {
            assert.equal(resolve(dir, dependency.slice('file:'.length)), join(root, 'packages/vertex-plugin'))
            assert(!validateManifest(raw, '1.0.0-beta.1').ok, `${id}: the base host does not supply the new APIs`)
        }
        const installed = json(join(dir, 'node_modules', sdk.name, 'package.json')).version
        if (scope === 'local') assert.equal(installed, sdk.version, `${id}: refresh the local SDK after building it`)
        else assert(Bun.semver.satisfies(installed, dependency), `${id}: SDK ${installed} does not satisfy ${dependency}`)
    }
    const locales = join(dir, scope === 'core' ? 'i18n/locales' : 'locales')
    const messages = Object.fromEntries((existsSync(locales) ? readdirSync(locales) : []).filter(f => f.endsWith('.json'))
        .map(f => [f.slice(0, -5), json(join(locales, f))]))
    assert.deepEqual(checkPluginMessages(id, messages, manifest), [], `${id}: invalid locale catalog`)
    for (const [locale, file] of Object.entries(messages)) for (const [key, text] of messageLeaves(file)) {
        baseCompile(text, {onError: error => { throw new Error(`${locale} ${key}: ${error.message}`) }})
    }
    console.log([id, scope === 'core' ? 'core' : version, `API ${apiVersion}`, minAppVersion ?? '-', pluginWindows(manifest).join(','),
        provides ?? '-', requires?.join(',') ?? '-', manifest.permissions?.join(',') ?? '-', Object.keys(messages).join(',') || '-'].join('\t'))
}

console.log(`Vertex ${app} / ${sdk.name} ${sdk.version} / API ${API_VERSION}`)
console.log('id\tversion\tAPI\tminimum\twindows\tprovides\trequires\tpermissions\tlocales')
for (const entry of readdirSync(join(root, 'layers'), {withFileTypes: true})) {
    if (entry.isDirectory()) inspect(join(root, 'layers', entry.name), 'core')
}
console.log(`${catalog.size} core layers`)
for (const name of ['tasks', 'furball', 'navigator', 'graph', 'stat-block', 'settings-sample']) {
    inspect(resolve(root, `../vertex-plugin-${name}`), 'local')
}
for (const name of ['vertex-plugin-template', 'text-vertex-plugin']) inspect(resolve(root, '..', name), 'published')

const manifests = [...catalog.values()]
const services = new Set(manifests.map(m => m.provides ?? m.id))
for (const m of manifests) for (const key of m.requires ?? []) {
    assert(services.has(parseRequirement(key).id), `${m.id}: no matching provider for ${key} in the release set`)
}
for (const kind of WINDOW_KINDS) {
    const {off, issues} = resolvePlugins(manifests.filter(m => pluginWindows(m).includes(kind)), () => true, services)
    assert.deepEqual([...off, ...issues], [], `${kind}: incompatible plugin set`)
}
