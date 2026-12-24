import accountsAPI from '../../../api/admin/accounts.js';
import { platforms } from '../../../api/admin/groups.js';
import { groupAdminMixin } from '../../../components/console/group-form.js';
import AccountForm, { accountTypes } from '../../../components/console/account-form.js';

const columns = [
    { key: 'id', label: 'ID', sortable: true }, { key: 'name', label: '账号', sortable: true },
    { key: 'platform', label: '平台 · 类型', sortable: true }, { key: 'groups', label: '分组' },
    { key: 'concurrency', label: '并发 · 优先级', sortable: true }, { key: 'status', label: '状态' },
    { key: 'schedulable', label: '调度' }, { key: 'last_used_at', label: '最近使用', sortable: true }
];
const titles = { edit: '编辑账号', create: '创建账号', bulk: '批量设置', stats: '用量统计', usage: '上游额度', test: '连接测试', detail: '账号详情' };
const batchActions = { 'clear-error': '清除错误', refresh: '刷新授权', delete: '删除' };
const usageWindows = { five_hour: '五小时', seven_day: '七天', seven_day_sonnet: 'Sonnet 七天', seven_day_fable: 'Fable 七天', thirty_day: '三十天', gemini_shared_daily: '每日共享', gemini_pro_daily: 'Pro 每日', gemini_flash_daily: 'Flash 每日', gemini_shared_minute: '每分钟共享', gemini_pro_minute: 'Pro 每分钟', gemini_flash_minute: 'Flash 每分钟' };

