import { userAPI, userPage } from '../../api/user.js';
import { formatDateTime, formatMoney } from '../../format.js';

const types = { balance: '余额', concurrency: '并发', subscription: '订阅', admin_balance: '余额调整', admin_concurrency: '并发调整', invitation: '邀请' };
function amount(row) {
    if (row.type === 'subscription') return [row.group?.name, row.validity_days ? `${row.validity_days} 天` : '订阅'].filter(Boolean).join(' · ');
    if (row.type?.includes('concurrency')) return `${row.value} 并发`;
    return '$' + formatMoney(row.value);
}

export default {
    name: 'UserRedeem', mixins: [userPage],
    data: () => ({ code: '', message: '', columns: [
        { key: 'used_at', label: '时间', format: (value, row) => formatDateTime(value || row.created_at) },
        { key: 'type', label: '类型', format: value => types[value] || value },
        { key: 'value', label: '变动', format: (_, row) => amount(row) },
        { key: 'code', label: '兑换码', format: code => code ? '•••• ' + code.slice(-4) : '—' },
        { key: 'notes', label: '备注' }
    ] }),
    methods: {
        history: userAPI.history, money: formatMoney,
        redeem() {
            if (!this.code) return;
            this.message = '';
            this.run(opts => userAPI.redeem({ code: this.code }, opts), result => {
                this.code = '';
                this.message = '兑换成功 · ' + amount(result);
                this.$refs.history.search();
                return this.consoleState.refreshProfile();
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="兑换" :description="'当前余额 $' + money(consoleState.user.balance) + ' · 并发 ' + consoleState.user.concurrency" />
            <form class="c-card c-stack" @submit.prevent="redeem">
                <label class="c-field">兑换码<input required v-model.trim="code" :disabled="busy" autocomplete="off" placeholder="请输入完整兑换码"></label>
                <div class="c-row"><button class="c-btn primary" :disabled="busy || !code">{{ busy ? '兑换中…' : '立即兑换' }}</button>
                    <strong role="status" class="text-[var(--accent)]">{{ message }}</strong></div>
            </form>
            <resource-page title="兑换记录" ref="history" :load="history" :columns="columns" />
        </section>`
};
