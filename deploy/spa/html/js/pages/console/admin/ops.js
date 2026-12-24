import { opsAPI } from '../../../api/admin/ops.js';
import { formatDateTime, formatDuration, formatNumber } from '../../../format.js';

const cols = fields => Object.entries(fields).map(([key, label]) => ({ key, label }));
const pairs = fields => Object.entries(fields).map(([label, value]) => ({ label, value }));
const tabsFor = fields => Object.entries(fields).map(([value, label]) => ({ label, value }));
const percent = value => value == null ? '—' : (value * 100).toFixed(2) + '%';
const ms = formatDuration;
const time = formatDateTime;
const health = value => value == null ? '未知' : value ? '正常' : '异常';
const tabs = tabsFor({ overview: '系统概览', concurrency: '并发与可用性', requests: '请求明细', 'request-errors': '请求错误',
    'upstream-errors': '上游错误', logs: '系统日志', events: '告警事件', rules: '告警规则', settings: '运行设置' });
const metrics = {
    success_rate: '成功率 (%)', error_rate: '错误率 (%)', upstream_error_rate: '上游错误率 (%)',
    cpu_usage_percent: 'CPU (%)', memory_usage_percent: '内存 (%)', concurrency_queue_depth: '并发排队数',
    group_available_accounts: '可用账号数', group_available_ratio: '可用账号占比 (%)', group_rate_limit_ratio: '限流占比 (%)',
    account_rate_limited_count: '限流账号数', account_error_count: '异常账号数', account_error_ratio: '异常占比 (%)',
    account_temp_unscheduled_count: '临时停止调度数', overload_account_count: '过载账号数',
    proxy_expired_count: '过期代理数', proxy_expiring_soon_count: '即将过期代理数'
};
const text = (key, label) => ({ key, label });
const toggle = (key, label) => ({ key, label, type: 'checkbox' });
const num = (key, label, min = 0, max, step = 1) => ({ key, label, min, max, step, type: 'number', required: true });
const select = (key, label, options) => ({ key, label, type: 'select', options });
const ruleFields = [
    { ...text('name', '规则名称'), required: true }, text('description', '说明'), select('metric_type', '指标', tabsFor(metrics)),
    select('operator', '比较', ['>', '>=', '<', '<=', '==', '!=']), num('threshold', '阈值', 0, undefined, 'any'),
    select('severity', '严重程度', ['P0', 'P1', 'P2', 'P3']), select('window_minutes', '窗口（分钟）', [1, 5, 60]),
    num('sustained_minutes', '持续（分钟）', 1, 1440), num('cooldown_minutes', '冷却（分钟）', 0, 1440),
    toggle('enabled', '启用规则'), toggle('notify_email', '发送邮件')
];
const settings = {
    'runtime/logging': ['日志', [
        select('level', '日志等级', ['debug', 'info', 'warn', 'error']), select('stacktrace_level', '堆栈级别', ['none', 'error', 'fatal']),
        toggle('caller', '记录调用位置'), toggle('persist_access_logs', '保存访问日志'), toggle('enable_sampling', '启用采样'),
        num('sampling_initial', '初始采样数'), num('sampling_thereafter', '后续采样间隔'), num('retention_days', '日志保留天数'),
        { ...num('request_retention_days', '使用记录保留天数（0 为永久）'), required: false }
    ]],
    'runtime/alert': ['告警评估', [
        num('evaluation_interval_seconds', '评估间隔（秒）', 1), toggle('distributed_lock.enabled', '分布式锁'),
        text('distributed_lock.key', '锁名称'), num('distributed_lock.ttl_seconds', '锁 TTL（秒）'),
        toggle('silencing.enabled', '启用静默'), text('silencing.global_until_rfc3339', '全局静默截止（RFC3339）'), text('silencing.global_reason', '静默原因'),
        ...['sla_percent_min','request_error_rate_percent_max','upstream_error_rate_percent_max','ttft_p99_ms_max'].map((key, i) => ({
            ...num('thresholds.' + key, ['最低 SLA (%)', '请求错误率上限 (%)', '上游错误率上限 (%)', '首 Token P99 上限 (ms)'][i], 0, i === 3 ? undefined : 100, 'any'), required: false
        }))
    ]],
    'email-notification/config': ['邮件通知', [
        toggle('alert.enabled', '告警通知'), text('alert.recipients', '告警邮箱（逗号分隔）'),
        select('alert.min_severity', '最低等级', ['', 'info', 'warning', 'critical']), num('alert.rate_limit_per_hour', '每小时上限'),
        num('alert.batching_window_seconds', '合并窗口（秒）'), toggle('alert.include_resolved_alerts', '通知已恢复告警'),
        toggle('report.enabled', '报告通知'), text('report.recipients', '报告邮箱（逗号分隔）'),
        ...Object.entries({ daily_summary: '日报', weekly_summary: '周报', error_digest: '错误摘要', account_health: '账号健康' }).flatMap(([key, label]) => [
            toggle(`report.${key}_enabled`, label), text(`report.${key}_schedule`, label + '周期（Cron）')
        ]), num('report.error_digest_min_count', '错误摘要最小数量'), num('report.account_health_error_rate_threshold', '账号错误率阈值', 0, 100, 'any')
    ]],
    'advanced-settings': ['数据处理', [
        toggle('data_retention.cleanup_enabled', '自动清理'), text('data_retention.cleanup_schedule', '清理周期（Cron）'),
        num('data_retention.error_log_retention_days', '错误日志保留天数'), num('data_retention.minute_metrics_retention_days', '分钟指标保留天数'),
        num('data_retention.hourly_metrics_retention_days', '小时指标保留天数'), toggle('aggregation.aggregation_enabled', '指标聚合'),
        toggle('ignore_count_tokens_errors', '忽略 Token 计数错误'), toggle('ignore_context_canceled', '忽略取消请求'),
        toggle('ignore_no_available_accounts', '忽略无可用账号错误'), toggle('ignore_insufficient_balance_errors', '忽略余额不足错误'),
        num('openai_account_quota_auto_pause.default_threshold_5h', 'OpenAI 5 小时自动暂停阈值（0–1）', 0, 1, 'any'),
        num('openai_account_quota_auto_pause.default_threshold_7d', 'OpenAI 7 天自动暂停阈值（0–1）', 0, 1, 'any')
    ]]
};

