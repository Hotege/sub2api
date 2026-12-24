
/**
 * Console navigation model.
 *
 * Mirrors the original frontend sidebar
 * (frontend/src/components/layout/AppSidebar.vue):
 *   - CONSOLE_NAV_ITEMS      → buildSelfNavItems()
 *   - CONSOLE_ADMIN_NAV_ITEMS → adminNavItems
 * Routes stay under /console so the SPA keeps a single nginx history root; each
 * admin entry keeps its upstream path in `legacy` for reference.
 *
 * Visibility follows the original feature-flag semantics taken from public
 * settings: opt-out flags stay visible unless the backend sends `false`,
 * opt-in flags stay hidden unless the backend sends `true`.
 */

const ICON = {
    dashboard: 'M3.75 6A2.25 2.25 0 016 3.75h2.25A2.25 2.25 0 0110.5 6v2.25a2.25 2.25 0 01-2.25 2.25H6a2.25 2.25 0 01-2.25-2.25V6zM3.75 15.75A2.25 2.25 0 016 13.5h2.25a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18v-2.25zM13.5 6a2.25 2.25 0 012.25-2.25H18A2.25 2.25 0 0120.25 6v2.25A2.25 2.25 0 0118 10.5h-2.25a2.25 2.25 0 01-2.25-2.25V6zM13.5 15.75a2.25 2.25 0 012.25-2.25H18a2.25 2.25 0 012.25 2.25V18A2.25 2.25 0 0118 20.25h-2.25A2.25 2.25 0 0113.5 18v-2.25z',
    key: 'M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z',
    image: 'M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909m-18 3.75h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zm10.5-11.25h.008v.008h-.008V8.25z',
    chart: 'M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z',
    server: 'M5.25 14.25h13.5m-13.5 0a3 3 0 01-3-3V6.75a3 3 0 013-3h13.5a3 3 0 013 3v4.5a3 3 0 01-3 3m-13.5 0a3 3 0 00-3 3v4.5a3 3 0 003 3h13.5a3 3 0 003-3v-4.5a3 3 0 00-3-3M6.75 6.75h.008v.008H6.75V6.75zm0 10.5h.008v.008H6.75v-.008z',
    signal: 'M9.348 14.652a3.75 3.75 0 010-5.304m5.304 0a3.75 3.75 0 010 5.304m-7.425 2.121a6.75 6.75 0 010-9.546m9.546 0a6.75 6.75 0 010 9.546M5.106 18.894c-3.808-3.807-3.808-9.98 0-13.788m13.788 0c3.808 3.807 3.808 9.98 0 13.788M12 12h.008v.008H12V12z',
    card: 'M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z',
    recharge: 'M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    order: 'M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z',
    gift: 'M21 11.25v8.25a1.5 1.5 0 01-1.5 1.5H4.5a1.5 1.5 0 01-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 109.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1114.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z',
    users: 'M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z',
    user: 'M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z',
    mcp: 'M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244',
    folder: 'M3 7.5A1.5 1.5 0 014.5 6h4.379a1.5 1.5 0 011.06.44l1.122 1.12a1.5 1.5 0 001.06.44H19.5A1.5 1.5 0 0121 9.5v8.5a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 18V7.5z',
    tag: 'M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z',
    bell: 'M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0',
    shield: 'M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z',
    cog: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.5 12c0 .41-.035.81-.1 1.2l2 1.5-2 3.5-2.4-.9a7.5 7.5 0 01-2.1 1.2l-.4 2.5h-4l-.4-2.5a7.5 7.5 0 01-2.1-1.2l-2.4.9-2-3.5 2-1.5A7.6 7.6 0 014.5 12c0-.41.035-.81.1-1.2l-2-1.5 2-3.5 2.4.9c.6-.5 1.3-.9 2.1-1.2L9.5 3h5l.4 2.5c.8.3 1.5.7 2.1 1.2l2.4-.9 2 3.5-2 1.5c.065.39.1.79.1 1.2z',
    globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 010 18M12 3a15 15 0 000 18',
    plugin: 'M14.25 6.087c0-.355.186-.676.401-.959.221-.29.349-.634.349-1.003 0-1.036-1.007-1.875-2.25-1.875s-2.25.84-2.25 1.875c0 .369.128.713.349 1.003.215.283.401.604.401.959a.64.64 0 01-.657.643 48.39 48.39 0 01-4.163-.3c.186 1.613.293 3.25.315 4.907a.656.656 0 01-.658.663c-.355 0-.676-.186-.959-.401a1.647 1.647 0 00-1.003-.349c-1.036 0-1.875 1.007-1.875 2.25s.84 2.25 1.875 2.25c.369 0 .713-.128 1.003-.349.283-.215.604-.401.959-.401.31 0 .555.26.532.57a48.039 48.039 0 01-.642 5.056c1.518.19 3.058.309 4.616.354a.64.64 0 00.657-.643c0-.355-.186-.676-.401-.959a1.647 1.647 0 01-.349-1.003c0-1.035 1.008-1.875 2.25-1.875 1.243 0 2.25.84 2.25 1.875 0 .369-.128.713-.349 1.003-.215.283-.4.604-.4.959 0 .333.277.599.61.58a48.1 48.1 0 005.427-.63 48.05 48.05 0 00.582-4.717.532.532 0 00-.533-.57c-.355 0-.676.186-.959.401-.29.221-.634.349-1.003.349-1.035 0-1.875-1.007-1.875-2.25s.84-2.25 1.875-2.25c.37 0 .713.128 1.003.349.283.215.604.401.96.401a.656.656 0 00.658-.663 48.422 48.422 0 00-.37-5.36c-1.886.342-3.81.574-5.766.689a.578.578 0 01-.61-.58z',
    ticket: 'M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 010 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 010-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375z'
};

