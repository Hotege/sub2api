
export default {
    name: 'StatCard',

    props: {
        label: { type: String, required: true },
        value: { type: [String, Number], default: '—' },
        hint: { type: String, default: '' },
        unit: { type: String, default: '' },
        tone: { type: String, default: 'default' },
        loading: { type: Boolean, default: false }
    },

    computed: {
        valueClass() {
            if (this.tone === 'accent') {
                return 'text-[var(--accent)]';
            }
            if (this.tone === 'danger') {
                return 'text-[var(--danger)]';
            }
            return 'text-[var(--ink)]';
        }
    },

    template: `
        <div class="border-2 border-[var(--ink)] bg-[var(--paper)] p-4 shadow-ink-sm">
            <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">{{ label }}</p>
            <p class="mt-2 flex items-baseline gap-1.5">
                <span class="truncate text-2xl font-black tracking-[-0.02em]" :class="valueClass" :title="String(value)">{{ loading ? '—' : value }}</span>
                <span v-if="unit" class="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">{{ unit }}</span>
            </p>
            <p class="mt-1 truncate text-[11px] text-[var(--muted)]" :title="hint">{{ hint }}</p>
        </div>
    `
};
