import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';

const root = '/admin/users';
const definitions = '/admin/user-attributes';

export const usersAPI = {
    list: (params, options) => apiGet(root, params, options),
    get: (id, options) => apiGet(`${root}/${id}`, null, options),
    create: (body, options) => apiPost(root, body, options),
    update: (id, body, options) => apiPut(`${root}/${id}`, body, options),
    remove: (id, options) => apiDelete(`${root}/${id}`, options),
    balance: (id, body, options) => apiPost(`${root}/${id}/balance`, body, options),
    limits: (body, options) => apiPost(`${root}/batch-limits`, body, options),
    disable: (ids, options) => apiPost(`${root}/batch-disable`, { user_ids: ids }, options),
    history: (id, params, options) => apiGet(`${root}/${id}/balance-history`, params, options),
    keys: (id, params, options) => apiGet(`${root}/${id}/api-keys`, params, options),
    bindKey: (id, group_id, options) => apiPut(`/admin/api-keys/${id}`, { group_id }, options),
    definitions: (enabled, options) => apiGet(definitions, enabled ? { enabled: true } : null, options),
    saveDefinition: (id, body, options) => id ? apiPut(`${definitions}/${id}`, body, options) : apiPost(definitions, body, options),
    deleteDefinition: (id, options) => apiDelete(`${definitions}/${id}`, options),
    attributes: (id, options) => apiGet(`${root}/${id}/attributes`, null, options),
    saveAttributes: (id, values, options) => apiPut(`${root}/${id}/attributes`, { values }, options),
    // The per-user /usage handler returns fixed zeros; use the actual usage aggregate.
    stats: (id, period, options) => apiGet('/admin/usage/stats', { user_id: id, period }, options),
    quotas: (id, options) => apiGet(`${root}/${id}/platform-quotas`, null, options),
    saveQuotas: (id, quotas, options) => apiPut(`${root}/${id}/platform-quotas`, { quotas }, options),
    resetQuota: (id, platform, window, options) => apiPost(`${root}/${id}/platform-quotas/reset`, { platform, window }, options),
    replaceGroup: (id, body, options) => apiPost(`${root}/${id}/replace-group`, body, options)
};

export default usersAPI;
