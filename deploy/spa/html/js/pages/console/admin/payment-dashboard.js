import { adminPaymentAPI } from '../../../api/admin/payment.js';
import { methodLabels, money } from '../../../api/payment.js';

export default {
    name: 'AdminPaymentDashboard',
    data: () => ({ days: 30, currency: '', stats: null, loading: true, error: '', controller: null, methodLabels }),
    computed: {
        currencies() {
            const data = this.stats;
            return [...new Set([data.total_amount, data.today_amount, data.avg_amount, data.top_users,
                ...(data.daily_series || []).map(x => x.amount), ...(data.payment_methods || []).map(x => x.amount)]
                .flatMap(entry => Object.keys(entry || {})))];
        },
        daily() { return this.stats.daily_series || []; },
        max() { return Math.max(1, ...this.daily.map(row => this.amount(row.amount))); },
        rank() { return this.stats.top_users?.[this.currency] || []; }
    },
    created() { this.load(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        amount(values) { return values?.[this.currency] || 0; },
        total(values) { return this.currency ? money(this.amount(values), this.currency) : '—'; },
        money,
        async load() {
            this.controller?.abort();
            this.controller = new AbortController();
            const { signal } = this.controller;
            this.loading = true;
            this.error = '';
            try {
                this.stats = await adminPaymentAPI.getDashboard(this.days, { signal });
                if (!this.currencies.includes(this.currency)) this.currency = this.currencies[0] || '';
            } catch (e) { if (!signal.aborted) this.error = e.message; }
            finally { if (!signal.aborted) this.loading = false; }
        }
    },
    template: `
      <section class="c-stack">
        <page-header title="支付概览" description="金额按币种独立统计，订单数包含所有币种。">
          <select v-model.number="days" aria-label="统计区间" @change="load"><option v-for="n in [7,14,30,90]" :value="n" :key="n">近 {{ n }} 天</option></select>
          <select v-if="stats && currencies.length > 1" v-model="currency" aria-label="显示币种">
            <option v-for="code in currencies" :key="code" :value="code">{{ code.toUpperCase()==='USD' ? '¥（ISO 840）' : code==='CNY' ? '人民币' : code }}</option>
          </select>
          <button class="c-btn" :disabled="loading" @click="load">刷新</button>
        </page-header>
        <empty-state v-if="loading || error" :error="error" :loading="loading" @retry="load" />
        <template v-else-if="stats">
          <div class="c-grid">
            <article class="c-card"><b>今日收款</b><p class="c-stat">{{ total(stats.today_amount) }}</p><span class="c-muted">{{ stats.today_count }} 笔订单</span></article>
            <article class="c-card"><b>总收款</b><p class="c-stat">{{ total(stats.total_amount) }}</p><span class="c-muted">{{ stats.total_count }} 笔订单</span></article>
            <article class="c-card"><b>平均订单金额</b><p class="c-stat">{{ total(stats.avg_amount) }}</p></article>
            <article class="c-card"><b>当前待支付</b><p class="c-stat">{{ stats.pending_orders ?? '—' }}</p><span class="c-muted">全部待支付订单</span></article>
          </div>
          <article class="c-card c-stack">
            <b>每日收款趋势</b>
            <div class="flex items-end gap-1 overflow-x-auto border-b-2 border-[var(--ink)] h-48" v-if="daily.length">
              <div v-for="row in daily" :key="row.date" :title="row.date+' · '+total(row.amount)+' · '+row.count+' 笔'" class="min-w-1 flex-1 bg-[var(--accent)] hover:bg-[var(--acid)]" :style="{height:Math.max(0.6,amount(row.amount)*100/max)+'%'}"></div>
            </div>
            <div class="c-row justify-between c-muted" v-if="daily.length"><span>{{ daily[0].date }}</span><span>{{ daily[daily.length-1].date }}</span></div>
            <details v-if="daily.length"><summary>逐日明细</summary><div class="c-table-wrap max-h-72"><table class="c-table"><thead><tr><th>日期</th><th>收款</th><th>笔数</th></tr></thead><tbody><tr v-for="row in daily" :key="row.date"><td>{{row.date}}</td><td>{{total(row.amount)}}</td><td>{{row.count}}</td></tr></tbody></table></div></details>
            <empty-state v-else />
          </article>
          <div class="c-grid">
            <article class="c-card c-stack"><b>支付方式</b>
              <div v-for="row in stats.payment_methods" :key="row.type" class="c-row justify-between"><span>{{ methodLabels[row.type] || row.type }} · {{row.count}} 笔</span><b>{{ total(row.amount) }}</b></div>
              <empty-state v-if="!stats.payment_methods?.length" />
            </article>
            <article class="c-card c-stack"><b>付款用户排行</b>
              <div v-for="(row,i) in rank" :key="row.user_id" class="c-row justify-between"><span class="break-all">{{ i+1 }}. {{ row.email || '#'+row.user_id }}</span><b>{{ money(row.amount,currency) }}</b></div>
              <empty-state v-if="!rank.length" />
            </article>
          </div>
        </template>
      </section>`
};
