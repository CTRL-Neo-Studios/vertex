import {ChatError} from "./client";

/** What went wrong, in words: chat's own errors carry a text's key or a code. Also outside a component's setup. */
export function useErrorText() {
    const {t, te} = useNuxtApp().$i18n
    return (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        if (message === ChatError.locked) return t('plugins.chat.vault.unlockTitle')
        return te(message) ? t(message) : message
    }
}

/** Toasts as the app's own look: an error, a warning, a success. */
export function useNotify() {
    const toast = useToast()
    const add = (color: 'error' | 'warning' | 'success', icon: string) => (title: string, description?: string) =>
        toast.add({title, description, color, icon})
    return {
        error: add('error', 'i-lucide-circle-alert'),
        warning: add('warning', 'i-lucide-triangle-alert'),
        success: add('success', 'i-lucide-circle-check'),
    }
}
