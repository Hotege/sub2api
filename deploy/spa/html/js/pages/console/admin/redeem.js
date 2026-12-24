import { activeGroups, redeem, resourceActions } from '../../../api/admin/resources.js';
import { formatDateTime } from '../../../format.js';

export default {
    name: 'AdminRedeemCodes',
    mixins: [resourceActions],
    data: () => ({
        redeem, form: {}, groups: [], generated: '', selected: [], revealed: [], targets: [], generation: null,
        types: { balance: '余额', concurrency: '并发', subscription: '订阅', invitation: '邀请码' },
        statuses: { unused: '未使用', used: '已使用', disabled: '已停用', expired: '已过期' },
        columns: [{ key: 'code', label: '兑换码' }, { key: 'type', label: '类型 / 面值' },
            { key: 'status', label: '状态' }, { key: 'expires_at', label: '过期时间', sortable: true },
            { key: 'used_by', label: '使用人' }, { key: 'created_at', label: '生成时间', sortable: true }, { key: 'notes', label: '备注' }]
    }),
    methods: {
        time: formatDateTime,
        reveal(id) { this.revealed = this.revealed.includes(id) ? this.revealed.filter(n => n !== id) : [...this.revealed, id]; },
        open(mode, ids = []) {
            this.run(async options => {
                this.targets = ids.slice();
                this.groups = (await activeGroups(options)).filter(g => g.subscription_type === 'subscription');
                this.form = mode === 'generate'
                    ? { count: 1, type: 'balance', value: 10, group_id: '', validity_days: 30, expires_in_days: '' }
                    : { notes: '', status: '', expiry: '', group_id: null };
                this.dialog = mode;
            });
        },
        generate() {
            this.run(async options => {
                const { count, type, value, group_id, validity_days, expires_in_days } = this.form;
                const body = { count, type, value: type === 'invitation' ? 0 : value };
                if (type === 'subscription') Object.assign(body, { group_id, validity_days, value: 0 });
                if (expires_in_days) body.expires_in_days = expires_in_days;
                // A lost response is not proof of failure. Retry the same generation
                // with its original key, but never reuse it for a different payload.
                const signature = JSON.stringify(body);
                if (signature !== this.generation?.signature) {
                    this.generation = { signature, key: 'redeem-generate-' + (crypto.randomUUID?.() || Date.now()) };
                }
                const result = await redeem.generate(body, { ...options, headers: { 'Idempotency-Key': this.generation.key } });
                this.generation = null;
                this.generated = result.map(row => row.code).join('\n');
                this.done(`已生成 ${result.length} 个兑换码`);
                this.dialog = 'result';
            }, `确认生成 ${this.form.count} 个${this.types[this.form.type]}兑换码？`);
        },
        update() {
            const form = this.form;
            const fields = {};
            if (form.status) fields.status = form.status;
            if (form.changeNotes) fields.notes = form.notes;
            if (form.changeGroup) fields.group_id = form.group_id;
            if (form.expiry) fields.expires_at = form.expiry === 'clear' ? null : new Date(form.expires_at).toISOString();
            if (!Object.keys(fields).length) return this.$toast('请至少选择一个修改项', 'error');
            this.run(async options => {
                const result = await redeem.update(this.targets, fields, options);
                this.done(`已更新 ${result.updated} 个兑换码`);
            }, `确认修改 ${this.targets.length} 个兑换码？`);
        },
        expire(row) {
            this.run(async options => {
                await redeem.expire(row.id, options);
                this.done('兑换码已过期');
            }, '确定立即使此兑换码过期？');
        },
        remove(ids) {
            const targets = ids.slice();
            this.run(async options => {
                const result = await redeem.removeMany(targets, options);
                this.done(`已删除 ${result.deleted} 个兑换码`);
            }, `确定删除 ${targets.length} 个兑换码？删除不可恢复。`);
        },
        download(filters) {
            const params = { ...filters };
            this.run(async options => {
                const blob = await redeem.export(params, options);
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'redeem-codes.csv';
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            }, '导出符合筛选条件的完整兑换码？请妥善保管 CSV 文件。');
        }
    },
    template: `
        <resource-page ref="list" title="兑换码" :load="redeem.list" :columns="columns" :filters="{search:'',status:'',type:''}" v-model:selected="selected" @loaded="revealed=[]">
            <template #actions><button class="c-btn primary" :disabled="busy" @click="open('generate')">生成兑换码</button></template>
            <template #filters="{filters}">
                <input v-model.trim="filters.search" placeholder="搜索兑换码" aria-label="搜索兑换码">
                <select v-model="filters.type" aria-label="兑换类型"><option value="">所有类型</option><option v-for="(name,key) in types" :value="key">{{ name }}</option></select>
                <select v-model="filters.status" aria-label="状态"><option value="">所有状态</option><option v-for="(name,key) in statuses" :value="key">{{ name }}</option></select>
                <button class="c-btn" type="button" :disabled="busy" @click="download(filters)">导出 CSV</button>
            </template>
            <template #default="{items}">
                <div v-if="selected.length" class="c-row">
                    已选 {{ selected.length }} 个 <copy-button :text="items.filter(r=>selected.includes(r.id)).map(r=>r.code).join('\\n')" />
                    <button class="c-btn small" :disabled="busy" @click="open('edit',selected)">批量编辑</button>
                    <button class="c-btn small danger" :disabled="busy" @click="remove(selected)">批量删除</button>
                </div>
            </template>
            <template #cell-code="{row}"><button type="button" class="font-mono underline" @click="reveal(row.id)" title="显示或隐藏兑换码">{{ revealed.includes(row.id) ? row.code : row.code.slice(0,4)+'••••' }}</button> <copy-button :text="row.code" /></template>
            <template #cell-type="{row}">{{ types[row.type] || row.type }}<p v-if="row.type==='subscription'">{{ row.group?.name || '#'+row.group_id }} · {{ row.validity_days }} 天</p><p v-else-if="row.type!=='invitation'">{{ row.value }} {{ row.type==='balance' ? 'USD' : '' }}</p></template>
            <template #cell-status="{value}"><status-badge :status="value" :label="statuses[value]" /></template>
            <template #cell-expires_at="{value}">{{ value ? time(value) : '永久' }}</template>
            <template #cell-created_at="{value}">{{ time(value) }}</template>
            <template #cell-used_by="{row}">{{ row.user?.email || row.used_by || '—' }}<p v-if="row.used_at">{{ time(row.used_at) }}</p></template>
            <template #row-actions="{row}">
                <button class="c-btn small" :disabled="busy" @click="open('edit',[row.id])">编辑</button>
                <button v-if="row.status==='unused'" class="c-btn small" :disabled="busy" @click="expire(row)">过期</button>
                <button class="c-btn small danger" :disabled="busy" @click="remove([row.id])">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='generate'" title="生成兑换码" @close="!busy && (dialog='')">
            <form class="c-form" @submit.prevent="generate">
                <label class="c-field">类型<select v-model="form.type"><option v-for="(name,key) in types" :value="key">{{ name }}</option></select></label>
                <label class="c-field">数量<input type="number" v-model.number="form.count" min="1" max="100" required></label>
                <label v-if="form.type==='balance' || form.type==='concurrency'" class="c-field">{{ form.type==='balance' ? '余额（美元）' : '并发数' }}
                    <input type="number" v-model.number="form.value" :min="form.type==='balance'?0.01:1" :step="form.type==='balance'?0.01:1" required>
                </label>
                <template v-if="form.type==='subscription'">
                    <label class="c-field">订阅分组<select v-model="form.group_id" required><option value="">请选择</option><option v-for="g in groups" :value="g.id">{{ g.name }}</option></select></label>
                    <label class="c-field">订阅天数<input v-model.number="form.validity_days" type="number" min="1" required></label>
                </template>
                <label class="c-field">兑换码有效天数<input v-model.number="form.expires_in_days" type="number" min="1" max="3650" placeholder="留空永久"></label>
                <button class="c-btn primary c-wide" :disabled="busy">确认生成</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='result'" title="已生成兑换码" @close="dialog=''; generated=''">
            <div class="c-stack"><textarea rows="8" readonly :value="generated" aria-label="生成结果"></textarea><copy-button :text="generated" /></div>
        </c-modal>
        <c-modal v-if="dialog==='edit'" :title="'编辑 '+targets.length+' 个兑换码'" @close="!busy && (dialog='')">
            <form class="c-stack" @submit.prevent="update">
                <label class="c-field">状态<select v-model="form.status"><option value="">不修改</option><option value="unused">启用</option><option value="disabled">停用</option></select></label>
                <label class="c-field">有效期<select v-model="form.expiry"><option value="">不修改</option><option value="clear">永久有效</option><option value="custom">指定到期时间</option></select></label>
                <input v-if="form.expiry==='custom'" type="datetime-local" v-model="form.expires_at" required aria-label="到期时间">
                <label><input type="checkbox" v-model="form.changeGroup"> 修改订阅分组</label>
                <select v-if="form.changeGroup" v-model="form.group_id" aria-label="订阅分组"><option :value="null">清除分组</option><option v-for="g in groups" :value="g.id">{{ g.name }}</option></select>
                <label><input type="checkbox" v-model="form.changeNotes"> 修改备注</label>
                <textarea v-if="form.changeNotes" v-model.trim="form.notes" placeholder="留空清除备注"></textarea>
                <button class="c-btn primary" :disabled="busy">保存</button>
            </form>
        </c-modal>`
};
