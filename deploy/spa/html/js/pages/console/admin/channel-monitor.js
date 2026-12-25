import { monitors, templates } from '../../../api/admin/channels.js';
import { resourceActions } from '../../../api/admin/resources.js';
import { quotaBalance } from '../../../api/payment.js';
import { formatDateTime } from '../../../format.js';

const templateProviders = ['openai', 'anthropic', 'gemini', 'grok', 'ollama_cloud'];
const providers = [...templateProviders, 'antigravity', 'kimi', 'zhipu', 'deepseek', 'minimax'];
const names = text => [...new Set(text.split(/[,，\n]/).map(s => s.trim()).filter(Boolean))];
const thresholds = {
    minimum_sample: '最少样本', target_ttft_ms: '首字目标 (ms)', warning_ttft_ms: '首字预警 (ms)', critical_ttft_ms: '首字严重 (ms)',
    warning_error_rate: '错误率预警', critical_error_rate: '错误率严重', warning_cache_rate: '缓存率预警', critical_cache_rate: '缓存率严重',
    error_weight: '错误权重', ttft_weight: '首字权重', cache_weight: '缓存权重'
};
const categories = { content_policy: '内容政策', authentication: '认证', context_limit: '上下文过长', invalid_request: '无效请求',
    model_unsupported: '模型不支持', group_access: '分组权限', quota_or_balance: '余额或配额不足', account_pool_unavailable: '账号池不可用',
    rate_or_capacity: '限流', timeout: '超时', transport_or_stream: '传输错误', upstream_forbidden: '上游拒绝', not_found: '未找到',
    client_cancelled: '客户端取消', upstream_5xx: '上游服务错误', internal: '内部错误', other: '其他' };

function configForm(config) {
    return { ...config, group_ids: config.group_ids || [], ignored_error_categories: config.ignored_error_categories || [],
        platforms: (config.platforms || []).map(p => ({ ...p, models: (p.models || []).join(', ') })) };
}

