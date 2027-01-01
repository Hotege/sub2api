import { createRouter, createWebHistory } from 'vue-router';
import { readAuthSession } from './auth.js';
import { apiGet, cancelPageReads } from './api.js';
import { plazaAccess } from './api/model-plaza.js';
import { CONSOLE_NAV_ITEMS, CONSOLE_ADMIN_NAV_ITEMS, findNavItem } from './console-nav.js';

// Module names are local constants, never derived from user-controlled URL segments.
const pages = {
    '': 'dashboard', keys: 'keys', usage: 'usage', profile: 'profile', redeem: 'redeem',
    subscriptions: 'subscriptions', orders: 'orders', purchase: 'purchase', affiliate: 'affiliate',
    'available-channels': 'available-channels', 'channel-status': 'channel-status',
    mcp: 'mcp', 'mcp/authorize': 'mcp-authorize', 'batch-image': 'batch-image', 'custom/:id': 'custom',
    'payment/qrcode': 'payment-qrcode', 'payment/stripe': 'payment-stripe',
    'payment/stripe-popup': 'payment-stripe', 'payment/airwallex': 'payment-airwallex',
    'admin/dashboard': 'admin/dashboard', 'admin/ops': 'admin/ops', 'admin/users': 'admin/users',
    'admin/groups': 'admin/groups', 'admin/channels/pricing': 'admin/channels',
    'admin/channel-monitor': 'admin/channel-monitor', 'admin/subscriptions': 'admin/subscriptions',
    'admin/accounts': 'admin/accounts', 'admin/plugins': 'admin/plugins', 'admin/announcements': 'admin/announcements',
    'admin/proxies': 'admin/proxies', 'admin/risk-control': 'admin/risk-control', 'admin/prompt-audit': 'admin/prompt-audit',
    'admin/redeem': 'admin/redeem', 'admin/promo-codes': 'admin/promo-codes',
    'admin/affiliates/invites': 'admin/affiliate-invites', 'admin/affiliates/rebates': 'admin/affiliate-rebates',
    'admin/affiliates/transfers': 'admin/affiliate-transfers', 'admin/orders/dashboard': 'admin/payment-dashboard',
    'admin/orders/list': 'admin/orders', 'admin/orders/plans': 'admin/payment-plans',
    'admin/usage': 'admin/usage', 'admin/audit-logs': 'admin/audit-logs', 'admin/settings': 'admin/settings'
};
const redirects = {
    dashboard: '', admin: 'admin/dashboard', 'admin/channels': 'admin/channels/pricing',
    'admin/security-audit': 'admin/risk-control', 'admin/affiliates': 'admin/affiliates/invites',
    'admin/orders': 'admin/orders/list', 'admin/channels/monitor': 'admin/channel-monitor',
    monitor: 'channel-status', 'settings/mcp': 'mcp'
};
const consolePath = path => path ? `/console/${path}` : '/console';
const children = Object.entries(pages).map(([path, file]) => ({
    path, name: path === 'custom/:id' ? 'console-custom' : `console-${path.replaceAll('/', '-') || 'home'}`,
    component: () => import(`./pages/console/${file}.js`),
    meta: { requiresAdmin: path.startsWith('admin/'), title: findNavItem(consolePath(path))?.label,
        payment: path.startsWith('payment/') }
}));
for (const [path, target] of Object.entries(redirects)) children.push({ path, redirect: consolePath(target) });
const modelPlaza = () => import('./pages/model-plaza.js');
children.push({ path: 'model-plaza', component: modelPlaza, meta: { modelPlaza: true, title: '模型广场' } });

// Links in emails, bookmarks and backend callbacks still use the native paths.
// Redirect only known menu entries; never use a path supplied by a query string.
const nativeLinks = new Map([['/admin', '/console/admin/dashboard']]);
for (const item of [...CONSOLE_NAV_ITEMS, ...CONSOLE_ADMIN_NAV_ITEMS]) {
    for (const page of [item, ...(item.children || [])]) {
        const legacy = page.legacy || (page.path === '/console' ? '/dashboard' : page.path.slice('/console'.length));
        nativeLinks.set(legacy, page.path);
    }
}

const paymentResult = () => import('./pages/console/payment-result.js');
const router = createRouter({
    history: createWebHistory(),
    scrollBehavior(to, from, saved) { return saved || (to.path !== from.path ? { top: 0 } : false); },
    routes: [
        { path: '/', meta: { siteTitle: '' }, component: () => import('./pages/home.js?v=20261244') },
        { path: '/model-plaza', component: modelPlaza, meta: { modelPlaza: true, siteTitle: '模型广场' } },
        { path: '/test', component: () => import('./pages/test.js?v=20261226') },
        { path: '/login', meta: { siteTitle: '登录' }, component: () => import('./pages/login.js?v=20261244') },
        { path: '/register', meta: { siteTitle: '注册' }, component: () => import('./pages/register.js?v=20261244') },
        { path: '/payment/result', alias: '/console/payment/result', component: paymentResult },
        { path: '/auth/wechat/payment/callback', component: paymentResult },
        ...['linuxdo', 'dingtalk', 'oidc', 'wechat'].map(provider => ({
            path: `/auth/${provider}/callback`,
            redirect: to => ({ path: '/console/profile', query: { ...to.query, bind_callback: provider }, hash: to.hash })
        })),
        { path: '/oauth/mcp/authorize', redirect: '/console/mcp/authorize' },
        ...Array.from(nativeLinks, ([path, redirect]) => ({ path, redirect })),
        { path: '/custom/:id', redirect: to => ({ name: 'console-custom', params: to.params }) },
        ...['qrcode', 'stripe', 'stripe-popup', 'airwallex'].map(name => ({
            path: `/payment/${name}`, redirect: `/console/payment/${name}`
        })),
        { path: '/console', component: () => import('./pages/console.js'), meta: { requiresAuth: true }, children },
        { path: '/:pathMatch(.*)*', component: { template: `<section class="console-ui c-card c-empty"><h1>页面不存在</h1><router-link class="c-btn" to="/console">返回控制台</router-link></section>` } }
    ]
});
let plazaGuard;
router.beforeEach(async to => {
    plazaGuard?.abort();
    const session = readAuthSession();
    const login = { path: '/login', query: { redirect: to.fullPath } };
    if (to.meta.requiresAuth) return session ? undefined : login; // ConsoleLayout checks its own settings.
    if (!to.meta.modelPlaza) return;
    if (session && to.query.embedded === '1') {
        return { path: '/console/model-plaza', query: { ...to.query, embedded: undefined }, hash: to.hash };
    }
    const controller = plazaGuard = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const settings = await apiGet('/settings/public', null, { signal: controller.signal });
        const access = plazaAccess(settings, readAuthSession());
        if (access === 'login') return login;
        if (access !== 'allowed') return session ? '/console' : '/';
        to.meta.plazaSettings = settings;
    } catch {
        // If public settings are unavailable the endpoint still enforces 401/403/404.
    } finally {
        clearTimeout(timer);
        if (plazaGuard === controller) plazaGuard = null;
    }
});
router.afterEach((to, from, failure) => {
    if (!failure && to.path !== from.path) {
        cancelPageReads();
    }
});
export default router;
