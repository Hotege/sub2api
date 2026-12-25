
import {
    formatCost,
    formatDateTime,
    formatDuration,
    formatNumber,
    formatTokens
} from '../../format.js';

export default {
    name: 'UsageTable',

    props: {
        items: { type: Array, default: () => [] },
        loading: { type: Boolean, default: false },
        loadingMore: { type: Boolean, default: false },
        compact: { type: Boolean, default: false },
        canExpand: { type: Boolean, default: true },
        total: { type: Number, default: 0 },
        hasMore: { type: Boolean, default: false }
    },

    emits: ['load-more', 'show-all'],

    methods: {
        cardTitle() {
            return this.compact ? '最近使用' : '使用记录';
        },

        modelName(log) {
            if (!log) {
                return '—';
            }
            return log.response_model || log.model || '—';
        },

        tokenTotal(log) {
            return (Number(log.input_tokens) || 0) + (Number(log.output_tokens) || 0);
        },

        cacheTotal(log) {
            return (Number(log.cache_creation_tokens) || 0) + (Number(log.cache_read_tokens) || 0);
        },

        money(value) {
            return `¥${formatCost(value)}`;
        },

        tokens(value) {
            return formatTokens(value);
        },

        count(value) {
            return formatNumber(value);
        },

        time(value) {
            return formatDateTime(value);
        },

        duration(value) {
            return formatDuration(value);
        }
    },

    template: `
        <div class="border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-sm">
            <div class="flex items-center justify-between gap-3 border-b-2 border-[var(--ink)] px-4 py-3">
                <div>
                    <p class="text-sm font-black uppercase tracking-[-0.01em]">{{ cardTitle() }}</p>
                    <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                        共 {{ count(total) }} 条<span v-if="compact"> · 显示最近 {{ count(items.length) }} 条</span>
                    </p>
                </div>
                <button
                    v-if="compact && canExpand"
                    type="button"
                    class="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--accent)] underline underline-offset-4"
                    @click="$emit('show-all')"
                >
                    查看全部
                </button>
            </div>

            <div v-if="loading" class="flex h-40 items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">加载中…</div>
            <div v-else-if="!items.length" class="flex h-40 flex-col items-center justify-center gap-1 px-4 text-center">
                <p class="font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">暂无使用记录</p>
                <p class="text-[11px] text-[var(--muted)]">开始调用 API 后，使用记录会显示在这里。</p>
            </div>

            <div v-else class="overflow-x-auto">
                <table class="w-full min-w-[640px] border-collapse text-left">
                    <thead>
                        <tr class="border-b-2 border-[var(--ink)] bg-[var(--paper-deep)] font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">
                            <th class="px-4 py-2 font-semibold">时间</th>
                            <th class="px-3 py-2 font-semibold">模型</th>
                            <template v-if="!compact">
                                <th class="px-3 py-2 text-right font-semibold">输入</th>
                                <th class="px-3 py-2 text-right font-semibold">输出</th>
                                <th class="px-3 py-2 text-right font-semibold">缓存</th>
                            </template>
                            <th class="px-3 py-2 text-right font-semibold">Token</th>
                            <th class="px-3 py-2 text-right font-semibold">费用</th>
                            <th v-if="!compact" class="px-4 py-2 text-right font-semibold">耗时</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr v-for="log in items" :key="log.id" class="border-b border-[var(--terminal-line)] last:border-b-0 hover:bg-[var(--paper-deep)]">
                            <td class="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[var(--muted)]">{{ time(log.created_at) }}</td>
                            <td class="max-w-[16rem] truncate px-3 py-2.5 font-mono text-[11px] font-semibold" :title="modelName(log)">{{ modelName(log) }}</td>
                            <template v-if="!compact">
                                <td class="px-3 py-2.5 text-right font-mono text-[11px]">{{ tokens(log.input_tokens) }}</td>
                                <td class="px-3 py-2.5 text-right font-mono text-[11px]">{{ tokens(log.output_tokens) }}</td>
                                <td class="px-3 py-2.5 text-right font-mono text-[11px]">{{ tokens(cacheTotal(log)) }}</td>
                            </template>
                            <td class="px-3 py-2.5 text-right font-mono text-[11px]">{{ tokens(tokenTotal(log)) }}</td>
                            <td class="px-3 py-2.5 text-right font-mono text-[11px] font-semibold" :title="'标准计费 ' + money(log.total_cost)">{{ money(log.actual_cost) }}</td>
                            <td v-if="!compact" class="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-[var(--muted)]">{{ duration(log.duration_ms) }}</td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <div v-if="!compact && hasMore" class="border-t-2 border-[var(--ink)] p-3">
                <button
                    type="button"
                    @click="$emit('load-more')"
                    :disabled="loadingMore"
                    class="inline-flex h-10 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-4 font-mono text-xs font-bold uppercase tracking-wider transition-colors hover:bg-[var(--paper-deep)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {{ loadingMore ? '加载中…' : '加载更多' }}
                </button>
            </div>
        </div>
    `
};
