import { apiGet } from '../api.js';
import { readAuthSession } from '../auth.js';

export function plazaAccess(settings, session) {
    if (settings?.model_plaza_enabled !== true) return 'disabled';
    if (settings.backend_mode_enabled && session?.user?.role !== 'admin') return session ? 'denied' : 'login';
    return settings.model_plaza_require_auth && !session ? 'login' : 'allowed';
}

export function getModelPlaza(signal) {
    return apiGet('/model-plaza', null, { auth: !!readAuthSession(), signal });
}

export const groupRate = group => group.user_rate_multiplier ?? group.rate_multiplier;
export const billingMode = model => model.pricing?.billing_mode || 'token';

export function modelRate(group, model) {
    const mode = billingMode(model);
    if (mode === 'image' && group.image_rate_independent) return group.image_rate_multiplier ?? 1;
    if (mode === 'video' && group.video_rate_independent) return Math.max(0, group.video_rate_multiplier ?? 1);
    return groupRate(group);
}

// Keep the console's currency notation and the API's numeric units. Only token
// prices are scaled to a million; a missing price is not a free model.
function price(value, rate, scale = 1_000_000) {
    if (value == null || !Number.isFinite(value * rate)) return '—';
    const amount = Number((value * rate * scale).toPrecision(10));
    const padded = amount.toFixed(2);
    return '¥' + (Number(padded) === amount ? padded : String(amount));
}

function tierLabel(tier) {
    if (tier.tier_label) return tier.tier_label;
    const n = tier.max_tokens ?? tier.min_tokens;
    if (n == null) return '';
    const count = n >= 1e6 ? `${n / 1e6}M` : n >= 1000 ? `${n / 1000}K` : n;
    return (tier.max_tokens == null ? '>' : '≤') + count;
}

// Absolute tier prices take precedence over relative multipliers. An explicit
// write price also covers 1h, and 12h only when the base offers that duration.
function resolveTier(base, tier) {
    const resolve = (key, kind = key) => tier[key + '_price'] ??
        (base[key + '_price'] == null ? null : base[key + '_price'] * (tier[kind + '_multiplier'] ?? 1));
    return {
        input_price: resolve('input'), output_price: resolve('output'),
        cache_read_price: resolve('cache_read'), cache_write_price: resolve('cache_write'),
        cache_write_1h_price: tier.cache_write_1h_price ?? tier.cache_write_price ?? resolve('cache_write_1h', 'cache_write'),
        cache_write_12h_price: tier.cache_write_12h_price ?? (base.cache_write_12h_price == null ? null :
            tier.cache_write_price ?? resolve('cache_write_12h', 'cache_write'))
    };
}

const cacheFields = { cache_write_price: '写', cache_write_1h_price: '写 1h', cache_write_12h_price: '写 12h', cache_read_price: '读' };
function tokenRows(base, rate, period = null, official = false) {
    const tiers = [...(base?.intervals || [])].sort((a, b) => a.min_tokens - b.min_tokens);
    const flatCache = official && !tiers.some(tier => Object.keys(cacheFields).some(key => tier[key] != null));
    return (tiers.length ? tiers : [null]).map(tier => {
        const values = tier ? (official ? tier : resolveTier(base, tier)) : base;
        const cache = flatCache ? base : values;
        return {
            official, rate, period, tier: tier ? tierLabel(tier) : '',
            input: price(values?.input_price, rate), output: price(values?.output_price, rate),
            cache: Object.entries(cacheFields).filter(([key]) => cache?.[key] != null)
                .map(([key, label]) => `${label} ${price(cache[key], rate)}`)
        };
    });
}

export function modelPriceRows(group, model) {
    const mode = billingMode(model);
    const rate = modelRate(group, model);
    const base = model.pricing;
    let rows;
    if (mode === 'token') {
        rows = tokenRows(base, rate);
        for (const period of model.time_pricing?.periods || []) {
            const combined = Math.round(rate * period.multiplier * 1000) / 1000;
            rows.push(...tokenRows(base, combined, period));
        }
    } else {
        const unit = mode === 'image' ? '张' : mode === 'video' ? '秒' : '次';
        const tiers = (base.intervals || []).filter(tier => tier.per_request_price != null);
        rows = (tiers.length ? tiers : [base]).map(item => ({
            rate, tier: tiers.length ? tierLabel(item) : '', request: `${price(item.per_request_price, rate, 1)} / ${unit}`
        }));
    }
    // Reference prices are always token-based and independent of all discounts.
    if (model.official_pricing) rows.push(...tokenRows(model.official_pricing, 1, null, true));
    return rows;
}
