const label = 'whitespace-normal wrap-anywhere'
const motion = 'motion-reduce:animate-none!'
// Nuxt UI writes its own times in its classes; these are the theme's.
const quick = 'duration-(--vertex-pane-enter)'
const opens = (kind: 'collapsible' | 'accordion') => `data-[state=open]:animate-[${kind}-down_var(--vertex-pane-enter)_var(--vertex-pane-ease)] data-[state=closed]:animate-[${kind}-up_var(--vertex-pane-exit)_var(--vertex-pane-ease)]`
const choices = {itemLabel: label, itemDescription: label}
const menu = {slots: {
    ...choices,
    content: `max-w-[min(24rem,calc(100vw-1rem),var(--reka-popper-available-width,100vw))] ${motion}`,
    viewport: 'overscroll-contain divide-y-0 fade-edges',
    input: 'border-b-0',
}}
// Groups, headers and footers stand apart by space, not a line; what scrolls inside fades where it goes on.
const undivided = {virtualize: {false: {viewport: 'divide-y-0'}}}

export default defineAppConfig({
    ui: {
        colors: {
            primary: 'indigo',
            neutral: 'zinc'
        },
        contextMenu: menu,
        dropdownMenu: menu,
        accordion: {slots: {item: 'border-b-0', content: opens('accordion'), trailingIcon: quick}},
        collapsible: {slots: {content: opens('collapsible')}},
        navigationMenu: {slots: {linkTrailingIcon: quick}},
        switch: {slots: {base: quick, thumb: quick, icon: quick}},
        tabs: {slots: {indicator: quick}},
        tree: {slots: {linkTrailingIcon: quick}},
        toaster: {compoundVariants: [
            {position: ['top-left', 'top-center', 'top-right'], class: {base: 'data-[state=open]:animate-[toast-slide-in-from-top_var(--vertex-pane-enter)_ease-out]'}},
            {position: ['bottom-left', 'bottom-center', 'bottom-right'], class: {base: 'data-[state=open]:animate-[toast-slide-in-from-bottom_var(--vertex-pane-enter)_ease-out]'}},
        ]},
        commandPalette: {slots: {...choices, label, root: 'divide-y-0', viewport: 'overscroll-contain fade-edges'}, variants: undivided},
        select: {slots: {...choices, content: `max-w-[calc(100vw-1rem)] ${motion}`, viewport: 'divide-y-0 fade-edges'}},
        selectMenu: {slots: {...choices, content: `max-w-[calc(100vw-1rem)] ${motion}`, input: 'border-b-0', viewport: 'fade-edges'}, variants: undivided},
        popover: {slots: {content: `max-w-[calc(100vw-1rem)] max-h-(--reka-popover-content-available-height) overflow-auto overscroll-contain ${motion}`}},
        modal: {slots: {
            wrapper: 'min-w-0 pe-8 wrap-anywhere',
            header: 'shrink-0 max-h-[35dvh] overflow-y-auto',
            body: 'overscroll-contain wrap-anywhere pt-1 sm:pt-1 pb-4 sm:pb-4 fade-edges',
            footer: 'shrink-0 flex-wrap pt-2 [&>div]:flex-wrap [&_button]:whitespace-normal',
            content: `divide-y-0 ${motion}`,
            overlay: motion,
        }},
    },
    versioning: {
        version: '0.1.2-cf2d4438'
    }
})