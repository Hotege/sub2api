import { keysAPI, usageAPI, userPage } from '../../api/user.js';
import { daysAgoDateKey, formatCost, formatDateTime, formatDuration, formatNumber } from '../../format.js';
import StatCard from '../../components/console/stat-card.js';

const cost = value => '¥' + formatCost(value);
const common = [
    { key: 'created_at', label: '时间', sortable: true, format: formatDateTime },
    { key: 'model', label: '模型', sortable: true }
];
const columns = [...common,
    { key: 'api_key', label: '密钥', format: (key, row) => key?.name || '#' + row.api_key_id },
    { key: 'input_tokens', label: '输入', format: formatNumber },
    { key: 'output_tokens', label: '输出', format: formatNumber },
    { key: 'cache_read_tokens', label: '缓存读 / 写', format: (v, row) => formatNumber(v) + ' / ' + formatNumber(row.cache_creation_tokens) },
    { key: 'actual_cost', label: '实际扣费', format: cost },
    { key: 'duration_ms', label: '耗时', format: formatDuration }
];
const errors = [...common, { key: 'key_name', label: '密钥' }, { key: 'status_code', label: '状态码', sortable: true },
    { key: 'category', label: '分类' }, { key: 'message', label: '错误信息' }];

// Quote both delimiters and spreadsheet formulas in server-provided strings.
function csvCell(value) {
    const text = String(value ?? '');
    return '"' + (/^\s*[=@+\-]/.test(text) ? "'" : '') + text.replaceAll('"', '""') + '"';
}

