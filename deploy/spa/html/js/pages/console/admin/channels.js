import { channels } from '../../../api/admin/channels.js';
import { activeGroups, resourceActions } from '../../../api/admin/resources.js';

const units = { input_price: '输入', output_price: '输出', cache_read_price: '缓存读取', cache_write_price: '缓存写入',
    cache_write_1h_price: '缓存写入 1h', cache_write_12h_price: '缓存写入 12h', image_input_price: '图片输入', image_output_price: '图片输出' };
const speeds = { fast_multiplier: 'Fast', flex_multiplier: 'Flex', ultrafast_multiplier: 'Ultrafast' };
const scales = { input_multiplier: '输入', output_multiplier: '输出', cache_read_multiplier: '缓存读取', cache_write_multiplier: '缓存写入' };
const modes = { token: 'Token', per_request: '按次', image: '图片' };
const split = text => String(text || '').split(/[,，\n]/).map(v => v.trim()).filter(Boolean);
const number = value => value == null || value === '' ? null : Number(value);

// The API stores token prices as USD/token. Only the editor operates in USD/MTok.
function convert(entry, factor) {
    const result = { ...entry };
    for (const key of Object.keys(units)) {
        if (!(key in result)) continue;
        const price = number(result[key]);
        result[key] = price == null ? null : Number((price * factor).toPrecision(10));
    }
    for (const key of [...Object.keys(speeds), ...Object.keys(scales), 'per_request_price', 'max_tokens']) {
        if (key in result) result[key] = number(result[key]);
    }
    return result;
}

function editPrice(entry) {
    return { ...convert(entry, 1e6), models: (entry.models || []).join(', '), billing_mode: entry.billing_mode || 'token',
        reasoning_effort_multipliers: entry.reasoning_effort_multipliers || {}, intervals: (entry.intervals || []).map(iv => convert(iv, 1e6)) };
}

function savePrices(prices) {
    const seen = new Set();
    return prices.map(entry => {
        const result = convert(entry, 1e-6);
        result.models = split(entry.models);
        if (!result.models.length || result.models.length > 100) throw new Error('每条定价需要 1 至 100 个模型');
        for (const model of result.models) {
            const key = entry.platform + ':' + model.toLowerCase();
            if (seen.has(key)) throw new Error('同平台下有重复定价：' + model);
            seen.add(key);
        }
        result.reasoning_effort_multipliers = Object.fromEntries(Object.entries(entry.reasoning_effort_multipliers).filter(([,v]) => number(v) !== null));
        result.intervals = entry.intervals.map((iv, sort_order) => ({ ...convert(iv, 1e-6), sort_order }));
        if (entry.billing_mode === 'token') {
            let last = 0;
            for (const iv of [...result.intervals].sort((a,b) => a.min_tokens - b.min_tokens)) {
                if (iv.min_tokens < last || (iv.max_tokens != null && iv.max_tokens <= iv.min_tokens)) throw new Error('Token 区间重叠或上限无效');
                last = iv.max_tokens ?? Infinity;
            }
        } else if (result.per_request_price == null && !result.intervals.length) throw new Error('请填写单价或设置价格分档');
        if (!result.time_pricing?.periods.length) result.time_pricing = null;
        return result;
    });
}

