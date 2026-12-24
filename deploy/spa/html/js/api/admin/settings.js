import { apiDelete, apiGet, apiPost, apiPut } from '../../api.js';

const root = '/admin/settings';
const backups = '/admin/backups';
const backupURL = id => `${backups}/${encodeURIComponent(id)}`;
const keyPath = root + '/admin-api-keys';
const keyURL = id => `${keyPath}/${encodeURIComponent(id)}`;
const templateURL = (event, locale) => `${root}/email-templates/${encodeURIComponent(event)}/${encodeURIComponent(locale)}`;

export const settingsAPI = {
    get: options => apiGet(root, null, options),
    save: (data, options) => apiPut(root, data, options),
    getSection: (path, options) => apiGet(`${root}/${path}`, null, options),
    saveSection: (path, data, options) => apiPut(`${root}/${path}`, data, options),
    smtp: (data, options) => apiPost(`${root}/test-smtp`, data, options),
    send: (data, options) => apiPost(`${root}/send-test-email`, data, options),
    templates: options => apiGet(`${root}/email-templates`, null, options),
    template: (event, locale, options) => apiGet(templateURL(event, locale), null, options),
    preview: (data, options) => apiPost(`${root}/email-template-preview`, data, options),
    restore: (event, locale, options) => apiPost(`${templateURL(event, locale)}/restore-official`, {}, options),
    update: (event, locale, data, options) => apiPut(templateURL(event, locale), data, options),
    testSearch: (query, options) => apiPost(`${root}/web-search-emulation/test`, { query }, options),
    resetSearch: (provider_type, options) => apiPost(`${root}/web-search-emulation/reset-usage`, { provider_type }, options)
};

export const accessAPI = {
    list: options => apiGet(keyPath, null, options),
    create: (body, options) => apiPost(keyPath, body, options),
    update: (id, body, options) => apiPut(keyURL(id), body, options),
    rotate: (id, options) => apiPost(`${keyURL(id)}/rotate`, {}, options),
    revoke: (id, options) => apiDelete(keyURL(id), options),
    remove: (id, options) => apiDelete(`${keyURL(id)}/record`, options),
    legacy: options => apiGet(`${root}/admin-api-key`, null, options),
    regenerate: options => apiPost(`${root}/admin-api-key/regenerate`, {}, options),
    disable: options => apiDelete(`${root}/admin-api-key`, options)
};

export const backupAPI = {
    read: (path, options) => apiGet(`${backups}/${path}`, null, options),
    save: (path, body, options) => apiPut(`${backups}/${path}`, body, options),
    test: (path, body, options) => apiPost(`${backups}/${path}/test`, body, options),
    list: options => apiGet(backups, null, options),
    create: (expire_days, options) => apiPost(backups, { expire_days }, options),
    download: (id, options) => apiGet(`${backupURL(id)}/download-url`, null, options),
    remove: (id, archived, options) => apiDelete(backupURL(id), { ...options, params: archived ? { delete_archived: true } : undefined }),
    restore: (id, password, options) => apiPost(`${backupURL(id)}/restore`, { password }, options)
};

export const clone = value => JSON.parse(JSON.stringify(value));
export const splitList = text => [...new Set(text.split(/[,，\n]/).map(s => s.trim()).filter(Boolean))];
export const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Settings PUT preserves omitted fields, except that some fields are validated
// together. Send only dirty, explicitly editable properties plus the dependencies
// of those validators. Never round-trip status flags, masks or empty passwords.
export function settingsPatch(fields, initial, draft, latest) {
    const body = {};
    for (const f of fields) {
        const key = f.key;
        if (equal(initial[key], draft[key])) continue;
        if (f.type === 'password') {
            if (draft[key]?.trim()) body[key] = draft[key];
            continue;
        }
        if (!equal(initial[key], latest[key])) throw new Error(`“${f.label}”已被其他管理员修改，请重新读取配置再编辑`);
        const value = draft[key];
        if (f.type === 'number' && !Number.isFinite(value)) {
            if (f.nullable && value === '') { body[key] = null; continue; }
            throw new Error(`“${f.label}”需要填写有效数字`);
        }
        body[key] = value;
    }
    const changed = Object.keys(body);
    for (const prefix of ['smtp_', 'turnstile_', 'linuxdo_connect_', 'dingtalk_connect_', 'wechat_connect_',
        'github_oauth_', 'google_oauth_', 'oidc_connect_', 'login_agreement_', 'table_']) {
        if (!changed.some(key => key.startsWith(prefix))) continue;
        for (const f of fields) {
            if (!f.key.startsWith(prefix) || f.type === 'password' || f.key in body) continue;
            if (!equal(initial[f.key], latest[f.key])) throw new Error(`“${f.label}”已更新，请重新读取配置`);
            if (latest[f.key] != null) body[f.key] = latest[f.key];
        }
    }
    return body;
}