export default {
    name: 'AdminAccounts', mixins: [groupAdminMixin], components: { AccountForm },
    data() {
        return {
            load: accountsAPI.list, columns, titles, batchActions, platforms, accountTypes, usageWindows,
            filters: { search: '', platform: '', type: '', status: '', group: this.$route.query.group || '' },
            proxies: [], proxyError: '', record: null, form: {}, report: null, days: 30, result: null,
            models: [], testing: false, testController: null, output: '', testError: '', image: '',
            history: [{ key: 'date', label: '日期' }, { key: 'requests', label: '请求' }, { key: 'tokens', label: 'Token' }, { key: 'actual_cost', label: '成本 USD' }, { key: 'user_cost', label: '计费 USD' }]
        };
    },
    mounted() { this.loadProxies(); },
    beforeUnmount() { this.stopTest(); },
    methods: {
        async loadProxies() {
            this.proxyError = '';
            const { signal } = this.lifetime;
            try { this.proxies = await accountsAPI.proxies({ signal }); }
            catch (e) { if (!signal.aborted) this.proxyError = e.message; }
        },
        async open(kind, row = null) {
            if (this.busy) return;
            this.record = this.result = null;
            if (kind === 'edit' || kind === 'detail') {
                this.record = await this.show(kind, row, options => accountsAPI.get(row.id, options));
            } else if (kind === 'stats') {
                this.result = await this.show(kind, row, options => accountsAPI.stats(row.id, this.days, options));
            } else if (kind === 'usage') {
                this.result = await this.show(kind, row, options => accountsAPI.usage(row.id, options));
            } else if (kind === 'test') {
                this.form = { model_id: '', prompt: '', mode: 'default' };
                this.models = [];
                this.testError = this.output = this.image = '';
                const models = await this.show(kind, row, options => accountsAPI.models(row.id, options));
                if (models?.length) {
                    this.models = models;
                    this.form.model_id = models[0].id;
                }
            } else {
                this.form = { account_ids: [...this.selected], status: '', schedulable: '', priority: '', concurrency: '', rate_multiplier: '', proxy_id: '' };
                this.show(kind, row);
            }
        },
        submit(body) {
            const row = this.target;
            this.save(async options => {
                if (body.group_ids?.length) {
                    const check = await accountsAPI.mixed({ platform: row?.platform || body.platform, group_ids: body.group_ids, account_id: row?.id }, options);
                    if (check.has_risk) {
                        if (!(await this.$confirm(`${check.message || '检测到混合渠道风险'}，仍要继续吗？`))) return false;
                        body.confirm_mixed_channel_risk = true;
                    }
                }
                return row ? accountsAPI.update(row.id, body, options) : accountsAPI.create(body, options);
            });
        },
        schedule(row) {
            this.save(options => accountsAPI.schedule(row.id, !row.schedulable, options), `${row.schedulable ? '暂停' : '开启'} ${row.name} 的调度？`);
        },
        toggle(row) {
            const status = row.status === 'active' ? 'inactive' : 'active';
            this.save(options => accountsAPI.update(row.id, { status }, options), `${status === 'active' ? '启用' : '停用'}账号 ${row.name}？`);
        },
        async action(row, name, label) {
            const result = await this.save(options => accountsAPI[name](row.id, options), `确定${label}「${row.name}」？`, '');
            if (result) this.$toast(result.warning || '操作成功', result.warning ? 'error' : 'success');
        },
        async batch(action) {
            const body = action === 'bulk' ? Object.fromEntries(Object.entries(this.form).filter(([, value]) => value !== '')) : { account_ids: [...this.selected] };
            if (action === 'bulk' && Object.keys(body).length === 1) return this.$toast('请至少选择一项设置', 'error');
            const result = await this.save(options => action === 'bulk' ? accountsAPI.bulk(body, options) : accountsAPI.batch(action, body.account_ids, options),
                `对 ${body.account_ids.length} 个账号执行${batchActions[action] || '批量设置'}？${action==='delete' ? '删除无法撤销。' : ''}`, '');
            if (result) this.report = {
                success: result.success, failed: result.failed,
                errors: [...(result.errors || result.results?.filter(r => !r.success) || []), ...(result.warnings || [])]
            };
        },
        stopTest() {
            this.testController?.abort();
            this.testController = null;
            this.testing = false;
        },
        async runTest() {
            if (this.testing) return;
            const controller = new AbortController();
            this.testController = controller;
            const { signal } = controller;
            this.testing = true;
            this.output = this.image = this.testError = '';
            let timeout;
            const resetDeadline = () => {
                clearTimeout(timeout);
                timeout = setTimeout(() => { this.testError = '等待测试响应超时'; controller.abort(); }, 90000);
            };
            resetDeadline();
            try {
                await accountsAPI.test(this.target.id, this.form, event => {
                    if (signal.aborted) return;
                    resetDeadline();
                    if (event.type === 'test_start') this.output = `已连接 · ${event.model || this.form.model_id}\n`;
                    if (event.type === 'image') {
                        if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(event.image_url)) this.image = event.image_url;
                        this.output += '\n收到图片响应';
                    }
                    if (event.text && this.output.length < 65536) this.output += String(event.text).slice(0, 65536 - this.output.length);
                }, signal);
                if (!signal.aborted) this.output += '\n测试通过';
            } catch (e) { if (!signal.aborted) this.testError = e.message; }
            finally {
                clearTimeout(timeout);
                if (this.testController === controller) this.stopTest();
            }
        }
    },
    template: `
        <resource-page ref="list" title="账号管理" description="维护上游账号、模型映射、出口代理与调度状态" :columns="columns" :filters="filters" :load="load" v-model:selected="selected">
            <template #actions><button class="c-btn primary" @click="open('create')">＋ 创建账号</button></template>
            <template #filters="{filters:f}">
                <input v-model.trim="f.search" maxlength="100" placeholder="查找账号" aria-label="搜索账号">
                <select v-model="f.platform" aria-label="平台"><option value="">全部平台</option><option v-for="(name,id) in platforms" :value="id">{{name}}</option></select>
                <select v-model="f.type" aria-label="接入方式"><option value="">全部接入方式</option><option v-for="(name,id) in accountTypes" :value="id">{{name}}</option></select>
                <select v-model="f.group" aria-label="分组"><option value="">全部分组</option><option value="ungrouped">未分组</option><option v-for="g in groups" :value="g.id">{{g.name}}</option></select>
                <select v-model="f.status" aria-label="状态"><option value="">全部状态</option><option value="active">启用</option><option value="inactive">停用</option><option value="error">异常</option><option value="rate_limited">限流</option></select>
            </template>
            <template #default>
                <empty-state v-if="groupsError" :error="groupsError" @retry="loadGroups"/><empty-state v-if="proxyError" :error="proxyError" @retry="loadProxies"/>
                <div class="c-card c-stack" v-if="report" role="status">
                    <div class="c-row">成功 {{report.success}} · 失败 {{report.failed}} <button class="c-btn small" @click="report=null">关闭</button></div>
                    <p class="c-error" v-for="item in report.errors">#{{item.account_id}} · {{item.error || item.warning}}</p>
                </div>
                <div class="c-row" v-if="selected.length">已选 {{selected.length}} 个
                    <button class="c-btn small" @click="open('bulk')">批量设置</button>
                    <button class="c-btn small" v-for="(label,key) in batchActions" :class="{danger:key==='delete'}" @click="batch(key)">批量{{label}}</button>
                </div>
            </template>
            <template #cell-name="{row}"><button class="c-btn small" @click="open('detail',row)">{{row.name}}</button><p class="c-muted">{{row.notes}}</p></template>
            <template #cell-platform="{row}">{{platforms[row.platform] || row.platform}}<p class="c-muted">{{accountTypes[row.type] || row.type}}</p></template>
            <template #cell-groups="{row}">{{row.groups?.map(g=>g.name).join('、') || row.group_ids?.join('、') || '未分组'}}</template>
            <template #cell-concurrency="{row}">{{row.current_concurrency ?? '—'}} / {{row.concurrency}} · {{row.priority}}</template>
            <template #cell-status="{row}"><status-badge :status="row.status"/><p class="c-muted" v-if="row.rate_limit_reset_at">限流至 {{date(row.rate_limit_reset_at)}}</p></template>
            <template #cell-schedulable="{row}"><button class="c-btn small" :class="{primary:row.schedulable}" @click="schedule(row)">{{row.schedulable?'调度中':'已暂停'}}</button></template>
            <template #cell-last_used_at="{value}">{{date(value)}}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="open('edit',row)">编辑</button><button class="c-btn small" @click="open('test',row)">测试</button><button class="c-btn small" @click="open('stats',row)">用量</button>
                <button class="c-btn small" @click="open('detail',row)">更多</button>
            </template>
        </resource-page>
        <c-modal v-if="modal" wide :busy="busy" :title="titles[modal]+(target?' · '+target.name:'')" @close="stopTest(); close()">
            <empty-state v-if="pending || error" :loading="pending" :error="error" @retry="open(modal,target)"/>
            <account-form v-else-if="modal==='create'||(modal==='edit' && record)" :account="record" :groups="groups" :proxies="proxies" :busy="busy" @save="submit"/>
            <form v-else-if="modal==='bulk'" class="c-form" @submit.prevent="batch('bulk')">
                <p class="c-muted c-wide">将修改 {{form.account_ids.length}} 个账号，留空保留当前配置。</p>
                <label class="c-field">状态<select v-model="form.status"><option value="">不变</option><option value="active">启用</option><option value="inactive">停用</option></select></label>
                <label class="c-field">调度<select v-model="form.schedulable"><option value="">不变</option><option :value="true">开启</option><option :value="false">暂停</option></select></label>
                <label class="c-field">并发<input type="number" min="1" v-model.number="form.concurrency"></label>
                <label class="c-field">优先级<input type="number" min="0" v-model.number="form.priority"></label>
                <label class="c-field">成本倍率<input type="number" min="0" step="any" v-model.number="form.rate_multiplier"></label>
                <label class="c-field">代理<select v-model="form.proxy_id"><option value="">不变</option><option :value="0">直连</option><option v-for="p in proxies" :value="p.id">{{p.name}}</option></select></label>
                <button class="c-btn primary c-wide" :disabled="busy">应用设置</button>
            </form>
            <div v-else-if="modal==='detail' && record" class="c-stack">
                <detail-panel :items="[{label:'平台',value:record.platform},{label:'类型',value:accountTypes[record.type]},{label:'代理',value:record.proxy?.name || record.proxy_id || '直连'},{label:'成本倍率',value:record.rate_multiplier ?? 1},{label:'到期时间',value:record.expires_at ? date(record.expires_at*1000) : '不限'},{label:'最近使用',value:date(record.last_used_at)},{label:'备注',value:record.notes}]"/>
                <p v-if="record.error_message || record.temp_unschedulable_reason" class="c-error">{{record.error_message || record.temp_unschedulable_reason}}</p>
                <div class="c-row">
                    <button class="c-btn" @click="toggle(record)">{{record.status==='active'?'停用':'启用'}}</button>
                    <button class="c-btn" @click="schedule(record)">{{record.schedulable?'暂停调度':'开启调度'}}</button>
                    <button class="c-btn" @click="action(record,'duplicate','复制账号')">复制</button>
                    <button class="c-btn" @click="action(record,'recover','恢复账号状态')">恢复状态</button>
                    <template v-if="record.type==='oauth' || record.type==='setup-token'">
                        <button class="c-btn" @click="action(record,'refresh','刷新授权')">刷新授权</button>
                        <button class="c-btn" @click="open('usage',record)">上游额度</button>
                    </template>
                    <button v-else class="c-btn" @click="action(record,'resetQuota','重置本地额度')">重置额度</button>
                    <button class="c-btn danger" @click="action(record,'remove','删除账号')">删除</button>
                </div>
            </div>
            <div class="c-stack" v-else-if="modal==='stats' && result">
                <select v-model.number="days" @change="open('stats',target)" aria-label="统计时间"><option v-for="d in [1,7,30,90]" :value="d">最近 {{d}} 天</option></select>
                <detail-panel v-if="result.summary" :items="[{label:'请求',value:number(result.summary.total_requests)},{label:'Token',value:number(result.summary.total_tokens)},{label:'账号成本 USD',value:cost(result.summary.total_cost)},{label:'用户费用 USD',value:cost(result.summary.total_user_cost)}]"/>
                <data-table :columns="history" :rows="result.history || []" row-key="date"><template #cell-actual_cost="{value}">{{cost(value)}}</template><template #cell-user_cost="{value}">{{cost(value)}}</template></data-table>
            </div>
            <div class="c-stack" v-else-if="modal==='usage' && result">
                <p>更新时间 {{date(result.updated_at)}} · {{result.subscription_tier || target.platform}}</p>
                <p class="c-error" v-if="result.error || result.forbidden_reason">{{result.error || result.forbidden_reason}}</p>
                <template v-for="(label,key) in usageWindows"><section class="c-card" v-if="result[key]">{{label}} · {{result[key].utilization_unknown?'未知':result[key].utilization+'%'}}<progress-bar v-if="!result[key].utilization_unknown" :value="result[key].utilization" :max="100"/><p class="c-muted">重置 {{date(result[key].resets_at)}}</p></section></template>
                <div class="c-card" v-for="(q,model) in result.antigravity_quota">{{model}} · {{q.utilization}}%</div>
                <p v-if="result.grok_request_quota">请求余额 {{result.grok_request_quota.remaining}} / {{result.grok_request_quota.limit}}</p>
            </div>
            <form class="c-stack" v-else-if="modal==='test'" @submit.prevent="runTest">
                <p class="c-muted">测试将向上游发送真实请求，可能产生费用。</p>
                <label class="c-field">测试模型<input v-model.trim="form.model_id" required list="account-test-models" :disabled="testing"><datalist id="account-test-models"><option v-for="m in models" :value="m.id">{{m.display_name}}</option></datalist></label>
                <label v-if="target.platform==='openai'" class="c-field">模式<select v-model="form.mode" :disabled="testing"><option value="default">默认</option><option value="compact">Compact</option></select></label>
                <label class="c-field">媒体测试提示词（可选）<input v-model.trim="form.prompt" :disabled="testing"></label>
                <button v-if="!testing" class="c-btn primary">开始测试</button><button v-else type="button" class="c-btn" @click="stopTest(); testError='已停止测试'">停止测试</button>
                <pre v-if="output" class="c-card" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:18rem;overflow:auto">{{output}}</pre>
                <p v-if="testError" class="c-error" role="alert">{{testError}}</p><img v-if="image" :src="image" alt="测试返回图片" style="max-width:100%">
            </form>
        </c-modal>`
};
