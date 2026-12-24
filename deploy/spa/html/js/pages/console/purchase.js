import { apiGet } from '../../api.js';
import { paymentAPI, checkoutQuote, checkoutRoute, isMobile, methodLabels, money, saveSnapshot, validity, webLink } from '../../api/payment.js';

export default {
    name: 'ConsolePurchase',
    inject: ['consoleState'],
    data() {
        return {
            loading: true, busy: false, error: '', failed: '', config: null, active: [],
            type: 'balance', amount: null, planId: null, method: '', resume: null, desktop: false,
            controller: new AbortController(), methodLabels
        };
    },
    computed: {
        tabs() {
            const rows = [];
            if (!this.config.balance_disabled) rows.push({ value: 'balance', label: '余额充值' });
            if (this.consoleState.settings?.subscription_enabled !== false) rows.push({ value: 'subscription', label: '购买订阅' });
            return rows;
        },
        plans() { return this.config.plans || []; },
        plan() { return this.plans.find(p => p.id === this.planId); },
        subscription() { return this.type === 'subscription'; },
        price() { return Number(this.subscription ? this.plan?.price : this.amount) || 0; },
        methods() {
            const result = new Map();
            for (const [raw, info] of Object.entries(this.config.methods || {})) {
                const key = raw.replace(/^(wxpay|alipay)_direct$/, '$1');
                if (!result.has(key) || raw === key) result.set(key, { ...info, key });
            }
            return Array.from(result.values());
        },
        limit() { return this.methods.find(item => item.key === this.method); },
        currency() { return this.limit?.currency || 'CNY'; },
        quote() { return checkoutQuote(this.config, this.price, this.currency, this.subscription); },
        reason() {
            if (!this.limit || this.limit.available === false) return '当前没有可用的支付方式。';
            if (this.price <= 0) return this.subscription ? '请选择订阅套餐。' : '请输入充值金额。';
            if (!Number.isFinite(this.price)) return '请输入有效金额。';
            if (!this.subscription && ['JPY', 'KRW'].includes(this.currency) && !Number.isInteger(this.price)) return `${this.currency} 仅支持整数金额。`;
            const value = this.subscription ? this.quote.total : this.quote.base;
            if (this.limit.single_min > value) return '单笔最低 ' + money(this.limit.single_min, this.currency);
            if (this.limit.single_max > 0 && value > this.limit.single_max) return '单笔最高 ' + money(this.limit.single_max, this.currency);
            if (this.limit.daily_limit > 0 && value > this.limit.daily_limit) return '超出每日限额。';
            return '';
        }
    },
    created() { this.load(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        money, validity, webLink,
        async load() {
            this.loading = true;
            this.failed = '';
            const options = { signal: this.controller.signal };
            try {
                this.config = await paymentAPI.getCheckoutInfo(options);
                if (options.signal.aborted) return;
                const query = this.$route.query;
                this.method = this.methods.find(item => item.available !== false)?.key || '';
                this.type = this.tabs.find(t => query.tab === t.value)?.value || this.tabs[0]?.value;
                this.planId = this.plans.find(p => p.group_id === Number(query.group))?.id || null;
                if (this.tabs.some(t => t.value === 'subscription')) {
                    apiGet('/subscriptions/active', null, options).then(rows => { this.active = rows || []; }).catch(() => {});
                }
                if (query.wechat_resume === '1') {
                    const data = JSON.parse(sessionStorage.getItem('spa.payment.wechat') || 'null');
                    sessionStorage.removeItem('spa.payment.wechat');
                    if (!data || data.owner !== this.consoleState.user.id || data.until < Date.now() || !(data.wechat_resume_token || data.openid)) {
                        this.error = '微信支付会话已失效，请重新选择金额并发起支付。';
                        return;
                    }
                    this.resume = data;
                    this.type = data.order_type;
                    this.amount = data.amount;
                    this.planId = data.plan_id;
                    this.method = 'wxpay';
                }
            } catch (e) { this.failed = e.message; }
            finally { this.loading = false; }
        },
        authorize(raw, payload) {
            const url = new URL(raw, location.origin);
            if (url.origin !== location.origin || url.pathname !== '/api/v1/auth/oauth/wechat/payment/start' || this.resume) {
                throw new Error('未能完成微信授权，请返回充值页重新操作。');
            }
            sessionStorage.setItem('spa.payment.wechat', JSON.stringify({
                ...payload, owner: this.consoleState.user.id, until: Date.now() + 10 * 60 * 1000
            }));
            url.searchParams.set('redirect', '/purchase');
            location.assign(url.href);
        },
        async submit() {
            if (this.reason || this.busy) return;
            this.busy = true;
            this.error = '';
            const method = this.method;
            const forceQR = method === 'alipay' && this.config.alipay_force_qrcode && !this.config.alipay_mobile_precreate_deep_link;
            const payload = {
                amount: this.price, payment_type: method, order_type: this.type,
                plan_id: this.subscription ? this.plan.id : undefined,
                is_mobile: !this.desktop && !forceQR && isMobile(),
                return_url: location.origin + '/payment/result',
                payment_source: !this.desktop && method === 'wxpay' && /MicroMessenger/i.test(navigator.userAgent) ? 'wechat_in_app_resume' : 'hosted_redirect',
                wechat_resume_token: this.resume?.wechat_resume_token, openid: this.resume?.openid
            };
            try {
                const { signal } = this.controller;
                const owner = this.consoleState.user.id;
                const result = await paymentAPI.createOrder(payload, { signal });
                if (signal.aborted || owner !== this.consoleState.user?.id) return;
                if (result.result_type === 'oauth_required') return this.authorize(result.oauth?.authorize_url, payload);
                if (!result.order_id) throw new Error('支付服务未返回订单号，请先检查我的订单。');
                const item = saveSnapshot(owner, result, method);
                this.resume = null;
                const target = checkoutRoute(item);
                if (method === 'alipay' && result.client_secret && !isMobile()) {
                    const popup = this.$router.resolve({ path: '/console/payment/stripe-popup', query: target.query });
                    // Opening the same-origin payment page copies this tab's sessionStorage once.
                    // Detach the opener before any gateway redirect, and fall back when popups are blocked.
                    const child = window.open(popup.href, '_blank', 'popup,width=1100,height=850,scrollbars=yes,resizable=yes');
                    if (child && !child.closed) {
                        child.opener = null;
                        return this.$router.push('/console/orders');
                    }
                }
                await this.$router.push(target);
            } catch (e) {
                this.error = e.reason === 'TOO_MANY_PENDING' ? '待支付订单过多，请先到「我的订单」完成或取消已有订单。' : e.message;
            } finally { this.busy = false; }
        }
    },
    template: `
    <section class="c-stack">
      <page-header title="充值与订阅" description="余额和订阅额度以订单完成后的账户记录为准。">
        <router-link class="c-btn" to="/console/orders">我的订单</router-link>
      </page-header>
      <empty-state v-if="loading || failed" :loading="loading" :error="failed" @retry="load" />
      <p class="c-card" v-else-if="!tabs.length">当前未开放充值或订阅。</p>
      <form v-else @submit.prevent="submit" class="c-stack">
        <fieldset :disabled="busy || !!resume" class="c-stack min-w-0">
          <c-tabs v-model="type" :items="tabs" />
          <section class="c-card c-stack" v-if="!subscription">
            <div class="c-row justify-between"><b>充值金额 · {{ currency }}</b><span class="c-muted">当前余额 {{ money(consoleState.user.balance, 'USD') }}</span></div>
            <p class="whitespace-pre-wrap" v-if="config.recharge_bonus_notice">{{ config.recharge_bonus_notice }}</p>
            <div class="c-row"><button v-for="n in [10,30,50,100,200,500]" :key="n" type="button" class="c-btn" :class="{primary: amount===n}" @click="amount=n">{{ n }}</button></div>
            <input class="c-input" type="number" min="0.01" step="0.01" required v-model.number="amount" aria-label="充值金额" placeholder="输入自定义金额" />
            <div class="c-row c-muted"><span v-for="tier in config.recharge_bonus_tiers" :key="tier.min_amount">满 {{ tier.min_amount }} {{ config.recharge_bonus_mode==='discount'?'减':'赠' }} {{ tier.bonus_percent }}%</span></div>
          </section>
          <section v-else class="c-stack">
            <div v-if="!plans.length" class="c-card">当前没有在售的订阅套餐。</div>
            <div class="c-grid">
              <label v-for="p in plans" :key="p.id" class="c-card c-stack cursor-pointer" :style="p.id===planId?{borderColor:'var(--accent)'}:null">
                <div class="c-row"><input type="radio" name="plan" v-model="planId" :value="p.id"/><strong>{{ p.name }}</strong></div>
                <div><b class="text-xl">{{ money(p.price, p.currency || 'USD') }}</b> / {{ validity(p) }} <del v-if="p.original_price>p.price">{{ money(p.original_price, p.currency || 'USD') }}</del></div>
                <p>{{ p.group_name }} · {{ p.group_platform }} · {{ p.rate_multiplier }}×</p>
                <p v-if="p.peak_rate_enabled">高峰 {{ p.peak_start }}–{{ p.peak_end }} · {{ p.peak_rate_multiplier }}×</p>
                <p class="c-muted">{{ p.description }}</p>
                <div class="c-row"><span v-for="(title,key) in {daily_limit_usd:'日',weekly_limit_usd:'周',monthly_limit_usd:'月'}" :key="key">{{ title }}额度 {{ p[key]>0?money(p[key],'USD'):'不限' }}</span></div>
                <p v-if="p.supported_model_scopes?.length">{{ p.supported_model_scopes.join(' · ') }}</p>
                <ul><li v-for="feature in p.features" :key="feature">✓ {{ feature }}</li></ul>
                <b v-if="active.some(s=>s.group_id===p.group_id)">当前已订阅 · 可续期</b>
              </label>
            </div>
          </section>
          <section class="c-card c-stack">
            <b>支付方式</b>
            <div class="c-row"><button v-for="m in methods" type="button" class="c-btn" :class="{primary:method===m.key}" :disabled="m.available===false" :key="m.key" @click="method=m.key">{{ m.display_name || methodLabels[m.key] || m.key }} · {{ m.currency || 'CNY' }}</button></div>
            <div v-if="limit" class="c-row c-muted"><span v-if="limit.single_min">单笔最低 {{ money(limit.single_min,currency) }}</span><span v-if="limit.single_max">单笔最高 {{ money(limit.single_max,currency) }}</span><span v-if="limit.daily_limit">每日上限 {{ money(limit.daily_limit,currency) }}</span></div>
            <label v-if="['wxpay','alipay'].includes(method)"><input type="checkbox" v-model="desktop" /> 使用桌面扫码模式</label>
          </section>
        </fieldset>
        <section class="c-card c-stack">
          <p v-if="reason" class="c-muted">{{ reason }}</p>
          <template v-else>
            <p v-if="!subscription">预计到账 <strong>{{ money(quote.credit,'USD') }}</strong> <span v-if="quote.bonus">（含赠送 {{ money(quote.bonus,'USD') }}）</span></p>
            <p v-else>{{ plan.name }} · {{ validity(plan) }}</p>
            <div class="c-row"><span>支付基数 {{ money(quote.base,currency) }}</span><span>手续费 {{ money(quote.fee,currency) }}（{{ config.recharge_fee_rate || 0 }}%）</span></div>
            <div class="c-row justify-between"><b>预计实付</b><strong class="c-stat">{{ money(quote.total,currency) }}</strong></div>
          </template>
          <p v-if="error" class="c-error" role="alert">{{ error }}</p>
          <div class="c-row"><button class="c-btn primary" type="submit" :disabled="busy || !!reason">{{ busy?'正在创建订单…':resume?'继续微信支付':'确认下单' }}</button>
            <button v-if="resume" class="c-btn" type="button" :disabled="busy" @click="resume=null">重新选择</button></div>
        </section>
        <aside v-if="config.help_text || config.help_image_url" class="c-card c-stack"><p class="whitespace-pre-wrap">{{ config.help_text }}</p><img v-if="webLink(config.help_image_url)" :src="webLink(config.help_image_url)" alt="支付帮助" referrerpolicy="no-referrer" class="max-h-72 object-contain" /></aside>
      </form>
    </section>`
};
