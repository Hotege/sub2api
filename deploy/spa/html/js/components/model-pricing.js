import { billingMode, modelPriceRows } from '../api/model-plaza.js';

function compareModels(a, b) {
    const tokensFirst = Number(billingMode(b) === 'token') - Number(billingMode(a) === 'token');
    return tokensFirst || (b.official_pricing?.output_price ?? -1) - (a.official_pricing?.output_price ?? -1) ||
        b.name.localeCompare(a.name);
}

export default {
    name: 'ModelPricing',
    props: { group: { type: Object, required: true } },
    data: () => ({ page: 1, pageSize: 20 }),
    watch: {
        'group.models'() { this.page = 1; }
    },
    computed: {
        sorted() { return [...this.group.models].sort(compareModels); },
        entries() {
            const start = (this.page - 1) * this.pageSize;
            return this.sorted.slice(start, start + this.pageSize).map(model => ({
                model, rows: modelPriceRows(this.group, model),
                efforts: Object.entries(model.pricing?.reasoning_effort_multipliers || {})
                    .filter(([, rate]) => Number.isFinite(rate) && rate > 0)
            }));
        },
        flatContext() {
            return this.group.long_context_pricing_enabled === false &&
                this.group.models.some(model => model.official_pricing?.intervals?.length > 1);
        }
    },
    template: `
        <div>
            <p class="plaza-note" v-if="flatContext">本组未启用长上下文阶梯计费，实付按基础档计算，官方阶梯仅供参考。</p>
            <table class="plaza-pricing" :aria-label="group.name + '模型价格'">
                <thead><tr><th scope="col">模型 ID</th><th scope="col">价格 / 倍率</th>
                    <th scope="col">输入</th><th scope="col">输出</th><th scope="col">缓存</th></tr></thead>
                <tbody v-for="{ model, rows, efforts } in entries" :key="model.platform + ':' + model.name">
                    <tr v-for="(row, index) in rows" :key="index" :class="{ 'plaza-reference': row.official }">
                        <th v-if="!index" scope="rowgroup" :rowspan="rows.length">
                            <div class="c-row"><code>{{ model.name }}</code>
                                <copy-button :text="model.name" :aria-label="'复制模型 ID：' + model.name"/>
                            </div>
                            <div v-if="model.platform && model.platform !== group.platform" class="c-muted">{{ model.platform }}</div>
                            <div v-if="model.long_context_basis" class="c-muted">
                                {{ model.long_context_basis === 'marginal' ? '仅超出部分按档计价' : '整单按档计价' }}
                            </div>
                            <div v-for="[effort, rate] in efforts" :key="effort" class="c-muted">推理 {{ effort }} ×{{ rate }}</div>
                        </th>
                        <td class="plaza-rate">
                            <span v-if="row.official">官方参考</span>
                            <strong v-else>{{ row.period ? '分时' : '实付' }} ×{{ row.rate }}</strong>
                            <span v-if="row.tier" class="plaza-tier">{{ row.tier }}</span>
                            <div v-if="row.period" class="c-muted">
                                {{ model.time_pricing.weekdays_only ? '周一至周五 ' : '' }}{{ row.period.start_time }}–{{ row.period.end_time }}
                                {{ model.time_pricing.timezone }}
                            </div>
                        </td>
                        <td v-if="row.request" colspan="3" class="plaza-request">{{ row.request }}</td>
                        <template v-else>
                            <td data-label="输入">{{ row.input }}</td>
                            <td data-label="输出">{{ row.output }}</td>
                            <td data-label="缓存" class="plaza-cache">
                                <div><span v-for="item in row.cache" :key="item">{{ item }}</span>{{ row.cache.length ? '' : '—' }}</div>
                            </td>
                        </template>
                    </tr>
                </tbody>
            </table>
            <c-pagination v-if="sorted.length > pageSize || pageSize !== 20" :total="sorted.length" v-model:page="page" v-model:page-size="pageSize"/>
        </div>`
};
