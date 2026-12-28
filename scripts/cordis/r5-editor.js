import {syntaxTree} from '@codemirror/language'
import {EditorView} from '@codemirror/view'

function check(ok, message) {
    if (!ok) throw new Error(message)
}

const body = name => `name: ${name}\nac: 14`
const fence = name => '```statblock\n' + body(name) + '\n```'
const button = (view, dice) => view.dom.querySelector(`[data-dice-roll="${dice}"]`)

function roll(view, dice) {
    const die = button(view, dice)
    const owner = EditorView.findFromDOM(die)
    check(syntaxTree(owner.state).toString().includes('DiceRoll'), `${dice} missing from its editor's syntax tree`)
    die.click()
    check(die.title && /^\d+$/.test(die.textContent), `${dice} did not roll`)
    return owner
}

function denied(source, view, label) {
    const {doc, selection} = view.state
    check(source.focus() === false && source.replace('name: Wrong') === false, `${label} accepted a source action`)
    check(view.state.doc.eq(doc) && view.state.selection.eq(selection), `${label} changed text or selection`)
}

async function noteChecks(view, text, block, until) {
    await until(() => button(view, 'd4') && button(view, 'd8') && block('Sprite'), 'callout block and nested dice')
    const callout = roll(view, 'd4')
    const cell = roll(view, 'd8')
    check(cell !== view && cell.state.doc.toString().trim() === '{d8}', 'table roll outside its cell editor')
    const nested = block('Sprite')
    check(callout !== view && callout === EditorView.findFromDOM(nested.el) && callout.state.readOnly
        && !nested.source.editable, 'callout roll and block must share a read-only editor')
    denied(nested.source, callout, 'callout copy')
    check(view.state.doc.toString() === text, 'nested actions changed the note')

    // Two identical blocks: neither the old offset nor a search for the YAML can identify the second after a move.
    const target = () => block('Wolf', text.lastIndexOf(fence('Wolf')))
    await until(target, 'second Stat Block')
    const first = target().source
    const shift = insert => {
        view.dispatch({changes: {from: 0, insert}})
        text = insert + text
    }
    shift('Before focus\n\n')
    check(first.editable && first.focus() && document.activeElement === view.contentDOM
        && view.state.selection.main.head === text.lastIndexOf(body('Wolf')), 'focus missed the moved block body')
    view.dispatch({selection: {anchor: 0}})
    await until(target, 'block rendered again after focus')
    denied(first, view, 'unmounted block with identical replacement')
    const second = target().source
    shift('Before replace\n\n')
    const at = text.lastIndexOf(body('Wolf'))
    const expected = text.slice(0, at) + body('Bear') + text.slice(at + body('Wolf').length)
    check(second.replace(body('Bear')) && view.state.doc.toString() === expected, 'replacement missed the moved body or changed its fences')
    await until(() => block('Bear'), 'replacement rendered as a Stat Block')
    denied(second, view, 'replaced block')
    block('Bear').el.querySelector('[data-stat-block] h3').click()
    check(view.state.selection.main.head === at && view.state.doc.toString() === expected, 'Stat Block click missed the edited source')
}

async function cardChecks(text, block, until) {
    const card = () => block('Drake')
    await until(card, 'canvas text card with Stat Block')
    const display = EditorView.findFromDOM(card().el)
    check(card().host.notePath === 'R5.canvas' && display.state.doc.toString() === text
        && !display.state.facet(EditorView.editable) && !card().source.editable, 'canvas display is not read-only')
    check(roll(display, 'd12') === display, 'display roll outside canvas editor')
    denied(card().source, display, 'display card')
    display.dom.closest('[data-key]').dispatchEvent(new MouseEvent('dblclick', {bubbles: true}))
    await until(() => card()?.source.editable, 'editable canvas text card')
    const editor = EditorView.findFromDOM(card().el)
    check(editor.state.facet(EditorView.editable) && roll(editor, 'd12') === editor, 'editing card lost nested extensions')
    check(card().source.replace(body('Dragon')), 'canvas card rejected an edit')
    const expected = text.replace(body('Drake'), body('Dragon'))
    check(editor.state.doc.toString() === expected, 'canvas edit changed more than the block body')
    editor.dom.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}))
    await until(() => block('Dragon')?.source.editable === false, 'edited card returned to display mode')
    return expected
}

export async function editorChecks({tabs, files, editor}, report, until) {
    const original = tabs.active()
    const before = editor.viewOf(original).state.doc.toString()
    const scratch = []
    const open = async (path, text) => {
        const {uuid} = await files.create('', path)
        scratch.push(uuid)
        await files.write(uuid, text)
        await tabs.open(uuid)
        return uuid
    }
    const mounts = []
    globalThis.cordisBlock = (el, props) => mounts.push({el, ...props})
    const block = (name, at) => mounts.find(({el, codeContent}) => el.isConnected && codeContent === body(name)
        && el.querySelector('[data-stat-block] h3')?.textContent === name
        && (at === undefined || EditorView.findFromDOM(el).posAtDOM(el) === at))
    let savedCard
    try {
        const quote = ('[!note] Encounter\nRoll {d4}\n\n' + fence('Sprite')).replace(/^/gm, '> ')
        const text = ['Start', '| Roll | Bonus |\n| --- | --- |\n| {d8} | 1 |', quote, fence('Wolf'), fence('Wolf'), 'End'].join('\n\n')
        const note = await open('R5.md', text)
        await until(() => editor.viewOf(note), 'scratch note editor')
        await noteChecks(editor.viewOf(note), text, block, until)

        const card = {id: 'drake', type: 'text', x: 0, y: 0, width: 360, height: 300, text: `Roll {d12}\n\n${fence('Drake')}\n\nEnd`}
        await open('R5.canvas', JSON.stringify({nodes: [card], edges: []}))
        savedCard = await cardChecks(card.text, block, until)
    } finally {
        delete globalThis.cordisBlock
        await tabs.open(original)
        for (const id of scratch) await tabs.close(id)
    }
    await until(() => editor.viewOf(original)?.state.doc.toString() === before, 'original note restored unchanged')
    const {nodes} = JSON.parse(await files.vault().read('R5.canvas'))
    check(nodes.length === 1 && nodes[0].text === savedCard, 'canvas did not persist the edited card')
    await report({r5Editor: {nested: 'callout block and roll, table cell roll', source: 'mapped focus and replace, stale and read-only refused', canvas: 'display, edit, roll, save'}})
}