// Keep unedited fields such as existing silence entries in full-object PUTs.
const RuntimeSettings = {
    data() {
        return { path: 'runtime/logging', choices: Object.entries(settings).map(([value, [label]]) => ({ value, label })),
            raw: null, form: {}, request: null, busy: false, error: '' };
    },
    computed: { fields() { return settings[this.path][1]; } },
    mounted() { this.load(); },
    beforeUnmount() { this.request?.abort(); },
    watch: { path() { this.load(); } },
    methods: {
        async load() {
            this.request?.abort();
            const controller = this.request = new AbortController();
            this.error = '';
            this.raw = null;
            try {
                const result = await opsAPI.settings(this.path, { signal: controller.signal });
                if (controller.signal.aborted) return;
                this.raw = result;
                this.form = Object.fromEntries(this.fields.map(({ key }) => {
                    const val = key.split('.').reduce((o, k) => o?.[k], result);
                    return [key, Array.isArray(val) ? val.join(', ') : val];
                }));
            } catch (err) { if (!controller.signal.aborted) this.error = err.message; }
        },
        async save(reset) {
            if (this.busy || !this.raw) return;
            this.busy = true;
            try {
                if (!await this.$confirm(reset ? '恢复服务默认日志配置？' : '确认应用运行设置？缩短保留时长可能导致历史记录被自动清理。')) return;
                const payload = JSON.parse(JSON.stringify(this.raw));
                for (const { key, type } of this.fields) {
                    let value = this.form[key];
                    if (value === undefined) continue;
                    if (key.endsWith('.recipients')) value = (value || '').split(/[,，\s]+/).filter(Boolean);
                    if (type === 'number' && value === '') value = null;
                    const [first, second] = key.split('.');
                    if (second) (payload[first] ??= {})[second] = value;
                    else payload[first] = value;
                }
                if (reset) await opsAPI.resetLogging();
                else await opsAPI.saveSettings(this.path, payload);
                this.$toast('运行设置已更新', 'success');
                if (!this.request.signal.aborted) this.load();
            } catch (err) { this.$toast(err.message, 'error'); }
            finally { this.busy = false; }
        }
    },
    template: `<fieldset class="c-card c-stack" :disabled="busy">
        <c-tabs v-model="path" :items="choices"/>
        <empty-state v-if="!raw" :loading="!error" :error="error" @retry="load"/>
        <form v-else class="c-stack" @submit.prevent="save(false)">
            <form-fields v-model="form" :fields="fields"/>
            <div class="c-row"><button class="c-btn primary">保存设置</button>
            <button v-if="path==='runtime/logging'" type="button" class="c-btn danger" @click="save(true)">恢复默认配置</button></div>
        </form>
    </fieldset>`
};