export const CONSOLE_HOME = '/console';

export const CONSOLE_NAV_ITEMS = [
    { path: '/console', label: '仪表盘', icon: ICON.dashboard },
    { path: '/console/keys', label: 'API 密钥', icon: ICON.key },
    { path: '/console/batch-image', label: '批量生图', icon: ICON.image, flag: 'batchImage', legacy: '/batch-image' },
    { path: '/console/usage', label: '使用记录', icon: ICON.chart },
    { path: '/console/available-channels', label: '可用渠道', icon: ICON.server, flag: 'availableChannels', legacy: '/available-channels' },
    { path: '/console/channel-status', label: '渠道状态', icon: ICON.signal, flag: 'channelMonitor', legacy: '/monitor' },
    { path: '/console/subscriptions', label: '我的订阅', icon: ICON.card, flag: 'subscription', legacy: '/subscriptions' },
    { path: '/console/purchase', label: '充值/订阅', icon: ICON.recharge, flag: 'payment', legacy: '/purchase' },
    { path: '/console/orders', label: '我的订单', icon: ICON.order, flag: 'payment', legacy: '/orders' },
    { path: '/console/redeem', label: '兑换', icon: ICON.gift, legacy: '/redeem' },
    { path: '/console/affiliate', label: '邀请返利', icon: ICON.users, flag: 'affiliate', legacy: '/affiliate' },
    { path: '/console/profile', label: '个人资料', icon: ICON.user, legacy: '/profile' },
    { path: '/console/mcp', label: 'MCP', icon: ICON.mcp, flag: 'mcp', legacy: '/settings/mcp' }
];

/**
 * Administrator menu, ordered like the original adminNavItems.
 * `expandOnly` groups only toggle; their `path` is a stable key, matching the
 * upstream behaviour where the parent has no page of its own.
 */