const PriceEditor = {
    props: { entries: Array, platforms: Array, account: Boolean, busy: Boolean },
    emits: ['defaults', 'sync'],
    data: () => ({ units, speeds, scales, modes, effort: ['none','minimal','low','medium','high','xhigh','max'] }),
    methods: {
        add() { this.entries.push(editPrice({ platform: this.platforms[0] || 'openai' })); },
        period(entry) {
            if (!entry.time_pricing) entry.time_pricing = { timezone: 'Asia/Shanghai', periods: [] };
            entry.time_pricing.periods.push({ start_time: '09:00', end_time: '18:00', multiplier: 1 });
        }
    },
    template: `<div class="c-stack">
        <section v-for="(entry,i) in entries" :key="i" class="c-card c-stack">
            <div class="c-row">
                <select v-model="entry.platform" required aria-label="平台"><option v-for="p in platforms" :value="p">{{ p }}</option></select>
                <select v-model="entry.billing_mode" aria-label="计费模式"><option v-for="(label,key) in modes" :value="key">{{ label }}</option></select>
                <button class="c-btn small danger" type="button" @click="entries.splice(i,1)">移除定价</button>
            </div>
            <label class="c-field">适用模型（多个用逗号分隔）<input list="channel-models" v-model.trim="entry.models" required></label>
            <div class="c-row">
                <button type="button" class="c-btn small" :disabled="busy" @click="$emit('sync',entry.platform)">同步模型候选</button>
                <button type="button" class="c-btn small" :disabled="busy || !entry.models" @click="$emit('defaults',entry)">填入首个模型默认价</button>
            </div>
            <div v-if="entry.billing_mode==='token'" class="c-form">
                <label v-for="(label,key) in units" class="c-field">{{ label }}<input type="number" v-model.number="entry[key]" min="0" step="any" placeholder="继承"></label>
            </div>
            <label v-else class="c-field">单价（美元）<input type="number" v-model.number="entry.per_request_price" min="0" step="any" :required="!entry.intervals.length"></label>
            <details><summary>速度与推理倍率</summary>
                <div class="c-form">
                    <template v-if="!account"><label v-for="(label,key) in speeds" class="c-field">{{ label }} 倍率<input type="number" v-model.number="entry[key]" min="0.000001" step="any"></label></template>
                    <label v-for="key in effort" class="c-field">{{ key }} 倍率<input type="number" v-model.number="entry.reasoning_effort_multipliers[key]" min="0.000001" step="any"></label>
                </div>
            </details>
            <details><summary>分档价格 ({{ entry.intervals.length }})</summary>
                <div class="c-form" v-for="(iv,j) in entry.intervals" :key="j">
                    <label class="c-field">档位标签<input v-model.trim="iv.tier_label" :required="entry.billing_mode!=='token'"></label>
                    <template v-if="entry.billing_mode==='token'">
                        <label class="c-field">起始 Token（不含）<input type="number" v-model.number="iv.min_tokens" min="0" required></label>
                        <label class="c-field">截止 Token（含）<input type="number" v-model.number="iv.max_tokens" min="1" placeholder="无限制"></label>
                        <template v-for="(label,key) in units"><label v-if="!key.startsWith('image_')" class="c-field">{{ label }}<input type="number" v-model.number="iv[key]" min="0" step="any"></label></template>
                        <template v-if="!account"><label v-for="(label,key) in scales" class="c-field">{{ label }} 倍率<input type="number" v-model.number="iv[key]" min="0.000001" step="any"></label></template>
                    </template>
                    <label v-else class="c-field">分档单价<input type="number" v-model.number="iv.per_request_price" min="0" step="any" required></label>
                    <button class="c-btn small danger" type="button" @click="entry.intervals.splice(j,1)">移除分档</button>
                </div>
                <button type="button" class="c-btn small" @click="entry.intervals.push({min_tokens:0,tier_label:''})">添加分档</button>
            </details>
            <details><summary>时段定价 ({{ entry.time_pricing?.periods.length || 0 }})</summary>
                <div v-if="entry.time_pricing?.periods.length" class="c-stack">
                    <label class="c-field">时区<input v-model.trim="entry.time_pricing.timezone" required></label>
                    <label><input type="checkbox" v-model="entry.time_pricing.weekdays_only"> 仅工作日</label>
                    <div class="c-row" v-for="(p,j) in entry.time_pricing.periods" :key="j">
                        <input v-model="p.start_time" required aria-label="开始时间" placeholder="HH:mm"> 至
                        <input v-model="p.end_time" required aria-label="结束时间" placeholder="HH:mm">
                        <input v-model.number="p.multiplier" required aria-label="倍率" type="number" step="any" min="0.000001">
                        <button class="c-btn small danger" type="button" @click="entry.time_pricing.periods.splice(j,1)">移除</button>
                    </div>
                </div>
                <button class="c-btn small" type="button" @click="period(entry)">添加时段</button>
            </details>
        </section>
        <button type="button" class="c-btn" @click="add">添加模型定价</button>
    </div>`
};

