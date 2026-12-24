import { readAuthSession } from '../../auth.js?v=20261226';
import { findNavItem } from '../../console-nav.js?v=20261235';

export default {
    name: 'ConsoleAdminPlaceholder',

    computed: {
        item() {
            return findNavItem(this.$route ? this.$route.path : '');
        },

        title() {
            return this.item ? this.item.label : '管理模块';
        },

        legacyPath() {
            return this.item && this.item.legacy ? this.item.legacy : '';
        },

        isAdmin() {
            const session = readAuthSession();
            return Boolean(session && session.user && session.user.role === 'admin');
        }
    },

    template: `
        <section v-if="!isAdmin" class="border-2 border-[var(--danger)] bg-[var(--danger-soft)] p-5 text-sm text-[var(--danger)]">
            此管理页面仅对管理员开放。
        </section>
        <section v-else>
            <header class="mb-5 flex flex-wrap items-end justify-between gap-3 border-b-2 border-[var(--ink)] pb-4">
                <div>
                    <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">admin / placeholder</p>
                    <h1 class="mt-1 text-2xl font-black uppercase tracking-[-0.02em] sm:text-3xl">{{ title }}</h1>
                    <p class="mt-1 text-sm text-[var(--muted)]">管理员专属界面当前保留为占位页。</p>
                </div>
                <span class="border-2 border-[var(--ink)] bg-[var(--acid)] px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider">admin only</span>
            </header>
            <div class="border-2 border-[var(--ink)] bg-[var(--paper)] p-5 shadow-ink-sm">
                <p class="font-black">管理员界面待接入</p>
                <p class="mt-2 text-sm text-[var(--muted)]">此页面不会发起管理 API 请求或修改数据。</p>
                <p v-if="legacyPath" class="mt-3 font-mono text-xs">原前端路径：{{ legacyPath }}</p>
            </div>
        </section>
    `
};
