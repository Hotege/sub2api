
export default {
    name: 'ConsolePanel',

    props: {
        title: { type: String, required: true },
        subtitle: { type: String, default: '' }
    },

    template: `
        <div class="border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-sm">
            <div class="flex flex-wrap items-start justify-between gap-3 border-b-2 border-[var(--ink)] px-4 py-3">
                <div class="min-w-0">
                    <p class="text-sm font-black uppercase tracking-[-0.01em]">{{ title }}</p>
                    <p v-if="subtitle" class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">{{ subtitle }}</p>
                </div>
                <slot name="actions"></slot>
            </div>
            <div class="p-4">
                <slot></slot>
            </div>
        </div>
    `
};
