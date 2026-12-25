import { userAPI, userPage } from '../../api/user.js';
import { formatCost, formatDateTime } from '../../format.js';
import StatCard from '../../components/console/stat-card.js';

const amount = value => '¥' + formatCost(value);
export default {
    name: 'UserAffiliate', mixins: [userPage], components: { StatCard },
    data: () => ({ detail: null, page: 1, size: 10, columns: [
        { key: 'username', label: '用户名' }, { key: 'email', label: '邮箱' },
        { key: 'created_at', label: '注册时间', format: formatDateTime }, { key: 'total_rebate', label: '累计返利', format: amount }
    ] }),
    computed: {
        link() { return `${location.origin}/register?aff=${encodeURIComponent(this.detail.aff_code)}`; },
        invitees() { return this.detail?.invitees || []; },
        rows() { return this.invitees.slice((this.page - 1) * this.size, this.page * this.size); }
    },
    created() { this.load(); },
    methods: {
        amount,
        load() { return this.read(async opts => ({ detail: await userAPI.affiliate(null, opts) })); },
        async transfer() {
            if (!await this.$confirm('将全部可用返利提取到账户余额？此操作无法撤回。')) return;
            this.run(opts => userAPI.transfer(undefined, opts), result => {
                this.$toast(`已提取 ${amount(result.transferred_quota)}，余额 ${amount(result.balance)}`, 'success');
                return Promise.all([this.load(), this.consoleState.refreshProfile()]);
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="邀请返利"><button class="c-btn" @click="load" :disabled="loading || busy">刷新</button></page-header>
            <empty-state v-if="error || loading || !detail" :loading="loading" :error="error" @retry="load" />
            <template v-else>
                <div class="c-grid">
                    <stat-card label="邀请人数" :value="String(detail.aff_count)" :hint="'返利比例 ' + detail.effective_rebate_rate_percent + '%'" />
                    <stat-card label="可提取" tone="accent" :value="amount(detail.aff_quota)" :hint="'冻结中 ' + amount(detail.aff_frozen_quota)" />
                    <stat-card label="累计返利" :value="amount(detail.aff_history_quota)" />
                </div>
                <div class="c-card c-stack">
                    <div class="c-row"><b>邀请码</b><code>{{ detail.aff_code }}</code><copy-button :text="detail.aff_code" /></div>
                    <div class="c-row"><b>邀请链接</b><code class="break-all">{{ link }}</code><copy-button :text="link" /></div>
                    <div><button class="c-btn primary" :disabled="busy || !(detail.aff_quota > 0)" @click="transfer">提取至余额</button></div>
                </div>
                <h2 class="font-bold">邀请记录</h2>
                <data-table :rows="rows" :columns="columns" row-key="user_id" />
                <c-pagination v-model:page="page" v-model:page-size="size" :total="invitees.length" />
            </template>
        </section>`
};
