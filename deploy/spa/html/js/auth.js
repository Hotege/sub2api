
/**
 * Sub2API auth helpers for the standalone SPA.
 * Mirrors the official frontend contract:
 *   POST /api/v1/auth/login      { email, password, ...optional captcha proof }
 *   POST /api/v1/auth/login/2fa  { temp_token, totp_code }
 * Response envelope: { code, message, data } with code === 0 on success.
 */

const API_BASE = '/api/v1';

export const AUTH_KEYS = {
    token: 'auth_token',
    refreshToken: 'refresh_token',
    expiresAt: 'token_expires_at',
    user: 'auth_user'
};

function requestHeaders() {
    const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
    };

    try {
        const token = localStorage.getItem(AUTH_KEYS.token);
        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }
    } catch (error) {
        // Ignore storage access failures; the request will simply be anonymous.
    }

    if (typeof navigator !== 'undefined' && navigator.language) {
        headers['Accept-Language'] = navigator.language;
    }

    return headers;
}

async function postJSON(path, body) {
    let response;

    try {
        response = await fetch(`${API_BASE}${path}`, {
            method: 'POST',
            credentials: 'include',
            headers: requestHeaders(),
            body: JSON.stringify(body)
        });
    } catch (error) {
        throw new Error('网络异常，请确认服务可用后重试');
    }

    let payload = null;
    try {
        payload = await response.json();
    } catch (error) {
        payload = null;
    }

    const message = payload && typeof payload.message === 'string' ? payload.message : '';

    if (!response.ok) {
        throw new Error(message || `请求失败（HTTP ${response.status}）`);
    }

    if (!payload || typeof payload !== 'object') {
        throw new Error('服务器返回格式异常');
    }

    if (payload.code !== 0) {
        throw new Error(message || '登录失败');
    }

    return payload.data;
}

async function getJSON(path, signal) {
    let response;

    try {
        response = await fetch(`${API_BASE}${path}`, {
            method: 'GET',
            signal,
            credentials: 'include',
            headers: requestHeaders()
        });
    } catch (error) {
        throw new Error('网络异常，请确认服务可用后重试');
    }

    let payload = null;
    try {
        payload = await response.json();
    } catch (error) {
        payload = null;
    }

    const message = payload && typeof payload.message === 'string' ? payload.message : '';

    if (!response.ok) {
        throw new Error(message || `请求失败（HTTP ${response.status}）`);
    }

    if (!payload || typeof payload !== 'object') {
        throw new Error('服务器返回格式异常');
    }

    if (payload.code !== 0) {
        throw new Error(message || '请求失败');
    }

    return payload.data;
}

export async function loginWithPassword(email, password, proof = {}) {
    return postJSON('/auth/login', {
        email, password,
        turnstile_token: proof.turnstile_token,
        tencent_captcha_ticket: proof.tencent_captcha_ticket,
        tencent_captcha_randstr: proof.tencent_captcha_randstr
    });
}

export async function loginWithTotp(tempToken, totpCode) {
    return postJSON('/auth/login/2fa', { temp_token: tempToken, totp_code: totpCode });
}

export async function fetchPublicSettings(signal) {
    return getJSON('/settings/public', signal);
}

export async function sendVerifyCode(email, proof = {}) {
    return postJSON('/auth/send-verify-code', {
        email,
        turnstile_token: proof.turnstile_token,
        tencent_captcha_ticket: proof.tencent_captcha_ticket,
        tencent_captcha_randstr: proof.tencent_captcha_randstr
    });
}

export async function registerAccount(payload) {
    const invitation = new URLSearchParams(location.search).get('aff')?.trim();
    return postJSON('/auth/register', invitation ? { aff_code: invitation, ...payload } : payload);
}

export async function fetchAdminCompliance() {
    return getJSON('/admin/compliance');
}

export async function acceptAdminCompliance(phrase, language) {
    return postJSON('/admin/compliance/accept', { phrase, language });
}

export function isTwoFactorRequired(data) {
    return Boolean(data && data.requires_2fa === true);
}

/**
 * Persist the auth response exactly like the official frontend:
 *   auth_token, refresh_token, token_expires_at (ms), auth_user (JSON).
 */
