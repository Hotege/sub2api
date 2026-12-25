import { userAPI, userPage } from '../../api/user.js';
import { quotaBalance } from '../../api/payment.js';
import { formatDateTime, formatDuration, formatNumber } from '../../format.js';
import StatCard from '../../components/console/stat-card.js';

const labels = { operational: '正常', degraded: '降级', failed: '失败', error: '错误', unknown: '未知', healthy: '健康', warning: '警告', critical: '异常' };
const percent = n => Number.isFinite(n) ? `${n.toFixed(2)}%` : '—';
const ratio = n => n == null ? '—' : percent(n * 100);
const success = metrics => metrics?.error_rate != null && metrics?.request_count !== 0 ? ratio(1 - metrics.error_rate) : '—';
const filters = () => ({ range: '24h', platform: '', group_id: '', model: '' });
const v1Columns = [
    { key: 'model', label: '模型' }, { key: 'latest_status', label: '状态', format: value => labels[value] || value },
    { key: 'latest_latency_ms', label: '延迟', format: formatDuration },
    ...[7, 15, 30].map(days => ({ key: `availability_${days}d`, label: `${days} 天可用率`, format: percent }))
];
const metricColumns = [
    { key: 'health', label: '健康状态', format: v => labels[v?.overall] || '—' },
    { key: 'success', label: '成功率', format: (_, row) => success(row.metrics) },
    { key: 'metrics.ttft.p50_ms', label: '首字 P50', format: formatDuration },
    { key: 'metrics.duration.p95_ms', label: '耗时 P95', format: formatDuration },
    { key: 'metrics.cache_rate', label: '缓存命中', format: ratio }
];

