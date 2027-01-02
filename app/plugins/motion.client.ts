import {startFlow} from '#shared/plugin/flow'
import {startWhenSeen} from '#shared/plugin/motion'

export default defineNuxtPlugin(() => {
    startWhenSeen()
    startFlow()
})
