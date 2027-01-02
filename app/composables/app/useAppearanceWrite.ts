import type {AppSettings} from '#shared/types/app/settings'
import type {DeepPartial} from '#shared/types/types'
import {defaultAppSettings} from '#shared/utils/defaults/apps'
import type {AppSettingPath} from '#shared/utils/settings/scopes'
import {useAppSettings} from '~/composables/app/useAppSettings'
import {useSettingsScope} from '~/composables/app/useSettingsScope'
import {stateClient} from '~/utils/stateClient'

export class AppearanceConflict extends Error {
    constructor() {
        super('appearance_conflict')
    }
}

export interface AppearanceSnapshot {
    readonly root: string | null
    readonly base: string
    readonly before: string
}

type Snapshot = [root: string | null, trusted: boolean, user: DeepPartial<AppSettings>, local: DeepPartial<AppSettings>]

function appearance([root, trusted, user, local]: Snapshot) {
    return JSON.stringify([root, trusted, user.themeConfig, user.advancedThemeConfig, local.themeConfig, local.advancedThemeConfig])
}

/** Capture before preview. The mirror must already represent what the native compare-and-save will protect. */
export function useAppearanceWrite() {
    const scope = useSettingsScope()
    const {config, isLoaded} = useAppSettings()

    function mirror() {
        if (!config.value || !isLoaded.value || !scope.loaded.value) throw new AppearanceConflict()
        return appearance([scope.root.value, scope.trusted.value, config.value, scope.local.value])
    }

    async function capture(): Promise<AppearanceSnapshot> {
        const root = scope.root.value
        const before = mirror()
        const base = await stateClient.captureAppearance(root)
        const [target, trusted, user, local] = JSON.parse(base) as Snapshot
        if (before !== mirror() || before !== appearance([target, trusted, defaultAppSettings(user), local])) {
            throw new AppearanceConflict()
        }
        return {root, base, before}
    }

    async function save(snapshot: AppearanceSnapshot, patch: Partial<Record<AppSettingPath, unknown>>) {
        if (snapshot.before !== mirror()) throw new AppearanceConflict()
        const updates = Object.entries(patch)
        if (updates.some(([path, value]) => !/^(themeConfig|advancedThemeConfig)(\.[^.]+)*$/.test(path) || value === undefined)) {
            throw new Error('Invalid appearance update')
        }
        try {
            await stateClient.saveAppearance(snapshot.root, snapshot.base, updates)
        } catch (error) {
            if (error === 'appearance_conflict') throw new AppearanceConflict()
            throw error
        }
    }

    return {capture, save}
}
