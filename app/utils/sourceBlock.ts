import {isolateHistory} from '@codemirror/commands'
import {syntaxTree} from '@codemirror/language'
import type {EditorState} from '@codemirror/state'
import {EditorView, ViewPlugin} from '@codemirror/view'
import {shallowRef} from 'vue'
import type {SourceBlock} from '#shared/plugin/api'

const writable = (state: EditorState) => !state.readOnly && state.facet(EditorView.editable)

/** Installed on the owning editor only, never inherited by callout or table copies, even an editing cell. */
export const sourceEditor = ViewPlugin.define(view => {
    const editable = shallowRef(writable(view.state))
    return {
        editable,
        update({state, startState}) {
            if (state.facet(EditorView.editable) !== startState.facet(EditorView.editable) || state.readOnly !== startState.readOnly) {
                editable.value = writable(state)
            }
        },
        destroy() { editable.value = false },
    }
})

/** The body includes its final line break for replacement, but not in the editor's `codeContent` prop. */
export function fenceBody(state: EditorState, pos: number, language: string, code: string) {
    const {doc} = state
    let node = syntaxTree(state).resolve(pos, 1)
    if (node.name === 'CodeMark' && node.parent) node = node.parent
    if (node.name !== 'FencedCode' || node.from !== pos) return
    const info = node.getChild('CodeInfo'), close = node.getChildren('CodeMark')[1]
    if (!close || !info || doc.sliceString(info.from, info.to) !== language) return
    const from = doc.lineAt(pos).to + 1, to = doc.lineAt(close.from).from
    if ((from === to ? '' : doc.sliceString(from, to - 1)) !== code) return
    return {from, to}
}

export function sourceBlock(el: HTMLElement, language: string, code: string, active: () => boolean): SourceBlock {
    const view = EditorView.findFromDOM(el)
    const owner = view?.plugin(sourceEditor)
    // CodeMirror maps the widget across transactions. Its original offset (or a search by text) may name another fence.
    function current() {
        if (!view || !owner?.editable.value || !active() || !el.isConnected || !view.contentDOM.contains(el)) return
        return fenceBody(view.state, view.posAtDOM(el), language, code)
    }
    return {
        get editable() { return !!current() },
        focus() {
            const body = current()
            if (!view || !body) return false
            view.dispatch({selection: {anchor: body.from}, scrollIntoView: true})
            view.focus()
            return true
        },
        replace(text) {
            const body = current()
            if (!view || !body || view.composing) return false
            if (text !== code) view.dispatch({
                changes: {...body, insert: text ? `${text}\n` : ''},
                userEvent: 'input.plugin', annotations: isolateHistory.of('full'),
            })
            return true
        },
    }
}
