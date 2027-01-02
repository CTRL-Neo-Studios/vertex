import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync, existsSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'

// Only the picker is substituted in the disposable native clone. The IPC, reader and atomic writer run normally.
export function fixturePaths(patch, lab) {
    const path = `std::path::Path::new(${JSON.stringify(join(lab, 'theme.json'))})`
    const dialogs = 'src-tauri/crates/tauri-plugin-vertex/src/dialogs.rs'
    for (const save of [false, true]) {
        const choice = save ? '.set_file_name("theme.json")\n        ' : ''
        patch(dialogs, `let picked = webview.app_handle().dialog().file()
        .set_parent(&webview.window())
        .set_title(title)
        ${choice}.add_filter("JSON", &["json"])
        .blocking_${save ? 'save' : 'pick'}_file();`, `let _ = (webview, title); let picked = Some(tauri_plugin_dialog::FilePath::Path(${path}.to_owned()));`)
    }
    patch('src-tauri/crates/tauri-plugin-vertex/src/state.rs', 'written.and_then(|_| std::fs::rename(&tmp, path))', `written.and_then(|_| {
        if std::path::Path::new(${JSON.stringify(join(lab, 'interrupt'))}).exists() && path.ends_with("settings.json") {
            return Err(std::io::Error::other("interrupted before rename"));
        }
        std::fs::rename(&tmp, path)
    })`)
}

// An independent app identifier, origin and data directory for the author. Only the published file crosses over.
export function publish(lab, output) {
    const log = execFileSync(process.execPath, [join(import.meta.dirname, 'run.mjs'), '--record', '--author'], {encoding:'utf8', stdio:['ignore','pipe','inherit']})
    const author = /^Recording: (.+)$/m.exec(log)?.[1]
    assert(author && log.includes('package-author { finished: true }'), log)
    copyFileSync(join(author,'theme.json'), join(lab,'theme.json'))
    copyFileSync(join(author,'theme-export.png'), join(output,'theme-export.png'))
    console.log('Author:', author)
}

export function packages(lab, output, author) {
    const file = join(lab,'theme.json')
    const interrupt = join(lab,'interrupt')
    let release = 'first', requests = 0, before
    function serve(req, res) {
        if (!['/studio/coast/releases/latest/download/theme.json', '/other/theme.json'].includes(req.url)) return false
        requests++
        if (release === 'offline') {
            req.socket.destroy()
            return true
        }
        const doc = JSON.parse(readFileSync(file, 'utf8'))
        if (release !== 'first') {
            doc.version = release === 'fork' ? '2.0.0' : '1.1.0'
            doc.design.editor.measure = 53
        }
        if (release === 'version') doc.packageVersion = 20
        if (release === 'css') doc.snippets[0].css = 'body { display:none }'
        if (release === 'asset') doc.assets[0].name = '../control.svg'
        if (release === 'executable') doc.main = 'main.js'
        if (release === 'fork') doc.author = 'New studio'
        res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify(doc))
        return true
    }
    function report(info, data) {
        if (info.release) release = info.release
        if (info.resetRequests) requests = 0
        if (info.requests !== undefined) assert.equal(requests, info.requests, 'unexpected theme request')
        if (info.interrupt === true) {
            before = readFileSync(join(data,'settings.json'))
            writeFileSync(interrupt, '')
        }
        if (info.interrupt === false) {
            rmSync(interrupt)
            assert.deepEqual(readFileSync(join(data,'settings.json')), before, 'interrupted write changed the store')
        }
        if (author && info.cancelled) assert(!existsSync(file))
        if (author && info.finished) {
            const json = readFileSync(file, 'utf8'), pkg = JSON.parse(json)
            assert.equal(pkg.id, 'coast')
            assert.equal(pkg.design.editor.measure, 47)
            assert.equal(pkg.snippets.length, 1)
            assert.equal(pkg.assets[0].rows[0], '#.......')
            assert(!/private|vertex-ux|Estuary|\.vertex|customCss|themePackages|deviceId|source|enabled|openTabs/i.test(json))
            copyFileSync(file, join(output,'theme.json'))
        }
    }
    return {serve,report}
}
