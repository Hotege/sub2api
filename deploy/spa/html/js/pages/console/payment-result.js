import { readAuthSession } from '../../auth.js';
import { formatDateTime } from '../../format.js';
import { paymentAPI, clearSnapshot, statusLabels, money, methodLabels } from '../../api/payment.js';

// The OAuth callback is public. Only resume an in-tab checkout, never follow a redirect supplied by the URL.
function receiveWechat(query, hash) {
    const fragment = new URLSearchParams(hash.slice(1));
    const get = key => fragment.get(key) || (typeof query[key] === 'string' ? query[key] : '');
    const error = get('error') || get('err_msg') || get('errmsg');
    if (error) throw new Error(get('error_description') || get('message') || error);
    const pending = JSON.parse(sessionStorage.getItem('spa.payment.wechat') || 'null');
    if (!pending || pending.until < Date.now() || pending.payment_type !== 'wxpay') {
        throw new Error('微信支付会话已过期，请回到原下单页面。');
    }
    const token = get('wechat_resume_token');
    if (token) pending.wechat_resume_token = token;
    else if (get('openid')) pending.openid = get('openid');
    else throw new Error('微信授权未返回支付凭据。');
    sessionStorage.setItem('spa.payment.wechat', JSON.stringify(pending));
}

export default {
    name: 'PaymentResult',
    data() {
        return {
            order: null, error: '', busy: false, timer: null, checks: 0,
            controller: new AbortController(), statusLabels, methodLabels
        };
    },
    computed: {
        wechat() { return this.$route.path === '/auth/wechat/payment/callback'; },
        pending() { return ['PENDING', 'PAID', 'RECHARGING'].includes(this.order?.status); }
    },
    watch: {
        '$route.fullPath'() {
            clearTimeout(this.timer);
            this.controller.abort();
            if (!this.wechat && !this.$route.path.endsWith('/payment/result')) return;
            this.controller = new AbortController();
            this.order = null;
            this.checks = 0;
            this.busy = false;
            this.load();
        }
    },
    mounted() { this.load(); },
    beforeUnmount() { this.controller.abort(); clearTimeout(this.timer); },
    methods: {
        money, formatDateTime,
        async load() {
            if (this.busy) return;
            const { query, hash, path } = this.$route;
            if (query.payment_intent_client_secret || query.client_secret) {
                const { order_id, out_trade_no, resume_token } = query;
                return this.$router.replace({ path, query: { order_id, out_trade_no, resume_token } });
            }
            this.busy = true;
            this.error = '';
            clearTimeout(this.timer);
            const { signal } = this.controller;
            try {
                if (this.wechat) {
                    receiveWechat(query, hash);
                    return this.$router.replace('/console/purchase?wechat_resume=1');
                }
                const id = Number(query.order_id);
                const number = typeof query.out_trade_no === 'string' ? query.out_trade_no : '';
                const token = typeof query.resume_token === 'string' ? query.resume_token : '';
                let result;
                const ownLookup = Number.isSafeInteger(id) && id > 0 && readAuthSession();
                if (token) {
                    try { result = await paymentAPI.resolveOrderPublicByResumeToken(token, { signal }); }
                    catch (e) {
                        if (signal.aborted || !ownLookup || ![400, 401, 403, 404].includes(e.status)) throw e;
                        result = await paymentAPI.getOrder(id, { signal });
                    }
                } else if (ownLookup) {
                    result = await paymentAPI.getOrder(id, { signal });
                } else if (number && (query.trade_status || id > 0)) {
                    result = await paymentAPI.verifyOrderPublic(number, { signal });
                } else throw new Error('未找到可核验的订单信息，请登录后查看我的订单。');
                if (signal.aborted) return;
                if ((id && result.id && result.id !== id) || (number && number !== result.out_trade_no)) {
                    throw new Error('支付回执与订单不匹配，请通过我的订单核实。');
                }
                this.order = result;
                if (result.id && !this.pending) clearSnapshot(result.id);
                if (this.pending && ++this.checks < 10) this.timer = setTimeout(() => this.load(), 5000);
            } catch (e) { if (!signal.aborted) this.error = e.message; }
            finally { if (!signal.aborted) this.busy = false; }
        }
    },
    template: `
      <section class="console-ui c-stack mx-auto my-12 max-w-xl px-5">
        <div class="c-card c-stack">
          <h1 class="text-2xl font-black">{{ wechat?'微信支付授权':'支付结果' }}</h1>
          <p v-if="error" class="c-error" role="alert">{{ error }}</p>
          <p v-else-if="!order">正在核实支付信息…</p>
          <template v-if="order">
            <strong class="c-stat">{{ statusLabels[order.status] || order.status }}</strong>
            <p class="break-all">订单号 {{ order.out_trade_no }}</p>
            <p v-if="order.pay_amount!=null">{{ methodLabels[order.payment_type] || order.payment_type }} · {{ money(order.pay_amount, order.currency) }}</p>
            <p v-if="order.completed_at">完成时间 {{ formatDateTime(order.completed_at) }}</p>
            <p v-if="pending" role="status">正在等待支付渠道或入账确认，请勿重复支付。</p>
            <p v-if="order.status==='FAILED'">履约尚未完成。如已扣款，请提供订单号联系管理员。</p>
          </template>
          <div class="c-row">
            <button class="c-btn" v-if="!wechat && (pending || error)" :disabled="busy" @click="load">重新查询</button>
            <router-link class="c-btn primary" to="/console/orders">我的订单</router-link>
            <router-link class="c-btn" to="/console/purchase">返回充值页</router-link>
          </div>
        </div>
      </section>`
};
