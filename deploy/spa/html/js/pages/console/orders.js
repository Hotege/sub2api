import { paymentAPI, statusLabels, methodLabels, money, getSnapshot, clearSnapshot, checkoutRoute } from '../../api/payment.js';
import { formatDateTime } from '../../format.js';

function orderDetails(row, admin) {
    const items = [
        ['订单号', row.out_trade_no], ['状态', statusLabels[row.status] || row.status],
        ['订单类型', row.order_type === 'subscription' ? `订阅 #${row.plan_id}` : '余额充值'],
        ['支付方式', methodLabels[row.payment_type] || row.payment_type],
        ['订单金额', money(row.amount, 'USD')], ['支付金额', money(row.pay_amount, row.currency)],
        ['费率', row.fee_rate + '%'], ['赠送', money(row.bonus_amount, 'USD')],
        ['创建时间', formatDateTime(row.created_at)], ['截止时间', formatDateTime(row.expires_at)]
    ];
    if (admin) items.push(['用户', row.user_email || row.user_id], ['支付渠道', row.provider_key], ['渠道流水', row.payment_trade_no]);
    if (row.paid_at) items.push(['支付时间', formatDateTime(row.paid_at)]);
    if (row.completed_at) items.push(['完成时间', formatDateTime(row.completed_at)]);
    if (row.failed_reason) items.push(['失败原因', row.failed_reason]);
    if (row.refund_requested_at) items.push(['退款申请时间', formatDateTime(row.refund_requested_at)], ['申请理由', row.refund_request_reason]);
    if (row.refund_amount) items.push(['退款金额', money(row.refund_amount, 'USD')]);
    if (row.refund_reason) items.push(['处理理由', row.refund_reason]);
    return items.map(([label, value]) => ({ label, value }));
}

