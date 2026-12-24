import { apiGet, apiPost, apiPut } from '../../api.js';
import { collection } from './resources.js';

export const channels = {
    ...collection('/admin/channels'),
    defaults: (model, options) => apiGet('/admin/channels/model-pricing', { model }, options),
    models: (platform, options) => apiGet('/admin/channels/pricing/sync-models', { platform }, options)
};
export const monitors = {
    ...collection('/admin/channel-monitors'),
    groups: options => apiGet('/admin/groups/all', { include_inactive: true }, options),
    accounts: (platform, search, options) => apiGet('/admin/accounts', { page: 1, page_size: 30, platform, search }, options),
    history: (id, params, options) => apiGet(`/admin/channel-monitors/${id}/history`, params, options),
    check: (id, options) => apiPost(`/admin/channel-monitors/${id}/run`, undefined, options),
    duplicate: (id, key, options) => apiPost(`/admin/channel-monitors/${id}/duplicate`, undefined, {
        ...options, headers: { 'Idempotency-Key': key }
    }),
    config: options => apiGet('/admin/channel-monitor-v2/config', null, options),
    saveConfig: (config, options) => apiPut('/admin/channel-monitor-v2/config', config, options),
    matrix: (params, options) => apiGet('/admin/channel-monitor-v2/matrix', params, options)
};
export const templates = {
    ...collection('/admin/channel-monitor-templates'),
    associated: (id, options) => apiGet(`/admin/channel-monitor-templates/${id}/monitors`, null, options),
    apply: (id, monitor_ids, options) => apiPost(`/admin/channel-monitor-templates/${id}/apply`, { monitor_ids }, options)
};
