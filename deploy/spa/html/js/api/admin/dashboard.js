import { apiGet } from '../../api.js';

export const dashboardAPI = {
    snapshot(params, options) {
        return apiGet('/admin/dashboard/snapshot-v2', {
            include_stats: true, include_trend: true, include_model_stats: true,
            include_group_stats: true, ...params
        }, options);
    },
    ranking(params, options) {
        return apiGet('/admin/dashboard/users-ranking', params, options);
    },
    breakdown(params, options) {
        return apiGet('/admin/dashboard/user-breakdown', params, options);
    }
};
