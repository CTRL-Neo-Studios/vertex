// Reka dismisses the entire menu on Escape. Its directional Back key closes just the
// submenu and focuses its trigger, including when the submenu opened on hover.
function backFromSubmenu(menu: HTMLElement): boolean {
    const expanded = menu.querySelector('[aria-haspopup=menu][aria-expanded=true]')?.getAttribute('aria-controls')
    const child = expanded && document.getElementById(expanded)
    if (child) return backFromSubmenu(child)
    const label = menu.getAttribute('aria-labelledby')
    if (!label || !document.getElementById(label)?.matches('[role=menuitem]')) return false
    menu.dispatchEvent(new KeyboardEvent('keydown', {key: menu.dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft', bubbles: true, cancelable: true}))
    return true
}

/** Shared Nuxt UI defaults, including overlays opened programmatically (no DialogTrigger). */
export function useOverlayFocus() {
    const invokers = new WeakMap<Element, HTMLElement>()

    function onOpenAutoFocus(event: Event) {
        const layer = event.target as HTMLElement
        let target = document.activeElement
        // A menu or palette can open a dialog before its own exit finishes.
        while (target instanceof HTMLElement) {
            const parent: Element | null = target.closest('[role=menu], [role=dialog][data-state=closed]')
            if (!parent) break
            const label = parent.matches('[role=menu]') && parent.getAttribute('aria-labelledby')
            target = invokers.get(parent) ?? (label ? document.getElementById(label) : null)
        }
        if (target instanceof HTMLElement && target !== document.body) invokers.set(layer, target)
        if (!layer.matches('[role=dialog]')) return
        // Nuxt UI inputs defer autofocus to a timer. Skip the header's Close button on the first frame.
        const field = layer.querySelector<HTMLElement>('input:is([type=text], [type=search], [type=password], [type=url], [type=number]):enabled, textarea:enabled')
        if (field) {
            field.focus({preventScroll: true})
            if (document.activeElement === field) event.preventDefault()
        }
    }

    function onCloseAutoFocus(event: Event) {
        const layer = event.target as HTMLElement
        if (!layer.contains(document.activeElement) && document.activeElement !== document.body) {
            event.preventDefault() // A new layer or a command already took focus.
            return
        }
        const target = invokers.get(layer)
        if (!target?.isConnected) return
        event.preventDefault()
        target.focus({preventScroll: true})
    }

    useEventListener(document, 'contextmenu', event => {
        const target = event.target
        if (event.defaultPrevented || !(target instanceof Element) || !target.closest('.vertex-context-trigger') || target.closest('.markdown-editor')) return
        target.closest<HTMLElement>('button, [role=treeitem], [tabindex]')?.focus({preventScroll: true})
    })
    // The browser's own menu (Back, Reload) has no place in the app. It stays where it helps: in fields and on selected
    // text, and with Alt while developing, for Inspect Element.
    useEventListener(window, 'contextmenu', event => {
        const target = event.target
        if (event.defaultPrevented || !(target instanceof Element) || (import.meta.dev && event.altKey)) return
        // A menu of ours looks whether the event is prevented a moment after it, then prevents it itself.
        if (target.closest('.vertex-context-trigger:not([data-disabled]), input, textarea, [contenteditable=true]')) return
        const selection = getSelection()
        if (selection && !selection.isCollapsed && selection.containsNode(target, true)) return
        event.preventDefault()
    })
    useEventListener(document, 'keydown', event => {
        const target = event.target
        if (event.defaultPrevented || event.isComposing || !(target instanceof HTMLElement)) return
        if (event.key === 'Escape') {
            const menu = target.closest<HTMLElement>('[role=menu]')
            if (menu && backFromSubmenu(menu)) {
                event.preventDefault()
                event.stopPropagation()
            }
            return
        }
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        if (event.ctrlKey || event.metaKey || event.altKey || target.isContentEditable || target.closest('input, textarea, select, .markdown-editor')) return
        const trigger = target.closest('.vertex-context-trigger:not([data-disabled])')
        if (!trigger) return
        event.preventDefault()
        const rect = target.getBoundingClientRect(), bounds = trigger.getBoundingClientRect()
        const clientX = (Math.max(rect.left, bounds.left) + Math.min(rect.right, bounds.right)) / 2
        const clientY = (Math.max(rect.top, bounds.top) + Math.min(rect.bottom, bounds.bottom)) / 2
        target.dispatchEvent(new MouseEvent('contextmenu', {button: 2, clientX, clientY, bubbles: true, cancelable: true}))
    })

    const content = {onOpenAutoFocus, onCloseAutoFocus}
    return {
        contextMenu: {class: 'vertex-context-trigger', content: {...content, collisionPadding: 8, sticky: 'always' as const}},
        modal: {content},
    }
}
