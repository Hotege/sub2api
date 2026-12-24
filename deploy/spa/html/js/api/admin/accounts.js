import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';
import { duplicateResource } from './groups.js';

const root = '/admin/accounts';
const oauthEndpoints = {
    anthropic: ['accounts/generate-auth-url', 'accounts/exchange-code'],
    'setup-token': ['accounts/generate-setup-token-url', 'accounts/exchange-setup-token-code'],
    openai: ['openai/generate-auth-url', 'openai/exchange-code'],
    gemini: ['gemini/oauth/auth-url', 'gemini/oauth/exchange-code'],
    antigravity: ['antigravity/oauth/auth-url', 'antigravity/oauth/exchange-code'],
    grok: ['grok/oauth/auth-url', 'grok/oauth/exchange-code']
};

// Backend emits one JSON data line per event. Bound both an individual image event
// and the whole response; never treat an interrupted stream as a successful test.
export async function testAccount(id, body, onEvent, signal) {
    const response = await apiPost(`${root}/${id}/test`, body, { signal, responseType: 'stream', headers: { Accept: 'text/event-stream' } });
    const reader = response.body?.getReader();
    if (!reader) throw new Error('浏览器无法读取测试响应');
    const decoder = new TextDecoder();
    const fragments = [];
    let total = 0, lineBytes = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) throw new Error('测试连接已中断，未收到完成事件');
            total += value.byteLength;
            if (total > 16 * 1024 * 1024) throw new Error('测试响应超过 16 MiB');
            let start = 0;
            while (start < value.length) {
                const end = value.indexOf(10, start);
                const bytes = value.subarray(start, end < 0 ? value.length : end);
                lineBytes += bytes.byteLength;
                if (lineBytes > 8 * 1024 * 1024 || fragments.length >= 16384) throw new Error('单条测试事件过大');
                fragments.push(decoder.decode(bytes, { stream: end < 0 }));
                if (end < 0) break;
                const line = fragments.join('').trim();
                fragments.length = 0;
                lineBytes = 0;
                start = end + 1;
                if (!line.startsWith('data:')) continue;
                const event = JSON.parse(line.slice(5));
                if (event.type === 'error' || (event.type === 'test_complete' && !event.success)) {
                    throw new Error(event.error || '测试失败');
                }
                if (event.type === 'test_complete') return;
                onEvent(event);
            }
        }
    } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export const accountsAPI = {
    list: (params, options) => apiGet(root, params, options),
    get: (id, options) => apiGet(`${root}/${id}`, null, options),
    create: (body, options) => apiPost(root, body, options),
    update: (id, body, options) => apiPut(`${root}/${id}`, body, options),
    remove: (id, options) => apiDelete(`${root}/${id}`, options),
    duplicate: (id, options) => duplicateResource(root, id, options),
    proxies: options => apiGet('/admin/proxies/all', null, options),
    mixed: (body, options) => apiPost(`${root}/check-mixed-channel`, body, options),
    schedule: (id, schedulable, options) => apiPost(`${root}/${id}/schedulable`, { schedulable }, options),
    models: (id, options) => apiGet(`${root}/${id}/models`, null, options),
    stats: (id, days, options) => apiGet(`${root}/${id}/stats`, { days }, options),
    usage: (id, options) => apiGet(`${root}/${id}/usage`, null, options),
    recover: (id, options) => apiPost(`${root}/${id}/recover-state`, undefined, options),
    resetQuota: (id, options) => apiPost(`${root}/${id}/reset-quota`, undefined, options),
    refresh: (id, options) => apiPost(`${root}/${id}/refresh`, undefined, options),
    bulk: (body, options) => apiPost(`${root}/bulk-update`, body, options),
    batch: (action, ids, options) => apiPost(`${root}/batch-${action}`, { account_ids: ids }, options),
    authorize: (provider, body, options) => apiPost(`/admin/${oauthEndpoints[provider][0]}`, body, options),
    exchange: (provider, body, options) => apiPost(`/admin/${oauthEndpoints[provider][1]}`, body, options),
    test: testAccount
};

export default accountsAPI;
