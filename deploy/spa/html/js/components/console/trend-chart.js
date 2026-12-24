
import {
    formatCost,
    formatNumber,
    formatShortDate,
    formatTokens
} from '../../format.js';

const METRICS = [
    { key: 'requests', label: '请求' },
    { key: 'tokens', label: 'Token' },
    { key: 'cost', label: '消费' }
];

export default {
    name: 'TrendChart',

    props: {
        points: { type: Array, default: () => [] },
        loading: { type: Boolean, default: false }
    },

    data() {
        return {
            metric: 'requests',
            metrics: METRICS
        };
    },

    computed: {
        currentMetric() {
            return METRICS.find((item) => item.key === this.metric) || METRICS[0];
        },

        values() {
            return (this.points || []).map((point) => this.valueOf(point));
        },

        maxValue() {
            const values = this.values;
            if (!values.length) {
                return 1;
            }
            return values.reduce((peak, value) => Math.max(peak, value), 0);
        },

        bars() {
            const length = (this.points || []).length;
            const labelStep = Math.max(1, Math.ceil(length / 7));

            return (this.points || []).map((point, index) => {
                const value = this.valueOf(point);
                const ratio = value > 0 ? (value / this.maxValue) * 100 : 0;
                return {
                    key: `${point.date || index}-${index}`,
                    value,
                    height: ratio > 0 ? Math.max(ratio, 1.5) : 0,
                    text: this.formatValue(value),
                    label: point.date?.length > 10 && length <= 24 ? point.date.slice(11, 16) : formatShortDate(point.date?.slice(0, 10)),
                    showLabel: index % labelStep === 0 || index === length - 1,
                    title: `${point.date || ''} ${this.currentMetric.label}：${this.formatValue(value)}`
                };
            });
        },

        totalValue() {
            return this.values.reduce((sum, value) => sum + value, 0);
        },

        totalText() {
            return this.formatValue(this.totalValue);
        },

        maxText() {
            return this.formatValue(this.maxValue);
        }
    },

    methods: {
        valueOf(point) {
            if (!point) {
                return 0;
            }
            if (this.metric === 'tokens') {
                return Number(point.total_tokens) || 0;
            }
            if (this.metric === 'cost') {
                return Number(point.actual_cost) || 0;
            }
            return Number(point.requests) || 0;
        },

        formatValue(value) {
            if (this.metric === 'cost') {
                return `$${formatCost(value)}`;
            }
            if (this.metric === 'tokens') {
                return formatTokens(value);
            }
            return formatNumber(value);
        }
    },

    template: `
        <div class="border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[var(--ink)] px-4 py-3">
                <div>
                    <p class="text-sm font-black uppercase tracking-[-0.01em]">用量趋势</p>
                    <p class="mt-0.5 font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--muted)]">合计 {{ totalText }}</p>
                </div>
                <div class="flex gap-1">
                    <button
                        v-for="item in metrics"
                        :key="item.key"
                        type="button"
                        @click="metric = item.key"
                        :aria-pressed="metric === item.key"
                        class="h-8 border-2 border-[var(--ink)] px-2.5 font-mono text-[10px] font-bold uppercase tracking-wider transition-colors"
                        :class="metric === item.key ? 'bg-[var(--ink)] text-[var(--paper)]' : 'bg-[var(--paper)] text-[var(--ink)] hover:bg-[var(--paper-deep)]'"
                    >
                        {{ item.label }}
                    </button>
                </div>
            </div>

            <div class="p-4">
                <div v-if="loading" class="flex h-48 items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">加载中…</div>
                <div v-else-if="!bars.length" class="flex h-48 items-center justify-center font-mono text-xs uppercase tracking-[0.2em] text-[var(--muted)]">暂无趋势数据</div>
                <template v-else>
                    <div class="flex items-center justify-between font-mono text-[10px] text-[var(--muted)]">
                        <span>峰值 {{ maxText }}</span>
                        <span>{{ currentMetric.label }}</span>
                    </div>

                    <div class="relative mt-2 h-48">
                        <div class="pointer-events-none absolute inset-0 flex flex-col justify-between">
                            <div v-for="line in 5" :key="line" class="border-t border-[var(--terminal-line)]"></div>
                        </div>

                        <div class="relative flex h-full items-end" :style="{ gap: bars.length > 64 ? '0' : '2px' }">
                            <div v-for="bar in bars" :key="bar.key" class="flex h-full flex-1 items-end" :title="bar.title">
                                <div
                                    class="w-full bg-[var(--accent)] transition-colors hover:bg-[var(--accent-bright)]"
                                    :style="{ height: bar.height + '%' }"
                                ></div>
                            </div>
                        </div>
                    </div>

                    <div class="mt-2 flex justify-between gap-1 font-mono text-[9px] text-[var(--muted)]">
                        <span v-for="bar in bars.filter(row => row.showLabel)" :key="'label-' + bar.key">{{ bar.label }}</span>
                    </div>
                </template>
            </div>
        </div>
    `
};
