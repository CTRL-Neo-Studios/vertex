import type {Extension} from '@codemirror/state'
import type {ComponentLoader, PanelViewDef} from './contributions'

// Built-in panels only. A sample gets an EditorView, never a session. It lives only as long as its registration.
export const panelSamples = new WeakMap<PanelViewDef, {component: ComponentLoader, extension: Extension}>()