export default {
    name: 'UserUsage', mixins: [userPage], components: { StatCard },
    data: () => ({ tab: 'logs', stats: null, keys: [], groups: [], detail: null, applied: null, exporting: false }),
    computed: {
        isErrors() { return this.tab === 'errors'; },
        columns() { return this.isErrors ? errors : columns; },
        defaults() {
            const api_key_id = Number(this.$route.query.api_key_id) || '';
            return { api_key_id, start_date: daysAgoDateKey(6), end_date: daysAgoDateKey(0), model: '',
                ...(this.isErrors ? { status_code: '', category: '' } : { group_id: '', request_type: '', billing_type: '' }) };
        },
        fields() {
            const r = this.detail;
            const rows = this.columns.map(c => ({ label: c.label, value: c.format ? c.format(r[c.key], r) : r[c.key] }));
            const extra = this.isErrors ? {
                平台: r.platform, 分组: r.group_name, 来源: r.client_ip, 上游状态: r.upstream_status_code
            } : {
                请求编号: r.request_id, 响应模型: r.response_model, 分组: r.group?.name, 来源: r.ip_address,
                计费账户: r.billing_type === 1 ? '订阅' : '余额', 计费模式: r.billing_mode,
                标准费用: cost(r.total_cost), 倍率: r.rate_multiplier, 输入费用: cost(r.input_cost), 输出费用: cost(r.output_cost),
                缓存读费: cost(r.cache_read_cost), 缓存写费: cost(r.cache_creation_cost), 首字延时: formatDuration(r.first_token_ms),
                推理强度: r.reasoning_effort, 图片数: r.image_count || undefined, 图片尺寸: r.image_size
            };
            return rows.concat(Object.entries({ ...extra, 入口: r.inbound_endpoint, 请求类型: r.request_type, 客户端: r.user_agent })
                .filter(([, value]) => value != null).map(([label, value]) => ({ label, value })));
        }
    },
    created() {
        this.read(async opts => {
            const [keys, groups] = await Promise.all([keysAPI.list({ page_size: 100 }, opts), keysAPI.groups(null, opts)]);
            return { keys: keys.items || [], groups: groups || [] };
        });
    },
    watch: {
        tab() { this.stats = null; this.applied = null; this.actionTask?.abort(); this.detail = null; }
    },
    methods: {
        cost, count: formatNumber, duration: formatDuration,
        async load(params, opts) {
            this.stats = null;
            this.applied = null;
            if (this.isErrors) return usageAPI.errors(params, opts);
            const { page, page_size, sort_by, sort_order, ...filters } = params;
            const [result, stats] = await Promise.all([usageAPI.list(params, opts), usageAPI.stats(filters, opts)]);
            if (!opts.signal.aborted) { this.stats = stats; this.applied = { ...params, total: result.total }; }
            return result;
        },
        inspect(row) {
            this.run(opts => usageAPI.detail(row.id, this.isErrors, opts), result => { this.detail = result; });
        },
        async download() {
            if (!this.applied || this.busy) return;
            const { total, ...params } = this.applied;
            if (total > 10000) return this.$toast('请缩短日期范围，每次最多导出 10,000 条。', 'error');
            this.exporting = true;
            await this.run(async opts => {
                const fields = [...columns, { key: 'request_id', label: '请求编号' }, { key: 'request_type', label: '请求类型' },
                    { key: 'total_cost', label: '标准费用' }, { key: 'rate_multiplier', label: '倍率' }];
                const csv = [fields.map(c => csvCell(c.label)).join(',')];
                for (let page = 1; page <= Math.ceil(total / 100); page++) {
                    const { items } = await usageAPI.list({ ...params, page, page_size: 100 }, opts);
                    for (const row of items) csv.push(fields.map(c => csvCell(c.key === 'api_key' ? row.api_key?.name : row[c.key])).join(','));
                }
                return new Blob(['\uFEFF', csv.join('\r\n')], { type: 'text/csv;charset=utf-8' });
            }, blob => {
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = `usage-${daysAgoDateKey(0)}.csv`;
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            });
            this.exporting = false;
        }
    },
    template: `
        <div class="c-stack">
            <c-tabs v-model="tab" :items="[{label:'使用记录',value:'logs'},{label:'错误记录',value:'errors'}]" />
            <resource-page :key="tab" :title="isErrors ? '错误记录' : '使用记录'" :load="load" :filters="defaults" :columns="columns">
                <template #actions>
                    <button class="c-btn" v-if="exporting" @click="actionTask?.abort()">取消导出</button>
                    <button class="c-btn" v-else-if="!isErrors" :disabled="busy || !applied?.total" @click="download">导出 CSV</button>
                </template>
                <template #filters="{filters}">
                    <date-range v-model:start="filters.start_date" v-model:end="filters.end_date" />
                    <input type="number" min="1" list="usage-keys" placeholder="密钥 ID" aria-label="密钥 ID" v-model.number="filters.api_key_id">
                    <datalist id="usage-keys"><option v-for="key in keys" :key="key.id" :value="key.id">{{ key.name }}</option></datalist>
                    <input type="search" aria-label="模型" v-model.trim="filters.model" placeholder="模型名称">
                    <template v-if="!isErrors">
                        <select v-model="filters.group_id" aria-label="分组"><option value="">全部分组</option><option v-for="g in groups" :value="g.id" :key="g.id">{{ g.name }}</option></select>
                        <select v-model="filters.request_type" aria-label="请求类型"><option value="">全部类型</option><option v-for="v in ['sync','stream','ws_v2','cyber','live']" :key="v">{{ v }}</option></select>
                        <select v-model="filters.billing_type" aria-label="计费方式"><option value="">全部计费方式</option><option :value="0">余额</option><option :value="1">订阅</option></select>
                    </template>
                    <template v-else><input type="number" min="100" max="599" placeholder="状态码" v-model.number="filters.status_code"><input v-model.trim="filters.category" placeholder="错误分类"></template>
                </template>
                <template #default>
                    <p v-if="error" class="c-error">筛选项加载失败：{{ error }}</p>
                    <div class="c-grid" v-if="stats && !isErrors">
                        <stat-card label="总请求数" :value="count(stats.total_requests)" :hint="'平均耗时 ' + duration(stats.average_duration_ms)" />
                        <stat-card label="Token 总量" :value="count(stats.total_tokens)" :hint="'输入 ' + count(stats.total_input_tokens) + ' · 输出 ' + count(stats.total_output_tokens)" />
                        <stat-card label="实际扣费" tone="accent" :value="cost(stats.total_actual_cost)" :hint="'标准费用 ' + cost(stats.total_cost)" />
                    </div>
                </template>
                <template #row-actions="{row}"><button class="c-btn small" :disabled="busy" @click="inspect(row)">详情</button></template>
            </resource-page>
            <c-modal v-if="detail" title="请求详情" @close="detail = null">
                <detail-panel :items="fields" />
                <pre v-if="detail.error_body" class="mt-3 whitespace-pre-wrap break-all text-xs">{{ detail.error_body }}</pre>
            </c-modal>
        </div>`
};
