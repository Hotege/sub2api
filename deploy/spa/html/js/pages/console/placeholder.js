import { findNavItem } from '../../console-nav.js?v=20261235';

export default {
    name: 'ConsolePlaceholder',

    computed: {
        item() {
            return findNavItem(this.$route ? this.$route.path : '/console');
        },

        title() {
            return this.item ? this.item.label : '仪表盘';
        }
    },

    template: `
        <section>
            <header class="mb-5 border-b-2 border-[var(--ink)] pb-4">
                <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">console</p>
                <h1 class="mt-1 text-2xl font-black uppercase tracking-[-0.02em] sm:text-3xl">{{ title }}</h1>
                <p class="mt-1 text-sm text-[var(--muted)]">控制台入口已恢复；此轻量页面模块待重新接入。</p>
            </header>
            <div class="border-2 border-[var(--ink)] bg-[var(--paper)] p-5 shadow-ink-sm">
                <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">page placeholder</p>
                <p class="mt-2 text-sm">你可以继续使用侧边栏访问其他控制台入口。</p>
            </div>
        </section>
    `
};
