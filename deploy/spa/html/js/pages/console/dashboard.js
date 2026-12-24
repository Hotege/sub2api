import { usageAPI, userPage } from '../../api/user.js';
import { daysAgoDateKey, formatCost, formatDateTime, formatDuration, formatMoney, formatNumber, formatTokens } from '../../format.js';
import StatCard from '../../components/console/stat-card.js';
import TrendChart from '../../components/console/trend-chart.js';
import ModelBars from '../../components/console/model-bars.js';
import UsageTable from '../../components/console/usage-table.js';

export default {
    name: 'UserDashboard',
    mixins: [userPage],
    components: { StatCard, TrendChart, ModelBars, UsageTable },
    data: () => ({
        stats: null, chart: {}, recent: {}, announcements: [], quotas: [], warnings: [],
        start: daysAgoDateKey(6), end: daysAgoDateKey(0), granularity: 'day'
    }),
    computed: {
        quotaRows() {
            return this.quotas.flatMap(q => [['daily', '日'], ['weekly', '周'], ['monthly', '月']].map(([key, label]) => ({
                platform: q.platform, label, limit: q[key + '_limit_usd'], used: q[key + '_usage_usd'], resets: q[key + '_window_resets_at']
            })).filter(row => row.limit != null));
        },
        cards() {
            const s = this.stats;
            const u = this.consoleState.user;
            return [
                ['账户余额', '$' + formatMoney(u.balance), `冻结 $${formatMoney(u.frozen_balance)} · 并发 ${u.concurrency}`],
                ['可用密钥', `${s.active_api_keys} / ${s.total_api_keys}`, '已启用 / 全部'],
                ['今日请求', formatNumber(s.today_requests), `累计 ${formatNumber(s.total_requests)} 次`],
                ['今日 Token', formatTokens(s.today_tokens), `累计 ${formatTokens(s.total_tokens)}`],
                ['今日扣费', '$' + formatCost(s.today_actual_cost), `标准计费 $${formatCost(s.today_cost)}`],
                ['累计扣费', '$' + formatCost(s.total_actual_cost), `标准计费 $${formatCost(s.total_cost)}`],
                ['近 5 分钟 · RPM', formatNumber(s.rpm), `每分钟 ${formatTokens(s.tpm)} Token`],
                ['平均耗时', formatDuration(s.average_duration_ms), `今日输入 ${formatTokens(s.today_input_tokens)} · 输出 ${formatTokens(s.today_output_tokens)}`]
            ];
        }
    },
    created() { this.load(); },
    methods: {
        time: formatDateTime, cost: formatCost,
        async queryChart(options) {
            const params = { start_date: this.start, end_date: this.end };
            if (!this.start || !this.end || this.start > this.end) throw new Error('请选择完整的有效日期范围');
            const maxDays = this.granularity === 'hour' ? 31 : 366;
            if (Date.parse(this.end) - Date.parse(this.start) >= maxDays * 86400000) {
                throw new Error(`当前统计粒度最多显示 ${maxDays} 天，请缩短范围。`);
            }
            const [chart, recent] = await Promise.all([
                usageAPI.snapshot({ ...params, granularity: this.granularity }, options),
                usageAPI.list({ ...params, page: 1, page_size: 5 }, options)
            ]);
            return { chart, recent };
        },
        load() {
            return this.read(async options => {
                const warnings = [];
                const optional = label => error => { warnings.push(label + '：' + error.message); };
                const [stats, chartData, announcements, quotas] = await Promise.all([
                    usageAPI.dashboard(null, options), this.queryChart(options),
                    usageAPI.announcements(null, options).catch(optional('公告')),
                    usageAPI.quotas(null, options).catch(optional('平台限额')),
                    this.stats && this.consoleState.refreshProfile().catch(optional('账户信息'))
                ]);
                return { stats, ...chartData, announcements: announcements || [], quotas: quotas?.platform_quotas || [], warnings };
            });
        },
        changeRange() {
            this.read(this.queryChart);
        },
        markRead(item) {
            this.run(opts => usageAPI.markRead(item.id, opts), () => { item.read_at = new Date().toISOString(); });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="仪表盘" description="账户概览与调用趋势">
                <router-link class="c-btn primary" to="/console/keys">管理密钥</router-link>
                <button class="c-btn" @click="load" :disabled="loading">刷新</button>
            </page-header>
            <empty-state v-if="error || !stats" :loading="loading" :error="error" @retry="load" />
            <template v-if="stats">
                <p v-for="warning in warnings" :key="warning" class="c-error">{{ warning }}</p>
                <div v-if="announcements.length" class="c-card c-stack">
                    <h2 class="font-bold">公告 · {{ announcements.filter(a => !a.read_at).length }} 条未读</h2>
                    <details v-for="item in announcements" :key="item.id">
                        <summary class="cursor-pointer"><b v-if="!item.read_at" class="text-[var(--accent)]">● </b>{{ item.title }} <small>{{ time(item.created_at) }}</small></summary>
                        <p class="my-3 whitespace-pre-wrap break-words">{{ item.content }}</p>
                        <button class="c-btn small" v-if="!item.read_at" :disabled="busy" @click="markRead(item)">标为已读</button>
                    </details>
                </div>
                <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    <stat-card v-for="([label,value,hint],i) in cards" :key="label" :label="label" :value="value" :hint="hint" :tone="i === 0 ? 'accent' : 'default'" />
                </div>
                <details v-if="quotaRows.length" class="c-card">
                    <summary class="cursor-pointer font-bold">平台限额</summary>
                    <div v-for="q in quotaRows" :key="q.platform+q.label" class="mt-3">
                        {{ q.platform }} · {{ q.label }}额度 {{ '$' + cost(q.used) }} / {{ '$' + cost(q.limit) }}
                        <small v-if="q.resets">{{ time(q.resets) }} 重置</small>
                        <progress-bar :value="q.used" :max="q.limit" />
                    </div>
                </details>
                <form class="c-row" @submit.prevent="changeRange">
                    <date-range v-model:start="start" v-model:end="end" />
                    <select aria-label="统计粒度" v-model="granularity"><option value="day">按天</option><option value="hour">按小时</option></select>
                    <button class="c-btn" :disabled="loading">更新趋势</button>
                </form>
                <div class="grid gap-4 xl:grid-cols-2">
                    <trend-chart :points="chart.trend || []" :loading="loading" />
                    <model-bars :models="chart.models || []" :loading="loading" />
                </div>
                <usage-table compact :items="recent.items || []" :total="recent.total" :loading="loading" :can-expand="!consoleState.simpleMode" @show-all="$router.push('/console/usage')" />
            </template>
        </section>`
};