export default {
    name: 'ChannelStatus', mixins: [userPage], components: { StatCard },
    data: () => ({
        labels, v1Columns, items: [], detail: null, snapshot: null, dimensions: {}, filters: filters(),
        view: 'trend', groupBy: 'platform_group', selected: null
    }),
    computed: {
        settings() { return this.consoleState.settings; },
        v2() { return this.settings.channel_monitor_mode === 'v2'; },
        throughput() { return !this.settings.channel_monitor_hide_throughput; },
        tabs() {
            const tabs = [
                { label: '趋势', value: 'trend' }, { label: '平台矩阵', value: 'matrix' },
                { label: '模型', value: 'models' }, { label: '错误分类', value: 'errors' }
            ];
            if (!this.settings.channel_monitor_hide_user_ranking) tabs.push({ label: '用户排行', value: 'users' });
            return tabs;
        },
        columns() {
            if (this.view === 'errors') return [
                { key: 'category', label: '分类' }, { key: 'count', label: '次数' }, { key: 'rate', label: '占比', format: ratio }, { key: 'ignored', label: '已忽略' }
            ];
            const group = {
                trend: [{ key: 'bucket_start', label: '时间', format: formatDateTime }],
                users: [{ key: 'rank', label: '排名' }, { key: 'display_label', label: '用户' }],
                models: [{ key: 'platform', label: '平台' }, { key: 'model', label: '模型' }],
                matrix: [{ key: 'platform', label: '平台 / 分组 / 模型', format: (_, r) => [r.platform, r.group_name, r.model].filter(Boolean).join(' · ') }]
            };
            const extra = this.throughput ? [{ key: 'metrics.rpm', label: 'RPM', format: formatNumber }, { key: 'metrics.tpm', label: 'TPM', format: formatNumber }] : [];
            return [...group[this.view], ...metricColumns.filter(c => c.key !== 'health' || this.view !== 'users'), ...extra];
        }
    },
    created() { this.load(); },
    methods: {
        ratio, percent, success, quotaBalance, duration: formatDuration, time: formatDateTime, count: formatNumber,
        inspect(item) {
            this.run(opts => userAPI.status(item.id, opts), detail => { this.detail = detail; });
        },
        reset() { this.filters = filters(); this.load(); },
        load() {
            this.selected = null;
            this.read(async opts => {
                if (!this.v2) return { items: (await userAPI.monitors(null, opts)).items || [] };
                const params = { ...this.filters };
                const view = this.view;
                const [snapshot, dimensions, data] = await Promise.all([
                    userAPI.monitorV2('snapshot', params, opts),
                    userAPI.monitorV2('dimensions', { range: params.range }, opts),
                    view === 'trend' ? null : userAPI.monitorV2(view, view === 'matrix' ? { ...params, group_by: this.groupBy } : params, opts)
                ]);
                return { snapshot, dimensions, items: (view === 'trend' ? snapshot.trend : data.items) || [] };
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="渠道状态" :description="v2 ? '实际请求的聚合健康指标' : '主动探测的可用率和延迟'">
                <button class="c-btn" @click="load" :disabled="loading">刷新</button>
            </page-header>
            <template v-if="v2">
                <form class="c-card c-row" @submit.prevent="load">
                    <select aria-label="统计周期" v-model="filters.range"><option value="90m">90 分钟</option><option value="24h">24 小时</option><option value="7d">7 天</option><option value="30d">30 天</option></select>
                    <select aria-label="平台" v-model="filters.platform"><option value="">全部平台</option><option v-for="p in dimensions.platforms" :value="p.value" :key="p.value">{{ p.label }}</option></select>
                    <select aria-label="分组" v-model="filters.group_id"><option value="">全部分组</option><option v-for="g in dimensions.groups" :value="g.id" :key="g.id">{{ g.name }}</option></select>
                    <select aria-label="模型" v-model="filters.model"><option value="">全部模型</option><option v-for="m in dimensions.models" :value="m.value" :key="m.platform + m.value">{{ m.label }}</option></select>
                    <button class="c-btn primary">查询</button><button type="button" class="c-btn" @click="reset">重置</button>
                </form>
                <c-tabs v-model="view" :items="tabs" @change="load" />
                <div v-if="view === 'matrix'" class="c-row"><label>聚合方式 <select v-model="groupBy" @change="load">
                    <option value="platform">平台</option><option value="platform_group">平台与分组</option>
                    <option value="platform_model">平台与模型</option><option value="platform_group_model">平台、分组与模型</option>
                </select></label></div>
            </template>
            <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="load" />
            <template v-else-if="v2 && snapshot">
                <div class="c-grid">
                    <stat-card label="成功率" :value="success(snapshot.metrics)" :hint="labels[snapshot.health?.overall]" />
                    <stat-card label="首字延迟 P50" :value="duration(snapshot.metrics.ttft?.p50_ms)" :hint="'P95 ' + duration(snapshot.metrics.ttft?.p95_ms)" />
                    <stat-card label="缓存命中" :value="ratio(snapshot.metrics.cache_rate)" />
                    <stat-card v-if="throughput" label="RPM" :value="count(snapshot.metrics.rpm)" :hint="'TPM ' + count(snapshot.metrics.tpm)" />
                </div>
                <p class="c-muted">数据截至 {{ time(snapshot.coverage?.data_through) }} <span v-if="snapshot.coverage?.bootstrap?.active">· 正在汇总 {{ percent(snapshot.coverage.bootstrap.progress_percent) }}</span></p>
                <data-table :columns="columns" :rows="items">
                    <template v-if="view==='matrix' || view==='errors'" #actions="{row}"><button class="c-btn small" @click="selected=row">明细</button></template>
                </data-table>
                <c-modal v-if="selected" title="统计明细" @close="selected=null">
                    <data-table v-if="view==='errors'" :rows="selected.details || []" :columns="[{key:'platform',label:'平台'},{key:'model',label:'模型'},{key:'status_code',label:'状态码'},{key:'message',label:'错误'},{key:'count',label:'次数'}]" />
                    <div v-else class="c-stack"><p v-for="b in selected.buckets" :key="b.bucket_start">{{ time(b.bucket_start) }} · {{ labels[b.health?.overall] }} · 成功率 {{ success(b.metrics) }}</p></div>
                </c-modal>
            </template>
            <template v-else>
                <empty-state v-if="!items.length" />
                <article v-for="row in items" :key="row.id" class="c-card c-stack">
                    <div class="c-row"><h2 class="text-lg font-bold">{{ row.name }}</h2> {{ row.provider }} · {{ row.group_name }}
                        <button class="c-btn small" @click="inspect(row)" :disabled="busy">历史可用率</button></div>
                    <div class="c-row"><code>{{ row.primary_model }}</code><status-badge :status="row.primary_status==='operational' ? 'active' : row.primary_status" :label="labels[row.primary_status]" />
                        {{ duration(row.primary_latency_ms) }} · 近 7 天 {{ percent(row.availability_7d) }}</div>
                    <div class="flex gap-0.5" v-if="row.timeline?.length"><span v-for="(p,i) in row.timeline" :key="i" class="h-6 flex-1" :style="{background: p.status === 'operational' ? 'var(--accent)' : p.status === 'degraded' ? 'var(--acid)' : 'var(--danger)'}" :title="time(p.checked_at) + ' · ' + labels[p.status] + ' · ' + duration(p.latency_ms)"></span></div>
                    <p v-for="m in row.extra_models" :key="m.model">{{ m.model }} · {{ labels[m.status] }} · {{ duration(m.latency_ms) }}</p>
                    <div v-if="settings.channel_monitor_show_quota && row.latest_quota?.success">
                        <p v-if="row.latest_quota.balance != null">余额 {{ quotaBalance(row.latest_quota) }}</p>
                        <p v-for="(q,i) in row.latest_quota.tiers" :key="i">{{ q.window }} {{ q.label }} 已用 {{ percent(q.used_percent) }}</p>
                    </div>
                </article>
                <c-modal v-if="detail" :title="detail.name" @close="detail=null"><data-table :rows="detail.models || []" :columns="v1Columns" /></c-modal>
            </template>
        </section>`
};
