import groupsAPI, { groupPlatforms, platforms } from '../../../api/admin/groups.js';
import GroupForm, { groupAdminMixin } from '../../../components/console/group-form.js';

const columns = [
    { key: 'id', label: 'ID', sortable: true }, { key: 'name', label: '分组', sortable: true },
    { key: 'platform', label: '平台', sortable: true }, { key: 'rate_multiplier', label: '计费', sortable: true },
    { key: 'account_count', label: '账号' }, { key: 'usage', label: '今日 / 累计费用' },
    { key: 'capacity', label: '并发 · RPM' }, { key: 'status', label: '状态' }
];
const titles = { create: '创建分组', edit: '编辑分组', keys: '关联密钥', overrides: '用户倍率与 RPM', routes: '组合模型路由', sort: '分组排序' };
const newRoute = () => ({ public_model: '', match_type: 'exact', target_platform: 'openai', upstream_model: '', endpoint: 'any', priority: 1, enabled: true, notes: '' });
const indexByGroup = rows => Object.fromEntries((rows || []).map(row => [row.group_id, row]));

export default {
    name: 'AdminGroups', mixins: [groupAdminMixin], components: { GroupForm },
    data() {
        return {
            titles, platforms, groupPlatforms, filters: { search: '', platform: '', status: '', is_exclusive: '' },
            record: null, usage: {}, capacity: {}, summaryError: '', entries: [], field: '', sorting: [],
            routes: [], route: newRoute(), editingId: null, preview: null, query: { model: '', endpoint: 'any' },
            endpoints: ['any', 'messages', 'count_tokens', 'responses', 'chat_completions', 'embeddings', 'images', 'gemini'],
            keyColumns: [{ key: 'name', label: '名称' }, { key: 'user_id', label: '用户 ID' }, { key: 'status', label: '状态' }, { key: 'quota_used', label: '已用额度（¥）' }]
        };
    },
    computed: {
        simple() { return this.consoleState.simpleMode; },
        columns() { return this.simple ? columns.filter(c => !['rate_multiplier','usage','capacity'].includes(c.key)) : columns; }
    },
    methods: {
        load(params, options) {
            if (!this.simple) {
                this.summaryError = '';
                this.usage = this.capacity = {};
                for (const key of ['usage', 'capacity']) {
                    groupsAPI[key](options).then(rows => {
                        if (!options.signal.aborted) this[key] = indexByGroup(rows);
                    }).catch(e => { if (!options.signal.aborted) this.summaryError = e.message; });
                }
            }
            return groupsAPI.list(params, options);
        },
        loadKeys(params, options) { return groupsAPI.keys(this.target.id, params, options); },
        async open(kind, row = null) {
            if (this.busy) return;
            this.record = null;
            if (kind === 'edit') {
                this.record = await this.show(kind, row, options => groupsAPI.get(row.id, options));
            } else if (kind === 'sort') {
                const list = await this.show(kind, row, options => groupsAPI.all(options, true));
                if (list) this.sorting = list.map(({ id, name, sort_order }) => ({ id, name, sort_order: sort_order ?? 0 }));
            } else if (kind === 'overrides') {
                this.field = 'rate_multiplier';
                this.entries = [];
                const entries = await this.show(kind, row, options => groupsAPI.overrides(row.id, options));
                if (entries) this.entries = entries;
            } else if (kind === 'routes') {
                this.editRoute();
                this.query.model = '';
                this.routes = [];
                const routes = await this.show(kind, row, options => groupsAPI.routes(row.id, options));
                if (routes) this.routes = routes;
            } else this.show(kind, row);
        },
        async write(request, confirm) {
            if (await this.save(request, confirm)) this.loadGroups();
        },
        submit(body) {
            const row = this.target;
            const confirm = row && body.copy_accounts_from_group_ids?.length ? '确认清空此分组的账号绑定并从所选分组重新复制？' : '';
            this.write(options => row ? groupsAPI.update(row.id, body, options) : groupsAPI.create(body, options), confirm);
        },
        toggle(row) {
            const status = row.status === 'active' ? 'inactive' : 'active';
            this.write(options => groupsAPI.update(row.id, { status }, options), `确定${status === 'active' ? '启用' : '停用'}分组 ${row.name}？`);
        },
        duplicate(row) { this.write(options => groupsAPI.duplicate(row.id, options), `复制分组 ${row.name} 及其配置？`); },
        remove(row) { this.write(options => groupsAPI.remove(row.id, options), `删除分组 ${row.name}？此操作会影响关联的账号、密钥和订阅。`); },
        sort() {
            const updates = this.sorting.map(({ id, sort_order }) => ({ id, sort_order }));
            this.write(options => groupsAPI.sort(updates, options), '确认保存全部分组顺序？');
        },
        overrides() {
            const key = this.field;
            const entries = this.entries.filter(e => e[key] != null && e[key] !== '').map(e => ({ user_id: e.user_id, [key]: e[key] }));
            if (new Set(entries.map(e=>e.user_id)).size !== entries.length) return this.$toast('用户 ID 不能重复', 'error');
            const field = key === 'rpm_override' ? 'RPM' : '倍率';
            this.save(options => groupsAPI.saveOverrides(this.target.id, key, entries, options), `将以列表中 ${entries.length} 条有效设置替换此分组的全部用户${field}配置，确定保存？`);
        },
        editRoute(row) {
            this.editingId = row?.id;
            this.preview = null;
            this.route = newRoute();
            if (row) for (const key of Object.keys(this.route)) this.route[key] = row[key];
        },
        async routeAction(action, routeId) {
            if (this.busy) return;
            this.busy = true;
            const { id } = this.target;
            const options = { signal: this.lifetime.signal };
            try {
                if (action === 'preview') {
                    this.preview = null;
                    this.preview = await groupsAPI.preview(id, this.query, options);
                    return;
                }
                if (action === 'remove') {
                    if (!(await this.$confirm('确定移除此模型路由？'))) return;
                    await groupsAPI.removeRoute(id, routeId, options);
                } else await groupsAPI.saveRoute(id, this.editingId, this.route, options);
                this.editRoute();
                this.$toast('路由已更新', 'success');
                this.routes = await groupsAPI.routes(id, options);
            } catch (e) { if (!options.signal.aborted) this.$toast(e.message, 'error'); }
            finally { this.busy = false; }
        }
    },
    template: `
        <resource-page ref="list" title="分组管理" description="关联账号和密钥，配置模型访问和计费规则" :load="load" :columns="columns" :filters="filters">
            <template #actions><button v-if="!simple" class="c-btn" @click="open('sort')">排序</button><button class="c-btn primary" @click="open('create')">＋ 创建分组</button></template>
            <template #filters="{filters:f}">
                <input v-model.trim="f.search" placeholder="查找分组" aria-label="分组名称">
                <select v-model="f.platform" aria-label="平台"><option value="">全部平台</option><option v-for="(name,id) in groupPlatforms" :value="id">{{name}}</option></select>
                <select v-if="!simple" v-model="f.is_exclusive" aria-label="权限"><option value="">全部权限</option><option value="true">专属</option><option value="false">公开</option></select>
                <select v-model="f.status" aria-label="状态"><option value="">全部状态</option><option value="active">启用</option><option value="inactive">停用</option></select>
            </template>
            <template #default><empty-state v-if="groupsError" :error="groupsError" @retry="loadGroups"/><p v-if="summaryError" class="c-error">用量或容量汇总获取失败：{{summaryError}}</p></template>
            <template #cell-name="{row}"><strong>{{row.name}}</strong><span v-if="row.is_exclusive"> · 专属</span><p class="c-muted">{{row.description}}</p></template>
            <template #cell-platform="{value}">{{groupPlatforms[value] || value}}</template>
            <template #cell-rate_multiplier="{row}">{{row.subscription_type==='subscription'?'订阅':'余额'}} ×{{row.rate_multiplier}}</template>
            <template #cell-account_count="{row}"><router-link class="c-btn small" :to="{path:'/console/admin/accounts',query:{group:row.id}}">{{row.active_account_count ?? 0}} / {{row.account_count ?? 0}} 个</router-link></template>
            <template #cell-usage="{row}"><span v-if="usage[row.id]">¥{{cost(usage[row.id].today_cost)}} / ¥{{cost(usage[row.id].total_cost)}}</span><span v-else>—</span></template>
            <template #cell-capacity="{row}"><span v-if="capacity[row.id]">{{capacity[row.id].concurrency_used}}/{{capacity[row.id].concurrency_max}} · {{capacity[row.id].rpm_used}}/{{capacity[row.id].rpm_max || '不限'}}</span><span v-else>—</span></template>
            <template #cell-status="{value}"><status-badge :status="value"/></template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="open('edit',row)">编辑</button>
                <template v-if="!simple">
                    <button class="c-btn small" @click="duplicate(row)">复制</button>
                    <button class="c-btn small" @click="open('keys',row)">密钥</button>
                    <button class="c-btn small" @click="open('overrides',row)">用户配置</button>
                    <button class="c-btn small" @click="open('routes',row)" v-if="row.platform==='composite'">模型路由</button>
                    <button class="c-btn small" @click="toggle(row)">{{row.status==='active'?'停用':'启用'}}</button>
                </template>
                <button class="c-btn small danger" @click="remove(row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="modal" :title="titles[modal]+(target?' · '+target.name:'')" @close="close">
            <empty-state v-if="pending || error" :loading="pending" :error="error" @retry="open(modal,target)"/>
            <group-form v-else-if="modal==='create'||(modal==='edit' && record)" :group="record" :groups="groups" :busy="busy" @save="submit"/>
            <resource-page v-else-if="modal==='keys'" title="分组密钥" :columns="keyColumns" :load="loadKeys"><template #cell-status="{value}"><status-badge :status="value"/></template></resource-page>
            <form v-else-if="modal==='sort'" class="c-stack" @submit.prevent="sort">
                <p class="c-muted">序号较小的分组优先显示。</p>
                <label class="c-row" v-for="g in sorting" :key="g.id"><input type="number" style="width:7rem" v-model.number="g.sort_order" required> {{g.name}}</label>
                <button class="c-btn primary" :disabled="busy || !sorting.length">保存顺序</button>
            </form>
            <form v-else-if="modal==='overrides'" class="c-stack" @submit.prevent="overrides">
                <label class="c-field">配置项<select v-model="field"><option value="rate_multiplier">用户倍率</option><option value="rpm_override">RPM 上限</option></select></label>
                <p class="c-muted">仅保存所选配置项。留空清除覆盖值，RPM 为 0 表示不限。</p>
                <div class="c-form" v-for="e in entries"><label class="c-field">用户 ID · {{e.user_email}}<input type="number" v-model.number="e.user_id" :disabled="!!e.user_email" min="1" required></label>
                    <label class="c-field">{{field==='rpm_override'?'RPM':'倍率'}}<input type="number" :min="field==='rpm_override'?0:0.000001" :step="field==='rpm_override'?1:'any'" placeholder="跟随默认" v-model.number="e[field]"></label></div>
                <div class="c-row"><button type="button" class="c-btn" @click="entries.push({})">＋ 添加用户</button><button class="c-btn primary" :disabled="busy">保存当前项</button></div>
            </form>
            <div v-else-if="modal==='routes'" class="c-stack">
                <div class="c-card c-row" v-for="r in routes" :key="r.id"><strong>{{r.public_model}} → {{r.target_platform}} / {{r.upstream_model || '原模型'}}</strong><span>{{r.enabled?'启用':'停用'}} · {{r.endpoint}}</span><button class="c-btn small" @click="editRoute(r)">编辑</button><button class="c-btn small danger" @click="routeAction('remove',r.id)">移除</button></div>
                <form class="c-form" @submit.prevent="routeAction('save')">
                    <label class="c-field">公开模型<input v-model.trim="route.public_model" required></label>
                    <label class="c-field">匹配<select v-model="route.match_type"><option value="exact">精确</option><option value="prefix">前缀</option></select></label>
                    <label class="c-field">目标平台<select v-model="route.target_platform"><option v-for="(name,id) in platforms" :value="id">{{name}}</option></select></label>
                    <label class="c-field">上游模型<input v-model.trim="route.upstream_model" placeholder="保留原模型"></label>
                    <label class="c-field">端点<select v-model="route.endpoint"><option v-for="ep in endpoints">{{ep}}</option></select></label>
                    <label class="c-field">优先级<input type="number" v-model.number="route.priority" required></label>
                    <label class="c-field">备注<input v-model.trim="route.notes"></label><label><input type="checkbox" v-model="route.enabled"> 启用</label>
                    <div class="c-wide c-row"><button class="c-btn primary" :disabled="busy">{{editingId?'保存修改':'添加路由'}}</button><button v-if="editingId" type="button" class="c-btn" @click="editRoute()">取消编辑</button></div>
                </form>
                <form class="c-row" @submit.prevent="routeAction('preview')"><input v-model.trim="query.model" placeholder="输入模型预览路由" required><select aria-label="预览端点" v-model="query.endpoint"><option v-for="ep in endpoints">{{ep}}</option></select><button class="c-btn" :disabled="busy">预览</button></form>
                <p v-if="preview">{{preview.matched ? preview.target_platform+' / '+preview.upstream_model : preview.reason || '未命中'}}</p>
            </div>
        </c-modal>`
};