const PassiveMonitor = {
    props: { active: Boolean },
    mixins: [resourceActions],
    data: () => ({
        form: null, thresholds, categories, groups: [], platform: '', error: '',
        columns: [{ key: 'platform', label: '平台' }, { key: 'group_name', label: '分组' }, { key: 'model', label: '模型' },
            { key: 'requests', label: '成功 / 总请求' }, { key: 'latency', label: '首字 P95' }, { key: 'health', label: '健康评分' }]
    }),
    computed: {
        available() {
            const all = [...new Set([...providers, 'opencode_go', 'typesafe', 'command_code', 'cline', ...this.groups.map(g => g.platform)])];
            return all.filter(p => p && p !== 'composite' && !this.form.platforms.some(i => i.platform === p));
        }
    },
    mounted() { this.load(); },
    methods: {
        load() {
            this.run(async options => {
                this.error = '';
                try {
                    const [config, groups] = await Promise.all([monitors.config(options), monitors.groups(options)]);
                    this.form = configForm(config);
                    this.groups = groups;
                } catch (error) { this.error = error.message; }
            });
        },
        async matrix({ range, group_by }, options) {
            return (await monitors.matrix({ range, group_by }, options)).items;
        },
        add() {
            if (!this.available.includes(this.platform)) return;
            this.form.platforms.push({ platform: this.platform, enabled: true, models: '' });
            this.platform = '';
        },
        save() {
            this.run(async options => {
                const body = { ...this.form, platforms: this.form.platforms.map(p => ({ ...p, models: names(p.models) })) };
                this.form = configForm(await monitors.saveConfig(body, options));
                this.done('被动监控配置已保存');
            }, '确认保存平台、分组和健康评分规则？');
        }
    },
    template: `<div class="c-stack">
        <p v-if="!active" class="c-muted">系统正在使用 V1，保存后还需在系统设置中切换到 V2 才会开始聚合。</p>
        <empty-state v-if="!form" :loading="busy" :error="error" @retry="load" />
        <form v-else class="c-card c-stack" @submit.prevent="save">
            <div class="c-row">
                <label><input type="checkbox" v-model="form.enabled"> 启用被动监控</label>
                <label>刷新周期 <select v-model="form.refresh_interval_seconds"><option :value="60">1 分钟</option><option :value="300">5 分钟</option></select></label>
            </div>
            <strong>平台与模型 · 模型留空表示全部</strong>
            <div class="c-row" v-for="(p,i) in form.platforms" :key="p.platform">
                <label><input type="checkbox" v-model="p.enabled"> {{ p.platform }}</label>
                <input v-model="p.models" placeholder="模型名称，逗号分隔" :aria-label="p.platform+' 模型'">
                <button type="button" class="c-btn small danger" @click="form.platforms.splice(i,1)">移除</button>
            </div>
            <div class="c-row"><select v-model="platform" aria-label="新增平台"><option value="">请选择平台</option><option v-for="p in available" :value="p">{{ p }}</option></select><button type="button" class="c-btn" :disabled="!platform" @click="add">添加平台</button></div>
            <details><summary>监控分组 · {{ form.group_ids.length || '全部' }}</summary>
                <div class="c-grid"><label v-for="g in groups" :key="g.id"><input type="checkbox" :value="g.id" v-model="form.group_ids"> {{ g.platform }} · {{ g.name }}</label></div>
            </details>
            <details><summary>健康阈值与权重（比例为 0 到 1）</summary>
                <div class="c-form"><label v-for="(label,key) in thresholds" class="c-field">{{ label }}
                    <input type="number" v-model.number="form.health_thresholds[key]" :min="key.endsWith('_ms') || key==='minimum_sample' ? 1 : 0" :max="key.endsWith('_ms') || key==='minimum_sample' ? null : 1" step="any" required>
                </label></div>
            </details>
            <details><summary>不计入错误率的类别 · {{ form.ignored_error_categories.length }}</summary>
                <div class="c-grid"><label v-for="(label,key) in categories"><input type="checkbox" v-model="form.ignored_error_categories" :value="key"> {{ label }}</label></div>
            </details>
            <button class="c-btn primary" :disabled="busy">保存被动监控配置</button>
        </form>
        <resource-page v-if="active" ref="list" title="健康矩阵" :load="matrix" :columns="columns" :filters="{ range:'24h',group_by:'platform' }">
            <template #filters="{filters}">
                <select v-model="filters.range" aria-label="时间范围"><option v-for="range in ['90m','24h','7d','30d']" :value="range">{{ range }}</option></select>
                <select v-model="filters.group_by" aria-label="维度"><option value="platform">平台</option><option value="platform_group">分组</option><option value="platform_model">模型</option><option value="platform_group_model">分组与模型</option></select>
            </template>
            <template #cell-requests="{row}">{{ row.metrics.success_requests }} / {{ row.metrics.request_count }}</template>
            <template #cell-latency="{row}">{{ row.metrics.ttft?.p95_ms ?? '—' }} ms</template>
            <template #cell-health="{value}">{{ value.score ?? '—' }} · {{ value.overall }}</template>
        </resource-page>
    </div>`
};

function requestFields(item) {
    return { headers: Object.entries(item.extra_headers || {}).map(([name,value]) => ({ name, value })),
        body_override_mode: item.body_override_mode || 'off', body: JSON.stringify(item.body_override || {}, null, 2) };
}

