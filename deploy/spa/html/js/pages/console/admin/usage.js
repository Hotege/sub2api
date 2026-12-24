import { usageAPI } from '../../../api/admin/usage.js';
import { dashboardAPI } from '../../../api/admin/dashboard.js';
import { opsAPI } from '../../../api/admin/ops.js';
import { daysAgoDateKey, formatDateTime, formatDuration, formatNumber } from '../../../format.js';
import { ErrorDetails } from './ops.js';

const ids = { user_id: '用户 ID', api_key_id: '密钥 ID', account_id: '账号 ID', group_id: '分组 ID' };
const types = { sync: '同步', stream: '流式', ws_v2: 'WebSocket', cyber: 'Cyber', live: 'Live' };
const tabs = [
    { value: 'list', label: '调用记录' }, { value: 'errors', label: '错误请求' },
    { value: 'ranking', label: '用户排行' }, { value: 'tasks', label: '清理任务' }
];
const money = v => v == null ? '—' : '$' + Number(v).toFixed(6);
const date = { key: 'created_at', label: '时间', sortable: true, format: formatDateTime };
const model = { key: 'model', label: '模型', sortable: true };
const billed = { key: 'actual_cost', label: '扣费', format: money };
const billing = value => value === 1 ? '订阅' : '余额';
const accountCost = row => (row.account_stats_cost ?? row.total_cost ?? 0) * (row.account_rate_multiplier ?? 1);
const columns = {
    list: [date, { key: 'user_id', label: '用户', format: (v, r) => r.user?.email || '#' + v },
        { key: 'api_key_id', label: '密钥', format: (v, r) => r.api_key?.name || '#' + v },
        { key: 'account_id', label: '账号', format: (v, r) => r.account?.name || v }, model,
        { key: 'input_tokens', label: '输入', format: formatNumber }, { key: 'output_tokens', label: '输出', format: formatNumber },
        { key: 'billing_type', label: '计费', format: billing }, billed,
        { key: 'duration_ms', label: '耗时', format: formatDuration }],
    errors: [date, { key: 'user_email', label: '用户' }, model, { key: 'phase', label: '阶段' },
        { key: 'status_code', label: 'HTTP', sortable: true }, { key: 'message', label: '摘要', format: v => v?.slice(0, 90) }],
    ranking: [{ key: 'email', label: '用户' }, { key: 'requests', label: '请求数' },
        ...['input', 'output', 'cache', 'total'].map((kind, i) => ({ key: kind + '_tokens', label: ['输入', '输出', '缓存', '总 Token'][i], format: formatNumber })),
        { key: 'cost', label: '标准费用', format: money }, billed, { key: 'account_cost', label: '账号成本', format: money }],
    tasks: [{ key: 'id', label: '任务' }, { ...date, sortable: false }, { key: 'status', label: '状态' },
        { key: 'filters.start_time', label: '开始', format: formatDateTime }, { key: 'filters.end_time', label: '结束', format: formatDateTime },
        { key: 'deleted_rows', label: '已删除行数' }, { key: 'error_message', label: '失败原因' }]
};

function initialFilters(query = {}) {
    const filters = { start_date: daysAgoDateKey(0), end_date: daysAgoDateKey(0), model: '', request_type: '', billing_type: '',
        request_id: '', billing_mode: '', upstream_model_mismatch: '', native_compaction_v2: '', phase: '', category: '', status_codes: '' };
    for (const key of Object.keys(ids)) filters[key] = /^\d+$/.test(query[key]) ? Number(query[key]) : '';
    for (const key of ['start_date', 'end_date']) if (/^\d{4}-\d{2}-\d{2}$/.test(query[key])) filters[key] = query[key];
    for (const key of ['model', 'request_id']) if (typeof query[key] === 'string') filters[key] = query[key];
    return filters;
}

function filtersFor(tab, filters) {
    const { start_date, end_date, phase, category, status_codes, request_type, billing_type, native_compaction_v2,
        request_id, billing_mode, upstream_model_mismatch, ...common } = filters;
    if (!start_date || !end_date || start_date > end_date) throw new Error('请检查日期范围');
    if (tab === 'errors') return { ...common, view: 'all', phase, category, status_codes,
        start_time: new Date(start_date + 'T00:00:00').toISOString(), end_time: new Date(end_date + 'T23:59:59.999').toISOString() };
    const shared = { ...common, start_date, end_date, request_type, billing_type, native_compaction_v2 };
    return tab === 'ranking' ? shared : { ...shared, request_id, billing_mode, upstream_model_mismatch };
}

