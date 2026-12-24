import { checkoutSession } from './payment-qrcode.js';
import { resultURL, webLink } from '../../api/payment.js';

export default {
    name: 'ConsoleAirwallex',
    mixins: [checkoutSession],
    methods: {
        async startPayment(item, signal) {
            if (!item.intent_id) throw new Error('订单缺少 Airwallex 支付意向编号。');
            const sdk = await import('https://cdn.jsdelivr.net/npm/@airwallex/components-sdk@1.30.2/+esm');
            if (signal.aborted) return;
            const { payments } = await sdk.init({
                env: item.payment_env === 'prod' ? 'prod' : 'demo', enabledElements: ['payments'], locale: 'zh'
            });
            if (signal.aborted) return;
            if (!payments) throw new Error('Airwallex 支付组件未就绪。');
            const next = await payments.redirectToCheckout({
                intent_id: item.intent_id, client_secret: item.client_secret, currency: item.currency || 'CNY',
                country_code: item.country_code || 'CN', successUrl: resultURL(item).href
            });
            if (!signal.aborted && webLink(next)) location.assign(webLink(next));
        }
    },
    template: `
      <section class="c-stack">
        <page-header title="Airwallex 支付"><router-link class="c-btn" to="/console/orders">我的订单</router-link></page-header>
        <empty-state v-if="error" :error="error" @retry="prepare" />
        <div class="c-card c-stack" v-else>
          <strong v-if="order" class="c-stat">{{ money(order.pay_amount,order.currency) }}</strong>
          <p>正在前往 Airwallex 安全收银台…</p>
          <button class="c-btn" v-if="!loading" @click="prepare">重新打开收银台</button>
        </div>
      </section>`
};
