import { apiGet, apiPost } from '../../api.js';

const root = '/admin/usage';
export const usageAPI = {
    list: (params, options) => apiGet(root, params, options),
    stats: (params, options) => apiGet(`${root}/stats`, params, options),
    users: (q, options) => apiGet(`${root}/search-users`, { q }, options),
    keys: (params, options) => apiGet(`${root}/search-api-keys`, params, options),
    tasks: (params, options) => apiGet(`${root}/cleanup-tasks`, params, options),
    createTask: body => apiPost(`${root}/cleanup-tasks`, body),
    cancelTask: id => apiPost(`${root}/cleanup-tasks/${id}/cancel`)
};
