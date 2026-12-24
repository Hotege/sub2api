import { affiliatesAPI } from '../../../api/admin/affiliates.js';
import { formatDateTime } from '../../../format.js';

export function amount(value, currency = '$') {
    if (value == null) return '—';
    return currency + Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
}

// The three native affiliate views share search, date filters, server sorting and user drill-down.
export function recordsPage(kind, title, columns, amountKey, withdrawal = null) {
    const sortable = Object.entries(columns).map(([key, label]) => ({ key, label, sortable: true }));
    return {
        name: 'Affiliate' + kind,
        components: withdrawal ? { Withdrawal: withdrawal } : {},
        data() {
            return {
                columns: sortable, title, amountKey, kind,
                filters: { search: '', start_at: '', end_at: '' },
                selected: null, lookup: null, showWithdraw: false
            };
        },
        computed: {
            overview() {
                const u = this.selected;
                return [
                    { label: '用户', value: `${u.email || u.username} #${u.user_id}` },
                    { label: '邀请码', value: u.aff_code },
                    { label: '返利比例', value: `${u.rebate_rate_percent}%` },
                    { label: '邀请人数', value: u.invited_count },
                    { label: '已产生返利的人数', value: u.rebated_invitee_count },
                    { label: '可提取', value: amount(u.available_quota) },
                    { label: '累计返利', value: amount(u.history_quota) }
                ];
            }
        },
        beforeUnmount() { this.lookup?.abort(); },
        methods: {
            amount, time: formatDateTime,
            pageSum(items) {
                return amount(items.reduce((sum, item) => sum + Math.round(item[amountKey] * 1e8), 0) / 1e8);
            },
            load(params, options) {
                if (params.start_at && params.end_at && params.end_at < params.start_at) {
                    throw new Error('结束日期不能早于开始日期');
                }
                return affiliatesAPI[kind]({ sort_by: 'created_at', sort_order: 'desc', ...params }, options);
            },
            async inspect(id) {
                this.lookup?.abort();
                const controller = this.lookup = new AbortController();
                try {
                    const result = await affiliatesAPI.overview(id, { signal: controller.signal });
                    if (!controller.signal.aborted) this.selected = result;
                } catch (error) {
                    if (!controller.signal.aborted) this.$toast(error.message, 'error');
                } finally {
                    if (!controller.signal.aborted) this.lookup = null;
                }
            },
            completed() {
                this.showWithdraw = false;
                this.$refs.list.refresh();
            }
        },
        template: `
            <resource-page ref="list" :title="title" description="点击用户查看返利概览。返利额度以美元计。" :columns="columns" :load="load" :filters="filters">
                <template #actions v-if="kind === 'transfers'">
                    <button class="c-btn primary" @click="showWithdraw=true">登记线下提现</button>
                </template>
                <template #filters="{ filters: f }">
                    <label class="c-field">搜索<input type="search" v-model.trim="f.search" placeholder="用户、邮箱或记录关键词"></label>
                    <label class="c-field">开始日期<input type="date" v-model="f.start_at" :max="f.end_at"></label>
                    <label class="c-field">结束日期<input type="date" v-model="f.end_at" :min="f.start_at"></label>
                </template>
                <template #default="{ items, total }">
                    <p class="c-muted">共 {{ total }} 条 · 本页{{ kind === 'transfers' ? '提取' : '返利' }}合计 {{ pageSum(items) }} <span v-if="lookup"> · 查询用户中…</span></p>
                </template>
                <template #cell-inviter="{ row }">
                    <button class="c-btn small" @click="inspect(row.inviter_id)">{{ row.inviter_email || row.inviter_username || '#' + row.inviter_id }}</button>
                </template>
                <template #cell-invitee="{ row }">
                    <button v-if="row.invitee_id" class="c-btn small" @click="inspect(row.invitee_id)">{{ row.invitee_email || row.invitee_username || '#' + row.invitee_id }}</button>
                    <span v-else>已删除</span>
                </template>
                <template #cell-user="{ row }"><button class="c-btn small" @click="inspect(row.user_id)">{{ row.user_email || row.username || '#' + row.user_id }}</button></template>
                <template #cell-order="{ row }">{{ row.order_id ? '#' + row.order_id : '非订单返利' }} <small>{{ row.out_trade_no }}</small></template>
                <template #cell-order_status="{ value }"><status-badge v-if="value" :status="value"/><span v-else>—</span></template>
                <template #cell-action="{ row }">{{ row.action === 'withdraw' ? '线下提现' : '转入余额' }} #{{ row.ledger_id }}</template>
                <template #cell-order_amount="{ value }">{{ amount(value) }}</template>
                <template #cell-pay_amount="{ value }">{{ amount(value, '¥') }}</template>
                <template #cell-total_rebate="{ value }">{{ amount(value) }}</template>
                <template #cell-rebate_amount="{ value }">{{ amount(value) }}</template>
                <template #cell-amount="{ value }">{{ amount(value) }}</template>
                <template #cell-balance_after="{ row }">{{ row.snapshot_available ? amount(row.balance_after) : '—' }}</template>
                <template #cell-available_quota_after="{ row }">{{ row.snapshot_available ? amount(row.available_quota_after) : '—' }}</template>
                <template #cell-frozen_quota_after="{ row }">{{ row.snapshot_available ? amount(row.frozen_quota_after) : '—' }}</template>
                <template #cell-history_quota_after="{ row }">{{ row.snapshot_available ? amount(row.history_quota_after) : '—' }}</template>
                <template #cell-created_at="{ value }">{{ time(value) }}</template>
            </resource-page>
            <c-modal v-if="selected" title="用户返利概览" @close="selected=null"><detail-panel :items="overview"/></c-modal>
            ${withdrawal ? '<withdrawal v-if="showWithdraw" @close="showWithdraw=false" @success="completed"/>' : ''}
        `
    };
}

export default recordsPage('invites', '邀请记录', {
    inviter: '邀请人', invitee: '受邀人', aff_code: '邀请码', total_rebate: '累计返利', created_at: '邀请时间'
}, 'total_rebate');
