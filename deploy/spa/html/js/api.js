import { AUTH_KEYS, readAuthSession, refreshSession, clearAuthSession } from './auth.js';

const API_BASE = '/api/v1';
let page = new AbortController();
let stepUp;
export function cancelPageReads() { page.abort(); page = new AbortController(); }
export function setStepUpHandler(handler) { stepUp = handler; }

export class ApiError extends Error {
    constructor(message, status, code, payload) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
        this.reason = payload?.reason || code;
        this.metadata = payload?.metadata;
        this.data = payload?.data;
    }
}

function buildQuery(method, params) {
    const query = new URLSearchParams();
    if (method === 'GET') query.set('timezone', Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    for (const [name, value] of Object.entries(params || {})) {
        if (value == null || value === '') continue;
        if (Array.isArray(value)) value.forEach(v => query.append(name, String(v)));
        else query.set(name, String(value));
    }
    return query.toString();
}

async function request(path, options) {
    const { method, params, body, responseType } = options;
    const auth = options.auth !== false && path !== '/settings/public';
    const session = auth && readAuthSession();
    if (auth && !session) {
        window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
        throw new ApiError('登录已过期，请重新登录', 401, 'UNAUTHORIZED');
    }
    const signal = options.signal || (method === 'GET' ? page.signal : undefined);
    const query = buildQuery(method, params);
    const url = API_BASE + path + (query ? (path.includes('?') ? '&' : '?') + query : '');
    const headers = new Headers(options.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    if (globalThis.navigator?.language) headers.set('Accept-Language', navigator.language);
    if (session) headers.set('Authorization', `Bearer ${session.token}`);
    if (path.startsWith('/admin/')) headers.set('X-Admin-UI-Request', '1');
    else if (auth) headers.set('X-User-UI-Request', '1');
    if (method === 'POST' && (path.startsWith('/admin/') || path === '/keys') && !headers.has('Idempotency-Key')) {
        // Preserve the same operation id if authentication or step-up is required.
        options.operationId ??= crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, '0')).join('');
        headers.set('Idempotency-Key', options.operationId);
    }
    const json = body !== undefined && !(body instanceof FormData) && !(body instanceof Blob);
    if (json) headers.set('Content-Type', 'application/json');

    let response;
    try {
        response = await fetch(url, { method, headers, credentials: 'same-origin', signal, body: json ? JSON.stringify(body) : body });
    } catch (error) {
        if (signal?.aborted || error.name === 'AbortError') throw error;
        throw new ApiError('网络异常，请确认服务可用后重试', 0, 0);
    }
    if (response.ok) {
        if (responseType === 'stream') return response;
        if (responseType === 'blob') return response.blob();
        if (responseType === 'text') return response.text();
        if (response.status === 204) return null;
        if (options.raw) return response.json();
    }
    const payload = await response.json().catch(() => null);
    signal?.throwIfAborted();
    const { status } = response;
    const code = payload?.code;
    if (response.ok && code === 0) return payload.data;
    const sameUser = () => {
        const current = readAuthSession();
        return current && session && current.user?.id === session.user?.id;
    };
    // Retry only requests rejected by the authentication middleware, never
    // business failures or network timeouts (especially payments and imports).
    if (status === 401 && session && !['OPENAI_QUOTA_UPSTREAM_ERROR', 'OPENAI_QUOTA_RESET_UPSTREAM_ERROR'].includes(payload?.reason)) {
        if (!options.renewed && await refreshSession(session.token, session.user?.id) && sameUser()) {
            signal?.throwIfAborted();
            return request(path, { ...options, signal, renewed: true });
        }
        if (localStorage.getItem(AUTH_KEYS.token) === session.token) clearAuthSession();
    }
    if (status === 403 && code === 'STEP_UP_REQUIRED' && !options.verified && stepUp && path !== '/user/totp/step-up') {
        const passcode = await stepUp();
        if (!passcode || !sameUser()) throw new ApiError('已取消身份验证', status, code);
        signal?.throwIfAborted();
        await apiPost('/user/totp/step-up', { code: passcode }, { signal });
        signal?.throwIfAborted();
        if (!sameUser()) throw new ApiError('当前账号已变更，请重新操作', 401);
        return request(path, { ...options, signal, verified: true });
    }
    if (status === 423 && code === 'ADMIN_COMPLIANCE_ACK_REQUIRED') {
        window.dispatchEvent(new CustomEvent('spa:compliance-required'));
    }
    const fallback = response.ok ? '服务器返回格式异常' : `请求失败（HTTP ${status}）`;
    const message = code === 'STEP_UP_TOTP_NOT_ENABLED' ? '请先在个人资料中启用双因素认证' :
        status === 429 ? `请求过于频繁，请稍后重试。${payload?.message || ''}` :
        payload?.message || payload?.error?.message || (status === 403 ? '当前账号无权执行该操作' : fallback);
    throw new ApiError(message, status, code, payload);
}

export const apiGet = (path, params, options) => request(path, { ...options, method: 'GET', params });
export const apiPost = (path, body, options) => request(path, { ...options, method: 'POST', body });
export const apiPut = (path, body, options) => request(path, { ...options, method: 'PUT', body });
export const apiPatch = (path, body, options) => request(path, { ...options, method: 'PATCH', body });
export const apiDelete = (path, options) => request(path, { ...options, method: 'DELETE' });
