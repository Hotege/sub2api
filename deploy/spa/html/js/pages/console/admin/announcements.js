import { activeGroups, announcements, resourceActions } from '../../../api/admin/resources.js';
import { formatDateTime } from '../../../format.js';

export default {
    name: 'AdminAnnouncements',
    mixins: [resourceActions],
    data: () => ({
        announcements, current: {}, form: {}, groups: [], rules: [],
        statuses: { draft: '草稿', active: '发布', archived: '归档' },
        columns: [
            { key: 'title', label: '标题', sortable: true }, { key: 'status', label: '状态' },
            { key: 'notify_mode', label: '提醒方式' }, { key: 'starts_at', label: '展示时间' },
            { key: 'updated_at', label: '更新时间', sortable: true }
        ],
        readColumns: [{ key: 'email', label: '邮箱' }, { key: 'username', label: '用户' },
            { key: 'eligible', label: '符合条件' }, { key: 'read_at', label: '阅读时间' }]
    }),
    methods: {
        time: formatDateTime,
        reads(params, options) { return announcements.reads(this.current.id, params, options); },
        edit(row = {}) {
            this.run(async options => {
                this.current = row.id ? await announcements.get(row.id, options) : {};
                const item = this.current;
                this.form = { title: item.title || '', content: item.content || '', status: item.status || 'draft',
                    notify_mode: item.notify_mode || 'silent', starts_at: this.localTime(item.starts_at), ends_at: this.localTime(item.ends_at) };
                this.rules = item.targeting?.any_of || [];
                this.groups = (await activeGroups(options)).filter(g => g.subscription_type === 'subscription');
                this.dialog = 'edit';
            });
        },
        addCondition(group) { group.all_of.push({ type: 'balance', operator: 'gte', value: 0 }); },
        addRule() {
            const group = { all_of: [] };
            this.addCondition(group);
            this.rules.push(group);
        },
        save() {
            this.run(async options => {
                const body = { ...this.form, starts_at: this.unixTime(this.form.starts_at), ends_at: this.unixTime(this.form.ends_at),
                    targeting: { any_of: this.rules } };
                if (body.ends_at && body.ends_at <= body.starts_at) throw new Error('结束时间必须晚于开始时间');
                if (this.current.id) await announcements.update(this.current.id, body, options);
                else await announcements.create(body, options);
                this.done();
            }, this.form.status === 'active' ? '确认按当前时间和展示条件发布公告？' : '');
        },
        publish(row) {
            const active = row.status === 'active';
            this.run(async options => {
                await announcements.update(row.id, { status: active ? 'archived' : 'active' }, options);
                this.done('状态已更新');
            }, `确认${active ? '归档' : '发布'}「${row.title}」？`);
        }
    },
    template: `
        <resource-page ref="list" title="公告" description="按订阅、余额与时间范围向用户展示通知。" :load="announcements.list" :columns="columns" :filters="{search:'',status:''}">
            <template #actions><button class="c-btn primary" :disabled="busy" @click="edit()">新建公告</button></template>
            <template #filters="{filters}">
                <input v-model.trim="filters.search" placeholder="搜索公告" aria-label="搜索公告">
                <select v-model="filters.status" aria-label="公告状态"><option value="">所有状态</option><option v-for="(name,key) in statuses" :value="key">{{ name }}</option></select>
            </template>
            <template #cell-title="{row}"><button class="font-bold underline" @click="current=row; dialog='view'">{{ row.title }}</button></template>
            <template #cell-status="{value}"><status-badge :status="value" :label="statuses[value]" /></template>
            <template #cell-notify_mode="{value}">{{ value==='popup' ? '弹窗' : '静默' }}</template>
            <template #cell-starts_at="{row}">{{ row.starts_at ? time(row.starts_at) : '立即' }} 至 {{ row.ends_at ? time(row.ends_at) : '永久' }}</template>
            <template #cell-updated_at="{value}">{{ time(value) }}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="current=row; dialog='reads'">阅读情况</button>
                <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
                <button class="c-btn small" :disabled="busy" @click="publish(row)">{{ row.status==='active' ? '归档' : '发布' }}</button>
                <button class="c-btn small danger" :disabled="busy" @click="removeItem(announcements,row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='view'" :title="current.title" @close="dialog=''"><p class="whitespace-pre-wrap break-words">{{ current.content }}</p></c-modal>
        <c-modal v-if="dialog==='edit'" :title="current.id ? '编辑公告' : '新建公告'" @close="!busy && (dialog='')">
            <form class="c-form" @submit.prevent="save">
                <label class="c-field c-wide">标题<input v-model.trim="form.title" required></label>
                <label class="c-field c-wide">内容<textarea v-model="form.content" required rows="5"></textarea></label>
                <label class="c-field">状态<select v-model="form.status"><option v-for="(name,key) in statuses" :value="key">{{ name }}</option></select></label>
                <label class="c-field">提醒方式<select v-model="form.notify_mode"><option value="silent">静默</option><option value="popup">弹窗</option></select></label>
                <label class="c-field">开始时间（留空立即）<input v-model="form.starts_at" type="datetime-local" step="1"></label>
                <label class="c-field">结束时间（留空永久）<input v-model="form.ends_at" type="datetime-local" step="1"></label>
                <div class="c-stack c-wide">
                    <strong>展示对象 · {{ rules.length ? '满足任一条件组' : '全部用户' }}</strong>
                    <section v-for="(group,i) in rules" :key="i" class="c-card c-stack">
                        <div class="c-row"><strong>条件组 {{ i+1 }} · 全部满足</strong><button class="c-btn small danger" type="button" @click="rules.splice(i,1)">移除组</button></div>
                        <div class="c-row" v-for="(condition,j) in group.all_of" :key="j">
                            <select :value="condition.type" @change="group.all_of[j]=$event.target.value==='subscription' ? {type:'subscription',operator:'in',group_ids:[]} : {type:'balance',operator:'gte',value:0}" aria-label="条件类型">
                                <option value="balance">余额</option><option value="subscription">订阅</option>
                            </select>
                            <template v-if="condition.type==='balance'">
                                <select v-model="condition.operator" aria-label="余额比较"><option value="gte">不少于</option><option value="gt">大于</option><option value="eq">等于</option><option value="lt">小于</option><option value="lte">不超过</option></select>
                                <input type="number" v-model.number="condition.value" step="any" aria-label="余额" required>
                            </template>
                            <select v-else multiple required v-model="condition.group_ids" aria-label="订阅分组">
                                <option v-for="g in groups" :value="g.id">{{ g.name }}</option>
                                <option v-for="id in condition.group_ids.filter(id=>!groups.some(g=>g.id===id))" :value="id">已有分组 #{{ id }}</option>
                            </select>
                            <button v-if="group.all_of.length>1" type="button" class="c-btn small danger" @click="group.all_of.splice(j,1)">移除</button>
                        </div>
                        <button type="button" class="c-btn small" @click="addCondition(group)">添加条件</button>
                    </section>
                    <button type="button" class="c-btn small" @click="addRule">添加条件组</button>
                </div>
                <button class="c-btn primary" :disabled="busy">保存</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='reads'" :title="current.title" @close="dialog=''">
            <resource-page title="阅读情况" :columns="readColumns" :load="reads" :filters="{ search:'' }">
                <template #filters="{filters}"><input v-model.trim="filters.search" placeholder="搜索用户" aria-label="搜索用户"></template>
                <template #cell-eligible="{value}">{{ value ? '是' : '否' }}</template>
                <template #cell-read_at="{value}">{{ value ? time(value) : '未读' }}</template>
            </resource-page>
        </c-modal>`
};
