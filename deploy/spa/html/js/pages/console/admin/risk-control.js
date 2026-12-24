import { riskAPI, listGroups } from '../../../api/admin/security.js';
import { formatDateTime } from '../../../format.js';

const split = text => [...new Set(text.split(/\r?\n/).map(x => x.trim()).filter(Boolean))];
const options = choices => Object.entries(choices).map(([value, label]) => ({ value, label }));
const pick = (obj, keys) => Object.fromEntries(keys.map(key => [key, obj[key]]));
const switches = {
    enabled: '启用内容审计', record_non_hits: '记录未命中请求', email_on_hit: '命中时通知',
    auto_ban_enabled: '达到阈值自动封禁', cyber_policy_exclude_from_ban_count: '网络安全策略不计入封禁次数',
    pre_hash_check_enabled: '预检查已命中哈希'
};
const numbers = {
    sample_rate: ['采样率 (%)', 0, 100], worker_count: ['工作线程', 1], queue_size: ['队列容量', 1],
    block_status: ['拦截 HTTP 状态码', 400, 599], ban_threshold: ['封禁阈值（次）', 1],
    violation_window_hours: ['违规窗口（小时）', 1], hit_retention_days: ['命中记录保留（天）', 1],
    non_hit_retention_days: ['未命中记录保留（天）', 1, 3]
};
const modes = { pre_block: '请求前拦截', observe: '观察', off: '关闭' };

function engineDraft(config, name) {
    const e = config.engine_configs?.[name] || (config.engine === name ? config : {});
    return {
        base_url: e.base_url || (name === 'typesafe' ? 'https://api.typesafe.ai' : 'https://api.openai.com'),
        configuredURL: e.api_key_configured || e.api_key_count ? e.base_url : '',
        model: e.model || (name === 'typesafe' ? 'jev-latest' : 'omni-moderation-latest'),
        proxy_id: e.proxy_id || 0, timeout_ms: e.timeout_ms ?? 3000, retry_count: e.retry_count ?? 2,
        thresholds: { ...e.thresholds }, keys: '', mode: 'append', statuses: e.api_key_statuses || [], remove: []
    };
}

function enginePayload(engine) {
    const result = pick(engine, ['base_url', 'model', 'proxy_id', 'timeout_ms', 'retry_count']);
    if (Object.keys(engine.thresholds).length) result.thresholds = engine.thresholds;
    if (engine.mode === 'clear') return { ...result, clear_api_key: true };
    if (engine.configuredURL && engine.configuredURL !== engine.base_url && engine.mode !== 'replace') throw new Error('更换引擎地址需替换或清除原有密钥');
    const keys = split(engine.keys);
    if (!keys.length && engine.mode === 'replace') throw new Error('替换密钥时必须提供新密钥');
    if (keys.length) Object.assign(result, { api_keys: keys, api_keys_mode: engine.mode });
    if (engine.mode === 'append' && engine.remove.length) result.delete_api_key_hashes = engine.remove;
    return result;
}