export const CONSOLE_ADMIN_NAV_ITEMS = [
    { path: '/console/admin/dashboard', label: '仪表盘', icon: ICON.dashboard, legacy: '/admin/dashboard' },
    { path: '/console/admin/ops', label: '运维监控', icon: ICON.chart, flag: 'opsMonitoring', legacy: '/admin/ops' },
    { path: '/console/admin/users', label: '用户管理', icon: ICON.users, legacy: '/admin/users' },
    { path: '/console/admin/groups', label: '分组管理', icon: ICON.folder, legacy: '/admin/groups' },
    {
        path: '/console/admin/channels',
        label: '渠道管理',
        icon: ICON.server,
        expandOnly: true,
        legacy: '/admin/channels',
        children: [
            { path: '/console/admin/channels/pricing', label: '渠道定价', icon: ICON.tag, legacy: '/admin/channels/pricing' },
            { path: '/console/admin/channel-monitor', label: '渠道监控', icon: ICON.signal, flag: 'channelMonitor', legacy: '/admin/channels/monitor' }
        ]
    },
    { path: '/console/admin/subscriptions', label: '订阅管理', icon: ICON.card, flag: 'subscription', legacy: '/admin/subscriptions' },
    { path: '/console/admin/accounts', label: '账号管理', icon: ICON.globe, legacy: '/admin/accounts' },
    { path: '/console/admin/plugins', label: '插件管理', icon: ICON.plugin, flag: 'pluginManagement', legacy: '/admin/plugins' },
    { path: '/console/admin/announcements', label: '公告', icon: ICON.bell, legacy: '/admin/announcements' },
    { path: '/console/admin/proxies', label: 'IP管理', icon: ICON.server, legacy: '/admin/proxies' },
    {
        path: '/console/admin/security-audit',
        label: '安全审计',
        icon: ICON.shield,
        expandOnly: true,
        flag: 'riskControl',
        legacy: '/admin/security-audit',
        children: [
            { path: '/console/admin/risk-control', label: '内容审计', icon: ICON.shield, legacy: '/admin/risk-control' },
            { path: '/console/admin/prompt-audit', label: '提示词审计', icon: ICON.shield, legacy: '/admin/prompt-audit' }
        ]
    },
    { path: '/console/admin/redeem', label: '兑换码', icon: ICON.ticket, legacy: '/admin/redeem' },
    { path: '/console/admin/promo-codes', label: '优惠码', icon: ICON.gift, legacy: '/admin/promo-codes' },
    {
        path: '/console/admin/affiliates',
        label: '邀请返利',
        icon: ICON.users,
        expandOnly: true,
        flag: 'affiliate',
        legacy: '/admin/affiliates',
        children: [
            { path: '/console/admin/affiliates/invites', label: '邀请记录', icon: ICON.users, legacy: '/admin/affiliates/invites' },
            { path: '/console/admin/affiliates/rebates', label: '返利记录', icon: ICON.order, legacy: '/admin/affiliates/rebates' },
            { path: '/console/admin/affiliates/transfers', label: '提取记录', icon: ICON.card, legacy: '/admin/affiliates/transfers' }
        ]
    },
    {
        path: '/console/admin/orders',
        label: '订单管理',
        icon: ICON.order,
        expandOnly: true,
        flag: 'payment',
        legacy: '/admin/orders',
        children: [
            { path: '/console/admin/orders/dashboard', label: '支付概览', icon: ICON.chart, legacy: '/admin/orders/dashboard' },
            { path: '/console/admin/orders/list', label: '订单列表', icon: ICON.order, legacy: '/admin/orders' },
            { path: '/console/admin/orders/plans', label: '订阅套餐', icon: ICON.card, legacy: '/admin/orders/plans' }
        ]
    },
    { path: '/console/admin/usage', label: '使用记录', icon: ICON.chart, legacy: '/admin/usage' },
    { path: '/console/admin/audit-logs', label: '操作日志', icon: ICON.shield, legacy: '/admin/audit-logs' },
    { path: '/console/admin/settings', label: '系统设置', icon: ICON.cog, legacy: '/admin/settings' }
];

const FLAG_KEYS = {
    batchImage: 'batch_image_enabled',
    availableChannels: 'available_channels_enabled',
    channelMonitor: 'channel_monitor_enabled',
    subscription: 'subscription_enabled',
    payment: 'payment_enabled',
    affiliate: 'affiliate_enabled',
    mcp: 'mcp_enabled',
    opsMonitoring: 'ops_monitoring_enabled',
    pluginManagement: 'plugin_management_enabled',
    riskControl: 'risk_control_enabled'
};

// opt-in flags stay hidden until the backend explicitly enables them.
const OPT_IN_FLAGS = [
    'batchImage',
    'availableChannels',
    'affiliate',
    'mcp',
    'pluginManagement',
    'riskControl'
];

