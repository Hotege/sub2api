import { apiDelete, apiGet, apiPost, apiPut } from '../../api.js';

const root = '/admin/ops';
const query = path => (params, options) => apiGet(`${root}/${path}`, params, options);
export const opsAPI = {
    overview: query('dashboard/snapshot-v2'),
    concurrency: query('concurrency'),
    users: query('user-concurrency'),
    availability: query('account-availability'),
    requests: query('requests'),
    errors: query('errors'),
    'request-errors': query('request-errors'),
    'upstream-errors': query('upstream-errors'),
    logs: query('system-logs'),
    events: query('alert-events'),
    rules: query('alert-rules'),
    errorDetail: (kind, id, options) => apiGet(`${root}/${kind}/${id}`, null, options),
    resolveError: (kind, id, resolved) => apiPut(`${root}/${kind}/${id}/resolve`, { resolved }),
    resolveEvent: id => apiPut(`${root}/alert-events/${id}/status`, { status: 'manual_resolved' }),
    saveRule({ id, ...body }) {
        return id ? apiPut(`${root}/alert-rules/${id}`, body) : apiPost(`${root}/alert-rules`, body);
    },
    deleteRule: id => apiDelete(`${root}/alert-rules/${id}`),
    settings: (path, options) => apiGet(`${root}/${path}`, null, options),
    saveSettings: (path, body) => apiPut(`${root}/${path}`, body),
    resetLogging: () => apiPost(`${root}/runtime/logging/reset`)
};
