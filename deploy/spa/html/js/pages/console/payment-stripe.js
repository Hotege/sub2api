import { markRaw } from 'vue';
import { checkoutSession } from './payment-qrcode.js';
import { paymentAPI, resultURL, isMobile } from '../../api/payment.js';

let stripeLoader;
function loadStripe() {
    if (window.Stripe) return window.Stripe;
    if (!stripeLoader) {
        stripeLoader = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://js.stripe.com/v3/';
            script.async = true;
            script.onload = () => resolve(window.Stripe);
            script.onerror = () => {
                stripeLoader = null;
                reject(new Error('Stripe 加载失败，请检查网络后重试。'));
            };
            document.head.appendChild(script);
        });
    }
    return stripeLoader;
}

export default {
    name: 'ConsoleStripe',
    mixins: [checkoutSession],
    data() { return { ready: false, stripe: null, elements: null, element: null, qr: '' }; },
    beforeUnmount() { this.element?.destroy(); },
    methods: {
        async startPayment(item, signal) {
            this.element?.destroy();
            this.element = null;
            this.ready = false;
            this.notice = '';
            const config = await paymentAPI.getConfig({ signal });
            if (!config.stripe_publishable_key) throw new Error('未配置 Stripe 公钥。');
            const Stripe = await loadStripe();
            if (signal.aborted) return;
            this.stripe = markRaw(Stripe(config.stripe_publishable_key));
            if (item.method === 'wxpay' || item.method === 'alipay') {
                this.ready = true;
                return;
            }
            this.loading = false;
            await this.$nextTick();
            if (signal.aborted) return;
            this.elements = markRaw(this.stripe.elements({ clientSecret: item.client_secret,
                appearance: { theme: 'stripe', variables: { borderRadius: '0px', colorPrimary: '#087F83', colorText: '#131A19' } }
            }));
            this.element = markRaw(this.elements.create('payment', { layout: 'tabs' }));
            this.element.on('ready', () => { this.ready = true; });
            this.element.on('loaderror', event => { this.error = event.error.message; });
            this.element.mount(this.$refs.payment);
        },
        async confirm() {
            if (this.busy || !this.ready) return;
            this.busy = true;
            this.notice = '';
            try {
                const { method, client_secret } = this.snapshot;
                const return_url = resultURL(this.snapshot).href;
                let response;
                if (method === 'alipay') response = await this.stripe.confirmAlipayPayment(client_secret, { return_url });
                else if (method === 'wxpay') response = await this.stripe.confirmWechatPayPayment(client_secret, {
                    payment_method_options: { wechat_pay: { client: isMobile() ? 'mobile_web' : 'web' } }
                });
                else response = await this.stripe.confirmPayment({
                    elements: this.elements, confirmParams: { return_url }, redirect: 'if_required'
                });
                if (this.controller.signal.aborted) return;
                if (response.error) throw response.error;
                this.qr = response.paymentIntent?.next_action?.wechat_pay_display_qr_code?.image_data_url;
                if (this.qr) this.scheduleCheck();
                else this.finish();
            } catch (e) { this.notice = e.message; }
            finally { this.busy = false; }
        }
    },
    template: `
      <section class="c-stack">
        <page-header title="Stripe 支付"><router-link class="c-btn" to="/console/orders">我的订单</router-link></page-header>
        <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="prepare" />
        <div v-else-if="order" class="c-card c-stack">
          <p>{{ order.out_trade_no }}</p><strong class="c-stat">{{ money(order.pay_amount,order.currency) }}</strong>
          <div ref="payment"></div>
          <p class="c-error" v-if="notice" role="status">{{ notice }}</p>
          <img v-if="qr" :src="qr" alt="微信支付二维码" class="max-w-full mx-auto" />
          <button v-else class="c-btn primary" :disabled="busy || !ready" @click="confirm">{{ busy?'正在确认…':'确认支付' }}</button>
          <button class="c-btn" :disabled="checking || busy" @click="check(true)">查询支付结果</button>
        </div>
      </section>`
};
