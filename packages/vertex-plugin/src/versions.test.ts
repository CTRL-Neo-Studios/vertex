import {readdirSync, readFileSync} from 'node:fs'
import {describe, expect, it} from 'vitest'
import {API_VERSION, pluginWindows, validateManifest, WINDOW_KINDS, type PluginManifest} from '../../../shared/plugin/manifest'
import {resolvePlugins} from '../../../shared/plugin/resolve'
import {SHARED_PACKAGES} from '../../../shared/plugin/modules'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const sdk = read('../package.json') as { version: string, dependencies: Record<string, string> }

/** `version` is in `^range`: the same major (and minor, below 1.0), not older. */
function inCaret(version: string, range: string): boolean {
    const [a, b, c] = range.slice(1).split('.').map(Number) as [number, number, number]
    const [x, y, z] = version.split(/[.-]/).map(Number) as [number, number, number]
    if (x !== a || (a === 0 && y !== b)) return false
    return y > b || (y === b && z >= c)
}

describe('the SDK', () => {
    it('checks core compatibility in each window against the same version as Rust', () => {
        const {version} = read('../../../src-tauri/tauri.conf.json')
        const cargo = readFileSync(new URL('../../../src-tauri/Cargo.toml', import.meta.url), 'utf8')
        expect(cargo.match(/^version = "([^"]+)"/m)?.[1]).toBe(version)
        const manifests: PluginManifest[] = readdirSync(new URL('../../../layers/', import.meta.url), {withFileTypes: true})
            .filter(entry => entry.isDirectory()).map(entry => read(`../../../layers/${entry.name}/plugin.json`))
        const installed = new Set(manifests.map(m => m.id))
        expect(installed.size).toBe(manifests.length)
        expect(installed.has('files')).toBe(true)
        for (const manifest of manifests) {
            const result = validateManifest(manifest, version)
            if (!result.ok) throw new Error(`${manifest.id}: ${result.errors.join(', ')}`)
        }
        for (const kind of WINDOW_KINDS) {
            const candidates = manifests.filter(m => pluginWindows(m).includes(kind))
            const {off, issues} = resolvePlugins(candidates, () => true, installed)
            expect([...off], kind).toEqual([])
            expect([...issues], kind).toEqual([])
        }
    })

    it("pins the host's packages: a new major of one is a new apiVersion", () => {
        const roots = new Set(SHARED_PACKAGES.map(id => id.split('/').slice(0, id.startsWith('@') ? 2 : 1).join('/')))
        for (const name of roots) expect(sdk.dependencies, name).toHaveProperty([name])
        for (const [name, range] of Object.entries(sdk.dependencies)) {
            const installed = read(`../../../node_modules/${name}/package.json`).version as string
            expect(inCaret(installed, range), `${name} ${installed} in ${range}`).toBe(true)
        }
        expect(Number(sdk.version.split('.')[0])).toBe(API_VERSION)
    })
})
