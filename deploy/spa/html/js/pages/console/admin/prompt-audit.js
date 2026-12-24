import { promptAPI, auditQuery, listGroups } from '../../../api/admin/security.js';
import { formatDateTime } from '../../../format.js';

const scanners = {
    violent: '暴力', non_violent_illegal_acts: '非暴力违法行为', sexual_content_or_sexual_acts: '色情内容',
    pii: '个人隐私', suicide_and_self_harm: '自残与自杀', unethical_acts: '不道德行为',
    politically_sensitive_topics: '政治敏感话题', copyright_violation: '版权侵权', jailbreak: '越狱提示'
};
const decisions = { pass: '通过', flag: '标记', critical: '严重' };
const risks = { low: '低', medium: '中', high: '高', critical: '严重' };
const modes = { off: '关闭', async_audit: '异步审计', blocking: '请求前拦截' };
const options = obj => Object.entries(obj).map(([value, label]) => ({ value, label }));
const blank = () => ({ decision: '', risk_level: '', endpoint: '', group_id: '', user_id: '', api_key_id: '', request_id: '', prompt_hash: '', keyword: '', start_at: '', end_at: '' });

export default {
    name: 'AdminPromptAudit',
    data() {
        return {
            tab: 'events', tabs: options({ events: '审计记录', policy: '策略与端点', runtime: '运行状态' }),
            scanners, decisions, risks, modes, controller: new AbortController(),
            draft: null, groups: [], runtime: null, probes: {}, pending: false, error: '',
            filters: blank(), applied: {}, rows: [], selected: [], total: 0, page: 1, size: 20,
            loading: false, request: null, listError: '', detail: null,
            columns: [
                { key: 'created_at', label: '时间' }, { key: 'user', label: '用户 / 分组' },
                { key: 'model', label: '模型 / 端点' }, { key: 'decision', label: '结果' },
                { key: 'categories', label: '分类' }, { key: 'latency_ms', label: '耗时 (ms)' }
            ]
        };
    },
    computed: {
        opts() { return { signal: this.controller.signal }; },
        runtimeMetrics() {
            const r = this.runtime;
            if (!r) return [];
            return [
                ['进程', r.process_status], ['模式', modes[r.effective_mode]], ['配置版本（当前 / 预期）', `${r.active_config_version} / ${r.expected_config_version}`],
                ['工作线程（活跃 / 总数）', `${r.worker_active} / ${r.worker_total}`], ['队列容量', r.queue_capacity],
                ['排队中', r.queue?.queued], ['处理中', r.queue?.processing], ['重试', r.queue?.retry],
                ['累计入队', r.enqueued_total], ['已处理', r.processed_total], ['失败', r.failed_total], ['丢弃', r.dropped_total],
                ['拦截', r.guard_metrics?.blocked], ['检查超时', r.guard_metrics?.timeouts], ['P95 延迟 (ms)', r.guard_metrics?.latency_p95_ms],
                ['最近处理', formatDateTime(r.last_processed_at)], ['数据库', r.database_status], ['Redis', r.redis_status]
            ].map(([label, value]) => ({ label, value }));
        },
        eventInfo() {
            const e = this.detail;
            if (!e) return [];
            const s = e.snapshot;
            return [
                ['请求 ID', s.request_id], ['用户', s.user_email || s.username], ['用户 ID', s.user_id], ['密钥', s.api_key_name],
                ['分组', s.group_name], ['模型', s.model], ['供应商', s.provider], ['端点', s.endpoint], ['协议', s.protocol],
                ['决策', decisions[e.decision]], ['风险等级', risks[e.risk_level]], ['处置', e.action], ['提示词哈希', s.prompt_hash],
                ['字符数', s.prompt_length], ['消息数', s.message_count], ['检测端点', e.guard_endpoint_id], ['策略版本', e.policy_version],
                ['配置版本', e.config_version], ['后端', e.scanner_backend], ['扫描版本', e.scanner_version], ['耗时 (ms)', e.latency_ms]
            ].map(([label, value]) => ({ label, value }));
        }
    },
    created() { this.load(); this.refresh(); },
    beforeUnmount() { this.controller.abort(); this.request?.abort(); },
    methods: {
        formatDateTime,
        async action(fn) {
            if (this.pending) return;
            this.pending = true;
            this.error = '';
            try { await fn(); }
            catch (e) { if (!this.opts.signal.aborted) this.error = e.message; }
            finally { this.pending = false; }
        },
        setDraft(config) {
            this.draft = { ...config, group_ids: config.group_ids || [], scanners: config.scanners || [],
                endpoints: (config.endpoints || []).map(ep => ({ ...ep, original_url: ep.base_url, token: '', clear_token: false })) };
            this.probes = {};
        },
        refreshRuntime() {
            this.action(async () => { this.runtime = await promptAPI.runtime(this.opts); });
        },
        refresh() {
            this.action(async () => {
                const errors = [];
                await Promise.all([
                    promptAPI.runtime(this.opts).then(value => { this.runtime = value; }),
                    listGroups(this.opts).then(value => { this.groups = value || []; }),
                    promptAPI.config(this.opts).then(value => { this.setDraft(value); })
                ].map(task => task.catch(e => errors.push(e.message))));
                this.error = errors.join('；');
            });
        },
        add() {
            const n = this.draft.endpoints.length + 1;
            this.draft.endpoints.push({ id: `guard-${Date.now()}-${n}`, name: `Guard ${n}`, model: 'sileader/qwen3guard:0.6b',
                base_url: '', enabled: true, token: '', clear_token: false, timeout_ms: 3000, input_limit: 4000 });
        },
        move(index) {
            const rows = this.draft.endpoints;
            rows.splice(index - 1, 0, rows.splice(index, 1)[0]);
        },
        probe(ep) {
            this.action(async () => { this.probes[ep.id] = await promptAPI.probe(ep, this.opts); });
        },
        save() {
            this.action(async () => {
                if (!this.draft.all_groups && !this.draft.group_ids.length) throw new Error('请选择至少一个适用分组');
                if (!await this.$confirm('确认保存审计策略及端点？已移除的端点及选中清除的凭据将失效。')) return;
                this.setDraft(await promptAPI.save(this.draft, this.opts));
                this.$toast('策略已保存', 'success');
                this.runtime = await promptAPI.runtime(this.opts);
            });
        },
        search(reset = false) {
            if (reset) this.filters = blank();
            try { this.applied = auditQuery(this.filters, 'start_at', 'end_at'); }
            catch (e) { this.listError = e.message; return; }
            this.page = 1;
            this.load();
        },
        async load() {
            this.request?.abort();
            const request = this.request = new AbortController();
            this.loading = true;
            this.listError = '';
            this.selected = [];
            try {
                const res = await promptAPI.events({ ...this.applied, page: this.page, page_size: this.size }, { signal: request.signal });
                if (request.signal.aborted) return;
                this.rows = res.items || [];
                this.total = res.total || 0;
                if (this.page > 1 && !this.rows.length) { this.page = 1; this.load(); }
            } catch (e) { if (!request.signal.aborted) this.listError = e.message; }
            finally { if (!request.signal.aborted) this.loading = false; }
        },
        show(id) { this.action(async () => { this.detail = await promptAPI.get(id, this.opts); }); },
        remove(ids) {
            this.action(async () => {
                if (!ids.length || !await this.$confirm(`永久删除选中的 ${ids.length} 条审计事件及关联任务？`)) return;
                const res = ids.length === 1 ? await promptAPI.remove(ids[0], this.opts) : await promptAPI.removeMany(ids, this.opts);
                this.afterDelete(res);
            });
        },
        removeMatching() {
            this.action(async () => {
                const filter = this.applied;
                if (JSON.stringify(filter) !== JSON.stringify(auditQuery(this.filters, 'start_at', 'end_at'))) throw new Error('筛选条件已修改，请先查询');
                if (!filter.start_at || !filter.end_at) throw new Error('按条件删除需要明确起止时间');
                const preview = await promptAPI.preview(filter, this.opts);
                if (!preview.matched_count) return this.$toast('没有匹配的事件', 'success');
                if (!await this.$confirm(`永久删除 ${formatDateTime(filter.start_at)} 至 ${formatDateTime(filter.end_at)} 符合筛选条件的 ${preview.matched_count} 条事件及关联任务？范围包括所有分页。`)) return;
                this.afterDelete(await promptAPI.removeMatching(filter, preview, this.opts));
            });
        },
        afterDelete(res) {
            this.$toast(`已删除 ${res.deleted_events} 条事件及 ${res.deleted_jobs} 个任务`, 'success');
            this.load();
        }
    },
    template: `
    <section class="c-stack">
        <page-header title="提示词审计" description="查看检测事件、配置检测策略及按优先级切换的服务端点。">
            <button class="c-btn" :disabled="pending" @click="refresh">重新读取配置</button>
        </page-header>
        <c-tabs v-model="tab" :items="tabs" />
        <p v-if="error" class="c-error" role="alert">{{error}}</p>
        <template v-if="tab==='events'">
            <form class="c-card c-stack" @submit.prevent="search()">
                <div class="c-row">
                    <input v-model="filters.keyword" placeholder="关键词">
                    <select v-model="filters.decision"><option value="">全部结果</option><option v-for="(label,key) in decisions" :key="key" :value="key">{{label}}</option></select>
                    <select v-model="filters.risk_level"><option value="">全部风险等级</option><option v-for="(label,key) in risks" :key="key" :value="key">{{label}}</option></select>
                    <select v-model="filters.group_id"><option value="">全部分组</option><option v-for="g in groups" :key="g.id" :value="g.id">{{g.name}}</option></select>
                </div>
                <details><summary class="cursor-pointer font-bold">请求与时间筛选</summary>
                    <div class="c-form mt-3">
                        <input v-model="filters.endpoint" placeholder="请求端点"><input v-model="filters.request_id" placeholder="请求 ID">
                        <input v-model.number="filters.user_id" type="number" min="1" placeholder="用户 ID"><input v-model.number="filters.api_key_id" type="number" min="1" placeholder="密钥 ID">
                        <input class="c-wide" v-model="filters.prompt_hash" placeholder="提示词哈希">
                        <label class="c-field">开始时间<input v-model="filters.start_at" type="datetime-local"></label>
                        <label class="c-field">结束时间<input v-model="filters.end_at" type="datetime-local"></label>
                    </div>
                </details>
                <div class="c-row"><button class="c-btn primary" :disabled="pending">查询</button><button type="button" class="c-btn" :disabled="pending" @click="search(true)">重置</button>
                    <button class="c-btn danger" type="button" :disabled="pending || loading || !selected.length" @click="remove([...selected])">删除已选 ({{selected.length}})</button>
                    <button class="c-btn danger" type="button" :disabled="pending || loading || !!listError" @click="removeMatching">按条件删除</button>
                </div>
            </form>
            <empty-state v-if="listError" :error="listError" @retry="search()" />
            <template v-else>
                <data-table :columns="columns" :rows="rows" :loading="loading" v-model:selected="selected">
                    <template #cell-created_at="{row}">{{formatDateTime(row.created_at)}}</template>
                    <template #cell-user="{row}">{{row.snapshot.user_email || row.snapshot.username}}<div class="c-muted">{{row.snapshot.group_name}}</div></template>
                    <template #cell-model="{row}">{{row.snapshot.model}}<div class="c-muted">{{row.snapshot.endpoint}}</div></template>
                    <template #cell-decision="{row}"><status-badge :status="row.decision==='pass'?'success':'error'" :label="decisions[row.decision]" /> {{risks[row.risk_level]}}</template>
                    <template #cell-categories="{row}">{{(row.categories || []).map(k => scanners[k] || k).join('、') || '—'}}</template>
                    <template #actions="{row}"><button class="c-btn small" :disabled="pending" @click="show(row.id)">详情</button><button class="c-btn danger small" :disabled="pending" @click="remove([row.id])">删除</button></template>
                </data-table>
                <c-pagination v-model:page="page" v-model:page-size="size" :total="total" @change="load" />
            </template>
        </template>
        <form v-else-if="tab==='policy' && draft" @submit.prevent="save">
            <fieldset :disabled="pending" class="c-stack min-w-0">
                <div class="c-card c-stack">
                    <h2 class="font-bold">策略 · 版本 {{draft.config_version}} · {{modes[draft.effective_mode]}}</h2>
                    <div class="c-row">
                        <label><input type="checkbox" v-model="draft.enabled"> 启用审计</label>
                        <label><input type="checkbox" v-model="draft.blocking_enabled" :disabled="!draft.enabled"> 请求前拦截</label>
                        <label><input type="checkbox" v-model="draft.blocking_latest_turn_only"> 拦截仅检查最新对话</label>
                        <label><input type="checkbox" v-model="draft.store_pass_events"> 保存通过记录</label>
                    </div>
                    <div class="c-form">
                        <label class="c-field">工作线程<input type="number" min="1" max="32" required v-model.number="draft.worker_count"></label>
                        <label class="c-field">队列容量<input type="number" min="1" max="100000" required v-model.number="draft.queue_capacity"></label>
                    </div>
                    <h3 class="font-bold">检测项</h3>
                    <div class="c-row"><label v-for="(label,key) in scanners" :key="key"><input type="checkbox" :value="key" v-model="draft.scanners"> {{label}}</label></div>
                    <label><input type="checkbox" v-model="draft.all_groups"> 适用全部分组</label>
                    <div v-if="!draft.all_groups" class="c-row"><label v-for="g in groups" :key="g.id"><input type="checkbox" v-model="draft.group_ids" :value="g.id"> {{g.name}}</label></div>
                </div>
                <div class="c-row"><strong>服务端点 · 从上到下依次尝试</strong><button type="button" class="c-btn" @click="add">新增端点</button></div>
                <div v-for="(ep,i) in draft.endpoints" :key="ep.id" class="c-card c-stack">
                    <div class="c-row"><label><input type="checkbox" v-model="ep.enabled"> 启用 #{{i+1}}</label><span class="c-muted">{{ep.has_token?'已配置凭据':'未配置凭据'}}</span>
                        <button class="c-btn small" type="button" :disabled="!i" @click="move(i)">上移</button>
                        <button class="c-btn small" type="button" :disabled="ep.clear_token" @click="probe(ep)">测试端点</button>
                        <button class="c-btn small danger" type="button" @click="draft.endpoints.splice(i,1)">移除</button>
                    </div>
                    <div class="c-form">
                        <label class="c-field">名称<input v-model.trim="ep.name" required></label><label class="c-field">模型<input v-model.trim="ep.model" required></label>
                        <label class="c-field c-wide">OpenAI 兼容地址<input type="url" required v-model.trim="ep.base_url"></label>
                        <label class="c-field">超时 (ms)<input type="number" min="100" max="30000" required v-model.number="ep.timeout_ms"></label>
                        <label class="c-field">最大字符数<input type="number" min="128" max="100000" required v-model.number="ep.input_limit"></label>
                        <label class="c-field">令牌<input type="password" autocomplete="new-password" placeholder="留空保留现值" :disabled="ep.clear_token" v-model="ep.token"></label>
                        <label v-if="ep.has_token"><input type="checkbox" v-model="ep.clear_token"> 清除原有令牌</label>
                    </div>
                    <p v-if="probes[ep.id]" :class="probes[ep.id].ok?'c-muted':'c-error'">{{probes[ep.id].status}} · {{probes[ep.id].latency_ms}} ms · {{probes[ep.id].message}}</p>
                </div>
                <button class="c-btn primary">保存策略与端点</button>
            </fieldset>
        </form>
        <div v-else-if="tab==='runtime' && runtime" class="c-card c-stack">
            <button class="c-btn" :disabled="pending" @click="refreshRuntime">刷新状态</button>
            <detail-panel :items="runtimeMetrics" />
            <p class="c-error" v-if="runtime.config_load_error || runtime.last_error_message">{{runtime.config_load_error || runtime.last_error_message}}</p>
            <p v-for="(result,id) in runtime.endpoints" :key="id">{{id}} · {{result.status}} · {{result.latency_ms}} ms · {{result.message}}</p>
        </div>
        <empty-state v-else :loading="pending" :error="error" @retry="refresh" />
        <c-modal v-if="detail" :title="'审计事件 #' + detail.id" @close="detail=null">
            <div class="c-stack break-all">
                <detail-panel :items="eventInfo" />
                <p>{{detail.snapshot.redacted_preview}}</p>
                <details v-if="detail.snapshot.full_prompt"><summary class="cursor-pointer">查看完整提示词（可能包含敏感内容）</summary><pre class="whitespace-pre-wrap text-xs">{{detail.snapshot.full_prompt}}</pre></details>
                <article v-for="(item,i) in detail.issue_summaries" :key="i" class="c-card">
                    <strong>{{item.title || item.category}} · {{item.severity_label || item.severity}} · {{item.score}}</strong>
                    <p>{{item.description}}</p><p class="c-muted">{{item.action_label || item.action}} · {{item.evidence}}</p>
                </article>
                <p v-for="(v,k) in detail.scanner_scores" :key="k">{{scanners[k] || k}}：{{v}}</p>
            </div>
        </c-modal>
    </section>`
};
