import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';

const root = '/admin/groups';

// Matches frontend/src/constants/platformCatalog.builtin.json. Composite is a group only.
export const platforms = {
    anthropic: 'Anthropic', openai: 'OpenAI', gemini: 'Gemini', antigravity: 'Antigravity',
    grok: 'Grok', kimi: 'Kimi', zhipu: 'Zhipu GLM', deepseek: 'DeepSeek', minimax: 'MiniMax',
    opencode_go: 'OpenCode', typesafe: 'TypeSafe / Jev', command_code: 'Command Code',
    cline: 'Cline', ollama_cloud: 'Ollama Cloud'
};
export const groupPlatforms = { ...platforms, composite: '组合分组' };

// Retry a lost duplicate response with the same operation key, never across admins.
export async function duplicateResource(path, id, options) {
    let storageKey, key;
    try {
        const admin = JSON.parse(localStorage.getItem('auth_user'))?.id;
        if (admin) {
            storageKey = `spa:duplicate:${admin}:${path}:${id}`;
            key = sessionStorage.getItem(storageKey);
        }
    } catch { /* private browsing */ }
    key ||= globalThis.crypto?.randomUUID?.() || `copy-${id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try { if (storageKey) sessionStorage.setItem(storageKey, key); } catch { /* storage disabled */ }
    const result = await apiPost(`${path}/${id}/duplicate`, undefined, { ...options, headers: { 'Idempotency-Key': key } });
    try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* storage disabled */ }
    return result;
}

export const groupsAPI = {
    list: (params, options) => apiGet(root, params, options),
    all: (options, includeInactive = false) => apiGet(`${root}/all`, includeInactive ? { include_inactive: true } : null, options),
    get: (id, options) => apiGet(`${root}/${id}`, null, options),
    create: (body, options) => apiPost(root, body, options),
    update: (id, body, options) => apiPut(`${root}/${id}`, body, options),
    remove: (id, options) => apiDelete(`${root}/${id}`, options),
    duplicate: (id, options) => duplicateResource(root, id, options),
    usage: options => apiGet(`${root}/usage-summary`, null, options),
    capacity: options => apiGet(`${root}/capacity-summary`, null, options),
    keys: (id, params, options) => apiGet(`${root}/${id}/api-keys`, params, options),
    candidates: (id, platform, options) => apiGet(`${root}/${id}/model-allowlist-candidates`, { platform }, options),
    overrides: (id, options) => apiGet(`${root}/${id}/rate-multipliers`, null, options),
    saveOverrides: (id, field, entries, options) => apiPut(`${root}/${id}/${field === 'rpm_override' ? 'rpm-overrides' : 'rate-multipliers'}`, { entries }, options),
    sort: (updates, options) => apiPut(`${root}/sort-order`, { updates }, options),
    routes: (id, options) => apiGet(`${root}/${id}/composite-routes`, null, options),
    saveRoute: (id, routeId, body, options) => routeId
        ? apiPut(`${root}/${id}/composite-routes/${routeId}`, body, options)
        : apiPost(`${root}/${id}/composite-routes`, body, options),
    removeRoute: (id, routeId, options) => apiDelete(`${root}/${id}/composite-routes/${routeId}`, options),
    preview: (id, body, options) => apiPost(`${root}/${id}/composite-routes/preview`, body, options)
};

export default groupsAPI;
