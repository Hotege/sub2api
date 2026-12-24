import { keysAPI, userPage } from '../../api/user.js';
import { formatCost, formatDateTime, formatMoney } from '../../format.js';
import KeysPanel from '../../components/console/keys-panel.js';
import TrendChart from '../../components/console/trend-chart.js';

const filters = () => ({ search: '', status: '', group_id: '' });
const columns = [
    { key: 'name', label: '名称 / 密钥', sortable: true }, { key: 'group', label: '分组 / 状态' },
    { key: 'quota', label: '已用 / 额度' }, { key: 'cost', label: '今日 / 累计' },
    { key: 'expires_at', label: '到期时间', sortable: true }, { key: 'last_used_at', label: '最后使用', sortable: true }
];

export default {
    name: 'UserKeys',
    mixins: [userPage],
    components: { KeysPanel, TrendChart },
    data: () => ({
        columns, groups: [], rates: {}, stats: {}, page: 1, size: 10, items: [], total: 0,
        filters: filters(), sort: {}, selected: [], editing: false, item: null,
        daily: null, days: 30, statuses: { active: '启用', inactive: '停用', expired: '过期', quota_exhausted: '额度耗尽' }
    }),
    created() { this.load(true); },
    methods: {
        cost: formatCost, time: formatDateTime, money: formatMoney, filtersDefault: filters,
        mask(key) { return key?.length > 12 ? `${key.slice(0, 6)}…${key.slice(-4)}` : '••••••'; },
        load(groups = false) {
            this.selected = [];
            return this.read(async opts => {
                const params = { ...this.filters, ...this.sort, page: this.page, page_size: this.size };
                const fetchGroups = groups || !this.groups.length;
                const [page, available, rates] = await Promise.all([
                    keysAPI.list(params, opts), fetchGroups ? keysAPI.groups(null, opts) : this.groups,
                    fetchGroups ? keysAPI.rates(null, opts) : this.rates
                ]);
                const items = page.items || [];
                let stats = {};
                if (items.length) {
                    try {
                        const usage = await keysAPI.stats({ api_key_ids: items.map(k => k.id) }, opts);
                        stats = usage.stats || {};
                    } catch (error) {
                        if (!opts.signal.aborted) this.$toast('用量统计不可用：' + error.message, 'error');
                    }
                }
                return { items, total: page.total, stats, groups: available || [], rates: rates || {} };
            });
        },
        search() { this.page = 1; this.load(); },
        order(sort_by, sort_order) { this.sort = { sort_by, sort_order }; this.search(); },
        edit(item = null) { this.item = item; this.editing = true; },
        refresh(message) {
            if (message) this.$toast(message, 'success');
            this.consoleState.refreshBatchAccess();
            return this.load();
        },
        save(body) {
            this.run(opts => this.item ? keysAPI.update(this.item.id, body, opts) : keysAPI.create(body, opts), () => {
                this.editing = false;
                if (!this.item) { this.filters = filters(); this.page = 1; this.sort = {}; }
                return this.refresh(this.item ? '已保存修改' : '密钥已创建，可在列表复制');
            });
        },
        async remove(key) {
            if (!await this.$confirm(`永久删除「${key.name}」？使用此密钥的应用将无法调用。`)) return;
            this.run(opts => keysAPI.remove(key.id, opts), () => {
                if (this.page > 1 && this.items.length === 1) this.page--;
                return this.refresh('已删除密钥');
            });
        },
        async update(ids, body, label) {
            const targets = [...ids];
            if (!await this.$confirm(`确认对 ${targets.length} 个密钥执行「${label}」？`)) return;
            this.run(async opts => {
                const failed = [];
                for (let i = 0; i < targets.length && !opts.signal.aborted; i += 4) {
                    const batch = targets.slice(i, i + 4);
                    const results = await Promise.allSettled(batch.map(key => keysAPI.update(key, body, opts)));
                    results.forEach((result, j) => {
                        if (result.status === 'rejected') failed.push(`#${batch[j]} ${result.reason.message}`);
                    });
                }
                return failed;
            }, failed => {
                if (failed.length) this.$toast(`${failed.length} 个操作失败：${failed[0]}`, 'error');
                return this.refresh(failed.length ? '' : `已${label}`);
            });
        },
        showDaily(key) {
            this.run(opts => keysAPI.daily(key.id, this.days, opts), result => {
                this.daily = { key, items: result.items || [] };
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="API 密钥" description="按应用分配密钥，并为每个密钥单独设置额度和来源限制。">
                <button class="c-btn primary" @click="edit()" :disabled="loading || busy">创建密钥</button>
            </page-header>
            <form class="c-card c-row" @submit.prevent="search">
                <input type="search" v-model.trim="filters.search" placeholder="查找名称或密钥" aria-label="搜索密钥">
                <select v-model="filters.status" aria-label="按状态筛选"><option value="">全部状态</option><option v-for="(label,k) in statuses" :key="k" :value="k">{{ label }}</option></select>
                <select v-model="filters.group_id" aria-label="按分组筛选"><option value="">全部分组</option><option :value="0">未分组</option><option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option></select>
                <button class="c-btn primary">查询</button><button type="button" class="c-btn" @click="filters = filtersDefault(); search()">重置</button>
            </form>
            <div v-if="selected.length" class="c-row">
                已选 {{ selected.length }} 项
                <button class="c-btn small" :disabled="busy" @click="update(selected,{status:'active'},'启用')">批量启用</button>
                <button class="c-btn small" :disabled="busy" @click="update(selected,{status:'inactive'},'停用')">批量停用</button>
            </div>
            <empty-state v-if="error" :error="error" @retry="load(true)" />
            <data-table v-else :columns="columns" :loading="loading" :rows="items" @sort="order" v-model:selected="selected">
                <template #cell-name="{row}"><strong>{{ row.name }}</strong><div class="c-row"><code>{{ mask(row.key) }}</code><copy-button v-if="row.key" :text="row.key" /></div></template>
                <template #cell-group="{row}">{{ row.group?.name || '未分组' }}<br><status-badge :status="row.status" :label="statuses[row.status]" /></template>
                <template #cell-quota="{row}">
                    {{ '$' + cost(row.quota_used) }} / {{ row.quota > 0 ? '$' + money(row.quota) : '不限' }}
                    <progress-bar v-if="row.quota > 0" :value="row.quota_used" :max="row.quota" />
                    <template v-for="period in ['5h','1d','7d']" :key="period"><p class="c-muted" v-if="row['rate_limit_'+period]" :title="'重置：' + time(row['reset_'+period+'_at'])">{{ period }} · {{ cost(row['usage_'+period]) }} / {{ money(row['rate_limit_'+period]) }}</p></template>
                </template>
                <template #cell-cost="{row}"><span v-if="stats[row.id]">{{ '$' + cost(stats[row.id].today_actual_cost) }}<br>{{ '$' + cost(stats[row.id].total_actual_cost) }}</span><span v-else>—</span></template>
                <template #cell-expires_at="{value}">{{ value ? time(value) : '永久' }}</template>
                <template #cell-last_used_at="{row}">{{ time(row.last_used_at) }}<p class="c-muted">{{ row.last_used_ip }}</p></template>
                <template #actions="{row}">
                    <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
                    <button class="c-btn small" :disabled="busy" @click="showDaily(row)">用量</button>
                    <button class="c-btn small" :disabled="busy" @click="update([row.id], {status:row.status === 'active' ? 'inactive' : 'active'}, row.status === 'active' ? '停用' : '启用')">{{ row.status === 'active' ? '停用' : '启用' }}</button>
                    <button class="c-btn small danger" :disabled="busy" @click="remove(row)">删除</button>
                </template>
            </data-table>
            <c-pagination v-model:page="page" v-model:page-size="size" :total="total" @change="load()" />
            <keys-panel v-if="editing" :item="item" :groups="groups" :rates="rates" :busy="busy" @close="editing = false" @save="save" />
            <c-modal v-if="daily" :title="daily.key.name + ' · 每日用量'" @close="!busy && (daily=null)">
                <div class="c-stack">
                    <div class="c-row"><select v-model.number="days" :disabled="busy" @change="showDaily(daily.key)" aria-label="统计天数"><option v-for="d in [7,30,90]" :key="d" :value="d">近 {{ d }} 天</option></select>
                        <router-link v-if="!consoleState.simpleMode" class="c-btn" :to="{path:'/console/usage',query:{api_key_id:daily.key.id}}">查看记录</router-link></div>
                    <trend-chart :points="daily.items" :loading="busy" />
                    <div class="c-row">
                        <button class="c-btn danger small" :disabled="busy" @click="update([daily.key.id],{reset_quota:true},'重置已用额度')">重置已用额度</button>
                        <button class="c-btn danger small" :disabled="busy" @click="update([daily.key.id],{reset_rate_limit_usage:true},'重置周期用量')">重置周期用量</button>
                    </div>
                </div>
            </c-modal>
        </section>`
};
