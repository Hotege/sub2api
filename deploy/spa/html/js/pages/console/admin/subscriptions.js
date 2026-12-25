import subscriptionsAPI from '../../../api/admin/subscriptions.js';
import usersAPI from '../../../api/admin/users.js';
import { groupPlatforms } from '../../../api/admin/groups.js';
import { groupAdminMixin } from '../../../components/console/group-form.js';

const columns = [
    { key: 'id', label: 'ID' }, { key: 'user', label: '用户' }, { key: 'group', label: '分组' },
    { key: 'usage', label: '已用额度' }, { key: 'status', label: '状态' },
    { key: 'expires_at', label: '到期时间', sortable: true }, { key: 'created_at', label: '创建时间', sortable: true }
];
const windows = { daily: '日', weekly: '周', monthly: '月' };
const actions = { extend: '调整天数', reset_quota: '重置额度', revoke: '撤销', restore: '恢复' };

export default {
    name: 'AdminSubscriptions', mixins: [groupAdminMixin],
    data() {
        return {
            load: subscriptionsAPI.list, columns, windows, actions, platforms: groupPlatforms,
            titles: { ...actions, assign: '分配订阅', progress: '订阅详情' },
            filters: { user_id: Number(this.$route.query.user_id) || '', group_id: '', status: '', platform: '' },
            form: {}, ids: [], progress: null, requestKey: '', fingerprint: '', report: null,
            search: '', matches: [], searching: false, lookup: null, lookupError: '', assignIds: ''
        };
    },
    computed: {
        subscriptions() { return this.groups.filter(g => g.subscription_type === 'subscription'); },
        userIds() { return [...new Set(this.assignIds.trim().split(/[\s,，]+/).filter(Boolean).map(Number))]; }
    },
    beforeUnmount() { this.lookup?.abort(); },
    methods: {
        async open(action, row = null) {
            if (this.busy) return;
            this.ids = row ? [row.id] : [...this.selected];
            this.lookup?.abort();
            this.matches = [];
            this.lookupError = this.search = this.fingerprint = '';
            this.searching = false;
            this.assignIds = String(this.$refs.list?.query.user_id || '');
            this.form = action === 'assign' ? { group_id: '', validity_days: 30, notes: '' }
                : action === 'extend' ? { days: 30 } : action === 'reset_quota' ? { daily: false, weekly: false, monthly: false } : {};
            this.progress = null;
            if (action === 'progress') {
                this.progress = await this.show(action, row, options => subscriptionsAPI.progress(row.id, options));
            } else this.show(action, row);
        },
        async findUser() {
            if (!this.search) return;
            this.lookup?.abort();
            this.lookup = new AbortController();
            const { signal } = this.lookup;
            this.searching = true;
            this.matches = [];
            this.lookupError = '';
            try {
                const result = await usersAPI.list({ page: 1, page_size: 20, search: this.search, status: 'active' }, { signal });
                if (!signal.aborted) this.matches = result.items;
                if (!signal.aborted && !this.matches.length) this.lookupError = '未找到启用的用户';
            } catch (e) { if (!signal.aborted) this.lookupError = e.message; }
            finally { if (!signal.aborted) this.searching = false; }
        },
        async submit() {
            const action = this.modal;
            const body = { ...this.form };
            const assign = action === 'assign';
            const ids = assign ? this.userIds : this.ids;
            if (!ids.length || ids.length > 100 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) return this.$toast('请指定 1 至 100 个有效 ID', 'error');
            if (action === 'extend' && !body.days) return this.$toast('调整天数不能为 0', 'error');
            if (action === 'reset_quota' && !Object.values(body).some(Boolean)) return this.$toast('请选择要重置的周期', 'error');
            const fingerprint = JSON.stringify([action, ids, body]);
            if (this.fingerprint !== fingerprint) {
                this.fingerprint = fingerprint;
                this.requestKey = globalThis.crypto?.randomUUID?.() || `sub-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            }
            const confirm = assign ? `确定向 ${ids.length} 位用户分配 ${body.validity_days} 天订阅？`
                : `确定对 ${ids.length} 条订阅执行「${actions[action]}」${body.days ? '（'+body.days+' 天）' : ''}？`;
            const result = await this.save(options => {
                options.headers = { 'Idempotency-Key': this.requestKey };
                if (assign) return ids.length > 1 ? subscriptionsAPI.bulkAssign({ ...body, user_ids: ids }, options)
                    : subscriptionsAPI.assign({ ...body, user_id: ids[0] }, options);
                if (ids.length > 1) return subscriptionsAPI.bulkAction({ action, subscription_ids: ids, ...body }, options);
                if (action === 'extend') return subscriptionsAPI.extend(ids[0], body.days, options);
                if (action === 'reset_quota') return subscriptionsAPI.reset(ids[0], body, options);
                return subscriptionsAPI[action](ids[0], options);
            }, confirm, ids.length === 1 ? '订阅已更新' : '');
            if (!result) return;
            this.lookup?.abort();
            this.report = ids.length > 1 ? {
                success: result.success_count, failed: result.failed_count, created: result.created_count, reused: result.reused_count,
                errors: result.errors || result.results?.filter(r => !r.success).map(r => `#${r.subscription_id} ${r.error}`) || []
            } : null;
        }
    },
    template: `
        <resource-page ref="list" title="订阅管理" description="按用户和分组分配订阅，查看周期用量与到期时间" :columns="columns" :filters="filters" :load="load" v-model:selected="selected">
            <template #actions><button class="c-btn primary" @click="open('assign')">＋ 分配订阅</button></template>
            <template #filters="{filters:f}">
                <input type="number" min="1" placeholder="用户 ID" v-model.number="f.user_id" aria-label="用户 ID">
                <select v-model="f.group_id" aria-label="分组"><option value="">全部分组</option><option v-for="g in subscriptions" :value="g.id">{{g.name}}</option></select>
                <select v-model="f.platform" aria-label="平台"><option value="">全部平台</option><option v-for="(name,id) in platforms" :value="id">{{name}}</option></select>
                <select v-model="f.status" aria-label="订阅状态"><option value="">全部状态</option><option value="active">生效中</option><option value="expired">已过期</option><option value="revoked">已撤销</option><option value="suspended">暂停</option></select>
            </template>
            <template #default>
                <empty-state v-if="groupsError" :error="groupsError" @retry="loadGroups"/>
                <div class="c-card c-stack" v-if="report" role="status">
                    <div class="c-row">成功 {{report.success}} · 失败 {{report.failed}} <span v-if="report.created!=null">新增 {{report.created}} · 复用 {{report.reused}}</span><button class="c-btn small" @click="report=null">关闭</button></div>
                    <p class="c-error" v-for="error in report.errors">{{error}}</p>
                </div>
                <div v-if="selected.length" class="c-row">已选 {{selected.length}} 条
                    <button v-for="(name,key) in actions" class="c-btn small" :class="{danger:key==='revoke'}" @click="open(key)">批量{{name}}</button>
                </div>
            </template>
            <template #cell-user="{row}">{{row.user?.email || row.user?.username}} <span class="c-muted">#{{row.user_id}}</span></template>
            <template #cell-group="{row}">{{row.group?.name || '#'+row.group_id}}</template>
            <template #cell-usage="{row}"><p v-for="(name,k) in windows">{{name}} ¥{{cost(row[k+'_usage_usd'])}} / {{row.group?.[k+'_limit_usd'] == null ? '不限' : '¥'+row.group[k+'_limit_usd']}}</p></template>
            <template #cell-status="{row}"><status-badge :status="row.status"/></template>
            <template #cell-expires_at="{value}">{{value ? date(value) : '长期有效'}}</template><template #cell-created_at="{value}">{{date(value)}}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="open('progress',row)">详情</button>
                <button class="c-btn small" v-if="row.status==='revoked'" @click="open('restore',row)">恢复</button>
                <template v-else><button class="c-btn small" @click="open('extend',row)">调整</button><button class="c-btn small" @click="open('reset_quota',row)">重置</button><button class="c-btn small danger" @click="open('revoke',row)">撤销</button></template>
            </template>
        </resource-page>
        <c-modal v-if="modal" :title="titles[modal]" @close="lookup?.abort(); close()">
            <empty-state v-if="pending || error" :loading="pending" :error="error" @retry="open(modal,target)"/>
            <div v-else-if="modal==='progress'" class="c-stack">
                <detail-panel :items="[{label:'用户',value:target.user?.email || target.user_id},{label:'分组',value:target.group?.name || target.group_id},{label:'开始时间',value:date(target.starts_at)},{label:'到期时间',value:date(target.expires_at)},{label:'备注',value:target.notes}]"/>
                <section v-for="(name,key) in windows" class="c-card c-stack">
                    <strong>{{name}}额度 · ¥{{cost(target[key+'_usage_usd'])}} / {{target.group?.[key+'_limit_usd'] == null ? '不限' : '¥'+target.group[key+'_limit_usd']}}</strong>
                    <template v-if="progress?.[key]"><progress-bar :value="progress[key].used_usd" :max="progress[key].limit_usd"/><p class="c-muted">重置时间 {{date(progress[key].resets_at)}}</p></template>
                </section>
            </div>
            <form v-else class="c-stack" @submit.prevent="submit">
                <template v-if="modal==='assign'">
                    <div class="c-row"><input v-model.trim="search" placeholder="按邮箱或名称搜索" @keydown.enter.prevent="findUser" aria-label="查找用户"><button class="c-btn" type="button" @click="findUser" :disabled="searching || !search">查找用户</button></div>
                    <p v-if="lookupError" class="c-error">{{lookupError}}</p>
                    <div v-if="matches.length" class="c-row" style="max-height:10rem;overflow:auto"><button type="button" class="c-btn small" v-for="u in matches" @click="assignIds=[...userIds,u.id].join(', ')" :disabled="userIds.includes(u.id)">＋ {{u.email}}</button></div>
                    <label class="c-field">用户 ID · 已选 {{userIds.length}} 位<textarea v-model="assignIds" placeholder="多个 ID 用逗号或空格分隔，最多 100 位" rows="2" required></textarea></label>
                    <label class="c-field">订阅分组<select v-model="form.group_id" required><option value="">请选择有效的订阅分组</option><option v-for="g in subscriptions" :value="g.id" :disabled="g.status!=='active'">{{g.name}} · {{g.platform}}</option></select></label>
                    <label class="c-field">有效期（天）<input type="number" required min="1" max="36500" v-model.number="form.validity_days"></label>
                    <label class="c-field">备注<textarea rows="2" v-model.trim="form.notes"></textarea></label>
                </template>
                <template v-else>
                    <p v-if="target">{{target.user?.email || target.user_id}} · {{target.group?.name || target.group_id}} · 到期 {{date(target.expires_at)}}</p><p v-else>本次操作涉及 {{ids.length}} 条订阅。</p>
                    <label class="c-field" v-if="modal==='extend'">调整天数（正数续期，负数缩短）<input type="number" required min="-36500" max="36500" v-model.number="form.days"></label>
                    <div v-if="modal==='reset_quota'" class="c-row"><label v-for="(name,key) in windows"><input type="checkbox" v-model="form[key]"> {{name}}额度</label></div>
                    <p v-if="modal==='revoke'" class="c-error">撤销后，用户将不能继续使用该订阅。</p>
                </template>
                <button class="c-btn" :class="modal==='revoke'?'danger':'primary'" :disabled="busy">{{busy?'提交中…':titles[modal]}}</button>
            </form>
        </c-modal>`
};