function requestPayload(form) {
    const extra_headers = Object.create(null);
    for (const header of form.headers) {
        const key = header.name.trim();
        if (!key || key in extra_headers) throw new Error('请求头名称不能为空或重复');
        extra_headers[key] = header.value;
    }
    let body_override = null;
    if (form.body_override_mode !== 'off') {
        try { body_override = JSON.parse(form.body); } catch { throw new Error('自定义请求体不是有效的 JSON'); }
        if (!body_override || typeof body_override !== 'object' || Array.isArray(body_override)) throw new Error('自定义请求体必须为对象');
    }
    return { name: form.name, provider: form.provider, api_mode: form.provider === 'openai' ? form.api_mode : 'chat_completions',
        extra_headers, body_override_mode: form.body_override_mode, body_override };
}

export default {
    name: 'AdminChannelMonitor',
    components: { PassiveMonitor },
    mixins: [resourceActions],
    inject: ['consoleState'],
    data() {
        const active = this.consoleState.settings?.channel_monitor_mode === 'v2';
        return { monitors, templates, providers, templateProviders, active, tab: active ? 'v2' : 'v1',
            tabs: [{ label: 'V1 主动监控', value: 'v1' }, { label: '请求模板', value: 'templates' }, { label: 'V2 被动监控', value: 'v2' }],
            modes: { probe: '模型探活', quota: '仅查配额', quota_probe: '探活 + 配额' },
            columns: [{ key: 'name', label: '名称' }, { key: 'provider', label: '平台 / 模式' }, { key: 'primary_model', label: '主模型' },
                { key: 'availability_7d', label: '7 天可用率' }, { key: 'primary_latency_ms', label: '延迟' }, { key: 'enabled', label: '任务' }],
            templateColumns: [{ key: 'name', label: '名称' }, { key: 'provider', label: '平台' }, { key: 'api_mode', label: '接口' },
                { key: 'description', label: '说明' }, { key: 'associated_monitors', label: '关联数' }],
            historyColumns: [{ key: 'checked_at', label: '检测时间' }, { key: 'model', label: '模型' }, { key: 'status', label: '状态' },
                { key: 'latency_ms', label: '响应 (ms)' }, { key: 'message', label: '说明 / 配额' }],
            current: {}, form: {}, catalog: [], selected: [], related: [], results: [], accounts: [], search: '', model: '', retry: null };
    },
    computed: {
        isTemplate() { return this.tab === 'templates'; },
        choices() { return this.catalog.filter(t => t.provider === this.form.provider && t.api_mode === this.form.api_mode); }
    },
    methods: {
        time: formatDateTime, quotaBalance,
        async templateList({ provider }, options) { return (await templates.list({ provider }, options)).items; },
        close() {
            if (!this.busy) { this.dialog = ''; this.form = {}; this.catalog = []; this.accounts = []; }
        },
        edit(row = {}) {
            this.run(async options => {
                const api = this.isTemplate ? templates : monitors;
                const item = row.id ? await api.get(row.id, options) : {};
                this.current = item;
                this.catalog = this.isTemplate ? [] : (await templates.list({}, options)).items;
                this.form = { name: item.name || '', description: item.description || '', provider: item.provider || 'openai',
                    api_mode: item.api_mode || 'chat_completions', check_mode: item.check_mode || 'probe', account_id: item.account_id || '',
                    endpoint: item.endpoint || '', api_key: '', primary_model: item.primary_model || '', extra_models: (item.extra_models || []).join(', '),
                    group_name: item.group_name || '', interval_seconds: item.interval_seconds || this.consoleState.settings?.channel_monitor_default_interval_seconds || 60,
                    jitter_seconds: item.jitter_seconds || 0, enabled: item.enabled ?? true, template_id: item.template_id ?? null, ...requestFields(item) };
                this.search = '';
                this.dialog = 'edit';
            });
        },
        changeProvider() {
            this.form.api_mode = 'chat_completions';
            this.form.check_mode = this.form.provider === 'antigravity' ? 'quota' : 'probe';
            this.form.account_id = '';
            this.form.template_id = null;
            this.form.api_key = '';
            this.accounts = [];
        },
        changeTemplate() {
            const item = this.choices.find(t => t.id === this.form.template_id);
            if (item) Object.assign(this.form, requestFields(item));
        },
        findAccounts() {
            this.run(async options => {
                const provider = this.form.provider;
                const result = await monitors.accounts(provider, this.search, options);
                if (provider !== this.form.provider) return;
                this.accounts = result.items.map(({ id, name }) => ({ id, name }));
                if (!this.accounts.length) this.$toast('没有找到同平台账号', 'error');
            });
        },
        save() {
            this.run(async options => {
                const f = this.form;
                const api = this.isTemplate ? templates : monitors;
                const body = requestPayload(f);
                if (this.isTemplate) {
                    body.description = f.description;
                    if (this.current.id) delete body.provider;
                } else {
                    const probe = f.check_mode !== 'quota';
                    Object.assign(body, { check_mode: f.check_mode, account_id: f.check_mode !== 'probe' ? f.account_id : this.current.id ? 0 : null,
                        endpoint: probe ? f.endpoint : '', primary_model: probe ? f.primary_model : 'quota', extra_models: probe ? names(f.extra_models) : [],
                        group_name: f.group_name, enabled: f.enabled, interval_seconds: f.interval_seconds, jitter_seconds: f.jitter_seconds });
                    if (probe && f.api_key) body.api_key = f.api_key;
                    if (probe && f.template_id) body.template_id = f.template_id;
                    else if (this.current.id) body.clear_template = true;
                }
                if (this.current.id) await api.update(this.current.id, body, options);
                else await api.create(body, options);
                this.form = {};
                this.done();
            });
        },
        toggle(row) {
            this.run(async options => {
                await monitors.update(row.id, { enabled: !row.enabled }, options);
                this.done('监控状态已更新');
            }, `确认${row.enabled ? '暂停' : '启动'}监控 ${row.name}？`);
        },
        duplicate(row) {
            this.run(async options => {
                if (this.retry?.id !== row.id) this.retry = { id: row.id, key: 'monitor-copy-' + row.id + '-' + (crypto.randomUUID?.() || Date.now()) };
                await monitors.duplicate(row.id, this.retry.key, options);
                this.retry = null;
                this.done('已复制监控');
            }, `确认复制监控 ${row.name}？`);
        },
        inspect(row, immediate = false, model = '') {
            this.run(async options => {
                this.current = row;
                this.model = model;
                if (immediate) {
                    this.results = (await monitors.check(row.id, options)).results;
                    this.$refs.list?.refresh();
                } else this.results = (await monitors.history(row.id, { model, limit: 100 }, options)).items;
                this.dialog = immediate ? 'check' : 'history';
            }, immediate ? '立即检查？模型探活会发起真实请求，可能产生费用。' : '');
        },
        associated(row) {
            this.run(async options => {
                this.current = row;
                this.related = (await templates.associated(row.id, options)).items;
                this.selected = [];
                this.dialog = 'apply';
            });
        },
        apply() {
            this.run(async options => {
                const result = await templates.apply(this.current.id, this.selected, options);
                this.done(`已同步至 ${result.affected} 个监控`);
            }, '确认用当前模板覆盖选中监控的自定义请求配置？');
        }
    },
    template: `<section class="c-stack">
        <page-header title="渠道监控" :description="active ? '当前模式：V2 被动监控。' : '当前模式：V1 主动监控。'" />
        <c-tabs :items="tabs" :model-value="tab" @update:model-value="!busy && (tab=$event)" />
        <passive-monitor v-if="tab==='v2'" :active="active" />
        <resource-page v-else ref="list" :key="tab" :title="isTemplate?'请求模板':'检测任务'" :columns="isTemplate?templateColumns:columns"
            :filters="{ provider:'', search:'', enabled:'' }" :load="isTemplate?templateList:monitors.list">
            <template #actions><button class="c-btn primary" :disabled="busy" @click="edit()">{{ isTemplate ? '新增模板' : '新增监控' }}</button></template>
            <template #filters="{filters}">
                <input v-if="!isTemplate" v-model.trim="filters.search" placeholder="搜索监控" aria-label="搜索监控">
                <select v-model="filters.provider" aria-label="平台"><option value="">所有平台</option><option v-for="p in isTemplate ? templateProviders : providers" :value="p">{{ p }}</option></select>
                <select v-if="!isTemplate" v-model="filters.enabled" aria-label="任务状态"><option value="">所有状态</option><option value="true">启用</option><option value="false">停用</option></select>
            </template>
            <template #cell-name="{row}"><strong>{{ row.name }}</strong><p class="c-muted">{{ row.group_name }}</p><p v-if="row.api_key_decrypt_failed" class="c-error">请重新填写密钥</p></template>
            <template #cell-provider="{row}">{{ row.provider }}<p>{{ modes[row.check_mode] }}</p></template>
            <template #cell-primary_model="{row}">{{ row.primary_model }}<p>{{ row.primary_status || '未检查' }}</p></template>
            <template #cell-availability_7d="{row}">{{ row.last_checked_at ? Number(row.availability_7d).toFixed(2)+'%' : '—' }}</template>
            <template #cell-primary_latency_ms="{value}">{{ value==null ? '—' : value+' ms' }}</template>
            <template #cell-enabled="{row}"><button class="c-btn small" :disabled="busy" @click="toggle(row)">{{ row.enabled ? '暂停' : '启用' }}</button></template>
            <template #row-actions="{row}">
                <button v-if="isTemplate" class="c-btn small" :disabled="busy || !row.associated_monitors" @click="associated(row)">应用到监控</button>
                <template v-else>
                    <button class="c-btn small" :disabled="busy || row.api_key_decrypt_failed" @click="inspect(row,true)">检测</button>
                    <button class="c-btn small" :disabled="busy" @click="inspect(row)">历史</button>
                    <button class="c-btn small" :disabled="busy" @click="duplicate(row)">复制</button>
                </template>
                <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
                <button class="c-btn small danger" :disabled="busy" @click="removeItem(isTemplate?templates:monitors,row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='edit'" wide :busy="busy" :title="(current.id?'编辑':'新增')+(isTemplate?'请求模板':'监控任务')" @close="close">
            <form class="c-form" @submit.prevent="save" autocomplete="off">
                <label class="c-field">名称<input v-model.trim="form.name" required maxlength="100"></label>
                <label class="c-field">平台<select v-model="form.provider" @change="changeProvider" :disabled="isTemplate && !!current.id">
                    <option v-for="p in isTemplate ? templateProviders : providers" :value="p">{{ p }}</option>
                </select></label>
                <label v-if="form.provider==='openai'" class="c-field">接口<select v-model="form.api_mode" @change="form.template_id=null"><option value="chat_completions">Chat Completions</option><option value="responses">Responses</option></select></label>
                <label v-if="isTemplate" class="c-field">说明<input v-model.trim="form.description" maxlength="500"></label>
                <template v-else>
                    <label class="c-field">检测方式<select v-model="form.check_mode" :disabled="form.provider==='antigravity'"><option v-for="(name,key) in modes" :value="key">{{ name }}</option></select></label>
                    <label class="c-field">显示分组<input v-model.trim="form.group_name" maxlength="100"></label>
                    <label class="c-field">间隔（秒）<input v-model.number="form.interval_seconds" type="number" min="15" max="3600" required></label>
                    <label class="c-field">随机偏移（秒）<input v-model.number="form.jitter_seconds" type="number" min="0" :max="form.interval_seconds-15" required></label>
                    <div class="c-row c-wide" v-if="form.check_mode!=='probe'">
                        <input v-model.trim="search" placeholder="搜索同平台账号" @keydown.enter.prevent="findAccounts"><button class="c-btn small" type="button" :disabled="busy" @click="findAccounts">查询账号</button>
                        <label class="c-field">关联账号 ID<input type="number" list="monitor-accounts" min="1" v-model.number="form.account_id" required></label>
                        <datalist id="monitor-accounts"><option v-for="a in accounts" :value="a.id">{{ a.name }}</option></datalist>
                    </div>
                    <template v-if="form.check_mode!=='quota'">
                        <label class="c-field c-wide">HTTPS 端点<input type="url" pattern="https://.+" v-model.trim="form.endpoint" maxlength="500" required></label>
                        <label class="c-field c-wide">API 密钥<input type="password" v-model.trim="form.api_key" autocomplete="new-password" :placeholder="current.api_key_masked ? '留空保留 '+current.api_key_masked : ''" :required="!current.api_key_masked || current.api_key_decrypt_failed || current.endpoint!==form.endpoint"></label>
                        <label class="c-field">主模型<input v-model.trim="form.primary_model" required maxlength="200"></label>
                        <label class="c-field">其他模型<input v-model="form.extra_models" placeholder="逗号分隔"></label>
                        <label class="c-field c-wide">从模板填入请求配置<select v-model="form.template_id" @change="changeTemplate"><option :value="null">不关联模板</option><option v-for="t in choices" :value="t.id">{{ t.name }}</option></select></label>
                    </template>
                    <label class="c-wide"><input type="checkbox" v-model="form.enabled"> 启用任务</label>
                </template>
                <details v-if="isTemplate || form.check_mode!=='quota'" class="c-wide" :open="isTemplate"><summary>自定义请求</summary>
                    <div class="c-stack">
                        <div class="c-row" v-for="(h,i) in form.headers" :key="i">
                            <input required v-model.trim="h.name" placeholder="请求头名称"><input v-model="h.value" placeholder="请求头值">
                            <button class="c-btn small danger" type="button" @click="form.headers.splice(i,1)">移除</button>
                        </div>
                        <button class="c-btn small" type="button" @click="form.headers.push({name:'',value:''})">添加请求头</button>
                        <label class="c-field">请求体覆盖方式<select v-model="form.body_override_mode"><option value="off">关闭</option><option value="merge">合并</option><option value="replace">替换</option></select></label>
                        <label class="c-field" v-if="form.body_override_mode!=='off'">自定义请求体（JSON）<textarea v-model="form.body" rows="5" required></textarea></label>
                    </div>
                </details>
                <button class="c-btn primary c-wide" :disabled="busy">保存</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='apply'" :title="'应用模板 · '+current.name" @close="close">
            <div class="c-stack"><label v-for="m in related"><input type="checkbox" v-model="selected" :value="m.id"> {{ m.name }} · {{ m.provider }}</label>
                <button class="c-btn primary" :disabled="busy || !selected.length" @click="apply">同步到选中监控</button>
            </div>
        </c-modal>
        <c-modal v-if="dialog==='check' || dialog==='history'" wide :title="current.name + (dialog==='check' ? ' · 检测结果' : ' · 最近 100 条记录')" @close="close">
            <div class="c-stack">
                <select v-if="dialog==='history'" v-model="model" :disabled="busy" @change="inspect(current,false,model)" aria-label="模型">
                    <option value="">全部模型</option><option v-for="name in [current.primary_model,...(current.extra_models||[])]" :value="name">{{ name }}</option>
                </select>
                <data-table :columns="historyColumns" :rows="results">
                    <template #cell-checked_at="{value}">{{ time(value) }}</template>
                    <template #cell-message="{row}">{{ row.message || row.quota?.error }}
                        <p v-if="row.quota?.balance!=null">{{ quotaBalance(row.quota) }}</p>
                        <p v-for="t in row.quota?.tiers">{{ t.label || t.window }} · 已用 {{ t.used_percent }}%</p>
                    </template>
                </data-table>
            </div>
        </c-modal>
    </section>`
};
