import { userAPI, userPage } from '../../api/user.js';
import { formatDateTime, formatCost } from '../../format.js';

function windows(sub, progress) {
    return [['daily', '每日'], ['weekly', '每周'], ['monthly', '每月']].map(([key, label]) => ({
        label, limit: progress?.[key]?.limit_usd ?? sub.group?.[key + '_limit_usd'],
        used: progress?.[key]?.used_usd ?? sub[key + '_usage_usd'], reset: progress?.[key]?.resets_at
    })).filter(period => period.limit > 0);
}

export default {
    name: 'UserSubscriptions', mixins: [userPage],
    data: () => ({ items: [], activeOnly: false }),
    computed: {
        visible() { return this.items.filter(sub => !this.activeOnly || sub.status === 'active'); }
    },
    created() { this.load(); },
    methods: {
        time: formatDateTime, cost: formatCost,
        load() {
            this.read(async opts => {
                const [items, active] = await Promise.all([userAPI.subscriptions(null, opts), userAPI.progress(null, opts)]);
                const byId = new Map((active || []).map(row => [row.subscription.id, row.progress]));
                return { items: (items || []).map(sub => ({ ...sub, windows: windows(sub, byId.get(sub.id)) })) };
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="我的订阅" description="分组权限、已用额度和重置时间">
                <label><input type="checkbox" v-model="activeOnly"> 仅显示生效中</label>
                <button class="c-btn" @click="load" :disabled="loading">刷新</button>
            </page-header>
            <empty-state v-if="loading || error || !visible.length" :loading="loading" :error="error" @retry="load" />
            <template v-else>
            <article v-for="s in visible" :key="s.id" class="c-card c-stack">
                <div class="c-row"><h2 class="text-lg font-bold">{{ s.group?.name || '分组 #' + s.group_id }}</h2>
                    <status-badge :status="s.status" /> <b>{{ s.group?.platform }} · {{ s.group?.rate_multiplier ?? 1 }}×</b>
                    <router-link v-if="s.status === 'active' && consoleState.settings.payment_enabled" class="c-btn small" :to="{path:'/console/purchase',query:{tab:'subscription',group:s.group_id}}">续订</router-link>
                </div>
                <p v-if="s.group?.description">{{ s.group.description }}</p>
                <p v-if="s.group?.peak_rate_enabled">高峰倍率 {{ s.group.peak_rate_multiplier }}× · {{ s.group.peak_start }}–{{ s.group.peak_end }} {{ consoleState.settings.server_timezone }}</p>
                <p class="c-muted">{{ time(s.starts_at) }} 至 {{ s.expires_at ? time(s.expires_at) : '永久有效' }}</p>
                <div v-for="w in s.windows" :key="w.label">
                    <div class="c-row"><b>{{ w.label }}</b> {{ '$' + cost(w.used) }} / {{ '$' + cost(w.limit) }}
                        <small v-if="w.reset && (!s.expires_at || Date.parse(w.reset) < Date.parse(s.expires_at))">{{ time(w.reset) }} 重置</small></div>
                    <progress-bar :value="w.used" :max="w.limit" />
                </div>
                <p v-if="s.group && !s.windows.length" class="c-muted">无周期额度限制</p>
            </article>
            </template>
        </section>`
};