function download(rows) {
    const fields = { created_at: '时间', request_id: '请求 ID', ...ids, model: '模型', upstream_model: '上游模型',
        request_type: '请求类型', input_tokens: '输入', output_tokens: '输出', cache_creation_tokens: '缓存写入', cache_read_tokens: '缓存读取',
        billing_type: '计费类型', total_cost: '标准费用', actual_cost: '实际扣费', accountCost: '账号成本', duration_ms: '耗时(ms)' };
    function escape(value) {
        const text = String(value ?? '');
        const guard = typeof value === 'string' && /^\s*[=+@-]/.test(text) ? "'" : '';
        return '"' + guard + text.replaceAll('"', '""') + '"';
    }
    const csv = [Object.values(fields).join(','), ...rows.map(row => Object.keys(fields)
        .map(key => escape(key === 'accountCost' ? accountCost(row) : row[key])).join(','))].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    link.download = `usage-${daysAgoDateKey(0)}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default {
    name: 'AdminUsage',
    components: { ErrorDetails },
    data() {
        return {
            tabs, ids, types, columns, tab: 'list', filters: initialFilters(this.$route.query), applied: {},
            page: 1, size: 20, total: 0, rows: [], loading: false, error: '', request: null, stats: null, statsError: '',
            sort: {}, rankingBy: 'total_tokens', detail: null, lookup: null, search: null, saving: false, cleanup: null,
            exporting: null, count: 0, statsRequest: null, distribution: 'endpoints',
            dimensions: [{ label: '请求入口', value: 'endpoints' }, { label: '上游端点', value: 'upstream_endpoints' }, { label: '请求路径', value: 'endpoint_paths' }],
            distributionColumns: [{ key: 'endpoint', label: '端点' }, { key: 'requests', label: '请求' },
                { key: 'total_tokens', label: 'Token', format: formatNumber }, billed, { key: 'account_cost', label: '账号成本', format: money }]
        };
    },
    computed: {
        summary() {
            const s = this.stats;
            return [ ['请求', formatNumber(s.total_requests)], ['总 Token', formatNumber(s.total_tokens)],
                ['输入 / 输出', `${formatNumber(s.total_input_tokens)} / ${formatNumber(s.total_output_tokens)}`],
                ['缓存写入 / 读取', `${formatNumber(s.total_cache_creation_tokens)} / ${formatNumber(s.total_cache_read_tokens)}`],
                ['标准费用', money(s.total_cost)], ['实际扣费', money(s.total_actual_cost)], ['账号成本', money(s.total_account_cost)],
                ['平均耗时', formatDuration(s.average_duration_ms)] ];
        },
        details() {
            const r = this.detail;
            const info = this.tab === 'tasks' ? {
                '创建者': r.created_by, '状态': r.status, '开始时间': formatDateTime(r.filters.start_time), '结束时间': formatDateTime(r.filters.end_time),
                ...Object.fromEntries(Object.entries(ids).map(([k, name]) => [name, r.filters[k] ?? '全部'])),
                '模型': r.filters.model || '全部', '类型': r.filters.request_type || '全部', '计费': r.filters.billing_type == null ? '全部' : billing(r.filters.billing_type),
                '已清理': r.deleted_rows, '错误': r.error_message
            } : {
                '调用时间': formatDateTime(r.created_at), '请求 ID': r.request_id, '上游请求 ID': r.upstream_request_id,
                '用户': `${r.user?.email || ''} #${r.user_id}`, '密钥': `${r.api_key?.name || ''} #${r.api_key_id}`,
                '账号': r.account?.name || r.account_id, '分组': r.group?.name || r.group_id, '订阅 ID': r.subscription_id,
                '模型': r.model, '上游模型': r.upstream_model, '返回模型': r.upstream_response_model, '模型映射': r.model_mapping_chain,
                '推理强度': r.reasoning_effort, '服务层级': r.service_tier, '请求类型': types[r.request_type] || r.request_type,
                '入口': r.inbound_endpoint, '上游地址': r.upstream_endpoint, '客户端': r.user_agent, 'IP': r.ip_address,
                '输入 / 输出': `${r.input_tokens} / ${r.output_tokens}`, '缓存创建 / 读取': `${r.cache_creation_tokens} / ${r.cache_read_tokens}`,
                '图像': r.image_count ? `${r.image_count} 张 · ${r.image_size || '默认'}` : '—', '首 Token': formatDuration(r.first_token_ms), '耗时': formatDuration(r.duration_ms),
                '计费': `${billing(r.billing_type)} · ${r.billing_mode || 'token'}`, '倍率': r.rate_multiplier, '输入费用': money(r.input_cost), '输出费用': money(r.output_cost),
                '缓存创建费用': money(r.cache_creation_cost), '缓存读取费用': money(r.cache_read_cost), '标准费用': money(r.total_cost), '实际扣费': money(r.actual_cost),
                '账号倍率': r.account_rate_multiplier ?? 1, '账号成本': money(accountCost(r))
            };
            return Object.entries(info).map(([label, value]) => ({ label, value }));
        }
    },
    mounted() { this.apply(); },
    beforeUnmount() { this.request?.abort(); this.statsRequest?.abort(); this.search?.abort(); this.exporting?.abort(); },
    watch: {
        tab() { this.detail = null; this.sort = {}; this.exporting?.abort(); this.apply(); },
        '$route.fullPath'() {
            if (this.$route.path !== '/console/admin/usage') return;
            this.filters = initialFilters(this.$route.query);
            if (this.tab === 'list') this.apply();
            else this.tab = 'list';
        }
    },
    methods: {
        reset() { this.filters = initialFilters(); this.sort = {}; this.apply(); },
        openRankedUser(row) {
            this.filters = { ...initialFilters(), ...this.applied, user_id: row.user_id };
            this.tab = 'list';
        },
        apply() {
            this.statsRequest?.abort();
            this.stats = null;
            this.statsError = '';
            try {
                this.applied = this.tab === 'tasks' ? {} : filtersFor(this.tab, this.filters);
                this.page = 1;
                if (this.tab === 'list' && !this.applied.request_id) {
                    this.statsRequest = new AbortController();
                    this.loadStats(this.applied, { signal: this.statsRequest.signal });
                }
                this.load();
            } catch (err) {
                this.request?.abort(); this.loading = false; this.error = err.message; this.stats = null; this.rows = [];
            }
        },
        sortBy(sort_by, sort_order) { this.sort = { sort_by, sort_order }; this.page = 1; this.load(); },
        async load() {
            this.request?.abort();
            const controller = this.request = new AbortController();
            const options = { signal: controller.signal };
            this.loading = true;
            this.error = '';
            const params = { ...this.applied, page: this.page, page_size: this.size, ...this.sort };
            try {
                let result;
                if (this.tab === 'ranking') {
                    const data = await dashboardAPI.breakdown({ ...this.applied, sort_by: this.rankingBy, limit: 100 }, options);
                    result = { items: data.users || [], total: data.users?.length || 0 };
                } else if (this.tab === 'tasks') result = await usageAPI.tasks(params, options);
                else if (this.tab === 'errors') result = await opsAPI.errors(params, options);
                else result = await usageAPI.list({ ...params, exact_total: !!params.request_id }, options);
                if (controller.signal.aborted) return;
                this.rows = result.items || [];
                this.total = this.stats?.total_requests ?? result.total;
            } catch (err) {
                if (!controller.signal.aborted) { this.rows = []; this.error = err.message; }
            } finally { if (!controller.signal.aborted) this.loading = false; }
        },
        async loadStats(filters, options) {
            try {
                const stats = await usageAPI.stats(filters, options);
                if (!options.signal.aborted) {
                    this.stats = stats;
                    this.total = stats.total_requests;
                }
            } catch (err) { if (!options.signal.aborted) this.statsError = err.message; }
        },
        async queryLookup() {
            const target = this.lookup;
            this.search?.abort();
            const controller = this.search = new AbortController();
            const options = { signal: controller.signal };
            try {
                const results = target.key === 'user_id' ? await usageAPI.users(target.q, options)
                    : await usageAPI.keys({ q: target.q, user_id: this.filters.user_id }, options);
                if (!controller.signal.aborted) target.results = results || [];
            } catch (error) { if (!controller.signal.aborted) this.$toast(error.message, 'error'); }
            finally { if (!controller.signal.aborted) this.search = null; }
        },
        closeLookup() { this.search?.abort(); this.search = null; this.lookup = null; },
        selectMatch(row) {
            if (this.lookup.key === 'user_id') this.filters.api_key_id = '';
            else this.filters.user_id = row.user_id;
            this.filters[this.lookup.key] = row.id;
            this.closeLookup();
        },
        exportPage() { download(this.rows); },
        async exportRange() {
            if (this.exporting || !this.total || this.total > 5000) return;
            const controller = this.exporting = new AbortController();
            const query = { ...this.applied, ...this.sort, page_size: 100 };
            let total = this.total;
            const rows = [];
            this.count = 0;
            try {
                for (let page = 1; rows.length < total && page <= 50; page++) {
                    const result = await usageAPI.list({ ...query, page, exact_total: page === 1 }, { signal: controller.signal });
                    if (controller.signal.aborted) return;
                    if (page === 1) {
                        total = result.total;
                        if (total > 5000) throw new Error('完整导出请筛选至 5000 条以内');
                    }
                    if (!result.items?.length) break;
                    rows.push(...result.items);
                    this.count = rows.length;
                }
                if (rows.length !== total || new Set(rows.map(r => r.id)).size !== total) throw new Error('数据已变化，请刷新后重新导出');
                download(rows);
            } catch (error) { if (!controller.signal.aborted) this.$toast(error.message, 'error'); }
            finally { this.exporting = null; }
        },
        async taskAction(id) {
            if (this.saving) return;
            const data = id ? null : Object.fromEntries(Object.entries(this.cleanup).filter(([, v]) => v !== ''));
            if (data && (!data.start_date || !data.end_date || data.start_date > data.end_date)) return this.$toast('请检查日期范围', 'error');
            const scope = data && [...Object.entries(ids), ['model', '模型'], ['request_type', '类型'], ['billing_type', '计费']]
                .filter(([k]) => data[k] != null).map(([k, label]) => `${label}：${k === 'billing_type' ? billing(data[k]) : data[k]}`).join('，');
            const message = id ? `取消清理任务 #${id}？已清理的记录不会恢复。` : `永久删除 ${data.start_date} 至 ${data.end_date} 的使用记录？范围：${scope || '全部用户、全部记录'}。此操作无法撤销。`;
            this.saving = true;
            try {
                if (!await this.$confirm(message)) return;
                if (id) await usageAPI.cancelTask(id);
                else await usageAPI.createTask({ ...data, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
                this.cleanup = null;
                this.$toast(id ? '取消请求已提交' : '清理任务已创建', 'success');
                if (!this.request?.signal.aborted) this.apply();
            } catch (err) { this.$toast(err.message, 'error'); }
            finally { this.saving = false; }
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="使用记录" description="全站调用、费用与错误分析">
                <button class="c-btn" :disabled="loading" @click="apply">刷新</button>
                <button v-if="tab==='tasks'" class="c-btn danger" @click="cleanup={start_date:'',end_date:'',billing_type:'',request_type:''}">新建清理任务</button>
            </page-header>
            <c-tabs v-model="tab" :items="tabs"/>
            <form class="c-card c-stack" v-if="tab!=='tasks'" @submit.prevent="apply">
                <date-range v-model:start="filters.start_date" v-model:end="filters.end_date"/>
                <div class="c-grid">
                    <div v-for="(label,key) in ids" :key="key" class="c-field">
                        <div class="c-row">{{ label }} <button v-if="['user_id','api_key_id'].includes(key)" type="button" class="c-btn small" @click="lookup={key,q:'',results:null}">查找</button></div>
                        <input type="number" min="1" :aria-label="label" v-model.number="filters[key]">
                    </div>
                    <label class="c-field">模型<input v-model.trim="filters.model" placeholder="请求模型"></label>
                    <template v-if="tab==='errors'">
                        <label class="c-field">HTTP 状态码<input type="number" min="100" max="599" v-model="filters.status_codes"></label>
                        <label class="c-field">错误阶段<input v-model.trim="filters.phase" placeholder="例如 routing"></label>
                        <label class="c-field">分类<select v-model="filters.category"><option value="">全部</option><option v-for="c in ['auth','rate_limit','quota','invalid_request','service_unavailable','upstream','internal','cyber']" :key="c">{{ c }}</option></select></label>
                    </template>
                    <template v-else>
                        <label class="c-field">类型<select v-model="filters.request_type"><option value="">全部</option><option v-for="(text,key) in types" :value="key" :key="key">{{ text }}</option></select></label>
                        <label class="c-field">扣费<select v-model="filters.billing_type"><option value="">全部</option><option :value="0">余额</option><option :value="1">订阅</option></select></label>
                        <label class="c-field">原生压缩 V2<select v-model="filters.native_compaction_v2"><option value="">全部</option><option value="true">是</option><option value="false">否</option></select></label>
                        <template v-if="tab==='list'">
                            <label class="c-field">请求 ID<input v-model.trim="filters.request_id"></label>
                            <label class="c-field">计费模式<select v-model="filters.billing_mode"><option value="">全部</option><option value="token">Token</option><option value="per_request">按次</option><option value="image">图片</option><option value="video">视频</option></select></label>
                            <label class="c-field">上游模型<select v-model="filters.upstream_model_mismatch"><option value="">全部</option><option value="false">匹配</option><option value="true">不匹配</option></select></label>
                        </template>
                        <label v-else class="c-field">排行 Top 100<select v-model="rankingBy"><option value="total_tokens">Token</option><option value="actual_cost">扣费</option><option value="requests">请求数</option></select></label>
                    </template>
                </div>
                <div class="c-row"><button class="c-btn primary" :disabled="loading">查询</button><button class="c-btn" type="button" @click="reset">重置</button></div>
            </form>
            <div class="c-grid" v-if="stats"><div class="c-card" v-for="[label,value] in summary" :key="label"><p class="c-muted">{{ label }}</p><strong>{{ value }}</strong></div></div>
            <details class="c-card" v-if="stats"><summary>端点用量分布</summary>
                <c-tabs v-model="distribution" :items="dimensions"/>
                <data-table :columns="distributionColumns" :rows="stats[distribution] || []"/>
            </details>
            <p v-if="statsError" class="c-error">统计加载失败：{{ statsError }}</p>
            <div class="c-row" v-if="exporting">已读取 {{ count }} 条 <button class="c-btn small" @click="exporting.abort()">取消导出</button></div>
            <div class="c-row" v-else-if="tab==='list' && rows.length && !loading">
                <button class="c-btn small" @click="exportPage">导出本页 CSV</button>
                <button class="c-btn small" v-if="total<=5000" @click="exportRange">导出查询结果（{{ total }}）</button><span v-else class="c-muted">完整导出请筛选至 5000 条以内</span>
            </div>
            <empty-state v-if="error" :error="error" @retry="apply"/>
            <template v-else>
                <data-table :key="tab" :columns="columns[tab]" :rows="rows" :loading="loading" @sort="sortBy">
                    <template #cell-status="{ value }"><status-badge :status="value"/></template>
                    <template #actions="{ row }">
                        <button class="c-btn small" v-if="tab==='ranking'" @click="openRankedUser(row)">调用记录</button>
                        <button class="c-btn small" v-else @click="detail=row">详情</button>
                        <button class="c-btn small danger" v-if="tab==='tasks' && ['pending','running'].includes(row.status)" :disabled="saving" @click="taskAction(row.id)">取消</button>
                    </template>
                </data-table>
                <c-pagination v-if="tab!=='ranking'" v-model:page="page" v-model:page-size="size" :total="total" @change="load"/>
            </template>
            <error-details v-if="detail && tab==='errors'" kind="errors" :id="detail.id" @close="detail=null" @changed="load"/>
            <c-modal v-else-if="detail" :title="tab==='tasks'?'清理任务详情':'请求详情'" @close="detail=null">
                <detail-panel :items="details"/><copy-button v-if="detail.request_id" :text="detail.request_id"/>
            </c-modal>
            <c-modal v-if="lookup" :title="'查找' + ids[lookup.key]" @close="closeLookup">
                <form class="c-stack" @submit.prevent="queryLookup">
                    <input type="search" required v-model.trim="lookup.q" placeholder="邮箱或密钥名称"><button class="c-btn" :disabled="!!search || !lookup.q">查找</button>
                    <p v-if="lookup.results && !lookup.results.length">未找到记录</p>
                    <button type="button" class="c-btn" v-for="item in lookup.results" :key="item.id" @click="selectMatch(item)">{{ item.email || item.name }} #{{ item.id }} {{ item.deleted ? '已删除' : '' }}</button>
                </form>
            </c-modal>
            <c-modal v-if="cleanup" title="新建清理任务" @close="!saving && (cleanup=null)">
                <form class="c-stack" @submit.prevent="taskAction()">
                    <p class="c-error">将永久删除指定日期内的调用记录。未填写的筛选项表示不限制。</p>
                    <date-range v-model:start="cleanup.start_date" v-model:end="cleanup.end_date"/>
                    <div class="c-form">
                        <label class="c-field" v-for="(label,key) in ids" :key="key">{{ label }}<input type="number" min="1" v-model.number="cleanup[key]"></label>
                        <label class="c-field">模型<input v-model.trim="cleanup.model"></label>
                        <label class="c-field">类型<select v-model="cleanup.request_type"><option value="">全部</option><option v-for="(text,key) in types" :value="key" :key="key">{{ text }}</option></select></label>
                        <label class="c-field">扣费<select v-model="cleanup.billing_type"><option value="">全部</option><option :value="0">余额</option><option :value="1">订阅</option></select></label>
                    </div>
                    <button class="c-btn danger" :disabled="saving || !cleanup.start_date || !cleanup.end_date">确认范围并创建</button>
                </form>
            </c-modal>
        </section>`
};
