
export default {
    props: { brand: Object },
    template: `
        <footer class="border-t-2 border-[var(--accent)] bg-[var(--ink)] text-[var(--paper)]">
            <div class="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-6 py-6 sm:flex-row sm:flex-wrap lg:px-8">
                <!-- Brand -->
                <div class="flex max-w-full items-center gap-2.5">
                    <span class="h-2 w-2 shrink-0 bg-[var(--accent)]"></span>
                    <span class="text-sm font-black tracking-[-0.02em] text-[var(--paper)] [overflow-wrap:anywhere]">
                        {{ brand?.name || 'SPA' }}
                    </span>
                </div>
                <p v-if="brand?.contact" class="max-w-full whitespace-pre-wrap text-center text-xs [overflow-wrap:anywhere]">联系方式：{{ brand.contact }}</p>

                <!-- Copyright -->
                <p class="font-mono text-[11px] tracking-[0.08em] text-[var(--terminal-muted)]">
                    &copy; 2026
                    <span class="font-semibold text-[var(--paper)]">Hotege</span>.
                    All rights reserved.
                </p>
            </div>
        </footer>
    `
};
