import {listen} from '@tauri-apps/api/event'
import {readonly} from 'vue'
import {vertexInvoke} from '~/utils/vertexInvoke'

/** All windows start with stock styling until the kernel says saved styling is safe. */
export function useThemeRecovery() {
    const active = useState('theme.recovery', () => true)

    // Called once per webview. Subscribe before reading so a switch during startup isn't lost.
    async function initialize() {
        let latest = 0
        async function refresh() {
            // Other windows can emit events, so never take authority to restore CSS from a payload.
            const request = ++latest
            try {
                const stock = await vertexInvoke<boolean>('theme_recovery')
                if (request === latest) active.value = stock
            } catch (error) {
                if (request === latest) active.value = true
                console.error('[theme] could not read recovery state:', error)
            }
        }
        await listen('vertex://theme-recovery-changed', refresh)
        await refresh()
    }

    // The caller follows the same authoritative broadcast as every other window.
    const set = (stock: boolean): Promise<void> => vertexInvoke(stock ? 'use_stock_theme' : 'restore_theme')
    return {active: readonly(active), initialize, set}
}