export const ErrorDetails = {
    props: { kind: String, id: Number }, emits: ['close', 'changed'],
    data() { return { request: null, row: null, error: '', saving: false }; },
    computed: {
        items() {
            const r = this.row;
            return pairs({ '时间': time(r.created_at), '平台': r.platform, '状态码': r.status_code, '阶段': r.phase, '分类': r.type,
                '归属': r.error_owner, '来源': r.error_source, '请求 ID': r.request_id, '客户端 ID': r.client_request_id,
                '用户': r.user_email || r.user_id, '密钥': r.api_key_name || r.api_key_id, '账号': r.account_name || r.account_id,
                '分组': r.group_name || r.group_id, '请求模型': r.requested_model || r.model, '上游模型': r.upstream_model,
                '入口': r.inbound_endpoint || r.request_path, '上游': r.upstream_endpoint, '上游状态码': r.upstream_status_code,
                '鉴权耗时': ms(r.auth_latency_ms), '路由耗时': ms(r.routing_latency_ms), '上游耗时': ms(r.upstream_latency_ms),
                '首 Token': ms(r.time_to_first_token_ms), '处理状态': r.resolved ? '已解决' : '未解决', '解决时间': time(r.resolved_at) });
        }
    },
    mounted() { this.load(); },
    beforeUnmount() { this.request?.abort(); },
    methods: {
        async load() {
            this.error = '';
            const controller = this.request = new AbortController();
            try { this.row = await opsAPI.errorDetail(this.kind, this.id, { signal: controller.signal }); }
            catch (error) { if (!controller.signal.aborted) this.error = error.message; }
        },
        async toggle() {
            if (this.saving) return;
            this.saving = true;
            try {
                await opsAPI.resolveError(this.kind, this.id, !this.row.resolved);
                this.$emit('changed'); this.$emit('close');
                this.$toast('处理状态已更新', 'success');
            } catch (error) { this.$toast(error.message, 'error'); }
            finally { this.saving = false; }
        }
    },
    template: `<c-modal wide :busy="saving" :title="'错误详情 #' + id" @close="$emit('close')">
        <empty-state v-if="!row" :loading="!error" :error="error" @retry="load"/>
        <div v-else class="c-stack"><p class="c-error">{{ row.message }}</p><p v-if="row.upstream_error_message">{{ row.upstream_error_message }}</p>
            <detail-panel :items="items"/>
            <div class="c-row"><copy-button v-if="row.request_id" :text="row.request_id"/><button class="c-btn primary" :disabled="saving" @click="toggle">{{ row.resolved ? '标为未解决' : '标为已解决' }}</button></div>
        </div>
    </c-modal>`
};

