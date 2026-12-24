import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';

const base = '/admin/payment';
const orders = `${base}/orders`;
const plans = `${base}/plans`;
const providers = `${base}/providers`;

export const adminPaymentAPI = {
    getConfig: options => apiGet(`${base}/config`, null, options),
    updateConfig: (data, options) => apiPut(`${base}/config`, data, options),
    getDashboard: (days, options) => apiGet(`${base}/dashboard`, { days }, options),
    getOrders: (params, options) => apiGet(orders, params, options),
    getOrder: (id, options) => apiGet(`${orders}/${id}`, null, options),
    cancelOrder: (id, options) => apiPost(`${orders}/${id}/cancel`, undefined, options),
    retryRecharge: (id, options) => apiPost(`${orders}/${id}/retry`, undefined, options),
    refundOrder: (id, data, options) => apiPost(`${orders}/${id}/refund`, data, options),
    queryRefund: (id, options) => apiPost(`${orders}/${id}/refund/query`, undefined, options),
    getPlans: options => apiGet(plans, null, options),
    createPlan: (data, options) => apiPost(plans, data, options),
    updatePlan: (id, data, options) => apiPut(`${plans}/${id}`, data, options),
    deletePlan: (id, options) => apiDelete(`${plans}/${id}`, options),
    getProviders: options => apiGet(providers, null, options),
    createProvider: (data, options) => apiPost(providers, data, options),
    updateProvider: (id, data, options) => apiPut(`${providers}/${id}`, data, options),
    deleteProvider: (id, options) => apiDelete(`${providers}/${id}`, options)
};

export default adminPaymentAPI;