export function saveAuthSession(data) {
    if (!data || typeof data.access_token !== 'string' || !data.access_token) {
        throw new Error('登录响应缺少 access_token');
    }

    localStorage.setItem(AUTH_KEYS.token, data.access_token);

    if (typeof data.refresh_token === 'string' && data.refresh_token) {
        localStorage.setItem(AUTH_KEYS.refreshToken, data.refresh_token);
    } else {
        localStorage.removeItem(AUTH_KEYS.refreshToken);
    }

    const expiresIn = Number(data.expires_in);
    if (Number.isFinite(expiresIn) && expiresIn > 0) {
        localStorage.setItem(AUTH_KEYS.expiresAt, String(Date.now() + expiresIn * 1000));
    } else {
        // Avoid keeping an expiry timestamp from a previous session.
        localStorage.removeItem(AUTH_KEYS.expiresAt);
    }

    localStorage.setItem(AUTH_KEYS.user, JSON.stringify(data.user || null));
    window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
}

export function readAuthSession() {
    let token = null;
    let expiresAtRaw = null;
    try {
        token = localStorage.getItem(AUTH_KEYS.token);
        expiresAtRaw = localStorage.getItem(AUTH_KEYS.expiresAt);
    } catch (error) {
        token = null;
        expiresAtRaw = null;
    }

    if (!token) {
        return null;
    }

    const expiresAt = Number(expiresAtRaw);
    if (expiresAt > 0 && expiresAt <= Date.now() && !localStorage.getItem(AUTH_KEYS.refreshToken)) {
        return null;
    }

    let user = null;
    try {
        const raw = localStorage.getItem(AUTH_KEYS.user);
        user = raw ? JSON.parse(raw) : null;
    } catch (error) {
        user = null;
    }

    return { token, user };
}

export function clearAuthSession() {
    Object.values(AUTH_KEYS).forEach((key) => {
        localStorage.removeItem(key);
    });
    try {
        sessionStorage.removeItem('spa.payment.pending');
        sessionStorage.removeItem('spa.payment.wechat');
        sessionStorage.removeItem('spa:profile-binding');
    } catch { /* Storage can be unavailable in private tabs. */ }
    window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
}

// A rotating refresh token may only be consumed once. Coordinate simultaneous
// requests and (where supported) tabs, and never revive a replaced session.
let refreshing;
export function refreshSession(token, userId) {
    const rotate = async () => {
        const session = readAuthSession();
        if (!session || session.user?.id !== userId) return false;
        if (session.token !== token) return true;
        const old = localStorage.getItem(AUTH_KEYS.refreshToken);
        if (!old) return false;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30000);
        try {
            const response = await fetch(`${API_BASE}/auth/refresh`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                signal: controller.signal, body: JSON.stringify({ refresh_token: old })
            });
            const payload = await response.json().catch(() => null);
            if (localStorage.getItem(AUTH_KEYS.refreshToken) !== old || localStorage.getItem(AUTH_KEYS.token) !== token) {
                const current = readAuthSession();
                return !!current && current.user?.id === userId && current.token !== token;
            }
            if ([400,401,403].includes(response.status)) return false;
            const data = payload?.data;
            if (!response.ok || payload?.code !== 0 || !data?.access_token || !data.refresh_token) {
                throw new Error(payload?.message || '会话续期失败，请稍后重试');
            }
            localStorage.setItem(AUTH_KEYS.token, data.access_token);
            localStorage.setItem(AUTH_KEYS.expiresAt, String(Date.now() + data.expires_in * 1000));
            localStorage.setItem(AUTH_KEYS.refreshToken, data.refresh_token);
            window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
            return true;
        } finally { clearTimeout(timeout); }
    };
    if (!refreshing) {
        refreshing = (globalThis.navigator?.locks
            ? navigator.locks.request('sub2api-auth-token-refresh', rotate) : rotate())
            .finally(() => { refreshing = null; });
    }
    return refreshing;
}

/**
 * Best-effort server-side revocation, then always clear local storage.
 */
export async function logoutCurrentSession() {
    const refreshToken = localStorage.getItem(AUTH_KEYS.refreshToken);
    const userId = readAuthSession()?.user?.id;

    try {
        await postJSON('/auth/logout', refreshToken ? { refresh_token: refreshToken } : {});
    } catch (error) {
        // Local cleanup still happens below.
    }

    if (readAuthSession()?.user?.id === userId) clearAuthSession();
}
