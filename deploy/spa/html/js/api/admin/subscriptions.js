import { apiGet, apiPost } from '../../api.js';

const root = '/admin/subscriptions';

export const subscriptionsAPI = {
    list: (params, options) => apiGet(root, params, options),
    progress: (id, options) => apiGet(`${root}/${id}/progress`, null, options),
    assign: (body, options) => apiPost(`${root}/assign`, body, options),
    bulkAssign: (body, options) => apiPost(`${root}/bulk-assign`, body, options),
    bulkAction: (body, options) => apiPost(`${root}/bulk-action`, body, options),
    extend: (id, days, options) => apiPost(`${root}/${id}/extend`, { days }, options),
    reset: (id, windows, options) => apiPost(`${root}/${id}/reset-quota`, windows, options),
    revoke: (id, options) => apiPost(`${root}/${id}/revoke`, undefined, options),
    restore: (id, options) => apiPost(`${root}/${id}/restore`, undefined, options)
};

export default subscriptionsAPI;
