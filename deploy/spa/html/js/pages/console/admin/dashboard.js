import { dashboardAPI } from '../../../api/admin/dashboard.js';
import { daysAgoDateKey, formatCost, formatDateTime, formatDuration, formatMoney, formatNumber, formatTokens } from '../../../format.js';
import StatCard from '../../../components/console/stat-card.js';
import TrendChart from '../../../components/console/trend-chart.js';
import ModelBars from '../../../components/console/model-bars.js';

const money = value => value == null ? '—' : '$' + formatCost(value);
const columns = [
    { key: 'requests', label: '请求', format: formatNumber },
    { key: 'total_tokens', label: 'Token', format: formatNumber },
    { key: 'cost', label: '标准费用', format: money },
    { key: 'actual_cost', label: '实际扣费', format: money },
    { key: 'account_cost', label: '账号成本', format: money }
];

export default {
    name: 'AdminDashboard',
    components: { StatCard, TrendChart, ModelBars },
    data() {
        return {
            start: daysAgoDateKey(6), end: daysAgoDateKey(0), granularity: 'day',
            snapshot: null, ranking: [], loading: false, error: '', rankError: '', request: null,
            tab: 'ranking', tabs: [{ label: '用户消费排行', value: 'ranking' }, { label: '分组用量', value: 'groups' }, { label: '模型用量', value: 'models' }],
            drill: null, drillRequest: null, drillColumns: [{ key: 'email', label: '用户' }, ...columns]
        };
    },
    computed: {
        stats() { return this.snapshot?.stats || {}; },
        cards() {
            const s = this.stats;
            return [
                ['用户总数', formatNumber(s.total_users), `今日新增 ${s.today_new_users} · 活跃 ${s.active_users}`],
                ['账号总数', formatNumber(s.total_accounts), `正常 ${s.normal_accounts} · 异常 ${s.error_accounts} · 限流 ${s.ratelimit_accounts}`, s.error_accounts ? 'danger' : ''],
                ['API 密钥', formatNumber(s.total_api_keys), `启用 ${s.active_api_keys}`],
                ['平均响应', formatDuration(s.average_duration_ms), `近 5 分钟 ${s.rpm} RPM · ${formatTokens(s.tpm)} TPM`],
                ['今日请求', formatNumber(s.today_requests), `累计 ${formatNumber(s.total_requests)}`],
                ['今日 Token', formatTokens(s.today_tokens), `累计 ${formatTokens(s.total_tokens)}`],
                ['今日实际扣费', '$' + formatMoney(s.today_actual_cost), `累计 $${formatMoney(s.total_actual_cost)}`, 'accent'],
                ['今日账号成本', '$' + formatMoney(s.today_account_cost), `累计 $${formatMoney(s.total_account_cost)}`]
            ];
        },
        columns() {
            if (this.tab === 'ranking') return [
                { key: 'email', label: '用户', format: (v, row) => v || row.username || '#' + row.user_id },
                columns[0], { key: 'tokens', label: 'Token', format: formatNumber }, columns[3]
            ];
            const first = this.tab === 'groups' ? { key: 'group_name', label: '分组' } : { key: 'model', label: '模型' };
            return [first, ...columns];
        },
        rows() { return this.tab === 'ranking' ? this.ranking : this.snapshot?.[this.tab] || []; }
    },
    mounted() { this.load(); },
    beforeUnmount() { this.request?.abort(); this.drillRequest?.abort(); },
    methods: {
        time: formatDateTime,
        async load() {
            if (!this.start || !this.end || this.start > this.end) return this.$toast('请检查日期范围', 'error');
            const days = (Date.parse(this.end) - Date.parse(this.start)) / 86400000 + 1;
            if (days > (this.granularity === 'hour' ? 31 : 366)) return this.$toast('按小时最多查询 31 天，按日最多查询 366 天', 'error');
            this.request?.abort();
            const controller = this.request = new AbortController();
            const options = { signal: controller.signal };
            const range = { start_date: this.start, end_date: this.end };
            this.loading = true;
            this.error = this.rankError = '';
            const [snapshot, ranking] = await Promise.allSettled([
                dashboardAPI.snapshot({ ...range, granularity: this.granularity }, options),
                dashboardAPI.ranking({ ...range, limit: 20 }, options)
            ]);
            if (controller.signal.aborted) return;
            this.loading = false;
            if (snapshot.status === 'rejected') this.error = snapshot.reason.message;
            else this.snapshot = { ...snapshot.value, ...range };
            if (ranking.status === 'rejected') this.rankError = ranking.reason.message;
            this.ranking = ranking.value?.ranking || [];
        },
        logLink(user_id) {
            const { start_date, end_date } = this.snapshot;
            return { path: '/console/admin/usage', query: { start_date, end_date, user_id } };
        },
        async inspect(row) {
            this.closeDrill();
            const controller = this.drillRequest = new AbortController();
            const { start_date, end_date } = this.snapshot;
            this.drill = { row, loading: true, rows: [], error: '' };
            try {
                const result = await dashboardAPI.breakdown({ start_date, end_date, group_id: row.group_id, model: row.model, limit: 50 }, { signal: controller.signal });
                if (!controller.signal.aborted) this.drill.rows = result.users || [];
            } catch (err) {
                if (!controller.signal.aborted) this.drill.error = err.message;
            } finally {
                if (!controller.signal.aborted) this.drill.loading = false;
            }
        },
        closeDrill() { this.drillRequest?.abort(); this.drill = null; }
    },
    template: `
        <section class="c-stack">
            <page-header title="管理仪表盘" description="全站累计及今日指标 · 下方图表按所选区间统计">
                <button class="c-btn" :disabled="loading" @click="load">刷新</button>
            </page-header>
            <div class="c-grid" v-if="snapshot">
                <stat-card v-for="card in cards" :key="card[0]" :label="card[0]" :value="card[1]" :hint="card[2]" :tone="card[3]"/>
            </div>
            <p class="c-muted" v-if="snapshot">更新于 {{ time(stats.stats_updated_at || snapshot.generated_at) }} <span class="c-error" v-if="stats.stats_stale">统计已过期，正在等待更新。</span></p>
            <div class="c-card c-row">
                <date-range v-model:start="start" v-model:end="end" @change="load"/>
                <select v-model="granularity" aria-label="统计粒度" @change="load"><option value="day">按日</option><option value="hour">按小时</option></select>
                <button class="c-btn primary" @click="load" :disabled="loading">查询</button>
            </div>
            <empty-state v-if="error || loading" :error="error" :loading="loading" @retry="load"/>
            <template v-else-if="snapshot">
                <p class="c-muted">{{ snapshot.start_date }} 至 {{ snapshot.end_date }}</p>
                <trend-chart :points="snapshot.trend || []"/>
                <model-bars :models="snapshot.models || []"/>
                <c-tabs :items="tabs" v-model="tab"/>
                <empty-state v-if="tab === 'ranking' && rankError" :error="rankError" @retry="load"/>
                <data-table v-else :rows="rows" :columns="columns">
                    <template #actions="{ row }">
                        <router-link v-if="tab === 'ranking'" class="c-btn small" :to="logLink(row.user_id)">查看记录</router-link>
                        <button v-else-if="row.model || row.group_id" class="c-btn small" @click="inspect(row)">用户排行</button>
                    </template>
                </data-table>
            </template>
            <c-modal v-if="drill" :title="(drill.row.model || drill.row.group_name) + ' · 用户排行 Top 50'" @close="closeDrill">
                <empty-state v-if="drill.error" :error="drill.error" @retry="inspect(drill.row)"/>
                <data-table v-else :loading="drill.loading" :rows="drill.rows" :columns="drillColumns"/>
            </c-modal>
        </section>`
};
