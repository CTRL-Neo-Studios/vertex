import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

export async function runAuthoring({lab, data, vault, clone, buildPlugin, launch}) {
    // Exercise the examples that ship in the SDK tarball, not a second implementation.
    const template = join(lab, 'template')
    const guide = readFileSync(join(template, 'node_modules/@type32/vertex-plugin/docs/context.md'), 'utf8')
    const example = guide.split('### Provider and consumer from the template')[1].split('\n### ')[0]
    const [contract, reader, provider] = Array.from(example.matchAll(/```ts\n([\s\S]*?)```/g), match => match[1])
    // Retire all earlier fixtures, including watched sources. Only the disposable application uses these paths.
    renameSync(join(data, 'plugins'), join(data, 'prior-plugins'))
    mkdirSync(join(data, 'plugins'))
    const workspace = join(vault, 'Authoring')
    mkdirSync(workspace)
    writeFileSync(join(workspace, 'Example.md'), 'private-r8-note\n')
    const enabled = {'greeting-reader': true, 'now-playing': false, git: false, chat: false}
    async function check(step) {
        const plugins = {enabled, checkUpdates: false, config: {ai: {enabled: false}, 'greeting-reader': {prompt: 'private-r8-config'}}}
        writeFileSync(join(data, 'settings.json'), JSON.stringify({settings: {language: 'en', recoverSessions: 'none', plugins}}))
        await launch(`author-${step}`, 4)
    }
    function install(id, fields, entry) {
        const project = join(lab, id)
        clone(template, project)
        const manifest = join(project, 'plugin.json')
        writeFileSync(manifest, JSON.stringify({...JSON.parse(readFileSync(manifest, 'utf8')), id, name: id, minAppVersion: '1.0.0-beta.2', ...fields}))
        // Headless services don't ship the sample panel's translations.
        rmSync(join(project, 'locales'), {recursive: true})
        writeFileSync(join(project, 'src/greeting.d.ts'), contract)
        writeFileSync(join(project, 'src/main.ts'), entry)
        buildPlugin(project, id)
    }
    install('greeting-reader', {requires: ['greeting@1']}, reader
        .replace('owner.onDispose', 'const events: string[] = []; owner.onDispose')
        .replace('console.log(text)', 'events.push(text)')
        .replace("api.greet('Vertex')", "Object.assign(globalThis, {authorResult: {reply: api.greet('private-r8-name'), events}})"))
    await check('missing')
    for (const word of ['Hello', 'Howdy', 'Broken']) {
        const step = word.toLowerCase()
        const id = `greeting-${step}`
        const entry = provider.replace('Hello, ', `${word}, `)
        install(id, {provides: 'greeting@1'}, step === 'broken'
            ? entry.replace(/\n}}\)/, "\n    throw new Error('private-r8-error')\n}})") : entry)
        enabled[id] = true
        await check(step)
        enabled[id] = false
    }
}