// The caller supplies the API, not a route parameter. Only the admin route imports management endpoints.
export function ordersPage(adminAPI) {
    const admin = Boolean(adminAPI);
    const api = adminAPI || paymentAPI;
    return {
        name: admin ? 'ConsoleAdminOrders' : 'ConsoleOrders',
        inject: ['consoleState'],
        data() {
            return {
                admin, methodLabels, statusLabels, providers: [], busy: false, detail: null, logs: [],
                target: null, refund: {}, warning: '', error: '', controller: new AbortController(),
                filters: { status: '', payment_type: '', order_type: '', ...(admin ? { keyword: '', user_id: '' } : {}) },
                columns: [
                    { key: 'out_trade_no', label: '订单号 / 时间' },
                    ...(admin ? [{ key: 'user_id', label: '用户' }] : []),
                    { key: 'order_type', label: '类型 / 渠道' }, { key: 'amount', label: '订单金额 / 支付金额' },
                    { key: 'status', label: '状态' }
                ]
            };
        },
        computed: {
            // REFUND_REQUESTED contains a request, not an amount already returned.
            maxRefund() { return this.target?.amount || 0; }
        },
        async created() {
            if (admin) return;
            try {
                const data = await api.getRefundEligibleProviders({ signal: this.controller.signal });
                this.providers = (data.provider_instance_ids || []).map(String);
            } catch (e) { if (!this.controller.signal.aborted) this.$toast('退款资格查询失败：' + e.message, 'error'); }
        },
        beforeUnmount() { this.controller.abort(); },
        methods: {
            money, formatDateTime, orderDetails,
            load: admin ? api.getOrders : api.getMyOrders,
            checkout(row) {
                if (admin || row.status !== 'PENDING') return null;
                const item = getSnapshot(this.consoleState.user.id, row.id);
                return item && checkoutRoute(item);
            },
            refundable(row) {
                return admin ? !!row.provider_instance_id && ['REFUND_REQUESTED', 'REFUND_FAILED', 'COMPLETED'].includes(row.status)
                    : row.order_type === 'balance' && row.status === 'COMPLETED' && this.providers.includes(String(row.provider_instance_id));
            },
            openRefund(row) {
                this.target = row;
                this.warning = this.error = '';
                this.refund = {
                    amount: row.status === 'REFUND_REQUESTED' && row.refund_amount ? row.refund_amount : this.maxRefund,
                    reason: row.refund_request_reason || '', deduct_balance: true, force: false
                };
            },
            async submitRefund() {
                if (this.busy || !this.refund.reason.trim()) return;
                const { signal } = this.controller;
                this.busy = true;
                this.error = '';
                const row = this.target;
                try {
                    if (admin) {
                        const data = { ...this.refund };
                        if (!(data.amount > 0 && data.amount <= this.maxRefund) || (this.warning && !data.force)) return;
                        const text = `订单 ${row.out_trade_no} 将按 ${money(data.amount, 'USD')} 的额度执行${data.force ? '强制' : ''}退款，${data.deduct_balance ? '同时' : '不'}扣减用户权益。确认吗？`;
                        if (!(await this.$confirm(text)) || signal.aborted) return;
                        const result = await api.refundOrder(row.id, data, { signal });
                        if (result.require_force && !result.success) {
                            this.warning = result.warning || '余额或订阅权益不足，需要单独确认强制退款。';
                            this.refund.force = false;
                            return;
                        }
                        if (!result.success && !/pending|处理中|待/i.test(result.warning || '')) throw new Error(result.warning || '退款未成功。');
                        this.$toast(result.success ? '退款成功' : '退款处理中，请查询最新状态', 'success');
                    } else {
                        if (!(await this.$confirm('确认提交本订单的退款申请？')) || signal.aborted) return;
                        await api.requestRefund(row.id, { reason: this.refund.reason.trim() }, { signal });
                        this.$toast('已提交退款申请', 'success');
                    }
                    this.target = null;
                    this.$refs.list?.refresh();
                } catch (e) { this.error = e.message; }
                finally { this.busy = false; }
            },
            async act(row, action) {
                if (this.busy) return;
                const options = { signal: this.controller.signal };
                this.busy = true;
                try {
                    if (action === 'detail') {
                        const result = await api.getOrder(row.id, options);
                        this.detail = admin ? result.order : result;
                        this.logs = result.auditLogs || result.audit_logs || [];
                        return;
                    }
                    const verb = { cancel: '取消订单', retry: '重新履约', query: '查询并按支付渠道结果更新退款状态' }[action];
                    if (verb && (!(await this.$confirm(`确认${verb}？订单号 ${row.out_trade_no}`)) || options.signal.aborted)) return;
                    if (action === 'cancel') {
                        await api.cancelOrder(row.id, options);
                        clearSnapshot(row.id);
                        this.$toast('已处理取消请求，请核对订单状态', 'success');
                    } else if (action === 'retry' && admin) {
                        await api.retryRecharge(row.id, options);
                        this.$toast('已提交重新履约请求', 'success');
                    } else if (action === 'query' && admin) {
                        const result = await api.queryRefund(row.id, options);
                        this.$toast(result.success ? '退款成功' : result.warning || '退款尚未确认', result.success ? 'success' : 'error');
                    } else if (action === 'verify' && !admin) {
                        const result = await api.verifyOrder(row.out_trade_no, options);
                        this.$toast(statusLabels[result.status] || result.status, 'success');
                        if (result.status === 'COMPLETED') this.consoleState.refreshProfile();
                    }
                    this.$refs.list?.refresh();
                } catch (e) { if (!options.signal.aborted) this.$toast(e.message, 'error'); }
                finally { this.busy = false; }
            }
        },
        template: `
          <section class="c-stack">
            <resource-page ref="list" :title="admin?'订单列表':'我的订单'" :filters="filters" :columns="columns" :load="load">
              <template #actions><router-link v-if="!admin" class="c-btn primary" to="/console/purchase">充值与订阅</router-link></template>
              <template #filters="{filters:f}">
                <input v-if="admin" v-model.trim="f.keyword" aria-label="搜索订单" placeholder="订单号或用户" />
                <input v-if="admin" v-model.number="f.user_id" aria-label="用户 ID" placeholder="用户 ID" type="number" min="1" />
                <select v-model="f.status" aria-label="状态"><option value="">全部状态</option><option v-for="(name,key) in statusLabels" :key="key" :value="key">{{ name }}</option></select>
                <select v-model="f.order_type" aria-label="订单类型"><option value="">全部类型</option><option value="balance">余额充值</option><option value="subscription">订阅</option></select>
                <select v-model="f.payment_type" aria-label="支付方式"><option value="">全部支付方式</option><option v-for="(name,key) in methodLabels" :value="key" :key="key">{{ name }}</option></select>
              </template>
              <template #cell-out_trade_no="{row}"><b>{{ row.out_trade_no }}</b><p class="c-muted">{{ formatDateTime(row.created_at) }}</p></template>
              <template #cell-user_id="{row}">#{{ row.user_id }}<p>{{ row.user_email || row.user_name }}</p></template>
              <template #cell-order_type="{row}">{{ row.order_type==='subscription'?'订阅':'充值' }}<p class="c-muted">{{ methodLabels[row.payment_type] || row.payment_type }}</p></template>
              <template #cell-amount="{row}">{{ money(row.amount,'USD') }}<p>{{ money(row.pay_amount,row.currency) }}</p></template>
              <template #cell-status="{row}"><status-badge :status="row.status" :label="statusLabels[row.status] || row.status" /></template>
              <template #row-actions="{row}">
                <button class="c-btn small" :disabled="busy" @click="act(row,'detail')">详情</button>
                <router-link class="c-btn small primary" v-if="checkout(row)" :to="checkout(row)">继续支付</router-link>
                <button v-if="!admin && row.status==='PENDING'" class="c-btn small" :disabled="busy" @click="act(row,'verify')">核实</button>
                <button v-if="row.status==='PENDING'" class="c-btn small danger" :disabled="busy" @click="act(row,'cancel')">取消</button>
                <button v-if="admin && row.status==='FAILED'" class="c-btn small" :disabled="busy" @click="act(row,'retry')">重新履约</button>
                <button v-if="admin && row.status==='REFUND_PENDING'" class="c-btn small" :disabled="busy" @click="act(row,'query')">查询退款</button>
                <button v-if="refundable(row)" class="c-btn small danger" :disabled="busy" @click="openRefund(row)">{{ admin?'处理退款':'申请退款' }}</button>
              </template>
            </resource-page>
            <c-modal v-if="detail" :title="'订单详情 #'+detail.id" @close="detail=null" wide>
              <detail-panel :items="orderDetails(detail,admin)" />
              <section class="c-stack mt-4" v-if="logs.length"><b>操作历史</b>
                <article class="c-card break-all" v-for="log in logs" :key="log.id">
                  <b>{{ log.action }}</b> · {{ formatDateTime(log.created_at) }} · {{ log.operator }}<p>{{ log.detail }}</p>
                </article>
              </section>
            </c-modal>
            <c-modal v-if="target" :title="admin?'处理退款':'申请退款'" :busy="busy" @close="target=null">
              <form class="c-stack" @submit.prevent="submitRefund">
                <p>{{ target.out_trade_no }} · 实付 {{ money(target.pay_amount,target.currency) }}</p>
                <template v-if="admin">
                  <p v-if="target.refund_request_reason">用户申请：{{ target.refund_request_reason }}</p>
                  <label class="c-field">退款额度（最多 {{ money(maxRefund,'USD') }}）<input v-model.number="refund.amount" type="number" required min="0.01" step="0.01" :max="maxRefund" :disabled="busy || !!warning" /></label>
                  <label><input type="checkbox" v-model="refund.deduct_balance" :disabled="busy || !!warning" /> 同时扣减余额或订阅权益</label>
                  <p v-if="refund.deduct_balance && target.order_type==='subscription'" class="c-error">订阅退款将扣减本订单的全部订阅天数，即使只退部分金额。</p>
                </template>
                <label class="c-field">退款原因<textarea v-model.trim="refund.reason" required maxlength="500" :disabled="busy"></textarea></label>
                <label v-if="warning" class="c-error">{{ warning }}<br/><input type="checkbox" v-model="refund.force" :disabled="busy" /> 我已了解风险，确认强制退款</label>
                <p v-if="error" class="c-error" role="alert">{{ error }}</p>
                <button class="c-btn danger" :disabled="busy || !refund.reason || (!!warning && !refund.force)">{{ admin?'确认退款':'提交申请' }}</button>
              </form>
            </c-modal>
          </section>`
    };
}

export default ordersPage();
