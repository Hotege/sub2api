import usersAPI from '../../../api/admin/users.js';
import { platforms } from '../../../api/admin/groups.js';
import { groupAdminMixin } from '../../../components/console/group-form.js';
import UserForm from '../../../components/console/user-form.js';

const columns = [
    { key: 'id', label: 'ID', sortable: true }, { key: 'email', label: '用户', sortable: true },
    { key: 'balance', label: '余额 / USD', sortable: true }, { key: 'concurrency', label: '并发 · RPM', sortable: true },
    { key: 'subscriptions', label: '订阅' }, { key: 'status', label: '状态' }, { key: 'created_at', label: '注册时间', sortable: true }
];
const titles = { edit: '编辑用户', create: '创建用户', balance: '调整余额', detail: '账户详情', limits: '批量修改限制', quotas: '平台额度', replace: '迁移专属分组' };
const windows = { daily: '日', weekly: '周', monthly: '月' };
const operations = { add: '增加', subtract: '扣减', set: '设置为' };
const historyTypes = { balance: '余额充值', admin_balance: '余额调整', affiliate_balance: '返利', concurrency: '并发', admin_concurrency: '并发调整', subscription: '订阅' };

const Attributes = {
    props: { user: Object },
    data: () => ({
        definitions: [], form: {}, original: {}, draft: null, busy: false, error: '', controller: new AbortController(),
        types: { text: '文本', textarea: '多行文本', email: '邮箱', date: '日期', url: '链接', number: '数字', select: '单选', multi_select: '多选' }
    }),
    computed: {
        fields() {
            return this.definitions.map(d => ({
                key: d.id, label: d.name, help: d.description, required: d.required, placeholder: d.placeholder,
                type: d.type === 'multi_select' ? 'multiselect' : d.type, min: d.validation?.min, max: d.validation?.max,
                maxlength: d.validation?.max_length, options: d.type === 'select' ? [{ label: '请选择', value: '' }, ...(d.options || [])] : d.options
            }));
        }
    },
    created() { this.load(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        async load(operation) {
            if (this.busy) return;
            this.busy = true;
            this.error = '';
            const options = { signal: this.controller.signal };
            try {
                if (operation) {
                    await operation(options);
                    this.draft = null;
                    this.$toast('用户属性已更新');
                }
                const [definitions, values] = await Promise.all([
                    usersAPI.definitions(!!this.user, options), this.user ? usersAPI.attributes(this.user.id, options) : []
                ]);
                this.definitions = definitions;
                this.original = Object.fromEntries(values.map(entry => [entry.attribute_id, entry.value]));
                this.form = { ...this.original };
                for (const d of definitions) if (d.type === 'multi_select') {
                    const selection = JSON.parse(this.form[d.id] || '[]');
                    this.form[d.id] = Array.isArray(selection) ? selection : [];
                }
            } catch (e) { if (!options.signal.aborted) this.error = e.message; }
            finally { this.busy = false; }
        },
        save() {
            const changes = {};
            for (const field of this.fields) {
                const raw = this.form[field.key];
                const value = Array.isArray(raw) ? JSON.stringify(raw) : String(raw ?? '');
                if (value !== (this.original[field.key] ?? (Array.isArray(raw) ? '[]' : ''))) changes[field.key] = value;
            }
            if (!Object.keys(changes).length) return this.$toast('没有需要更新的属性');
            this.load(opts => usersAPI.saveAttributes(this.user.id, changes, opts));
        },
        edit(row) {
            this.draft = { key: '', name: '', type: 'text', enabled: true, required: false, display_order: this.definitions.length,
                ...row, options: (row?.options || []).map(option => ({ ...option })) };
        },
        saveDefinition() {
            const { id, key, name, description, type, enabled, required, display_order, options } = this.draft;
            const body = { key, name, description, type, enabled, required, display_order };
            if (['select','multi_select'].includes(type)) {
                if (!options.length || new Set(options.map(o => o.value)).size !== options.length) return this.$toast('至少添加一个选项，且选项值不能重复', 'error');
                body.options = options;
            }
            this.load(opts => usersAPI.saveDefinition(id, body, opts));
        },
        async remove(row) {
            if (await this.$confirm(`删除属性「${row.name}」及所有用户的此项数据？此操作不可撤销。`)) this.load(opts => usersAPI.deleteDefinition(row.id, opts));
        }
    },
    template: `<fieldset class="c-stack" :disabled="busy">
        <empty-state v-if="error" :error="error" @retry="load()"/><empty-state v-else-if="busy" loading/>
        <form v-else-if="user && fields.length" @submit.prevent="save" class="c-stack">
            <form-fields v-model="form" :fields="fields"/><button class="c-btn primary">保存用户属性</button>
        </form>
        <empty-state v-else-if="user" message="未启用自定义属性"/>
        <form v-else-if="draft" class="c-form" @submit.prevent="saveDefinition">
            <label class="c-field">标识<input v-model.trim="draft.key" :disabled="!!draft.id" required></label>
            <label class="c-field">名称<input v-model.trim="draft.name" required></label>
            <label class="c-field">类型<select v-model="draft.type" :disabled="!!draft.id"><option v-for="(label,key) in types" :value="key">{{ label }}</option></select></label>
            <label class="c-field">排序<input type="number" v-model.number="draft.display_order" required></label>
            <label class="c-field c-wide">说明<input v-model.trim="draft.description"></label>
            <label><input type="checkbox" v-model="draft.enabled"> 启用</label><label><input type="checkbox" v-model="draft.required"> 必填</label>
            <div class="c-stack c-wide" v-if="['select','multi_select'].includes(draft.type)">
                <div class="c-row" v-for="(option,i) in draft.options" :key="i"><input required v-model.trim="option.label" placeholder="选项名称"><input required v-model.trim="option.value" placeholder="选项值"><button class="c-btn small" type="button" @click="draft.options.splice(i,1)">移除</button></div>
                <button type="button" class="c-btn" @click="draft.options.push({label:'',value:''})">添加选项</button>
            </div>
            <button type="button" class="c-btn" @click="draft=null">返回</button><button class="c-btn primary">保存属性定义</button>
        </form>
        <template v-else><button class="c-btn primary" @click="edit()">新建属性</button>
            <div class="c-row" v-for="d in definitions" :key="d.id"><strong>{{d.name}}</strong> {{d.key}} · {{types[d.type]}} · {{d.enabled?'启用':'停用'}}
                <button class="c-btn small" @click="edit(d)">编辑</button><button class="c-btn small danger" @click="remove(d)">删除</button></div>
        </template>
    </fieldset>`
};

export default {
    name: 'AdminUsers', mixins: [groupAdminMixin], components: { UserForm, Attributes },
    data() {
        return {
            columns, titles: { ...titles, attributes: '自定义属性' }, windows, operations, platforms, historyTypes, load: usersAPI.list,
            filters: { search: '', role: '', status: '', group_name: '', api_key_group_id: '', include_subscriptions: true },
            record: null, form: {}, quotas: [], tab: '', stats: null, period: 'month', statsRequest: null,
            keyColumns: [{ key: 'name', label: '名称' }, { key: 'group.name', label: '分组' }, { key: 'status', label: '状态' }, { key: 'quota_used', label: '已用 USD' }],
            historyColumns: [{ key: 'created_at', label: '时间' }, { key: 'type', label: '类型' }, { key: 'value', label: '变动' }, { key: 'notes', label: '备注' }]
        };
    },
    computed: {
        exclusive() { return this.groups.filter(g => g.is_exclusive && g.subscription_type !== 'subscription'); },
        canSubscribe() { return this.consoleState.settings?.subscription_enabled !== false; }
    },
    beforeUnmount() { this.statsRequest?.abort(); },
    methods: {
        async open(kind, row = null) {
            if (this.busy) return;
            this.statsRequest?.abort();
            this.record = this.stats = null;
            this.tab = 'overview';
            this.period = 'month';
            this.form = kind === 'balance' ? { operation: 'add', balance: '', notes: '' }
                : kind === 'limits' ? { concurrency: '', rpm_limit: '', user_ids: [...this.selected] }
                    : { old_group_id: '', new_group_id: '' };
            if (kind === 'edit') {
                this.record = await this.show(kind, row, options => usersAPI.get(row.id, options));
            } else if (kind === 'detail') {
                this.show(kind, row);
                this.getStats();
            } else if (kind === 'quotas') {
                this.quotas = [];
                const result = await this.show(kind, row, options => usersAPI.quotas(row.id, options));
                if (!result) return;
                const saved = new Map(result.platform_quotas.map(q => [q.platform, q]));
                this.quotas = [...new Set([...Object.keys(platforms), ...saved.keys()])].map(platform => saved.get(platform) || { platform });
            } else this.show(kind, row);
        },
        async getStats() {
            this.statsRequest?.abort();
            this.statsRequest = new AbortController();
            const { signal } = this.statsRequest;
            this.stats = null;
            this.error = '';
            try {
                const data = await usersAPI.stats(this.target.id, this.period, { signal });
                if (!signal.aborted) this.stats = data;
            } catch (e) { if (!signal.aborted) this.error = e.message; }
        },
        saveUser(body) {
            const row = this.target;
            const confirm = body.role === 'admin' ? '确定授予此用户管理员权限？' : body.password && row ? '确定重置此用户的登录密码？' : '';
            this.save(options => row ? usersAPI.update(row.id, body, options) : usersAPI.create(body, options), confirm);
        },
        saveBalance() {
            const { id, email } = this.target;
            const body = { ...this.form };
            const confirmation = `确认将 ${email} 的余额${operations[body.operation]} ${body.balance} USD？`;
            this.save(options => usersAPI.balance(id, body, options), confirmation).then(ok => {
                if (ok && id === this.consoleState.user.id) this.consoleState.refreshProfile();
            });
        },
        updateLimits() {
            const body = { ...this.form };
            if (body.concurrency === '') delete body.concurrency;
            if (body.rpm_limit === '') delete body.rpm_limit;
            if (body.concurrency == null && body.rpm_limit == null) return this.$toast('请至少填写一项限制', 'error');
            this.save(options => usersAPI.limits(body, options), `确定覆盖 ${body.user_ids.length} 位用户的限制？`);
        },
        async disable() {
            const ids = [...this.selected];
            const result = await this.save(options => usersAPI.disable(ids, options), `确定禁用所选的 ${ids.length} 位用户？管理员会被跳过。`, '');
            if (result) this.$toast(`已禁用 ${result.affected} 位用户`, 'success');
        },
        toggle(row) {
            const status = row.status === 'active' ? 'disabled' : 'active';
            this.save(options => usersAPI.update(row.id, { status }, options), `确定${status === 'active' ? '启用' : '禁用'} ${row.email}？`);
        },
        remove(row) {
            this.save(options => usersAPI.remove(row.id, options), `确定删除用户 ${row.email}？该用户将失去访问权限。`);
        },
        async replace() {
            const { id } = this.target;
            const result = await this.save(options => usersAPI.replaceGroup(id, this.form, options), '确定将原分组关联的密钥迁移到新分组？', '');
            if (result) this.$toast(`已迁移 ${result.migrated_keys} 个密钥`, 'success');
        },
        saveQuotas() {
            const quotas = this.quotas.map(q => {
                const item = { platform: q.platform };
                for (const window of Object.keys(windows)) {
                    const key = window + '_limit_usd';
                    item[key] = q[key] === '' ? null : q[key] ?? null;
                }
                return item;
            });
            this.save(options => usersAPI.saveQuotas(this.target.id, quotas, options), '保存全部平台额度？空白项将不再限制。');
        },
        async resetQuota(q, window) {
            if (this.busy) return;
            this.busy = true;
            const { signal } = this.lifetime;
            try {
                if (!(await this.$confirm(`确定重置 ${q.platform} 的${windows[window]}用量？`)) || signal.aborted) return;
                await usersAPI.resetQuota(this.target.id, q.platform, window, { signal });
                q[window + '_usage_usd'] = 0;
                this.$toast('已重置用量', 'success');
            } catch (e) { if (!signal.aborted) this.$toast(e.message, 'error'); }
            finally { this.busy = false; }
        },
        loadKeys(params, options) { return usersAPI.keys(this.target.id, params, options); },
        async bindKey(row, event) {
            const group = Number(event.target.value);
            event.target.value = row.group_id || 0;
            const label = this.groups.find(g => g.id === group)?.name;
            if (group && !label) return;
            if (!await this.$confirm(`确定${group ? '绑定到「' + label + '」？此操作可能自动授予用户分组权限。' : '解除分组绑定？'}密钥：${row.name}`)) return;
            if (this.busy || this.lifetime.signal.aborted) return;
            this.busy = true;
            try {
                const result = await usersAPI.bindKey(row.id, group, { signal: this.lifetime.signal });
                this.$toast(result.auto_granted_group_access ? '已绑定并授予分组权限' : '密钥分组已更新');
                this.$refs.keys?.refresh();
            } catch (e) { if (!this.lifetime.signal.aborted) this.$toast(e.message, 'error'); }
            finally { this.busy = false; }
        },
        loadHistory(params, options) { return usersAPI.history(this.target.id, params, options); },
        subscribe(row) { this.$router.push({ path: '/console/admin/subscriptions', query: { user_id: row.id } }); }
    },
    template: `
        <resource-page ref="list" title="用户管理" description="查看用户余额、订阅和访问限制" :columns="columns" :filters="filters" :load="load" v-model:selected="selected">
            <template #actions><button class="c-btn" @click="open('attributes')">自定义属性</button><button class="c-btn primary" @click="open('create')">＋ 创建用户</button></template>
            <template #filters="{filters:f}">
                <input v-model.trim="f.search" placeholder="邮箱、名称或备注" aria-label="搜索用户">
                <select v-model="f.role" aria-label="用户角色"><option value="">全部角色</option><option value="admin">管理员</option><option value="user">普通用户</option></select>
                <select v-model="f.status" aria-label="用户状态"><option value="">全部状态</option><option value="active">启用</option><option value="disabled">禁用</option></select>
                <input v-model.trim="f.group_name" placeholder="授权分组名称" aria-label="授权分组名称">
                <select v-model="f.api_key_group_id" aria-label="密钥分组"><option value="">全部密钥分组</option><option v-for="g in groups" :value="g.id">{{g.name}}</option></select>
            </template>
            <template #default>
                <empty-state v-if="groupsError" :error="groupsError" @retry="loadGroups"/>
                <div class="c-row" v-if="selected.length">已选 {{ selected.length }} 位
                    <button class="c-btn small" @click="open('limits')">修改并发与 RPM</button><button class="c-btn small danger" @click="disable">批量禁用</button>
                </div>
            </template>
            <template #cell-email="{row}"><button class="c-btn small" @click="open('detail',row)">{{row.email}}</button><p class="c-muted">{{ row.username }} · {{row.role==='admin'?'管理员':'用户'}} {{row.notes}}</p></template>
            <template #cell-balance="{row}">{{cost(row.balance)}}<p v-if="row.frozen_balance" class="c-muted">冻结 {{cost(row.frozen_balance)}}</p></template>
            <template #cell-concurrency="{row}">{{row.current_concurrency ?? '—'}} / {{row.concurrency}} · {{row.rpm_limit || '不限'}}</template>
            <template #cell-subscriptions="{row}"><button v-if="canSubscribe" class="c-btn small" @click="subscribe(row)">{{row.subscriptions?.length || 0}} 个订阅</button><span v-else>—</span></template>
            <template #cell-status="{row}"><status-badge :status="row.status"/></template>
            <template #cell-created_at="{value}">{{date(value)}}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="open('edit',row)">编辑</button><button class="c-btn small" @click="open('balance',row)">调余额</button>
                <button class="c-btn small" @click="open('quotas',row)">限额</button>
                <button v-if="row.id!==consoleState.user.id" class="c-btn small" @click="toggle(row)">{{row.status==='active'?'禁用':'启用'}}</button>
                <button v-if="row.id!==consoleState.user.id" class="c-btn small danger" @click="remove(row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="modal" :busy="busy" :title="titles[modal] + (target ? ' · '+target.email : '')" @close="statsRequest?.abort(); close()">
            <empty-state v-if="pending || (error && modal!=='detail')" :loading="pending" :error="error" @retry="open(modal,target)"/>
            <attributes v-else-if="modal==='attributes'"/>
            <user-form v-else-if="modal==='create'||(modal==='edit' && record)" :user="record" :groups="groups" :busy="busy" @save="saveUser"/>
            <form v-else-if="modal==='balance'" class="c-stack" @submit.prevent="saveBalance">
                <p>当前余额 <strong>{{cost(target.balance)}} USD</strong></p>
                <label class="c-field">操作<select v-model="form.operation"><option v-for="(name,key) in operations" :value="key">{{name}}</option></select></label>
                <label class="c-field">金额（USD）<input type="number" step="any" min="0.000001" v-model.number="form.balance" required></label>
                <label class="c-field">调整说明<textarea rows="2" v-model.trim="form.notes"></textarea></label>
                <button class="c-btn primary" :disabled="busy">确认调整</button>
            </form>
            <form v-else-if="modal==='limits'" class="c-stack" @submit.prevent="updateLimits">
                <p>作用于 {{form.user_ids.length}} 位用户，留空保留现有限制。</p>
                <label class="c-field">并发<input type="number" min="0" v-model.number="form.concurrency"></label>
                <label class="c-field">RPM（0 不限）<input type="number" min="0" v-model.number="form.rpm_limit"></label>
                <button class="c-btn primary" :disabled="busy">保存限制</button>
            </form>
            <form v-else-if="modal==='quotas' && quotas.length" class="c-stack" @submit.prevent="saveQuotas">
                <p class="c-muted">额度单位 USD。留空不限，填 0 禁用。重置仅清除相应的已用额度。</p>
                <div class="c-table-wrap"><table class="c-table"><thead><tr><th>平台</th><th v-for="label in windows">{{label}}额度</th></tr></thead>
                    <tbody><tr v-for="q in quotas" :key="q.platform"><td>{{platforms[q.platform] || q.platform}}</td>
                        <td v-for="(label,key) in windows"><input type="number" min="0" step="any" style="min-width:6rem" v-model.number="q[key+'_limit_usd']" placeholder="不限" :aria-label="q.platform+label+'额度'">
                            <button v-if="q[key+'_usage_usd']" class="c-btn small" type="button" @click="resetQuota(q,key)" :disabled="busy">重置 {{cost(q[key+'_usage_usd'])}}</button>
                        </td></tr></tbody></table></div>
                <button class="c-btn primary" :disabled="busy">保存额度</button>
            </form>
            <form v-else-if="modal==='replace'" class="c-stack" @submit.prevent="replace">
                <label class="c-field">原专属分组<select v-model="form.old_group_id" required><option value="">请选择</option><option v-for="g in exclusive.filter(g=>target.allowed_groups?.includes(g.id))" :value="g.id">{{g.name}}</option></select></label>
                <label class="c-field">新专属分组<select v-model="form.new_group_id" required><option value="">请选择</option><option v-for="g in exclusive" :disabled="g.id===form.old_group_id" :value="g.id">{{g.name}}</option></select></label>
                <button class="c-btn primary" :disabled="busy || form.old_group_id===form.new_group_id">迁移分组与密钥</button>
            </form>
            <div v-else-if="modal==='detail'" class="c-stack">
                <c-tabs v-model="tab" :items="[{label:'概览',value:'overview'},{label:'密钥',value:'keys'},{label:'属性',value:'attributes'},{label:'余额流水',value:'history'}]"/>
                <template v-if="tab==='overview'">
                    <detail-panel :items="[{label:'注册',value:date(target.created_at)},{label:'最近活动',value:date(target.last_active_at)},{label:'余额 USD',value:cost(target.balance)},{label:'备注',value:target.notes}]"/>
                    <select v-model="period" @change="getStats" aria-label="统计周期"><option value="today">今天</option><option value="week">本周</option><option value="month">本月</option></select>
                    <empty-state v-if="!stats" :loading="!error" :error="error" @retry="getStats"/>
                    <detail-panel v-else :items="[{label:'请求',value:number(stats.total_requests)},{label:'Token',value:number(stats.total_tokens)},{label:'实际费用 USD',value:cost(stats.total_actual_cost)}]"/>
                    <div class="c-row"><button class="c-btn" v-if="canSubscribe" @click="subscribe(target)">管理订阅</button><button class="c-btn" v-if="exclusive.some(g=>target.allowed_groups?.includes(g.id))" @click="open('replace',target)">迁移专属分组</button></div>
                </template>
                <attributes v-else-if="tab==='attributes'" :user="target"/>
                <resource-page v-else-if="tab==='keys'" ref="keys" title="用户密钥" :columns="keyColumns" :load="loadKeys">
                    <template #cell-status="{value}"><status-badge :status="value"/></template>
                    <template #row-actions="{row}"><select :disabled="busy" aria-label="更改密钥分组" :value="row.group_id||0" @change="bindKey(row,$event)">
                        <option :value="0">解除绑定</option><option v-for="g in groups" :key="g.id" :value="g.id">{{g.name}}</option>
                    </select></template>
                </resource-page>
                <resource-page v-else title="余额与权益流水" :columns="historyColumns" :load="loadHistory" :filters="{type:''}">
                    <template #filters="{filters:f}"><select v-model="f.type" aria-label="流水类型"><option value="">全部类型</option><option v-for="(name,key) in historyTypes" :value="key">{{name}}</option></select></template>
                    <template #cell-created_at="{value}">{{date(value)}}</template><template #cell-type="{value}">{{historyTypes[value]||value}}</template>
                </resource-page>
            </div>
        </c-modal>`
};
