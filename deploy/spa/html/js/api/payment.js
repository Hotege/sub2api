import { apiGet, apiPost } from '../api.js';

const orders = '/payment/orders';
export const paymentAPI = {
    getConfig: options => apiGet('/payment/config', null, options),
    getPlans: options => apiGet('/payment/plans', null, options),
    getLimits: options => apiGet('/payment/limits', null, options),
    getCheckoutInfo: options => apiGet('/payment/checkout-info', null, options),
    createOrder: (data, options) => apiPost(orders, data, options),
    getMyOrders: (params, options) => apiGet(`${orders}/my`, params, options),
    getOrder: (id, options) => apiGet(`${orders}/${id}`, null, options),
    cancelOrder: (id, options) => apiPost(`${orders}/${id}/cancel`, undefined, options),
    verifyOrder: (number, options) => apiPost(`${orders}/verify`, { out_trade_no: number }, options),
    verifyOrderPublic: (number, options) => apiPost('/payment/public/orders/verify', { out_trade_no: number }, { ...options, auth: false }),
    resolveOrderPublicByResumeToken: (token, options) => apiPost('/payment/public/orders/resolve', { resume_token: token }, { ...options, auth: false }),
    requestRefund: (id, data, options) => apiPost(`${orders}/${id}/refund-request`, data, options),
    getRefundEligibleProviders: options => apiGet(`${orders}/refund-eligible-providers`, null, options)
};

export const statusLabels = {
    PENDING: '待支付', PAID: '已支付', RECHARGING: '入账中', COMPLETED: '已完成', EXPIRED: '已过期',
    CANCELLED: '已取消', FAILED: '履约失败', REFUND_REQUESTED: '已申请退款', REFUNDING: '退款中',
    REFUND_PENDING: '退款待确认', PARTIALLY_REFUNDED: '部分退款', REFUNDED: '已退款', REFUND_FAILED: '退款失败'
};
export const methodLabels = {
    alipay: '支付宝', wxpay: '微信支付', alipay_direct: '支付宝直连', wxpay_direct: '微信直连',
    stripe: 'Stripe', airwallex: 'Airwallex', easypay: '易支付', card: '银行卡', link: 'Link'
};
export const validity = plan => `${plan.validity_days} ${{ days: '天', weeks: '周', months: '个月' }[plan.validity_unit] || '天'}`;
export const isMobile = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function currencyFormat(code) {
    const currency = /^[A-Z]{3}$/.test(code) ? code : 'CNY';
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency, currencyDisplay: 'code' });
}

// Display only: checkout and payment providers still use the original currency.
const yuan = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', currencyDisplay: 'narrowSymbol' });
export function currencyUnit(code) {
    const currency = String(code || '').trim().toUpperCase();
    return /^[A-Z]{3}$/.test(currency) && currency !== 'USD' && currency !== 'CNY' ? currency : '¥';
}

export function quotaBalance({ balance, currency }) {
    const unit = currencyUnit(currency);
    return unit === '¥' ? unit + balance : `${balance} ${unit}`;
}

export function money(amount, code) {
    if (amount == null) return '—';
    const unit = currencyUnit(code);
    return (unit === '¥' ? yuan : currencyFormat(unit)).format(amount);
}

// This is a display quote only. The server receives the original amount/plan and calculates the charge.
export function checkoutQuote(config, amount, currency, subscription = false) {
    const factor = 10 ** currencyFormat(currency).resolvedOptions().maximumFractionDigits;
    const round = (n, scale = factor) => Math.round((n + Number.EPSILON) * scale) / scale;
    const rate = config.subscription_usd_to_cny_rate;
    let base = amount;
    let credit = 0;
    let bonus = 0;
    if (subscription) {
        base = round(amount * (currency === 'CNY' && rate > 0 ? rate : 1));
    } else {
        credit = round(amount * (config.balance_recharge_multiplier || 1), 100);
        const tier = (config.recharge_bonus_tiers || []).filter(item => item.min_amount <= amount)
            .sort((a, b) => b.min_amount - a.min_amount)[0];
        const percent = tier?.bonus_percent || 0;
        if (config.recharge_bonus_mode === 'discount') {
            const discounted = round(amount * (100 - percent) / 100);
            if (discounted > 0 && discounted < amount) base = discounted;
        } else {
            bonus = round(credit * percent / 100, 100);
            credit += bonus;
        }
    }
    const fee = Math.ceil(round(base) * factor * (config.recharge_fee_rate || 0) / 100 - 1e-9) / factor;
    return { base, credit, bonus, fee, total: round(base + fee) };
}

// Only recover payment credentials from this tab's own checkout response, never from route parameters.
const cacheKey = 'spa.payment.pending';
function snapshots() {
    try {
        const valid = JSON.parse(sessionStorage.getItem(cacheKey) || '[]').filter(item => Date.parse(item.expires_at) > Date.now());
        return valid.slice(0, 5);
    } catch { return []; }
}

export function getSnapshot(userId, id, token) {
    return snapshots().find(item => item.owner === userId && item.order_id === id && (!token || item.resume_token === token));
}

export function clearSnapshot(id) {
    try { sessionStorage.setItem(cacheKey, JSON.stringify(snapshots().filter(item => item.order_id !== id))); } catch { /* storage disabled */ }
}

export function saveSnapshot(userId, result, method) {
    const item = { ...result, method, owner: userId };
    const remaining = snapshots().filter(s => s.owner === userId && s.order_id !== result.order_id);
    try {
        sessionStorage.setItem(cacheKey, JSON.stringify([item, ...remaining.slice(0, 4)]));
    } catch {
        throw new Error('订单已创建，但浏览器不允许保存支付会话。请先查看我的订单，不要重复下单。');
    }
    return item;
}

export function checkoutRoute(item) {
    const page = !item.client_secret ? 'qrcode' : item.method === 'airwallex' ? 'airwallex' : 'stripe';
    return { path: `/console/payment/${page}`, query: { order_id: String(item.order_id) } };
}

export function resultURL(item) {
    const url = new URL('/payment/result', location.origin);
    for (const key of ['order_id', 'out_trade_no', 'resume_token']) {
        if (item[key]) url.searchParams.set(key, item[key]);
    }
    return url;
}

export function webLink(raw) {
    try {
        const url = new URL(raw);
        if (url.protocol === 'https:' || (url.protocol === 'http:' && location.protocol === 'http:')) return url.href;
    } catch { /* not a valid web URL */ }
    return '';
}
