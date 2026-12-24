import { apiGet } from '../../../api.js';
import { adminPaymentAPI } from '../../../api/admin/payment.js';
import { money, validity, checkoutQuote } from '../../../api/payment.js';

export default {
    name: 'AdminPaymentPlans',
    data: () => ({
        groups: [], config: {}, editing: null, form: null, busy: false, error: '', controller: new AbortController(),
        columns: [
            { key: 'sort_order', label: '排序' }, { key: 'name', label: '套餐' }, { key: 'group_id', label: '订阅分组' },
            { key: 'price', label: '价格 / 周期' }, { key: 'for_sale', label: '状态' }
        ]
    }),
    computed: {
        fields() {
            return [
                { key: 'name', label: '套餐名称', required: true },
                { key: 'group_id', label: '订阅分组', type: 'select', required: true, options: [
                    { value: '', label: '选择分组' }, ...this.groups.map(g => ({ value: g.id, label: `${g.name} · ${g.platform} · ${g.rate_multiplier}×` }))
                ] },
                { key: 'price', label: '价格', type: 'number', min: 0.01, step: 0.01, required: true },
                { key: 'original_price', label: '划线原价（0 不显示）', type: 'number', min: 0, step: 0.01 },
                { key: 'currency', label: '展示币种（选填）', placeholder: 'USD', maxlength: 3 },
                { key: 'sort_order', label: '排序', type: 'number', step: 1, required: true },
                { key: 'validity_days', label: '有效期', type: 'number', min: 1, step: 1, required: true },
                { key: 'validity_unit', label: '单位', type: 'select', options: [
                    { value: 'days', label: '天' }, { value: 'weeks', label: '周' }, { value: 'months', label: '月' }
                ] },
                { key: 'product_name', label: '商品名称' }, { key: 'for_sale', label: '上架销售', type: 'checkbox' },
                { key: 'description', label: '套餐描述', type: 'textarea', rows: 2 },
                { key: 'features', label: '套餐权益（每行一项）', type: 'textarea' }
            ];
        },
        preview() { return checkoutQuote(this.config, Number(this.form.price), 'CNY', true); }
    },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        money, validity,
        async load(_, options) {
            const [plans, groups, config] = await Promise.all([
                adminPaymentAPI.getPlans(options), apiGet('/admin/groups/all', null, options), adminPaymentAPI.getConfig(options)
            ]);
            this.groups = groups.filter(g => g.subscription_type === 'subscription');
            this.config = config;
            return plans;
        },
        edit(row) {
            this.editing = row?.id;
            this.error = '';
            this.form = {
                name: row?.name || '', group_id: row?.group_id || '', price: row?.price ?? '', original_price: row?.original_price || 0,
                currency: row?.currency || '', sort_order: row?.sort_order || 0, validity_days: row?.validity_days || 30,
                validity_unit: row?.validity_unit || 'days', product_name: row?.product_name || '', for_sale: row?.for_sale ?? true,
                description: row?.description || '', features: Array.isArray(row?.features) ? row.features.join('\n') : row?.features || ''
            };
        },
        async change(action, row) {
            if (this.busy) return;
            this.busy = true;
            this.error = '';
            const options = { signal: this.controller.signal };
            try {
                if (action === 'save') {
                    const data = { ...this.form, name: this.form.name.trim(), currency: this.form.currency.trim().toUpperCase(), original_price: this.form.original_price || 0 };
                    if (!data.name || !this.groups.some(g => g.id === data.group_id)) throw new Error('请输入套餐名称并选择有效的订阅分组。');
                    if (data.currency && !/^[A-Z]{3}$/.test(data.currency)) throw new Error('展示币种应为三个英文字母。');
                    if (this.editing) await adminPaymentAPI.updatePlan(this.editing, data, options);
                    else await adminPaymentAPI.createPlan(data, options);
                    this.form = null;
                } else {
                    const verb = action === 'delete' ? '删除' : row.for_sale ? '下架' : '上架';
                    if (!(await this.$confirm(`确认${verb}套餐「${row.name}」？`)) || options.signal.aborted) return;
                    if (action === 'delete') await adminPaymentAPI.deletePlan(row.id, options);
                    else await adminPaymentAPI.updatePlan(row.id, { for_sale: !row.for_sale }, options);
                }
                this.$toast('套餐已更新', 'success');
                this.$refs.list?.refresh();
            } catch (e) {
                if (this.form) this.error = e.message;
                else if (!options.signal.aborted) this.$toast(e.message, 'error');
            } finally { this.busy = false; }
        }
    },
    template: `
      <section>
        <resource-page ref="list" title="订阅套餐" :load="load" :columns="columns">
          <template #actions><button class="c-btn primary" :disabled="busy" @click="edit(null)">新增套餐</button></template>
          <template #cell-name="{row}"><strong>{{ row.name }}</strong><p class="c-muted">{{ row.description }}</p></template>
          <template #cell-group_id="{row}">{{ row.group_name || '缺失分组 #'+row.group_id }}<p>{{ row.group_platform }}</p></template>
          <template #cell-price="{row}">{{ money(row.price,row.currency || 'USD') }} / {{ validity(row) }}</template>
          <template #cell-for_sale="{row}"><status-badge :status="row.for_sale?'active':'inactive'" :label="row.for_sale?'已上架':'已下架'" /></template>
          <template #row-actions="{row}">
            <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
            <button class="c-btn small" :disabled="busy" @click="change('toggle',row)">{{ row.for_sale?'下架':'上架' }}</button>
            <button class="c-btn small danger" :disabled="busy" @click="change('delete',row)">删除</button>
          </template>
        </resource-page>
        <c-modal v-if="form" :title="editing?'编辑套餐':'新增套餐'" @close="form=null" :busy="busy" wide>
          <form class="c-stack" @submit.prevent="change('save')">
            <form-fields v-model="form" :fields="fields" />
            <p v-if="!groups.length" class="c-error">请先创建订阅类型的分组。</p>
            <p v-if="form.price>0 && config.subscription_usd_to_cny_rate>0" class="c-muted">人民币结算预估 {{ money(preview.total,'CNY') }}，含手续费 {{ money(preview.fee,'CNY') }}</p>
            <p v-if="error" class="c-error">{{ error }}</p>
            <button class="c-btn primary" :disabled="busy || !groups.length">保存套餐</button>
          </form>
        </c-modal>
      </section>`
};
