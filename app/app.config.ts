const label = 'whitespace-normal wrap-anywhere'
const choices = {itemLabel: label, itemDescription: label}
const menu = {slots: {
    ...choices,
    content: 'max-w-[min(24rem,calc(100vw-1rem),var(--reka-popper-available-width,100vw))]',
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
        // A path or an address is one long word: cut off without this.
        alert: {slots: {wrapper: 'wrap-anywhere'}},
        toast: {slots: {wrapper: 'wrap-anywhere'}},
        accordion: {slots: {item: 'border-b-0'}},
        commandPalette: {slots: {...choices, label, root: 'divide-y-0', viewport: 'overscroll-contain fade-edges'}, variants: undivided},
        select: {slots: {...choices, content: 'max-w-[calc(100vw-1rem)]', viewport: 'divide-y-0 fade-edges'}},
        selectMenu: {slots: {...choices, content: 'max-w-[calc(100vw-1rem)]', input: 'border-b-0', viewport: 'fade-edges'}, variants: undivided},
        popover: {slots: {content: 'max-w-[calc(100vw-1rem)] max-h-(--reka-popover-content-available-height) overflow-auto overscroll-contain'}},
        modal: {slots: {
            wrapper: 'min-w-0 pe-8 wrap-anywhere',
            header: 'shrink-0 max-h-[35dvh] overflow-y-auto',
            body: 'overscroll-contain wrap-anywhere pt-1 sm:pt-1 pb-4 sm:pb-4 fade-edges',
            footer: 'shrink-0 flex-wrap pt-2 [&>div]:flex-wrap [&_button]:whitespace-normal',
            content: 'divide-y-0',
        }},
    },
    versioning: {
        version: '0.1.2-cf2d4438'
    }
})