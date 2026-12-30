import {EditorView} from '@codemirror/view'
import type {SessionContext} from '#shared/plugin/api'
import {lineNow, type Passage} from './passages'

const frame = () => new Promise(resolve => requestAnimationFrame(resolve))

/** The note's editor once its tab has drawn it; `undefined` when another tab was shown meanwhile, or none comes. */
async function editorOf(session: SessionContext, uuid: string) {
    for (let tries = 0; tries < 240 && session.tabs.active() === uuid; tries++) {
        const view = session.editor.viewOf(uuid)
        if (view?.state.doc.length) return view
        await frame()
    }
}

/** Opens a note at a passage: the cursor on what was searched for, in view, and its line lit for a moment, as Settings search does. */
export async function jumpTo(session: SessionContext, uuid: string, passage: Passage, query: string) {
    await session.tabs.open(uuid)
    const view = await editorOf(session, uuid)
    if (!view) return
    const {doc} = view.state
    const line = doc.line(lineNow(doc.toString().split('\n'), passage) ?? Math.min(passage.line, doc.lines))
    const at = line.from + (passage.level ? 0 : Math.max(0, line.text.toLowerCase().indexOf(query.toLowerCase())))
    const show = () => EditorView.scrollIntoView(at, passage.level ? {y: 'start', yMargin: 70} : {y: 'center'})
    view.dispatch({selection: {anchor: at}, effects: show()})
    view.focus()
    // An editor just drawn guesses the height of what's above, so the first scroll can land beside it.
    await new Promise(resolve => setTimeout(resolve, 150))
    if (!view.dom.isConnected || view.state.selection.main.head !== at) return
    const place = view.coordsAtPos(at), area = view.scrollDOM.parentElement!.getBoundingClientRect()
    if (!place || place.top < area.top + 40 || place.bottom > area.bottom - 40) view.dispatch({effects: show()})
    await frame()
    const {node} = view.domAtPos(at)
    const lit = (node instanceof Element ? node : node.parentElement)?.closest('.cm-line')
    lit?.animate([{backgroundColor: 'color-mix(in oklab, var(--ui-primary) 24%, transparent)', borderRadius: '6px'}, {backgroundColor: 'transparent', borderRadius: '6px'}], {duration: 1600, easing: 'ease-in'})
}
