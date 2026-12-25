
import { formatMoney } from '../../format.js?v=20261231';

export default {
    name: 'ConsoleSidebar',

    props: {
        items: { type: Array, default: () => [] },
        adminItems: { type: Array, default: () => [] },
        isAdmin: { type: Boolean, default: false },
        currentPath: { type: String, default: '' },
        siteName: { type: String, default: 'SPA' },
        version: { type: String, default: '' },
        balance: { type: [Number, String], default: null },
        stagger: { type: Boolean, default: false }
    },

    emits: ['navigate'],

    data() {
        return {
            // Manual expand/collapse overrides for groups; an empty map means
            // groups follow the active route.
            expanded: {}
        };
    },

    computed: {
        balanceText() {
            if (this.balance === null || this.balance === undefined || this.balance === '') {
                return '';
            }
            return `¥${formatMoney(this.balance)}`;
        },

        rows() {
            const rows = [];

            if (this.isAdmin && this.adminItems.length) {
                rows.push({ type: 'title', key: 'section-admin', label: '管理' });
                this.buildRows(this.adminItems).forEach((row) => rows.push(row));
                if (this.items.length) rows.push({ type: 'title', key: 'section-account', label: '我的账户' });
            }

            this.buildRows(this.items).forEach((row) => rows.push(row));

            return rows;
        }
    },

    watch: {
        currentPath() {
            // Let groups re-follow the active route after navigation.
            this.expanded = {};
        }
    },

    methods: {
        isActive(item) {
            const path = this.currentPath || '';
            if (!item) {
                return false;
            }
            if (item.path === '/console') {
                return path === '/console' || path === '/console/';
            }
            return path === item.path || path.indexOf(item.path + '/') === 0;
        },

        groupActive(item) {
            const children = item.children || [];
            for (let i = 0; i < children.length; i += 1) {
                if (this.isActive(children[i])) {
                    return true;
                }
            }
            return false;
        },

        isGroupOpen(item) {
            if (Object.prototype.hasOwnProperty.call(this.expanded, item.path)) {
                return this.expanded[item.path];
            }
            return this.groupActive(item);
        },

        toggleGroup(row) {
            const next = Object.assign({}, this.expanded);
            next[row.key] = !row.open;
            this.expanded = next;
        },

        buildRows(items) {
            const rows = [];

            (items || []).forEach((item) => {
                if (item.children && item.children.length) {
                    const open = this.isGroupOpen(item);
                    rows.push({
                        type: 'group',
                        key: item.path,
                        label: item.label,
                        icon: item.icon,
                        open: open,
                        active: this.groupActive(item),
                        depth: 0
                    });

                    if (open) {
                        item.children.forEach((child) => {
                            rows.push({
                                type: 'link',
                                key: child.path,
                                path: child.path,
                                label: child.label,
                                icon: child.icon,
                                active: this.isActive(child),
                                depth: 1
                            });
                        });
                    }
                    return;
                }

                rows.push({
                    type: 'link',
                    key: item.path,
                    path: item.path,
                    label: item.label,
                    icon: item.icon,
                    active: this.isActive(item),
                    depth: 0
                });
            });

            return rows;
        },

        rowClass(row) {
            const base = 'flex w-full items-center gap-2.5 border-2 border-[var(--ink)] px-2.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider transition-colors';
            const indent = row.depth ? ' ml-3 w-auto' : '';

            if (row.active) {
                return `${base}${indent} bg-[var(--ink)] text-[var(--paper)]`;
            }
            return `${base}${indent} bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-deep)]`;
        },

        rowStyle(index) {
            if (!this.stagger) {
                return null;
            }
            return { transitionDelay: `${index * 18}ms` };
        }
    },

    template: `
        <nav class="flex min-h-full flex-col" aria-label="控制台导航">
            <p class="px-2 pb-2 font-mono text-[9px] font-semibold uppercase tracking-[0.25em] text-[var(--muted)]">console</p>

            <div class="space-y-1">
                <template v-for="(row, index) in rows" :key="row.key">
                    <p
                        v-if="row.type === 'title'"
                        class="px-2 pb-1 pt-3 font-mono text-[9px] font-semibold uppercase tracking-[0.25em] text-[var(--muted)]"
                    >
                        {{ row.label }}
                    </p>

                    <button
                        v-else-if="row.type === 'group'"
                        type="button"
                        class="console-nav-item"
                        :class="rowClass(row)"
                        :style="rowStyle(index)"
                        :aria-expanded="row.open ? 'true' : 'false'"
                        @click="toggleGroup(row)"
                    >
                        <svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6">
                            <path stroke-linecap="round" stroke-linejoin="round" :d="row.icon" />
                        </svg>
                        <span class="min-w-0 flex-1 truncate text-left">{{ row.label }}</span>
                        <svg
                            class="h-3 w-3 shrink-0 transition-transform duration-200"
                            :class="{ 'rotate-180': row.open }"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            stroke-width="2"
                        >
                            <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                        </svg>
                    </button>

                    <router-link
                        v-else
                        :to="row.path"
                        class="console-nav-item"
                        :class="rowClass(row)"
                        :style="rowStyle(index)"
                        @click="$emit('navigate', row.path)"
                    >
                        <svg class="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6">
                            <path stroke-linecap="round" stroke-linejoin="round" :d="row.icon" />
                        </svg>
                        <span class="truncate">{{ row.label }}</span>
                    </router-link>
                </template>
            </div>

            <div class="mt-auto space-y-2 border-t-2 border-[var(--ink)] px-2 pt-3">
                <router-link
                    to="/"
                    class="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--muted)] transition-colors hover:text-[var(--accent)]"
                >
                    <span>←</span>
                    <span>返回首页</span>
                </router-link>
                <p class="truncate text-xs font-black uppercase tracking-[-0.01em]">{{ siteName }}</p>
                <p v-if="version" class="font-mono text-[9px] uppercase tracking-[0.15em] text-[var(--muted)]">v{{ version }}</p>
                <p v-if="balanceText" class="font-mono text-[11px] text-[var(--muted)]">余额 <span class="font-bold text-[var(--accent)]">{{ balanceText }}</span></p>
            </div>
        </nav>
    `
};
