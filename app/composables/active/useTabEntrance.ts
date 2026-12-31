import type {ActiveSession} from '#shared/types/active/sessions'
import {comeIn} from '#shared/plugin/motion'
import {useActiveTabs} from '~/composables/active/useActiveTabs'

/** Has the content of a tab that's just been opened come in from the side its tab is on, seen from the last one. */
export function useTabEntrance(session?: ActiveSession) {
    const {tabs, recent} = useActiveTabs(session)
    return function enter(el: Element, id: string) {
        const place = (tab: string | undefined) => tabs.value.findIndex(({fileUuid}) => fileUuid === tab)
        const before = place(recent.value.find(other => other !== id))
        const side = before < 0 ? 0 : Math.sign(place(id) - before)
        comeIn(el, side, !!document.querySelector('[data-part=workspace][data-rail]'))
    }
}