export default {
    name: 'AdminRiskControl',
    data() {
        return {
            tab: 'logs', tabs: options({ logs: '审计记录', policy: '规则与引擎', runtime: '运行状态' }),
            switches, numbers, modes, controller: new AbortController(), busy: false, error: '',
            draft: null, engines: {}, status: null, detail: null, groups: [], accounts: [], search: '',
            testPrompt: '', tested: null, hash: '',
            filters: { search: '', result: '', group_id: '', endpoint: '', from: '', to: '' },
            columns: [
                { key: 'created_at', label: '时间' }, { key: 'user_email', label: '用户 / 分组' },
                { key: 'model', label: '模型' }, { key: 'action', label: '处置' },
                { key: 'highest_category', label: '主要风险' }, { key: 'violation_count', label: '违规次数' }
            ]
        };
    },
    computed: {
        opts() { return { signal: this.controller.signal }; },
        engine() { return this.engines[this.draft?.engine]; },
        metrics() {
            const r = this.status;
            if (!r) return [];
            return [
                ['审计模式', modes[r.mode]], ['工作线程（活跃 / 上限）', `${r.active_workers} / ${r.max_workers}`],
                ['排队中 / 容量', `${r.queue_length} / ${r.queue_size}`], ['已入队', r.enqueued], ['已处理', r.processed],
                ['已丢弃', r.dropped], ['错误', r.errors], ['拦截检查', r.pre_block_checked], ['已通过', r.pre_block_allowed],
                ['已阻止', r.pre_block_blocked], ['平均耗时 (ms)', r.pre_block_avg_latency_ms], ['命中哈希', r.flagged_hash_count],
                ['最近清理', formatDateTime(r.last_cleanup_at)]
            ].map(([label, value]) => ({ label, value }));
        },
        detailItems() {
            const d = this.detail;
            if (!d) return [];
            return [
                ['请求 ID', d.request_id], ['请求时间', formatDateTime(d.created_at)], ['用户', d.user_email],
                ['密钥名称', d.api_key_name], ['分组', d.group_name], ['端点', d.endpoint], ['供应商', d.provider],
                ['模型', d.model], ['引擎', d.engine_meta?.engine], ['规则版本', d.engine_meta?.rules_version],
                ['模式', modes[d.mode]], ['处置', d.action], ['命中词', d.matched_keyword], ['违规次数', d.violation_count],
                ['自动封禁', d.auto_banned ? '是' : '否'], ['已发邮件', d.email_sent ? '是' : '否'],
                ['排队耗时 (ms)', d.queue_delay_ms], ['上游耗时 (ms)', d.upstream_latency_ms]
            ].map(([label, value]) => ({ label, value }));
        }
    },
    created() { this.refresh(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        formatDateTime, load: riskAPI.logs,
        async action(fn) {
            if (this.busy) return;
            this.busy = true;
            this.error = '';
            try { await fn(); }
            catch (e) { if (!this.opts.signal.aborted) { this.error = e.message; this.$toast(e.message, 'error'); } }
            finally { this.busy = false; }
        },
        setConfig(c) {
            c.engine ||= 'openai';
            this.engines = { openai: engineDraft(c, 'openai'), typesafe: engineDraft(c, 'typesafe') };
            this.draft = {
                ...c, group_ids: c.group_ids || [], excluded_account_ids: c.excluded_account_ids || (c.excluded_accounts || []).map(x => x.id),
                keywordText: (c.blocked_keywords || []).join('\n'), modelType: c.model_filter?.type || 'all',
                modelText: (c.model_filter?.models || []).join('\n')
            };
            this.accounts = [...(c.excluded_accounts || [])];
            this.tested = null;
        },
        refresh() {
            this.action(async () => {
                const errors = [];
                await Promise.all([
                    riskAPI.config(this.opts).then(c => this.setConfig(c)),
                    riskAPI.status(this.opts).then(s => { this.status = s; }),
                    listGroups(this.opts).then(groups => { this.groups = groups || []; })
                ].map(task => task.catch(e => errors.push(e.message))));
                this.error = errors.join('；');
            });
        },
        reloadStatus() { this.action(async () => { this.status = await riskAPI.status(this.opts); }); },
        findAccounts() {
            this.action(async () => {
                const results = await riskAPI.accounts({ search: this.search, limit: 50, all_groups: this.draft.all_groups,
                    group_ids: this.draft.all_groups ? '' : this.draft.group_ids.join(',') }, this.opts);
                const kept = this.accounts.filter(x => this.draft.excluded_account_ids.includes(x.id));
                this.accounts = [...new Map([...kept, ...(results || [])].map(x => [x.id, x])).values()];
            });
        },
        save() {
            this.action(async () => {
                const d = this.draft;
                const models = d.modelType === 'all' ? [] : split(d.modelText);
                if (d.modelType !== 'all' && !models.length) throw new Error('请填写过滤的模型名称');
                if (!d.all_groups && !d.group_ids.length) throw new Error('请选择适用分组');
                const engines = Object.fromEntries(Object.entries(this.engines).map(([name, value]) => [name, enginePayload(value)]));
                const body = {
                    ...pick(d, [...Object.keys(switches), ...Object.keys(numbers), 'engine', 'mode', 'block_message', 'all_groups', 'excluded_account_ids', 'keyword_blocking_mode']),
                    ...engines[d.engine], engine_configs: engines, group_ids: d.all_groups ? [] : d.group_ids,
                    blocked_keywords: split(d.keywordText), model_filter: { type: d.modelType, models }
                };
                const destructive = Object.keys(this.engines).filter(k => this.engines[k].mode !== 'append' || this.engines[k].remove.length);
                if (!await this.$confirm(`确认保存内容审计规则及两个引擎的设置？${destructive.length ? '将删除或替换密钥：' + destructive.join('、') : ''}`)) return;
                this.setConfig(await riskAPI.save(body, this.opts));
                this.$toast('内容审计配置已保存', 'success');
                this.status = await riskAPI.status(this.opts);
            });
        },
        test() {
            this.action(async () => {
                const keys = split(this.engine.keys);
                if (this.engine.configuredURL && this.engine.configuredURL !== this.engine.base_url && !keys.length) throw new Error('更换地址后，请使用新输入的密钥测试');
                this.tested = await riskAPI.test({ ...pick(this.engine, ['base_url', 'model', 'timeout_ms', 'proxy_id', 'thresholds']),
                    engine: this.draft.engine, api_keys: keys.length ? keys : undefined, prompt: this.testPrompt || undefined }, this.opts);
            });
        },
        unban(row) {
            this.action(async () => {
                if (!await this.$confirm(`确认解除用户 ${row.user_email || row.user_id} 的自动封禁？`)) return;
                await riskAPI.unban(row.user_id, this.opts);
                this.$toast('已解除封禁', 'success');
                this.$refs.logs?.refresh();
            });
        },
        removeHash(all) {
            this.action(async () => {
                if (!await this.$confirm(all ? '清除全部命中哈希？此操作无法撤销。' : '确认移除此命中哈希？')) return;
                const res = all ? await riskAPI.clearHashes(this.opts) : await riskAPI.removeHash(this.hash, this.opts);
                this.$toast(all ? `已清理 ${res.deleted} 条` : res.deleted ? '已移除' : '未找到该哈希', 'success');
                this.hash = '';
                this.status = await riskAPI.status(this.opts);
            });
        }
    },
    template: `
    <section class="c-stack">
        <page-header title="内容审计" description="查看命中记录，管理审计引擎、拦截规则和封禁措施。">
            <button class="c-btn" @click="refresh" :disabled="busy">重新读取配置</button>
        </page-header>
        <c-tabs v-model="tab" :items="tabs" />
        <p v-if="error" class="c-error">{{error}}</p>
        <resource-page v-if="tab==='logs'" ref="logs" title="审计记录" :load="load" :filters="filters" :columns="columns">
            <template #filters="{filters:f}">
                <input v-model="f.search" placeholder="用户 / 请求 ID / 模型"><input v-model="f.endpoint" placeholder="端点路径">
                <select v-model="f.result"><option value="">全部结果</option><option value="hit">命中</option><option value="blocked">拦截</option><option value="pass">通过</option><option value="error">错误</option></select>
                <select v-model="f.group_id"><option value="">全部分组</option><option v-for="g in groups" :key="g.id" :value="g.id">{{g.name}}</option></select>
                <label class="c-field">开始时间<input v-model="f.from" type="datetime-local"></label>
                <label class="c-field">结束时间<input v-model="f.to" type="datetime-local"></label>
            </template>
            <template #cell-created_at="{row}">{{formatDateTime(row.created_at)}}</template>
            <template #cell-user_email="{row}">{{row.user_email || '—'}}<div class="c-muted">{{row.group_name}}</div></template>
            <template #cell-action="{row}"><status-badge :status="row.flagged || row.error ? 'error' : 'success'" :label="row.action" /></template>
            <template #cell-highest_category="{row}">{{row.matched_keyword || row.highest_category || '—'}} · {{row.highest_score}}</template>
            <template #row-actions="{row}"><button class="c-btn small" @click="detail=row">详情</button>
                <button v-if="row.auto_banned && row.user_id && row.user_status==='disabled'" :disabled="busy" class="c-btn small danger" @click="unban(row)">解封</button>
            </template>
        </resource-page>
        <form v-else-if="tab==='policy' && draft" @submit.prevent="save">
            <fieldset :disabled="busy" class="c-stack min-w-0">
                <div class="c-card c-stack">
                    <h2 class="font-bold">执行策略</h2>
                    <div class="c-row"><label v-for="(label,key) in switches" :key="key"><input type="checkbox" v-model="draft[key]"> {{label}}</label></div>
                    <div class="c-form">
                        <label class="c-field">运行模式<select v-model="draft.mode"><option v-for="(label,key) in modes" :key="key" :value="key">{{label}}</option></select></label>
                        <label class="c-field">拦截来源<select v-model="draft.keyword_blocking_mode"><option value="keyword_and_api">关键词和 API</option><option value="keyword_only">仅关键词</option><option value="api_only">仅 API</option></select></label>
                        <label v-for="(spec,key) in numbers" :key="key" class="c-field">{{spec[0]}}<input type="number" required :min="spec[1]" :max="spec[2]" v-model.number="draft[key]"></label>
                        <label class="c-field c-wide">拦截提示<input v-model="draft.block_message"></label>
                        <label class="c-field c-wide">拦截关键词（每行一个）<textarea v-model="draft.keywordText"></textarea></label>
                    </div>
                </div>
                <div class="c-card c-stack">
                    <h2 class="font-bold">适用范围</h2>
                    <label><input type="checkbox" v-model="draft.all_groups"> 适用全部分组</label>
                    <div v-if="!draft.all_groups" class="c-row"><label v-for="g in groups" :key="g.id"><input type="checkbox" :value="g.id" v-model="draft.group_ids"> {{g.name}}</label></div>
                    <div class="c-row"><input v-model.trim="search" placeholder="搜索需排除的账号" @keydown.enter.prevent="findAccounts"><button class="c-btn" type="button" @click="findAccounts">搜索账号</button></div>
                    <div class="c-row"><label v-for="a in accounts" :key="a.id"><input type="checkbox" :value="a.id" v-model="draft.excluded_account_ids"> 排除 {{a.name}} · {{a.platform}}</label></div>
                    <label class="c-field">模型范围<select v-model="draft.modelType"><option value="all">全部模型</option><option value="include">仅检查以下模型</option><option value="exclude">排除以下模型</option></select></label>
                    <textarea v-if="draft.modelType!=='all'" v-model="draft.modelText" placeholder="每行一个模型"></textarea>
                </div>
                <div class="c-card c-stack">
                    <h2 class="font-bold">审计引擎</h2>
                    <select v-model="draft.engine" @change="tested=null"><option value="openai">OpenAI</option><option value="typesafe">TypeSafe AI</option></select>
                    <div class="c-form">
                        <label class="c-field">服务地址<input type="url" required v-model.trim="engine.base_url"></label><label class="c-field">模型<input required v-model.trim="engine.model"></label>
                        <label class="c-field">代理 ID（0 为直连）<input type="number" min="0" required v-model.number="engine.proxy_id"></label>
                        <label class="c-field">超时 (ms)<input type="number" min="1" required v-model.number="engine.timeout_ms"></label>
                        <label class="c-field">重试次数<input type="number" min="0" required v-model.number="engine.retry_count"></label>
                        <label class="c-field">密钥操作<select v-model="engine.mode"><option value="append">保留并追加</option><option value="replace">替换全部</option><option value="clear">清空全部</option></select></label>
                    </div>
                    <label v-for="item in engine.statuses" :key="item.key_hash"><input type="checkbox" :disabled="engine.mode!=='append'" v-model="engine.remove" :value="item.key_hash"> 移除 {{item.masked}} · {{item.status}} · 成功 {{item.success_count}} / 失败 {{item.failure_count}}</label>
                    <label v-if="engine.mode!=='clear'" class="c-field">新密钥（每行一个）<textarea autocomplete="off" v-model="engine.keys" placeholder="不修改请留空"></textarea></label>
                    <details v-if="Object.keys(engine.thresholds).length"><summary class="cursor-pointer font-bold">各分类阈值（0–1）</summary>
                        <div class="c-form mt-3"><label v-for="(_,key) in engine.thresholds" :key="key" class="c-field">{{key}}<input type="number" step="any" min="0" max="1" required v-model.number="engine.thresholds[key]"></label></div>
                    </details>
                    <input v-model="testPrompt" placeholder="可选：输入测试文本">
                    <button class="c-btn" type="button" :disabled="engine.mode==='clear' || (engine.mode==='replace' && !engine.keys.trim())" @click="test">{{engine.keys.trim() ? '测试输入的密钥' : '测试已保存密钥'}}</button>
                    <div v-if="tested"><p v-for="it in tested.items" :key="it.index">{{it.masked}} · {{it.status}} · {{it.last_latency_ms}} ms · {{it.last_error}}</p>
                        <p v-if="tested.audit_result">{{tested.audit_result.flagged ? '命中':'通过'}} · {{tested.audit_result.highest_category}} · {{tested.audit_result.highest_score}}</p>
                    </div>
                </div>
                <button class="c-btn primary">保存审计设置</button>
            </fieldset>
        </form>
        <div v-else-if="tab==='runtime' && status" class="c-card c-stack">
            <div class="c-row"><strong>{{status.engine}} · {{status.enabled && status.risk_control_enabled ? '运行中':'已停用'}}</strong><button class="c-btn" @click="reloadStatus" :disabled="busy">刷新状态</button></div>
            <detail-panel :items="metrics" />
            <p v-for="k in status.pre_block_api_key_loads" :key="k.key_hash">{{k.masked}} · {{k.status}} · 活跃 {{k.active}} · 总计 {{k.total}} · 错误 {{k.errors}} · 平均 {{k.avg_latency_ms}} ms</p>
            <div class="c-row"><input v-model.trim="hash" placeholder="已命中的输入哈希"><button class="c-btn" :disabled="busy || !hash" @click="removeHash(false)">移除哈希</button><button class="c-btn danger" :disabled="busy" @click="removeHash(true)">清空哈希库</button></div>
        </div>
        <empty-state v-else :loading="busy" :error="error" @retry="refresh" />
        <c-modal v-if="detail" title="内容审计详情" @close="detail=null">
            <div class="c-stack break-all">
                <detail-panel :items="detailItems" /><p class="c-error" v-if="detail.error">{{detail.error}}</p>
                <pre class="whitespace-pre-wrap text-xs">{{detail.input_excerpt}}</pre>
                <p v-for="(value,key) in detail.category_scores" :key="key">{{key}} · 评分 {{value}} · 阈值 {{detail.threshold_snapshot?.[key] ?? '—'}}</p>
            </div>
        </c-modal>
    </section>`
};
