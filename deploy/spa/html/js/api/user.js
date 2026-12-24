import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from '../api.js';

const id = encodeURIComponent;
const get = path => (params, options) => apiGet(path, params, options);
const post = path => (data, options) => apiPost(path, data, options);

export const keysAPI = {
    list: get('/keys'),
    groups: get('/groups/available'),
    rates: get('/groups/rates'),
    create: post('/keys'),
    update: (key, data, options) => apiPut(`/keys/${id(key)}`, data, options),
    remove: (key, options) => apiDelete(`/keys/${id(key)}`, options),
    daily: (key, days, options) => apiGet(`/user/api-keys/${id(key)}/usage/daily`, { days }, options),
    stats: post('/usage/dashboard/api-keys-usage')
};

export const usageAPI = {
    list: get('/usage'),
    quotas: get('/user/platform-quotas'),
    errors: get('/usage/errors'),
    stats: get('/usage/stats'),
    dashboard: get('/usage/dashboard/stats'),
    snapshot: get('/usage/dashboard/snapshot-v2'),
    detail: (key, error, options) => apiGet(`/usage/${error ? 'errors/' : ''}${id(key)}`, null, options),
    announcements: get('/announcements'),
    markRead: (key, options) => apiPost(`/announcements/${id(key)}/read`, undefined, options)
};

export const userAPI = {
    update: (data, options) => apiPut('/user', data, options),
    changePassword: (data, options) => apiPut('/user/password', data, options),
    notifyCode: post('/user/notify-email/send-code'),
    verifyEmail: post('/user/notify-email/verify'),
    toggleEmail: (data, options) => apiPut('/user/notify-email/toggle', data, options),
    removeEmail: (email, options) => apiDelete('/user/notify-email', { ...options, body: { email } }),
    bindCode: post('/user/account-bindings/email/send-code'),
    bindEmail: post('/user/account-bindings/email'),
    bindToken: post('/auth/oauth/bind-token'),
    bindStart: post('/user/auth-identities/bind/start'),
    bindExchange: post('/auth/oauth/pending/exchange'),
    unbind: (provider, options) => apiDelete(`/user/account-bindings/${id(provider)}`, options),
    affiliate: get('/user/aff'),
    transfer: post('/user/aff/transfer'),
    subscriptions: get('/subscriptions'),
    progress: get('/subscriptions/progress'),
    redeem: post('/redeem'),
    history: get('/redeem/history'),
    channels: get('/channels/available'),
    monitors: get('/channel-monitors'),
    status: (key, options) => apiGet(`/channel-monitors/${id(key)}/status`, null, options),
    monitorV2: (view, params, options) => apiGet(`/channel-monitor-v2/${id(view)}`, params, options),
    async markdown(slug, options) {
        if (!slug || /[\\/]/.test(slug) || /^\.{1,2}$/.test(slug)) throw new Error('无效页面地址');
        return apiGet(`/pages/${id(slug)}`, null, { ...options, responseType: 'text' });
    }
};

export const securityAPI = {
    status: get('/user/totp/status'),
    verification: get('/user/totp/verification-method'),
    sendCode: post('/user/totp/send-code'),
    setup: post('/user/totp/setup'),
    enable: post('/user/totp/enable'),
    disable: post('/user/totp/disable'),
    stepUp: post('/user/totp/step-up'),
    passkeys: get('/user/passkeys'),
    begin: post('/user/passkeys/register/begin'),
    finish: post('/user/passkeys/register/finish'),
    rename: (key, name, options) => apiPatch(`/user/passkeys/${id(key)}`, { name }, options),
    remove: (key, password, options) => apiDelete(`/user/passkeys/${id(key)}`, { ...options, body: { password } })
};

export const mcpAPI = {
    config: get('/user/mcp/config'),
    grants: get('/user/mcp/grants'),
    revoke: (key, options) => apiDelete(`/user/mcp/grants/${id(key)}`, options),
    preview: get('/user/mcp/authorize'),
    decide: post('/user/mcp/authorize')
};

// Page reads are replaceable; writes are single-flight and never replayed here.
// Return a state patch from read(), so a stale response cannot mutate a new view.
export const userPage = {
    inject: ['consoleState'],
    data: () => ({ loading: false, error: '', busy: false, readTask: null, actionTask: null, disposed: false }),
    beforeUnmount() {
        this.disposed = true;
        this.readTask?.abort();
        this.actionTask?.abort();
    },
    methods: {
        async read(request) {
            if (this.disposed) return;
            this.readTask?.abort();
            const task = this.readTask = new AbortController();
            this.loading = true;
            this.error = '';
            try {
                const state = await request({ signal: task.signal });
                if (!task.signal.aborted) Object.assign(this, state);
            } catch (error) {
                if (!task.signal.aborted) this.error = error.message || '加载失败';
            } finally {
                if (this.readTask === task) this.loading = false;
            }
        },
        async run(request, success) {
            if (this.busy || this.disposed) return;
            this.busy = true;
            const task = this.actionTask = new AbortController();
            try {
                const result = await request({ signal: task.signal });
                if (!task.signal.aborted) await success?.(result);
            } catch (error) {
                if (!task.signal.aborted) this.$toast(error.message || '操作失败', 'error');
            } finally {
                if (this.actionTask === task) this.busy = false;
            }
        }
    }
};
