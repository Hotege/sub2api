import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';

const audit = '/admin/audit-logs';
const prompt = '/admin/prompt-audit';
const risk = '/admin/risk-control';

// All three screens accept RFC3339 timestamps; never send local wall time as UTC.
export function auditQuery(filters, start, end) {
    const query = {};
    for (const [key, raw] of Object.entries(filters)) {
        const value = typeof raw === 'string' ? raw.trim() : raw;
        if (value === '' || value == null) continue;
        query[key] = key === start || key === end ? new Date(value).toISOString() : value;
    }
    if (query[start] && query[end] && query[start] >= query[end]) throw new Error('开始时间必须早于结束时间');
    return query;
}

export const auditAPI = {
    list: (params, options) => apiGet(audit, auditQuery(params, 'start_time', 'end_time'), options),
    get: (id, options) => apiGet(`${audit}/${id}`, null, options),
    clear: (code, options) => apiPost(`${audit}/clear`, { totp_code: code }, options)
};

export const riskAPI = {
    config: options => apiGet(`${risk}/config`, null, options),
    save: (body, options) => apiPut(`${risk}/config`, body, options),
    status: options => apiGet(`${risk}/status`, null, options),
    logs: (params, options) => apiGet(`${risk}/logs`, auditQuery(params, 'from', 'to'), options),
    accounts: (params, options) => apiGet(`${risk}/accounts/search`, params, options),
    test: (body, options) => apiPost(`${risk}/api-keys/test`, body, options),
    unban: (id, options) => apiPost(`${risk}/users/${id}/unban`, {}, options),
    removeHash: (input_hash, options) => apiDelete(`${risk}/hashes`, { ...options, body: { input_hash } }),
    clearHashes: options => apiDelete(`${risk}/hashes/all`, options)
};

export function listGroups(options) {
    return apiGet('/admin/groups/all', { include_inactive: true }, options);
}

function endpointPayload(item) {
    const { id, name, model, base_url, token, timeout_ms, input_limit, enabled } = item;
    const nextToken = token?.trim();
    if (item.has_token && item.original_url && item.original_url !== base_url.trim() && !item.clear_token && !nextToken) {
        throw new Error('更换审计地址时请重新输入令牌或明确清除原有令牌');
    }
    return {
        id: id.trim(), name: name.trim(), model: model.trim(), base_url: base_url.trim(),
        protocol: 'openai_compatible', timeout_ms, input_limit, enabled,
        token: item.clear_token ? undefined : nextToken || undefined
    };
}

export function promptPayload(draft) {
    return {
        expected_config_version: draft.config_version,
        enabled: draft.enabled, blocking_enabled: draft.enabled && draft.blocking_enabled,
        blocking_latest_turn_only: draft.blocking_latest_turn_only,
        store_pass_events: draft.store_pass_events, strategy: 'priority',
        worker_count: draft.worker_count, queue_capacity: draft.queue_capacity,
        scanners: draft.scanners, all_groups: draft.all_groups,
        group_ids: draft.all_groups ? [] : [...draft.group_ids].sort((a, b) => a - b),
        endpoints: draft.endpoints.map(item => ({ ...endpointPayload(item), clear_token: item.clear_token }))
    };
}

export const promptAPI = {
    config: options => apiGet(`${prompt}/config`, null, options),
    save: (draft, options) => apiPut(`${prompt}/config`, promptPayload(draft), options),
    probe: (endpoint, options) => apiPost(`${prompt}/endpoints/probe`, { endpoint: endpointPayload(endpoint) }, options),
    runtime: options => apiGet(`${prompt}/runtime`, null, options),
    events: (params, options) => apiGet(`${prompt}/events`, params, options),
    get: (id, options) => apiGet(`${prompt}/events/${id}`, null, options),
    remove: (id, options) => apiDelete(`${prompt}/events/${id}`, options),
    removeMany: (ids, options) => apiPost(`${prompt}/events/batch-delete`, { ids }, options),
    preview: (filter, options) => apiPost(`${prompt}/events/delete-preview`, filter, options),
    removeMatching: (filter, preview, options) => apiPost(`${prompt}/events/delete-by-filter`, {
        filter, snapshot_max_id: preview.snapshot_max_id, filter_hash: preview.filter_hash,
        confirmation_token: preview.confirmation_token, confirm: true
    }, options)
};