export default {
    name: 'AdminChannels',
    components: { PriceEditor },
    mixins: [resourceActions],
    data: () => ({
        channels, groups: [], current: {}, form: {}, mappings: [], catalog: [],
        searchPlatforms: ['anthropic', 'openai', 'command_code', 'opencode_go', 'minimax', 'zhipu'],
        sources: { requested: '请求模型', upstream: '上游模型', channel_mapped: '映射模型', response_model: '响应模型' },
        columns: [{ key: 'name', label: '渠道', sortable: true }, { key: 'status', label: '状态' },
            { key: 'group_ids', label: '关联分组' }, { key: 'billing_model_source', label: '计费来源' }, { key: 'model_pricing', label: '定价规则' }]
    }),
    computed: {
        selectedPlatforms() { return [...new Set(this.groups.filter(g => this.form.group_ids.includes(g.id)).map(g => g.platform))]; },
        platforms() {
            return [...new Set([...this.selectedPlatforms,
                ...this.form.model_pricing.map(p => p.platform), ...this.mappings.map(m => m.platform),
                ...this.form.account_stats_pricing_rules.flatMap(rule => rule.pricing.map(p => p.platform)),
                ...this.groups.map(g => g.platform), 'openai', 'anthropic', 'gemini'].filter(Boolean))];
        }
    },
    methods: {
        edit(row = {}) {
            this.run(async options => {
                const item = row.id ? await channels.get(row.id, options) : {};
                this.current = item;
                this.groups = await activeGroups(options);
                this.catalog = [];
                this.form = { name: item.name || '', description: item.description || '', group_ids: [...(item.group_ids || [])],
                    billing_model_source: item.billing_model_source || 'channel_mapped', restrict_models: !!item.restrict_models,
                    features_config: { ...item.features_config, web_search_emulation: { ...item.features_config?.web_search_emulation },
                        codex_image_generation_bridge: { ...item.features_config?.codex_image_generation_bridge },
                        codex_video_read_bridge: { ...item.features_config?.codex_video_read_bridge } },
                    apply_pricing_to_account_stats: !!item.apply_pricing_to_account_stats,
                    model_pricing: (item.model_pricing || []).map(editPrice),
                    account_stats_pricing_rules: (item.account_stats_pricing_rules || []).map(r => ({ name: r.name,
                        group_ids: r.group_ids || [], account_ids: (r.account_ids || []).join(','), pricing: (r.pricing || []).map(editPrice) })) };
                this.mappings = Object.entries(item.model_mapping || {}).flatMap(([platform, pairs]) =>
                    Object.entries(pairs).map(([source, target]) => ({ platform, source, target })));
                this.dialog = 'edit';
            });
        },
        sync(platform) {
            this.run(async options => {
                this.catalog = (await channels.models(platform, options)).models || [];
                this.$toast(`已载入 ${this.catalog.length} 个候选模型`, 'success');
            });
        },
        defaults(entry) {
            const model = split(entry.models)[0];
            this.run(async options => {
                const prices = await channels.defaults(model, options);
                if (!prices.found) throw new Error('未找到默认定价');
                const values = convert(prices, 1e6);
                for (const key of Object.keys(units)) entry[key] = values[key] ?? null;
                entry.reasoning_effort_multipliers = prices.reasoning_effort_multipliers || {};
            }, `用 ${model} 的默认价覆盖此项的 Token 单价和推理倍率？`);
        },
        toggle(row) {
            const active = row.status === 'active';
            this.run(async options => {
                await channels.update(row.id, { status: active ? 'disabled' : 'active' }, options);
                this.done('渠道状态已更新');
            }, `确定${active ? '停用' : '启用'}渠道 ${row.name}？`);
        },
        save() {
            this.run(async options => {
                const mapping = Object.create(null);
                for (const { platform, source, target } of this.mappings) {
                    if (!mapping[platform]) mapping[platform] = Object.create(null);
                    if (source in mapping[platform]) throw new Error('映射来源重复：' + source);
                    mapping[platform][source] = target;
                }
                const body = { ...this.form, model_mapping: mapping, model_pricing: savePrices(this.form.model_pricing),
                    account_stats_pricing_rules: this.form.account_stats_pricing_rules.map(r => {
                        const account_ids = split(r.account_ids).map(Number);
                        if (account_ids.some(id => !Number.isSafeInteger(id) || id < 1)) throw new Error('请输入有效的账号 ID');
                        return { ...r, account_ids, pricing: savePrices(r.pricing) };
                    }) };
                if (this.current.id) await channels.update(this.current.id, body, options);
                else await channels.create(body, options);
                this.done();
            }, '确认保存渠道及计费规则？变更会影响关联分组的后续计费。');
        }
    },
    template: `
        <resource-page ref="list" title="渠道定价" description="设置分组适用的模型映射和计费规则。" :load="channels.list" :columns="columns" :filters="{search:'',status:''}">
            <template #actions><button class="c-btn primary" :disabled="busy" @click="edit()">新建渠道</button></template>
            <template #filters="{filters}">
                <input v-model.trim="filters.search" placeholder="搜索渠道" aria-label="搜索渠道">
                <select v-model="filters.status" aria-label="状态"><option value="">所有状态</option><option value="active">启用</option><option value="disabled">停用</option></select>
            </template>
            <template #cell-name="{row}"><strong>{{ row.name }}</strong><p class="c-muted">{{ row.description }}</p></template>
            <template #cell-status="{value}"><status-badge :status="value" :label="value==='active'?'启用':'停用'" /></template>
            <template #cell-group_ids="{value}">{{ value?.length || 0 }} 个</template>
            <template #cell-billing_model_source="{value}">{{ sources[value] || value }}</template>
            <template #cell-model_pricing="{value}">{{ value?.length || 0 }} 条</template>
            <template #row-actions="{row}">
                <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
                <button class="c-btn small" :disabled="busy" @click="toggle(row)">{{ row.status==='active'?'停用':'启用' }}</button>
                <button class="c-btn small danger" :disabled="busy" @click="removeItem(channels,row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='edit'" wide :busy="busy" :title="current.id ? '编辑渠道' : '新建渠道'" @close="dialog=''">
            <form class="c-stack" @submit.prevent="save">
                <div class="c-form">
                    <label class="c-field">渠道名称<input v-model.trim="form.name" maxlength="100" required></label>
                    <label class="c-field">计费来源<select v-model="form.billing_model_source"><option v-for="(name,key) in sources" :value="key">{{ name }}</option></select></label>
                    <label class="c-field c-wide">说明<input v-model.trim="form.description"></label>
                    <label><input type="checkbox" v-model="form.restrict_models"> 限制可用模型</label>
                    <label><input type="checkbox" v-model="form.features_config.expose_response_model"> 显示响应模型</label>
                    <label class="c-field c-wide">适用分组（可多选）<select multiple v-model="form.group_ids">
                        <option v-for="g in groups" :value="g.id">{{ g.platform }} · {{ g.name }}</option>
                        <option v-for="id in current.group_ids?.filter(id=>!groups.some(g=>g.id===id))" :value="id">已有分组 #{{ id }}</option>
                    </select></label>
                </div>
                <details v-if="selectedPlatforms.length"><summary>平台功能</summary>
                    <div class="c-stack">
                        <label v-for="platform in selectedPlatforms.filter(p=>searchPlatforms.includes(p))"><input type="checkbox" v-model="form.features_config.web_search_emulation[platform]"> {{ platform }} · 模拟网络搜索（须在系统设置中启用）</label>
                        <label v-if="selectedPlatforms.includes('anthropic')"><input type="checkbox" v-model="form.features_config.bedrock_cc_compat"> Bedrock Claude Code 兼容</label>
                        <template v-if="selectedPlatforms.includes('openai')">
                            <label><input type="checkbox" v-model="form.features_config.codex_image_generation_bridge.openai"> Codex 图片生成桥接</label>
                            <label class="c-field">Codex 视频读取桥接<select v-model="form.features_config.codex_video_read_bridge.openai"><option :value="undefined">继承</option><option :value="true">启用</option><option :value="false">停用</option></select></label>
                        </template>
                    </div>
                </details>
                <strong>模型映射</strong>
                <div class="c-row" v-for="(mapping,i) in mappings" :key="i">
                    <select v-model="mapping.platform" aria-label="映射平台"><option v-for="p in platforms" :value="p">{{ p }}</option></select>
                    <input v-model.trim="mapping.source" required placeholder="请求模型"> → <input v-model.trim="mapping.target" required placeholder="目标模型">
                    <button class="c-btn small danger" type="button" @click="mappings.splice(i,1)">移除</button>
                </div>
                <button type="button" class="c-btn" @click="mappings.push({platform:platforms[0],source:'',target:''})">添加映射</button>
                <strong>模型定价 · 美元 / 百万 Token 或美元 / 次</strong>
                <datalist id="channel-models"><option v-for="name in catalog" :value="name"></option></datalist>
                <price-editor :entries="form.model_pricing" :platforms="platforms" :busy="busy" @defaults="defaults" @sync="sync" />
                <label><input type="checkbox" v-model="form.apply_pricing_to_account_stats"> 将渠道价格用于账号统计</label>
                <details><summary>独立账号统计规则 ({{ form.account_stats_pricing_rules.length }})</summary>
                    <div class="c-card c-stack" v-for="(r,i) in form.account_stats_pricing_rules" :key="i">
                        <label class="c-field">规则名<input v-model.trim="r.name"></label>
                        <label class="c-field">分组<select multiple v-model="r.group_ids"><option v-for="g in groups" :value="g.id">{{ g.name }}</option></select></label>
                        <label class="c-field">账号 ID（逗号分隔）<input v-model.trim="r.account_ids"></label>
                        <price-editor account :entries="r.pricing" :platforms="platforms" :busy="busy" @defaults="defaults" @sync="sync" />
                        <button class="c-btn small danger" type="button" @click="form.account_stats_pricing_rules.splice(i,1)">移除规则</button>
                    </div>
                    <button type="button" class="c-btn" @click="form.account_stats_pricing_rules.push({name:'',group_ids:[],account_ids:'',pricing:[]})">添加独立规则</button>
                </details>
                <button class="c-btn primary" :disabled="busy">保存渠道</button>
            </form>
        </c-modal>`
};