export function isNavItemVisible(item, settings) {
    if (!item || !item.flag) {
        return true;
    }

    const value = settings ? settings[FLAG_KEYS[item.flag]] : undefined;
    if (OPT_IN_FLAGS.indexOf(item.flag) >= 0) {
        return value === true;
    }
    return value !== false;
}

function filterItems(items, settings) {
    const out = [];

    items.forEach((item) => {
        if (!isNavItemVisible(item, settings)) {
            return;
        }

        if (item.children && item.children.length) {
            const children = filterItems(item.children, settings);
            // A group whose entries are all hidden would be a dead toggle.
            if (!children.length) {
                return;
            }
            out.push(Object.assign({}, item, { children: children }));
            return;
        }

        out.push(item);
    });

    return out;
}

/**
 * Personal menu.
 *
 * `options.skipDashboard` mirrors the upstream `buildSelfNavItems(false)` used for
 * administrators: they already get 仪表盘 from the admin section, so keeping it in
 * the personal section would duplicate the entry.
 */
export function resolveNavItems(settings, options = {}) {
    const items = filterItems(CONSOLE_NAV_ITEMS, settings).filter(item => {
        if (item.path === CONSOLE_HOME) return !options.skipDashboard;
        return !options.simple || ['keys','available-channels','channel-status','profile','mcp'].includes(item.path.split('/').pop());
    });
    const purchase = items.find(item => item.flag === 'payment' && item.path.endsWith('/purchase'));
    if (purchase) items[items.indexOf(purchase)] = { ...purchase, label: settings?.subscription_enabled === false
        ? '充值' : settings?.payment_balance_disabled ? '订阅' : '充值/订阅' };
    return items.concat(customItems(settings, 'user'));
}

function customItems(settings, role) {
    return (settings?.custom_menu_items || []).filter(item => item.visibility === role && item.id != null)
        .sort((a,b) => a.sort_order - b.sort_order)
        .map(item => ({ path: `/console/custom/${encodeURIComponent(item.id)}`, label: item.label, icon: ICON.folder }));
}

export function resolveAdminNavItems(settings, simple = false) {
    const hidden = ['users','channels','subscriptions','redeem','promo-codes','affiliates','orders','audit-logs'];
    const items = filterItems(CONSOLE_ADMIN_NAV_ITEMS, { ...settings,
        payment_enabled: settings?.admin_payment_enabled ?? settings?.payment_enabled });
    const visible = simple ? items.filter(item => !hidden.includes(item.path.split('/').pop())) : items;
    if (simple) {
        const personal = resolveNavItems(settings, { skipDashboard: true, simple }).filter(item =>
            !item.path.includes('/custom/') && !item.path.endsWith('/profile'));
        const monitor = items.find(item => item.path.endsWith('/channels'))?.children?.find(item => item.flag === 'channelMonitor');
        visible.splice(visible.length - 1, 0, ...(monitor ? [monitor] : []), ...personal);
    }
    return visible.concat(customItems(settings, 'admin'));
}

export function visiblePage(items, path) {
    return items.flatMap(item => item.children || [item]).find(item => item.path === path);
}

function matchesPath(item, path) {
    if (!item || !item.path) {
        return false;
    }
    // The console home is only itself; otherwise every /console/* page would be
    // attributed to the dashboard entry.
    if (item.path === CONSOLE_HOME) {
        return path === CONSOLE_HOME || path === CONSOLE_HOME + '/';
    }
    if (path === item.path) {
        return true;
    }
    return path.indexOf(item.path + '/') === 0;
}

export function findNavItem(path) {
    if (!path) {
        return null;
    }

    if (path === CONSOLE_HOME) {
        return CONSOLE_NAV_ITEMS[0];
    }

    const collections = [CONSOLE_ADMIN_NAV_ITEMS, CONSOLE_NAV_ITEMS];
    for (let i = 0; i < collections.length; i += 1) {
        const items = collections[i];
        for (let j = 0; j < items.length; j += 1) {
            const item = items[j];
            // Children win over their expandOnly parent so breadcrumbs and page
            // titles show the concrete module.
            if (item.children) {
                for (let k = 0; k < item.children.length; k += 1) {
                    if (matchesPath(item.children[k], path)) {
                        return item.children[k];
                    }
                }
            }
            if (matchesPath(item, path)) {
                return item;
            }
        }
    }

    return null;
}