const Overview = {
    props: { snapshot: Object },
    data() {
        return { metric: 'qps', series: tabsFor({ qps: 'QPS', tps: 'TPS', request_count: '请求数', error_count_total: '错误数' }),
            jobs: [{ key: 'job_name', label: '任务' }, { key: 'last_run_at', label: '上次执行', format: time },
                { key: 'last_success_at', label: '最近成功', format: time }, { key: 'last_duration_ms', label: '耗时', format: ms }, { key: 'last_error', label: '上次错误' }] };
    },
    computed: {
        ov() { return this.snapshot.overview; },
        cards() {
            const o = this.ov;
            return pairs({ '健康评分': o.health_score, 'SLA': percent(o.sla), '错误率': percent(o.error_rate), '上游错误率': percent(o.upstream_error_rate),
                '请求': formatNumber(o.request_count_total), '成功': formatNumber(o.success_count), '错误': formatNumber(o.error_count_total),
                '业务限制': formatNumber(o.business_limited_count), 'Token': formatNumber(o.token_consumed),
                'QPS · 当前 / 峰值': `${formatNumber(o.qps?.current)} / ${formatNumber(o.qps?.peak)}`,
                'TPS · 当前 / 峰值': `${formatNumber(o.tps?.current)} / ${formatNumber(o.tps?.peak)}`,
                '上游 429 / 529': `${o.upstream_429_count} / ${o.upstream_529_count}` });
        },
        system() {
            const s = this.ov.system_metrics || {};
            return pairs({ 'CPU': s.cpu_usage_percent == null ? null : formatNumber(s.cpu_usage_percent) + '%',
                '内存': s.memory_usage_percent == null ? null : formatNumber(s.memory_usage_percent) + '%',
                '数据库': health(s.db_ok), '数据库活跃连接': s.db_conn_active, 'Redis': health(s.redis_ok), 'Redis 连接': s.redis_conn_total,
                '协程': s.goroutine_count, '排队请求': s.concurrency_queue_depth, '账号切换': s.account_switch_count });
        },
        bars() {
            const series = this.metric === 'error_count_total' ? this.snapshot.error_trend : this.snapshot.throughput_trend;
            const points = series?.points || [];
            const peak = points.reduce((max, p) => Math.max(max, p[this.metric]), 0);
            return points.map(p => ({ time: time(p.bucket_start), text: formatNumber(p[this.metric]), height: peak ? 100 * p[this.metric] / peak : 0 }));
        }
    },
    methods: { ms, time },
    template: `<div class="c-stack">
        <div class="c-grid"><div class="c-card" v-for="item in cards" :key="item.label"><p class="c-muted">{{ item.label }}</p><strong class="c-stat">{{ item.value ?? '—' }}</strong></div></div>
        <div class="c-card c-stack"><c-tabs :items="series" v-model="metric"/>
            <div v-if="bars.length" class="flex h-40 items-end gap-px border-b-2 border-[var(--ink)]">
                <div v-for="(bar,i) in bars" :key="i" class="flex h-full min-w-0 flex-1 items-end" :title="bar.time + ' · ' + bar.text">
                    <div class="w-full bg-[var(--accent)]" :style="{height:bar.height+'%'}"></div>
                </div>
            </div><p v-else class="c-muted">暂无趋势数据</p>
            <p class="c-muted">{{ time(ov.start_time) }} 至 {{ time(ov.end_time) }}</p>
        </div>
        <div class="c-table-wrap"><table class="c-table"><thead><tr><th>延迟</th><th>平均</th><th>P50</th><th>P90</th><th>P95</th><th>P99</th><th>最大</th></tr></thead>
            <tbody><tr v-for="(name,key) in {duration:'总耗时',ttft:'首 Token'}" :key="key"><td>{{ name }}</td>
                <td v-for="p in ['avg_ms','p50_ms','p90_ms','p95_ms','p99_ms','max_ms']" :key="p">{{ ms(ov[key]?.[p]) }}</td>
            </tr></tbody></table></div>
        <div class="c-card c-stack"><h3>系统资源</h3><detail-panel v-if="ov.system_metrics" :items="system"/><span v-else class="c-muted">暂无采样</span></div>
        <h3>后台任务心跳</h3><data-table :rows="ov.job_heartbeats || []" :columns="jobs"/>
    </div>`
};

const date = { key: 'created_at', label: '时间', format: time };
const errorColumns = [date, ...cols({ status_code: 'HTTP', phase: '阶段', platform: '平台', model: '模型', account_name: '账号', resolved: '已解决' }),
    { key: 'message', label: '错误信息', format: v => v?.slice(0, 90) }];
