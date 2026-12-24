
import {
    formatCost,
    formatNumber,
    formatTokens
} from '../../format.js?v=20261231';

export default {
    name: 'ModelBars',

    props: {
        models: { type: Array, default: () => [] },
        loading: { type: Boolean, default: false }
    },

    computed: {
        rows() {
            const items = (this.models || [])
                .map((item) => ({
                    model: item.model || '未知模型',
                    requests: Number(item.requests) || 0,
                    tokens: Number(item.total_tokens) || 0,
                    cost: Number(item.actual_cost) || 0
                }))
                .filter((item) => item.requests > 0 || item.tokens > 0 || item.cost > 0)
                .sort((left, right) => right.tokens - left.tokens);

            if (!items.length) {
                return [];
            }

            const top = items.slice(0, 5);
            const rest = items.slice(5);

            if (rest.length) {
                top.push(rest.reduce((sum, item) => ({
                    model: '其他',
                    requests: sum.requests + item.requests,
                    tokens: sum.tokens + item.tokens,
                    cost: sum.cost + item.cost
                }), { model: '其他', requests: 0, tokens: 0, cost: 0 }));
            }

            const maxTokens = Math.max.apply(null, top.map((item) => item.tokens).concat([1]));

            return top.map((item) => ({
                key: item.model,
                model: item.model,
                requestsText: formatNumber(item.requests),
                tokensText: formatTokens(item.tokens),
                costText: `$${formatCost(item.cost)}`,
                width: item.tokens > 0 ? Math.max((item.tokens / maxTokens) * 100, 3) : 0
            }));
        }
    },

    template: `
        <div class="border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-sm">
            <div class="border-b-2 border-[var(--ink)] px-4 py-3">
                <p class="text-sm font-black uppercase tracking-[-0.01em]">模型分布</p>
                <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">按 Token 排序 · Top 5</p>
            </div>

            <div class="p-4">
                <div v-if="loading" class="flex h-48 items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">加载中…</div>
                <div v-else-if="!rows.length" class="flex h-48 items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">暂无模型用量</div>
                <div v-else class="space-y-3">
                    <div v-for="row in rows" :key="row.key">
                        <div class="flex items-baseline justify-between gap-2">
                            <p class="truncate font-mono text-[11px] font-semibold" :title="row.model">{{ row.model }}</p>
                            <p class="shrink-0 font-mono text-[10px] text-[var(--muted)]">{{ row.requestsText }} 次 · {{ row.costText }}</p>
                        </div>
                        <div class="mt-1 flex items-center gap-2">
                            <div class="h-2.5 flex-1 border border-[var(--ink)] bg-[var(--paper-deep)]">
                                <div class="h-full bg-[var(--accent)]" :style="{ width: row.width + '%' }"></div>
                            </div>
                            <span class="w-12 shrink-0 text-right font-mono text-[10px] text-[var(--muted)]">{{ row.tokensText }}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `
};
