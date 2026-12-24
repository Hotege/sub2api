import { apiGet, apiPost } from '../../api.js';

const root = '/admin/affiliates';
export const affiliatesAPI = {
    invites: (params, options) => apiGet(`${root}/invites`, params, options),
    rebates: (params, options) => apiGet(`${root}/rebates`, params, options),
    transfers: (params, options) => apiGet(`${root}/transfers`, params, options),
    lookup: (q, options) => apiGet(`${root}/users/lookup`, { q }, options),
    overview: (id, options) => apiGet(`${root}/users/${id}/overview`, null, options),
    withdraw({ id, amount, key }) {
        return apiPost(`${root}/users/${id}/withdraw`, { amount }, {
            headers: { 'Idempotency-Key': key }
        });
    }
};