const tables = {
    'upstream-errors': errorColumns, 'request-errors': errorColumns,
    requests: [date, ...cols({ kind: '结果', status_code: 'HTTP', model: '模型', platform: '平台', user_id: '用户 ID' }),
        { key: 'duration_ms', label: '耗时', format: ms }, { key: 'first_token_ms', label: '首 Token', format: ms }],
    logs: [date, ...cols({ level: '等级', component: '组件', host: '主机' }), { key: 'message', label: '日志', format: v => v?.slice(0, 130) }],
    rules: [{ key: 'name', label: '规则' }, { key: 'metric_type', label: '条件', format: (v, r) => `${metrics[v] || v} ${r.operator} ${r.threshold}` },
        ...cols({ severity: '等级', window_minutes: '窗口 (min)', enabled: '启用', notify_email: '邮件' })],
    events: [{ key: 'fired_at', label: '触发时间', format: time }, ...cols({ title: '告警', severity: '等级', status: '状态', metric_value: '当前值', threshold_value: '阈值' })]
};
const concurrencyColumns = cols({ name: '名称', current_in_use: '使用中', max_capacity: '容量', waiting_in_queue: '排队',
    load_percentage: '负载 (%)', available_count: '可用账号', rate_limit_count: '限流', error_count: '异常' });
const localLists = ['concurrency', 'rules', 'events'];

