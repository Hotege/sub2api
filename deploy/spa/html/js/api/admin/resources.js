import { apiGet, apiPost, apiPut, apiDelete } from '../../api.js';

export function collection(path) {
    return {
        list: (params, options) => apiGet(path, params, options),
        get: (id, options) => apiGet(`${path}/${id}`, null, options),
        create: (body, options) => apiPost(path, body, options),
        update: (id, body, options) => apiPut(`${path}/${id}`, body, options),
        remove: (id, options) => apiDelete(`${path}/${id}`, options)
    };
}

export const activeGroups = options => apiGet('/admin/groups/all', null, options);
export const announcements = {
    ...collection('/admin/announcements'),
    reads: (id, params, options) => apiGet(`/admin/announcements/${id}/read-status`, params, options)
};
export const promos = {
    ...collection('/admin/promo-codes'),
    usages: (id, params, options) => apiGet(`/admin/promo-codes/${id}/usages`, params, options)
};
export const proxies = {
    ...collection('/admin/proxies'),
    all: options => apiGet('/admin/proxies/all', null, options),
    accounts: (id, options) => apiGet(`/admin/proxies/${id}/accounts`, null, options),
    test: (id, options) => apiPost(`/admin/proxies/${id}/test`, undefined, options),
    quality: (id, options) => apiPost(`/admin/proxies/${id}/quality-check`, undefined, options),
    batch: (proxies, options) => apiPost('/admin/proxies/batch', { proxies }, options),
    removeMany: (ids, options) => apiPost('/admin/proxies/batch-delete', { ids }, options)
};
const codes = collection('/admin/redeem-codes');
export const redeem = {
    list: codes.list,
    generate: (body, options) => apiPost('/admin/redeem-codes/generate', body, options),
    expire: (id, options) => apiPost(`/admin/redeem-codes/${id}/expire`, undefined, options),
    update: (ids, fields, options) => apiPost('/admin/redeem-codes/batch-update', { ids, fields }, options),
    removeMany: (ids, options) => apiPost('/admin/redeem-codes/batch-delete', { ids }, options),
    export: (params, options) => apiGet('/admin/redeem-codes/export', params, { ...options, responseType: 'blob' })
};
export const plugins = {
    list: (_, options) => apiGet('/admin/plugins', null, options),
    upload(file, options) {
        const form = new FormData();
        form.append('plugin', file);
        return apiPost('/admin/plugins/upload', form, options);
    },
    enable: (id, body, options) => apiPost(`/admin/plugins/${id}/enable`, body, options),
    disable: (id, options) => apiPost(`/admin/plugins/${id}/disable`, undefined, options),
    remove: (id, options) => apiDelete(`/admin/plugins/${id}`, options),
    session: (id, options) => apiPost(`/admin/plugins/${id}/ui-session`, undefined, options),
    config: (id, options) => apiGet(`/admin/plugins/${id}/config`, null, { ...options, raw: true }),
    save: (id, body, options) => apiPut(`/admin/plugins/${id}/config`, body, { ...options, raw: true }),
    test: (id, options) => apiPost(`/admin/plugins/${id}/test`, undefined, options),
    status: (id, options) => apiGet(`/admin/plugins/${id}/status`, null, options)
};

// List requests are owned by ResourcePage. Give dialog actions their own lifetime
// so navigation cannot reopen a dialog or publish a stale success notification.
export const resourceActions = {
    data: () => ({ busy: false, operation: null, dialog: '' }),
    beforeUnmount() { this.operation?.abort(); },
    methods: {
        async run(action, confirmation) {
            if (this.busy) return;
            this.busy = true;
            const controller = this.operation = new AbortController();
            try {
                if (confirmation && !await this.$confirm(confirmation)) return;
                if (!controller.signal.aborted) await action({ signal: controller.signal });
            } catch (error) {
                if (!controller.signal.aborted) this.$toast(error.message, 'error');
            } finally {
                this.busy = false;
                this.operation = null;
            }
        },
        done(message = '已保存') {
            if (this.operation?.signal.aborted) return;
            this.dialog = '';
            this.$toast(message, 'success');
            this.$refs.list?.refresh();
        },
        removeItem(api, row) {
            this.run(async options => {
                await api.remove(row.id, options);
                this.done('已删除');
            }, `确定删除「${row.name || row.title || row.code || row.id}」？此操作不可撤销。`);
        },
        localTime(value) {
            if (!value) return '';
            const date = new Date(value);
            return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
        },
        unixTime(value) { return value ? Math.floor(new Date(value).getTime() / 1000) : 0; }
    }
};
