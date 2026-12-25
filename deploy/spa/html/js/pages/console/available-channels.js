import { keysAPI, userAPI, userPage } from '../../api/user.js';

const tokenFields = {
    input: '输入', output: '输出', cache_read: '缓存读', cache_write: '缓存写',
    cache_write_1h: '缓存写 1h', cache_write_12h: '缓存写 12h', image_input: '图片输入', image_output: '图片输出'
};
function amount(value, scale = 1) {
    return value == null ? '—' : '¥' + Number((value * scale).toPrecision(10));
}
function prices(base, tier = {}) {
    if (base.billing_mode === 'video') return amount(tier.per_request_price ?? base.per_request_price) + ' / 秒';
    if (base.billing_mode === 'per_request') return amount(tier.per_request_price ?? base.per_request_price) + ' / 次';
    if (base.billing_mode === 'image') return amount(tier.per_request_price ?? base.image_output_price) + ' / 次';
    const rates = [];
    for (const [field, label] of Object.entries(tokenFields)) {
        const key = field + '_price';
        const category = field.startsWith('cache_write') ? 'cache_write' : field;
        const value = tier[key] ?? tier[category + '_price'] ??
            (base[key] == null ? null : base[key] * (tier[category + '_multiplier'] ?? 1));
        if (value != null) rates.push(`${label} ${amount(value, 1_000_000)}`);
    }
    return rates.length ? rates.join(' · ') + ' / 百万 Token' : '未提供价格';
}

export default {
    name: 'AvailableChannels', mixins: [userPage],
    data: () => ({ channels: [], rates: {}, query: '', platform: '', model: null }),
    computed: {
        platforms() { return [...new Set(this.channels.flatMap(c => (c.platforms || []).map(p => p.platform)))]; },
        sections() {
            const q = this.query.toLowerCase();
            const match = text => text?.toLowerCase().includes(q);
            return this.channels.flatMap(channel => (channel.platforms || []).flatMap(p => {
                if (this.platform && p.platform !== this.platform) return [];
                const matches = !q || match(channel.name) || match(p.platform) || p.groups?.some(group => match(group.name));
                const models = (p.supported_models || []).filter(m => matches || match(m.name));
                return matches || models.length ? [{ ...p, channel, models }] : [];
            }));
        }
    },
    created() { this.load(); },
    methods: {
        prices,
        load() {
            this.read(async opts => {
                const [channels, rates] = await Promise.all([userAPI.channels(null, opts), keysAPI.rates(null, opts)]);
                return { channels: channels || [], rates: rates || {} };
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="可用渠道" description="点击模型查看基础单价，实际扣费还受分组倍率影响。">
                <button class="c-btn" @click="load" :disabled="loading">刷新</button>
            </page-header>
            <div class="c-row"><input type="search" placeholder="查找渠道、分组或模型" aria-label="搜索渠道" v-model.trim="query">
                <select v-model="platform" aria-label="选择平台"><option value="">全部平台</option><option v-for="p in platforms" :key="p">{{ p }}</option></select>
            </div>
            <empty-state v-if="loading || error || !sections.length" :loading="loading" :error="error" @retry="load" />
            <template v-else>
                <article v-for="(row,i) in sections" class="c-card c-stack" :key="i">
                    <div class="c-row"><h2 class="text-lg font-bold">{{ row.channel.name }}</h2><status-badge :status="row.platform" /></div>
                    <p class="c-muted" v-if="row.channel.description">{{ row.channel.description }}</p>
                    <div v-for="g in row.groups" :key="g.id" class="c-row">
                        <b>{{ g.name }}</b><span>{{ g.subscription_type === 'subscription' ? '订阅' : '余额' }} · {{ g.is_exclusive ? '专属' : '公开' }}</span>
                        <span>{{ rates[g.id] != null ? '个人倍率' : '分组倍率' }} {{ rates[g.id] ?? g.rate_multiplier }}×</span>
                        <span v-if="g.peak_rate_enabled">高峰 {{ g.peak_start }}–{{ g.peak_end }} {{ consoleState.settings.server_timezone }} · {{ g.peak_rate_multiplier }}×</span>
                    </div>
                    <div class="c-row">
                        <button class="c-btn small" v-for="m in row.models" :key="m.name" @click="model=m">{{ m.name }}</button>
                        <p v-if="!row.models.length" class="c-muted">未列出具体模型</p>
                    </div>
                </article>
            </template>
            <c-modal v-if="model" title="模型定价" @close="model=null">
                <div class="c-stack">
                    <div class="c-row"><code class="break-all">{{ model.name }}</code><copy-button :text="model.name" /></div>
                    <template v-if="model.pricing">
                        <p>{{ prices(model.pricing) }}</p>
                        <div v-for="(tier,index) in model.pricing.intervals" :key="index">
                            <b>{{ tier.tier_label || tier.min_tokens + ' – ' + (tier.max_tokens ?? '∞') + ' Token' }}</b>
                            <p>{{ prices(model.pricing,tier) }}</p>
                        </div>
                        <p v-for="(rate,level) in model.pricing.reasoning_effort_multipliers" :key="level">推理强度 {{ level }} · {{ rate }}×</p>
                    </template>
                    <p v-else class="c-muted">未提供此模型的定价信息。</p>
                </div>
            </c-modal>
        </section>`
};