export default {
    name: 'AdminOps', components: { RuntimeSettings, Overview, ErrorDetails },
    data() {
        return {
            tabs, ruleFields, tab: 'overview', dimension: 'platform', dimensions: tabsFor({ platform: '平台', group: '分组', account: '账号', user: '用户' }),
            range: '1h', platform: '', group: '', query: '', mode: '', requestSort: 'created_at_desc',
            timer: null, auto: false, request: null, busy: false, error: '', saving: false, snapshot: null,
            rows: [], total: 0, page: 1, size: 20, updated: null, detail: null, errorId: null, rule: null
        };
    },
    computed: {
        isError() { return this.tab.endsWith('-errors'); },
        local() { return localLists.includes(this.tab); },
        columns() {
            if (this.tab !== 'concurrency') return tables[this.tab];
            if (this.dimension === 'user') return concurrencyColumns.slice(0, 5);
            if (this.dimension === 'account') return [...concurrencyColumns.slice(0, 5), ...cols({ is_available: '可用', is_rate_limited: '限流', is_overloaded: '过载', has_error: '异常' })];
            return concurrencyColumns;
        },
        pageRows() { return this.local ? this.rows.slice((this.page - 1) * this.size, this.page * this.size) : this.rows; },
        details() {
            const r = this.detail;
            return pairs({ '时间': time(r.created_at), '请求 ID': r.request_id, '平台': r.platform, '模型': r.model,
                '用户 ID': r.user_id, '密钥 ID': r.api_key_id, '分组 ID': r.group_id, '账号 ID': r.account_id,
                '消息': r.message || r.description, '状态': r.status || r.status_code || r.level,
                '严重程度': r.severity, '阶段': r.phase, '耗时': ms(r.duration_ms), '首 Token': ms(r.first_token_ms) });
        }
    },
    mounted() { this.load(); document.addEventListener('visibilitychange', this.schedule); },
    beforeUnmount() { this.request?.abort(); clearTimeout(this.timer); document.removeEventListener('visibilitychange', this.schedule); },
    watch: {
        tab() { this.query = this.mode = ''; this.apply(); },
        dimension() { this.apply(); }, auto() { this.schedule(); }
    },
    methods: {
        time,
        schedule() {
            clearTimeout(this.timer);
            if (!this.auto || document.hidden || this.busy || this.error || !['overview','concurrency'].includes(this.tab)) return;
            this.timer = setTimeout(() => this.load(true), 30000);
        },
        apply() { this.page = 1; this.load(); },
        paginate() { if (!this.local) this.load(); },
        async capacity(options) {
            const dimension = this.dimension;
            const params = { platform: this.platform, group_id: this.group };
            const [usage, available] = dimension === 'user' ? [await opsAPI.users({}, options), null]
                : await Promise.all([opsAPI.concurrency(params, options), opsAPI.availability(params, options)]);
            if (usage.enabled === false) throw new Error('并发统计未启用');
            const active = usage[dimension] || {};
            const health = available?.[dimension] || {};
            const keys = new Set([...Object.keys(active), ...Object.keys(health)]);
            return Array.from(keys, key => {
                const row = { ...active[key], ...health[key] };
                return { ...row, name: row.account_name || row.group_name || row.user_email || row.platform || key };
            }).sort((a,b) => (b.current_in_use || 0) - (a.current_in_use || 0));
        },
        async load(background = false) {
            clearTimeout(this.timer);
            this.request?.abort();
            const controller = this.request = new AbortController();
            const options = { signal: controller.signal };
            const tab = this.tab;
            this.error = '';
            if (tab === 'settings') { this.busy = false; return; }
            this.busy = true;
            const params = { time_range: this.range, platform: this.platform, group_id: this.group };
            if (!this.local && tab !== 'overview') Object.assign(params, { q: this.query, page: this.page, page_size: this.size });
            if (tab === 'logs') { delete params.group_id; params.level = this.mode; }
            if (tab === 'requests') Object.assign(params, { kind: this.mode || 'all', sort: this.requestSort });
            if (this.isError) params.resolved = this.mode;
            if (tab === 'events') Object.assign(params, { limit: 100, status: this.mode });
            if (!background) { this.snapshot = null; this.rows = []; this.total = 0; }
            try {
                const data = tab === 'concurrency' ? await this.capacity(options) : await opsAPI[tab](tab === 'rules' ? {} : params, options);
                if (controller.signal.aborted) return;
                if (tab === 'overview') this.snapshot = data;
                else {
                    this.rows = this.local ? data || [] : data.items || [];
                    this.total = this.local ? this.rows.length : data.total;
                    if (this.local) this.page = Math.min(this.page, Math.max(1, Math.ceil(this.total / this.size)));
                }
                this.updated = new Date().toLocaleTimeString();
            } catch (err) {
                if (!controller.signal.aborted) this.error = err.message;
            } finally {
                if (!controller.signal.aborted) { this.busy = false; this.schedule(); }
            }
        },
        edit(row) {
            this.rule = row ? { ...row, filters: { ...row.filters } } : { name: '', filters: {}, metric_type: 'error_rate', operator: '>', threshold: 5,
                severity: 'P2', window_minutes: 5, sustained_minutes: 1, cooldown_minutes: 10, enabled: true, notify_email: false };
        },
        async change(action, row) {
            if (this.saving) return;
            this.saving = true;
            try {
                if (action === 'save') {
                    const filters = Object.fromEntries(Object.entries(this.rule.filters).filter(([, value]) => value !== ''));
                    await opsAPI.saveRule({ ...this.rule, filters });
                } else if (action === 'delete') {
                    if (!await this.$confirm(`确认删除告警规则“${row.name}”？`)) return;
                    await opsAPI.deleteRule(row.id);
                } else {
                    if (!await this.$confirm(`将告警 #${row.id} 标记为手动解决？`)) return;
                    await opsAPI.resolveEvent(row.id);
                }
                this.rule = null;
                this.$toast('已更新', 'success');
                if (!this.request.signal.aborted) this.load();
            } catch (err) { this.$toast(err.message, 'error'); }
            finally { this.saving = false; }
        }
    },
    template: `<section class="c-stack">
        <page-header title="运维监控" description="服务健康、请求诊断与运行参数">
            <template v-if="tab!=='settings'">
                <span class="c-muted" v-if="updated">更新于 {{ updated }}</span>
                <label class="c-row" v-if="['overview','concurrency'].includes(tab)"><input type="checkbox" v-model="auto">30 秒刷新</label>
                <button class="c-btn" :disabled="busy" @click="load()">刷新</button>
                <button v-if="tab==='rules'" class="c-btn primary" @click="edit()">新增规则</button>
            </template>
        </page-header>
        <c-tabs :items="tabs" v-model="tab"/>
        <runtime-settings v-if="tab==='settings'"/>
        <template v-else>
            <c-tabs v-if="tab==='concurrency'" :items="dimensions" v-model="dimension"/>
            <form v-if="tab!=='rules' && !(tab==='concurrency' && dimension==='user')" class="c-card c-row" @submit.prevent="apply">
                <label v-if="tab!=='concurrency'" class="c-field">时间窗口<select v-model="range"><option v-for="v in ['5m','30m','1h','6h','24h']" :key="v">{{ v }}</option></select></label>
                <label class="c-field">平台<input v-model.trim="platform" placeholder="例如 openai"></label>
                <label v-if="tab!=='logs'" class="c-field">分组 ID<input type="number" v-model.number="group" min="1"></label>
                <label v-if="tab==='requests'" class="c-field">请求<select v-model="mode"><option value="">全部</option><option value="success">成功</option><option value="error">失败</option></select></label>
                <label v-if="tab==='requests'" class="c-field">排序<select v-model="requestSort"><option value="created_at_desc">最新</option><option value="duration_desc">最慢</option><option value="ttft_desc">首 Token 最慢</option></select></label>
                <label v-if="isError" class="c-field">处理状态<select v-model="mode"><option value="">全部</option><option value="false">未解决</option><option value="true">已解决</option></select></label>
                <label v-if="tab==='logs'" class="c-field">等级<select v-model="mode"><option value="">全部</option><option v-for="v in ['debug','info','warn','error']" :key="v">{{ v }}</option></select></label>
                <label v-if="tab==='events'" class="c-field">最近 100 条<select v-model="mode"><option value="">全部</option><option value="firing">触发中</option><option value="resolved">已解决</option><option value="manual_resolved">手动解决</option></select></label>
                <label v-if="!local && tab!=='overview'" class="c-field">关键词<input type="search" v-model.trim="query"></label>
                <button class="c-btn primary" :disabled="busy">查询</button>
            </form>
            <empty-state v-if="error || (busy && !snapshot && !rows.length)" :error="error" :loading="busy" @retry="load()"/>
            <overview v-else-if="tab==='overview' && snapshot" :snapshot="snapshot"/>
            <template v-else-if="tab!=='overview'">
                <data-table :columns="columns" :rows="pageRows">
                    <template #actions="{row}" v-if="tab!=='concurrency'">
                        <template v-if="tab==='rules'"><button class="c-btn small" @click="edit(row)">编辑</button><button class="c-btn small danger" :disabled="saving" @click="change('delete', row)">删除</button></template>
                        <button class="c-btn small" v-else-if="isError" @click="errorId=row.id">详情</button>
                        <button class="c-btn small" v-else @click="detail=row">详情</button>
                        <button class="c-btn small" v-if="tab==='events' && row.status==='firing'" :disabled="saving" @click="change('resolve', row)">解决</button>
                    </template>
                </data-table>
                <c-pagination v-model:page="page" v-model:page-size="size" :total="total" @change="paginate"/>
            </template>
        </template>
        <error-details v-if="errorId" :id="errorId" :kind="tab" @close="errorId=null" @changed="load()"/>
        <c-modal v-if="detail" title="记录详情" @close="detail=null"><detail-panel :items="details"/><copy-button v-if="detail.request_id" :text="detail.request_id"/></c-modal>
        <c-modal v-if="rule" :title="rule.id ? '编辑规则' : '新增规则'" :busy="saving" @close="rule=null">
            <form class="c-stack" @submit.prevent="change('save')"><form-fields :fields="ruleFields" v-model="rule"/>
                <div class="c-form">
                    <label class="c-field">生效平台<input v-model.trim="rule.filters.platform" placeholder="全部平台"></label>
                    <label class="c-field">生效分组 ID<input type="number" min="1" v-model.number="rule.filters.group_id" :required="rule.metric_type.startsWith('group_')" :placeholder="rule.metric_type.startsWith('group_') ? '分组指标必填' : '全部分组'"></label>
                </div>
                <button class="c-btn primary" :disabled="saving">保存规则</button>
            </form>
        </c-modal>
    </section>`
};
