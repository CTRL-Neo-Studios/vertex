import type {defaultMessages, WorkflowMessages} from "@type32/workflows/vue"
import type {TypeTerm} from "@type32/workflows/core"
import {baseNameOf} from "#shared/plugin/vault"
import {problemOf} from "../../shared/problems"

/** What the package's texts that depend on something are given, in order. */
const PARAMS: Partial<Record<keyof WorkflowMessages, string[]>> = {
    cantConnect: ['reason'], getVariable: ['name'], setVariable: ['name'], defaultValue: ['value'], selected: ['count'],
    referenceIn: ['graph', 'node'], variableName: ['n'], blockName: ['n'], usedBy: ['count'], returnVia: ['exit'], pausedBefore: ['node'],
    gives: ['names'], listOf: ['type'], times: ['count'], loose: ['names'], needs: ['input'], doesNotFit: ['input'], wrongKind: ['from', 'to'],
    kindOf: ['input'],
}

/** The workflow editor's texts in the app's language, and how it says values and errors. Also outside a component's setup. */
export function useWorkflowWords() {
    const {t, te} = useNuxtApp().$i18n
    const wf = (key: string, params: Record<string, unknown> = {}) => {
        const full = `plugins.workflows.canvas.${key}`
        return typeof params.count === 'number' ? t(full, params, params.count) : t(full, params)
    }
    /** `defaults`: the package's own, for its keys. They come from the caller, so the runner needn't load the editor. */
    const messages = (defaults: typeof defaultMessages): WorkflowMessages => ({
        ...Object.fromEntries(Object.entries(defaults).map(([key, value]) => {
            if (typeof value === 'object') return [key, Object.fromEntries(Object.keys(value).map(k => [k, wf(`${key}.${k}`)]))]
            const names = PARAMS[key as keyof WorkflowMessages]
            return [key, names ? (...args: unknown[]) => wf(key, Object.fromEntries(names.map((name, i) => [name, args[i]]))) : wf(key)]
        })) as unknown as WorkflowMessages,
        setTo: wf('setTo', {variable: '{variable}', value: '{value}'}),
        missing: (result, when) => wf(when === 'later' ? 'missingLater' : 'missingNever', {result}),
    })
    /** An error's message in the app's language, where there's a text for it. */
    const problem = (message: string) => {
        const known = problemOf(message)
        const key = `plugins.workflows.problems.${known?.key}`
        return known && te(key) ? t(key, {name: known.name || t('app.editor.ui.vaultPicker.root')}) : undefined
    }
    /** A path goes by its name. */
    const show = (value: unknown, type: TypeTerm | undefined) => {
        if (typeof value !== 'string' || type?.kind !== 'con' || !type.id.startsWith('vertex.')) return undefined
        return baseNameOf(value).replace(/\.md$/i, '') || t('app.editor.ui.vaultPicker.root')
    }
    return {messages, problem, show}
}
