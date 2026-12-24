import { affiliatesAPI } from '../../../api/admin/affiliates.js';
import { amount, recordsPage } from './affiliate-invites.js';

// At most one unresolved financial action per operator and tab. Preserve the exact
// operation (including its idempotency key) across dialog closes and reloads.
const Withdrawal = {
    inject: ['consoleState'],
    emits: ['close', 'success'],
    data() {
        return { query: '', results: null, user: null, usd: '', pending: null, busy: false, error: '', lookup: null };
    },
    computed: {
        storageKey() { return `spa:withdraw:${this.consoleState.user.id}`; },
        valid() {
            const units = Math.round(Number(this.usd) * 1e8);
            return this.user && Number.isSafeInteger(units) && units > 0 && units <= Math.round(this.user.available_quota * 1e8);
        }
    },
    created() {
        try { this.pending = JSON.parse(sessionStorage.getItem(this.storageKey)); }
        catch { this.error = '无法读取登记状态，请检查浏览器的会话存储设置。'; }
    },
    beforeUnmount() { this.lookup?.abort(); },
    methods: {
        amount,
        async search(id) {
            this.lookup?.abort();
            const controller = this.lookup = new AbortController();
            this.error = '';
            this.results = null;
            try {
                const options = { signal: controller.signal };
                const data = id ? await affiliatesAPI.overview(id, options) : await affiliatesAPI.lookup(this.query, options);
                if (!controller.signal.aborted) {
                    if (id) this.user = data;
                    else this.results = data || [];
                }
            } catch (error) {
                if (!controller.signal.aborted) this.error = error.message;
            } finally {
                if (!controller.signal.aborted) this.lookup = null;
            }
        },
        async submit() {
            if (this.busy || (!this.pending && !this.valid)) return;
            const op = this.pending || {
                id: this.user.user_id, amount: Math.round(Number(this.usd) * 1e8) / 1e8,
                key: 'affiliate-withdraw-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
            };
            this.busy = true;
            this.error = '';
            const storageKey = this.storageKey;
            try {
                if (!await this.$confirm(`已在线下支付给用户 #${op.id} ${amount(op.amount)}？登记会扣减其可提取额度，不会发起转账。`)) return;
                sessionStorage.setItem(storageKey, JSON.stringify(op));
                this.pending = op;
                const result = await affiliatesAPI.withdraw(op);
                sessionStorage.removeItem(storageKey);
                this.pending = null;
                this.$toast(`登记已确认，流水 #${result.ledger_id}，剩余 ${amount(result.available_quota_after)}`, 'success');
                this.$emit('success');
            } catch (error) {
                if (error.status >= 400 && error.status < 500 && ![408, 409].includes(error.status)) {
                    sessionStorage.removeItem(storageKey);
                    this.pending = null;
                }
                this.error = error.message;
            } finally { this.busy = false; }
        }
    },
    template: `
        <c-modal title="登记线下提现" :busy="busy" @close="$emit('close')">
            <div class="c-stack">
                <p>仅用于登记已经线下支付的款项。扣减可提取额度，不影响冻结额度或站内余额。</p>
                <p v-if="pending" class="c-error">用户 #{{ pending.id }} · {{ amount(pending.amount) }} 的登记结果待确认。请用原流水重试，不要重复付款。</p>
                <form v-else-if="!user" class="c-stack" @submit.prevent="search()">
                    <label class="c-field">查找用户<input type="search" v-model.trim="query" required placeholder="邮箱或用户名"></label>
                    <button class="c-btn" :disabled="!!lookup || !query">{{ lookup ? '查询中…' : '查找' }}</button>
                    <p v-if="results && !results.length">未找到用户</p>
                    <button type="button" class="c-btn" v-for="item in results" :key="item.id" @click="search(item.id)">{{ item.email }} · {{ item.username }} #{{ item.id }}</button>
                </form>
                <form v-else class="c-stack" @submit.prevent="submit">
                    <div class="c-row">{{ user.email }} #{{ user.user_id }} <button type="button" class="c-btn small" :disabled="busy" @click="user=null;usd=''">更换</button></div>
                    <label class="c-field">已支付金额（USD）<input type="number" v-model="usd" step="0.00000001" min="0.00000001" :max="user.available_quota" required :disabled="busy"></label>
                    <div class="c-row">可提取 {{ amount(user.available_quota) }} <button type="button" class="c-btn small" :disabled="busy" @click="usd=user.available_quota">全部</button></div>
                </form>
                <p v-if="error" class="c-error">{{ error }}</p>
            </div>
            <template #footer><button class="c-btn danger" :disabled="busy || (!pending && !valid)" @click="submit">{{ pending ? '使用原流水重试' : '确认登记' }}</button></template>
        </c-modal>
    `
};

export default recordsPage('transfers', '提取记录', {
    user: '用户', action: '提取方式', amount: '提取金额', balance_after: '余额', available_quota_after: '可提取',
    frozen_quota_after: '冻结额度', history_quota_after: '历史累计', created_at: '提取时间'
}, 'amount', Withdrawal);
