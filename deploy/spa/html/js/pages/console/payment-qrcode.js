import { paymentAPI, getSnapshot, checkoutRoute, resultURL, money, methodLabels, isMobile, webLink } from '../../api/payment.js';
import { formatDateTime } from '../../format.js';

// All checkout adapters must match a server-owned pending order with the response saved at creation.
export const checkoutSession = {
    inject: ['consoleState'],
    data() {
        return {
            order: null, snapshot: null, loading: true, busy: false, error: '', notice: '',
            controller: new AbortController(), timer: null, checking: false, checks: 0
        };
    },
    mounted() { this.prepare(); },
    beforeUnmount() {
        this.controller.abort();
        clearTimeout(this.timer);
    },
    methods: {
        money, formatDateTime,
        async prepare() {
            const { signal } = this.controller;
            const { order_id, resume_token } = this.$route.query;
            const id = Number(order_id);
            clearTimeout(this.timer);
            this.order = null;
            this.snapshot = null;
            this.loading = true;
            this.error = '';
            try {
                if (!Number.isSafeInteger(id) || id <= 0) throw new Error('缺少有效的订单号。');
                const order = await paymentAPI.getOrder(id, { signal });
                if (signal.aborted) return;
                const item = getSnapshot(this.consoleState.user.id, id, resume_token);
                if (order.status !== 'PENDING') return this.finish({ order_id: id });
                if (!item || order.id !== item.order_id || (item.out_trade_no && item.out_trade_no !== order.out_trade_no) ||
                    item.pay_amount !== order.pay_amount || (item.currency && order.currency && item.currency !== order.currency)) {
                    throw new Error('支付会话已过期或与订单不匹配。请在原下单标签页继续，或在我的订单中核实状态。');
                }
                const expected = checkoutRoute(item);
                if (!this.$route.path.endsWith(expected.path.split('/').pop()) &&
                    !(expected.path.endsWith('/stripe') && this.$route.path.endsWith('/stripe-popup'))) {
                    return this.$router.replace(expected);
                }
                this.order = order;
                this.snapshot = item;
                await this.startPayment(item, signal);
            } catch (e) { if (!signal.aborted) this.error = e.message; }
            finally { this.loading = false; }
        },
        finish(item = this.snapshot) {
            if (this.controller.signal.aborted) return;
            const url = resultURL(item);
            this.$router.replace(url.pathname + url.search);
        },
        scheduleCheck() {
            clearTimeout(this.timer);
            if (this.controller.signal.aborted) return;
            if (this.checks >= 120) { this.notice = '自动查询已暂停，请手动确认支付结果。'; return; }
            this.timer = setTimeout(() => this.check(false), 5000);
        },
        async check(manual) {
            if (this.checking || this.controller.signal.aborted) return;
            this.checking = true;
            clearTimeout(this.timer);
            const { signal } = this.controller;
            try {
                this.checks++;
                const order = manual && this.order.out_trade_no
                    ? await paymentAPI.verifyOrder(this.order.out_trade_no, { signal })
                    : await paymentAPI.getOrder(this.order.id, { signal });
                if (order.status !== 'PENDING' || Date.parse(order.expires_at) <= Date.now()) return this.finish();
                if (manual) this.notice = '暂未收到支付确认，请勿重复付款。';
                this.scheduleCheck();
            } catch (e) { if (!signal.aborted) this.notice = e.message; }
            finally { this.checking = false; }
        }
    }
};

export default {
    name: 'ConsolePaymentQRCode',
    mixins: [checkoutSession],
    data() { return { image: '', methodLabels }; },
    computed: {
        link() { return webLink(this.snapshot?.pay_url); },
        jsapi() { return this.snapshot?.jsapi || this.snapshot?.jsapi_payload; },
        deepLink() {
            if (this.snapshot?.method === 'alipay' && this.snapshot.alipay_mobile_precreate_deep_link && this.snapshot.qr_code && isMobile()) {
                return 'alipays://platformapi/startapp?saId=10000007&qrcode=' + encodeURIComponent(this.snapshot.qr_code.trim());
            }
            return '';
        }
    },
    methods: {
        async startPayment(item, signal) {
            if (!item.qr_code && !this.link && !this.jsapi) throw new Error('支付渠道未返回有效的收银台信息，请先核对订单。');
            this.scheduleCheck();
            if (item.qr_code) {
                // Encode in the browser: never send the contents of a payment QR to an image service.
                const { default: qr } = await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm');
                if (!signal.aborted) this.image = await qr.toDataURL(item.qr_code, { width: 280, margin: 3 });
            }
        },
        wechat() {
            if (this.busy) return;
            const bridge = window.WeixinJSBridge;
            if (!bridge) { this.notice = '请在微信内打开此页面，待微信加载完成后再次点击。'; return; }
            this.busy = true;
            try {
                bridge.invoke('getBrandWCPayRequest', { ...this.jsapi }, result => {
                    this.busy = false;
                    if (this.controller.signal.aborted) return;
                    const msg = result?.err_msg || '';
                    if (msg.endsWith(':ok')) this.finish();
                    else this.notice = msg.includes('cancel') ? '已取消本次支付。' : '微信未确认支付，请先查询订单状态。';
                });
            } catch (e) { this.busy = false; this.notice = e.message; }
        }
    },
    template: `
      <section class="c-stack">
        <page-header title="收银台"><router-link class="c-btn" to="/console/orders">我的订单</router-link></page-header>
        <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="prepare" />
        <div v-if="order && !loading" class="c-card c-stack items-center text-center">
          <b>{{ methodLabels[snapshot.method] || snapshot.method }}</b>
          <p class="c-stat">{{ money(order.pay_amount,order.currency) }}</p>
          <p class="break-all">{{ order.out_trade_no }} <copy-button :text="order.out_trade_no" /></p>
          <img v-if="image" :src="image" alt="本订单的付款二维码" class="max-w-full mx-auto border-2 border-[var(--ink)]" />
          <p v-if="image">请使用支付应用扫描二维码</p>
          <button v-if="jsapi" class="c-btn primary" :disabled="busy" @click="wechat">微信支付</button>
          <a v-if="deepLink" class="c-btn primary" :href="deepLink">打开支付宝</a>
          <a v-if="link" class="c-btn primary" :href="link" :target="snapshot.payment_mode==='popup'?'_blank':'_self'" rel="noopener noreferrer">前往支付</a>
          <p class="c-muted">支付截止 {{ formatDateTime(order.expires_at) }}</p>
          <p v-if="notice" role="status">{{ notice }}</p>
          <button class="c-btn" :disabled="checking" @click="check(true)">我已支付，查询结果</button>
        </div>
      </section>`
};
