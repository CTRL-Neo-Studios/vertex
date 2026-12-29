<script setup lang="ts">
import SessionOpening from "~/components/SessionOpening.vue";
import {useAppSessions} from "~/composables/app/useAppSessions";
import {useAppSessionRecovery} from "~/composables/app/useAppSessionRecovery";

const {currentAppSession, sessionsError} = useAppSessions()
const {redirectAppSessionWindowToEditSpace} = useAppSessionRecovery()
const {t} = useI18n()
const failure = ref('')

onMounted(async () => {
    const session = currentAppSession.value
    try {
        if (!session?.rootFileOrFolderAbsolutePath) failure.value = sessionsError.value || t('app.home.unavailable')
        else if (!await redirectAppSessionWindowToEditSpace(session)) failure.value = t('app.home.wrongKind')
    } catch (error) {
        failure.value = String(error)
    }
})
</script>

<template>
    <SessionOpening :failure/>
</template>