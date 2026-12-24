// The image gateway is not a /api/v1 panel endpoint. A key rejection must not
// clear the user's login session or cause a paid request to be replayed.
import { apiGet } from '../api.js';

const base = '/v1/images/batches';
const MiB = 1024 * 1024;
const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];

function segment(value) {
    if (!value || value === '.' || value === '..' || /[\\/]/.test(value)) {
        throw new Error('任务或图片编号无效');
    }
    return encodeURIComponent(value);
}

// Enforce the size budget on decoded bytes, even for chunked responses. The
// gateway streams ZIPs and can close the archive with status 200 even after a
// provider read fails. StreamZip writes errors.json last, just before Go's
// uncommented 22-byte directory footer, only after the image pass succeeds.
function limitedStream(response, limit, zip) {
    let bytes = 0;
    const tail = new Uint8Array(33);
    const overflow = zip ? '压缩包过大，请使用支持保存到磁盘的浏览器或逐张下载' : '响应超出大小限制';
    return response.body.pipeThrough(new TransformStream({
        transform(chunk, controller) {
            bytes += chunk.byteLength;
            if (bytes > limit) throw new Error(overflow);
            if (zip) {
                const count = Math.min(tail.length, chunk.length);
                tail.copyWithin(0, count);
                tail.set(chunk.subarray(chunk.length - count), tail.length - count);
            }
            controller.enqueue(chunk);
        },
        flush() {
            if (zip && (bytes < tail.length || new DataView(tail.buffer).getUint32(11, true) !== 0x06054b50 ||
                new TextDecoder().decode(tail.subarray(0, 11)) !== 'errors.json')) {
                throw new Error('压缩包传输不完整，请重新下载');
            }
            if (!bytes) throw new Error('网关未返回数据');
        }
    }));
}

async function gateway(key, path, { method = 'GET', params, payload, requestId, signal, file, binary } = {}) {
    if (!key) throw new Error('请选择有批量生图权限的 API 密钥');
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params || {})) {
        if (value != null && value !== '') query.set(name, value);
    }
    const headers = { Authorization: `Bearer ${key}` };
    let body;
    if (payload) {
        if (!requestId) throw new Error('缺少任务提交标识');
        headers['Content-Type'] = 'application/json';
        headers['Idempotency-Key'] = requestId;
        body = JSON.stringify(payload);
        if (new Blob([body]).size > 32 * MiB) throw new Error('请求超过 32 MiB，请减少参考图或拆分任务');
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(abort, binary || payload ? 300000 : 45000);
    try {
        const response = await fetch(base + path + (query.toString() ? '?' + query : ''), {
            method, headers, body, signal: controller.signal, credentials: 'omit',
            cache: 'no-store', mode: 'same-origin', redirect: 'error'
        });
        if (!response.ok) {
            let error;
            try {
                const data = await new Response(limitedStream(response, 64 * 1024)).json();
                error = data.error || data;
            } catch (_) { /* nginx may return an HTML error */ }
            const message = error?.message || (response.status === 429 ? '请求过于频繁，请稍后重试' : '生图网关请求失败');
            throw Object.assign(new Error(`${message}（HTTP ${response.status}）`), {
                status: response.status, code: error?.code, requestId: response.headers.get('X-Request-Id')
            });
        }
        if (response.status === 204 && method === 'DELETE') return;
        const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
        if (binary === 'zip' && type === 'application/zip') {
            const stream = limitedStream(response, (file ? 512 : 128) * MiB, true);
            if (file) {
                await stream.pipeTo(await file.createWritable(), { signal: controller.signal });
                return;
            }
            return await new Response(stream, { headers: { 'Content-Type': type } }).blob();
        }
        if (binary === 'image' && imageTypes.includes(type)) {
            return await new Response(limitedStream(response, 16 * MiB), { headers: { 'Content-Type': type } }).blob();
        }
        if (binary || type !== 'application/json') {
            abort();
            throw new Error('生图网关响应格式异常，请检查网关代理配置');
        }
        const result = await new Response(limitedStream(response, 8 * MiB)).json();
        if (!result?.id && !Array.isArray(result?.data)) throw new Error('未收到有效的生图任务数据');
        return result;
    } catch (error) {
        if (error.name === 'AbortError' && controller.signal.aborted && !signal?.aborted) {
            throw new Error('生图请求超时，请刷新任务状态后重试');
        }
        throw error;
    } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        abort();
    }
}

export const batchImageAPI = {
    keys: (page, signal) => apiGet('/keys', {
        page, page_size: 100, status: 'active', sort_by: 'created_at', sort_order: 'desc'
    }, { signal }),
    list: (key, params, signal) => gateway(key, '', { params, signal }),
    models: (key, signal) => gateway(key, '/models', { signal }),
    submit: (key, payload, requestId, signal) => gateway(key, '', { method: 'POST', payload, requestId, signal }),
    get: (key, id, signal) => gateway(key, `/${segment(id)}`, { signal }),
    items: (key, id, params, signal) => gateway(key, `/${segment(id)}/items`, { params, signal }),
    cancel: (key, id, signal) => gateway(key, `/${segment(id)}/cancel`, { method: 'POST', signal }),
    remove: (key, id, signal) => gateway(key, `/${segment(id)}`, { method: 'DELETE', signal }),
    zip: (key, id, signal, file) => gateway(key, `/${segment(id)}/download`, { binary: 'zip', file, signal }),
    image: (key, id, customId, index, signal) => gateway(key, `/${segment(id)}/items/${segment(customId)}/content`, {
        binary: 'image', params: { image_index: index }, signal
    })
};
