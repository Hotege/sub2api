import { promos, resourceActions } from '../../../api/admin/resources.js';
import { formatDateTime, formatMoney } from '../../../format.js';

export default {
    name: 'AdminPromoCodes',
    mixins: [resourceActions],
    data: () => ({
        promos, current: {}, form: {},
        columns: [
            { key: 'code', label: '优惠码', sortable: true }, { key: 'bonus_amount', label: '赠送余额', sortable: true },
            { key: 'used_count', label: '使用次数', sortable: true }, { key: 'status', label: '状态' },
            { key: 'expires_at', label: '到期时间', sortable: true }, { key: 'notes', label: '备注' }
        ],
        usageColumns: [{ key: 'user_id', label: '用户' }, { key: 'bonus_amount', label: '赠送金额' }, { key: 'used_at', label: '使用时间' }]
    }),
    methods: {
        time: formatDateTime, money: formatMoney,
        usages(params, options) { return promos.usages(this.current.id, params, options); },
        edit(row = {}) {
            this.current = row;
            this.form = { code: row.code || '', bonus_amount: row.bonus_amount ?? 1, max_uses: row.max_uses ?? 0,
                notes: row.notes || '', expires_at: this.localTime(row.expires_at) };
            this.dialog = 'edit';
        },
        save() {
            this.run(async options => {
                const body = { ...this.form, code: this.form.code.trim(), expires_at: this.unixTime(this.form.expires_at) };
                if (this.current.id) {
                    await promos.update(this.current.id, body, options);
                } else {
                    // The create handler interprets 0 as the epoch, the update handler as clear.
                    if (!body.expires_at) delete body.expires_at;
                    if (!body.code) delete body.code;
                    await promos.create(body, options);
                }
                this.done();
            });
        },
        toggle(row) {
            const active = row.status === 'active';
            this.run(async options => {
                await promos.update(row.id, { status: active ? 'disabled' : 'active' }, options);
                this.done('状态已更新');
            }, `确定${active ? '停用' : '启用'}优惠码 ${row.code}？`);
        }
    },
    template: `
        <resource-page ref="list" title="优惠码" description="管理注册时可领取的赠送余额。" :load="promos.list" :columns="columns" :filters="{search:'',status:''}">
            <template #actions><button class="c-btn primary" @click="edit()">新增优惠码</button></template>
            <template #filters="{filters}">
                <input v-model.trim="filters.search" placeholder="搜索优惠码" aria-label="搜索优惠码">
                <select v-model="filters.status" aria-label="状态"><option value="">所有状态</option><option value="active">启用</option><option value="disabled">停用</option></select>
            </template>
            <template #cell-code="{row}"><strong>{{ row.code }}</strong> <copy-button :text="row.code" /></template>
            <template #cell-bonus_amount="{value}">{{ money(value) }} USD</template>
            <template #cell-used_count="{row}">{{ row.used_count }} / {{ row.max_uses || '不限' }}</template>
            <template #cell-status="{row}"><status-badge :status="row.status" :label="row.status === 'active' ? '启用' : '停用'" /></template>
            <template #cell-expires_at="{value}">{{ value ? time(value) : '永久' }}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" @click="current=row; dialog='usages'">记录</button>
                <button class="c-btn small" @click="edit(row)">编辑</button>
                <button class="c-btn small" :disabled="busy" @click="toggle(row)">{{ row.status==='active' ? '停用' : '启用' }}</button>
                <button class="c-btn small danger" :disabled="busy" @click="removeItem(promos,row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='edit'" :title="current.id ? '编辑优惠码' : '新增优惠码'" @close="!busy && (dialog='')">
            <form class="c-form" @submit.prevent="save">
                <label class="c-field c-wide">优惠码<input v-model.trim="form.code" :required="!!current.id" placeholder="留空自动生成"></label>
                <label class="c-field">赠送余额（美元）<input v-model.number="form.bonus_amount" type="number" min="0.01" step="0.01" required></label>
                <label class="c-field">使用上限（0 不限）<input v-model.number="form.max_uses" type="number" min="0" required></label>
                <label class="c-field c-wide">到期时间（留空永久）<input v-model="form.expires_at" type="datetime-local" step="1"></label>
                <label class="c-field c-wide">备注<textarea v-model.trim="form.notes"></textarea></label>
                <button class="c-btn primary" :disabled="busy">保存</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='usages'" :title="current.code" @close="dialog=''">
            <resource-page title="使用记录" :columns="usageColumns" :load="usages">
                <template #cell-user_id="{row}">{{ row.user?.email || row.user?.username || row.user_id }}</template>
                <template #cell-bonus_amount="{value}">{{ money(value) }} USD</template>
                <template #cell-used_at="{value}">{{ time(value) }}</template>
            </resource-page>
        </c-modal>`
};
