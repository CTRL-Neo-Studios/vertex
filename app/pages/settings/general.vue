<script setup lang="ts">
import type {SelectItem} from '@nuxt/ui'
import type {SessionRecoveryMode} from "#shared/types/app/settings";
import {useAppSettings} from "~/composables/app/useAppSettings";
import {updaterClient, type UpdateChannel} from "~/composables/app/useAppUpdater";
import {onMac} from "~/utils/commands";
import {vertexInvoke} from "~/utils/vertexInvoke";

definePageMeta({
    layout: 'settings'
})

const {t, locales} = useI18n()
const {config, load, save} = useAppSettings()

onMounted(async () => {
    void setLogin(null)
    await load()
    hasToken.value = !!(await updaterClient.getToken().catch(() => null))
    await loadChannels()
})

// The system keeps this one, and can refuse it or change it itself.
const login = ref<{on: boolean, problem: string | null}>({on: false, problem: null})
async function setLogin(turn: boolean | null) {
    login.value = await vertexInvoke('login_item', {turn})
}
const loginProblem = computed(() => {
    const {problem} = login.value
    if (!problem) return
    return ['dev', 'moved', 'system'].includes(problem) ? t(`app.settings.general.login.${problem}`) : t('app.settings.general.login.failed', {error: problem})
})
// Changed in the system's own settings meanwhile.
useEventListener(window, 'focus', () => setLogin(null))

const recoveryItems = computed<SelectItem[]>(() => (['none', 'workspaces', 'singlespaces', 'both'] as SessionRecoveryMode[])
    .map(value => ({value, label: t(`app.settings.general.recovery.${value}`)})))

// Language names are shown in their own language so they are recognisable whatever is selected.
const languageItems = computed<SelectItem[]>(() => [
    {value: 'system', label: t('app.settings.general.language.system')},
    ...locales.value.map(l => (typeof l === 'string' ? {value: l, label: l} : {value: l.code, label: l.name ?? l.code})),
])

async function setRecovery(value: SessionRecoveryMode) {
    await save({recoverSessions: value})
}

async function setLanguage(value: string) {
    await save({language: value})
}

// Channels come from the update server: public ones plus restricted ones the saved token grants.
const channels = ref<UpdateChannel[]>([])
const channelsLoading = ref(false)
const channelsError = ref<string>()
const channelItems = computed<SelectItem[]>(() => {
    const items: SelectItem[] = channels.value.map(c => ({
        value: c.name,
        label: c.name,
        icon: c.access === 'restricted' ? 'i-lucide-lock' : undefined,
    }))
    const current = config.value?.updateChannel
    if (current && !channels.value.some(c => c.name === current)) items.unshift({value: current, label: current})
    return items
})

async function loadChannels() {
    channelsLoading.value = true
    channelsError.value = undefined
    try {
        channels.value = await updaterClient.listChannels()
        // A channel the server no longer offers (e.g. token removed) would fail every check.
        const current = config.value?.updateChannel
        if (current && !channels.value.some(c => c.name === current)) await save({updateChannel: 'stable'})
    } catch (error) {
        channelsError.value = t('app.settings.updates.channel.loadFailed', {error: String(error)})
    } finally {
        channelsLoading.value = false
    }
}

async function setUpdateChannel(value: string) {
    await save({updateChannel: value})
}

// The token is write-only from the UI: it is stored in the OS keychain and never shown again.
const hasToken = ref(false)
const tokenDraft = ref('')
const tokenError = ref<string>()

async function setToken(token: string) {
    tokenError.value = undefined
    try {
        await updaterClient.setToken(token)
        hasToken.value = !!token.trim()
        tokenDraft.value = ''
        await loadChannels()
    } catch (error) {
        tokenError.value = String(error)
    }
}
</script>

<template>
    <SettingsScrollLayout :title="t('app.settings.general.title')" v-if="config" global-only>
        <div class="space-y-7">
            <SettingsSection :title="t('app.settings.general.startup')">
                <SettingsRow :label="t('app.settings.general.recovery.label')" :description="t('app.settings.general.recovery.description')" :info="t('app.settings.general.recovery.info')">
                    <USelect
                        :model-value="config.recoverSessions"
                        :aria-label="t('app.settings.general.recovery.label')"
                        :items="recoveryItems"
                        class="w-52"
                        @update:model-value="setRecovery($event as SessionRecoveryMode)"
                    />
                </SettingsRow>
                <SettingsRow :label="t('app.settings.general.keep.label')" :description="t(onMac() ? 'app.settings.general.keep.descriptionMac' : 'app.settings.general.keep.description')" :info="t('app.settings.general.keep.info')">
                    <USwitch :model-value="config.keepRunning" data-keep-running :aria-label="t('app.settings.general.keep.label')" @update:model-value="save({keepRunning: $event})"/>
                </SettingsRow>
                <SettingsRow :label="t('app.settings.general.login.label')" :description="t(config.keepRunning ? 'app.settings.general.login.descriptionKept' : 'app.settings.general.login.description')" :error="loginProblem">
                    <USwitch :model-value="login.on" data-open-at-login :disabled="login.problem === 'dev' || login.problem === 'moved'" :aria-label="t('app.settings.general.login.label')" @update:model-value="setLogin($event)"/>
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.general.language.title')">
                <SettingsRow :label="t('app.settings.general.language.label')" :description="t('app.settings.general.language.description')">
                    <USelect
                        :model-value="config.language"
                        :aria-label="t('app.settings.general.language.label')"
                        :items="languageItems"
                        class="w-52"
                        @update:model-value="setLanguage($event as string)"
                    />
                </SettingsRow>
            </SettingsSection>

            <SettingsSection :title="t('app.settings.updates.title')">
                <SettingsRow
                    :label="t('app.settings.updates.channel.label')"
                    :description="t('app.settings.updates.channel.description')"
                    :error="channelsError"
                >
                    <USelect
                        :model-value="config.updateChannel"
                        :aria-label="t('app.settings.updates.channel.label')"
                        :items="channelItems"
                        :loading="channelsLoading"
                        class="w-52"
                        @update:model-value="setUpdateChannel($event as string)"
                    />
                </SettingsRow>
                <SettingsRow
                    :label="t('app.settings.updates.token.label')"
                    :description="t(hasToken ? 'app.settings.updates.token.saved' : 'app.settings.updates.token.description')"
                    :info="t('app.settings.updates.token.info')"
                    :error="tokenError"
                >
                    <UButton v-if="hasToken" color="neutral" variant="soft" icon="i-lucide-trash-2" @click="setToken('')">
                        {{ t('app.settings.updates.token.remove') }}
                    </UButton>
                    <UFieldGroup v-else class="w-52">
                        <UInput v-model="tokenDraft" type="password" class="flex-1" :aria-label="t('app.settings.updates.token.label')" @keydown.enter="setToken(tokenDraft)"/>
                        <UButton color="neutral" variant="soft" :disabled="!tokenDraft.trim()" @click="setToken(tokenDraft)">
                            {{ t('app.settings.updates.token.save') }}
                        </UButton>
                    </UFieldGroup>
                </SettingsRow>
            </SettingsSection>
        </div>
    </SettingsScrollLayout>
</template>
