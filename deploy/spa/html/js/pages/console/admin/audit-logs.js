import { auditAPI } from '../../../api/admin/security.js';
import { formatDateTime } from '../../../format.js';

export default {
    name: 'AdminAuditLogs',
    data() {
        return {
            controller: new AbortController(), busy: false, detail: null, clearing: false, code: '', error: '',
            filters: { q: '', actor_email: '', actor_user_id: '', action: '', client_ip: '', method: '', auth_method: '', success: '', start_time: '', end_time: '' },
            columns: [
                { key: 'created_at', label: '时间' }, { key: 'actor_email', label: '操作者' },
                { key: 'action', label: '操作' }, { key: 'client_ip', label: '来源 IP' },
                { key: 'status_code', label: '结果' }, { key: 'latency_ms', label: '耗时 (ms)' }
            ]
        };
    },
    computed: {
        fields() {
            const d = this.detail;
            return [
                ['操作时间', formatDateTime(d.created_at)], ['操作者', d.actor_email], ['用户 ID', d.actor_user_id],
                ['角色', d.actor_role], ['认证方式', d.auth_method], ['凭据（脱敏）', d.credential_masked],
                ['操作', d.action], ['请求', `${d.method} ${d.path}`], ['请求 ID', d.request_id],
                ['状态码', d.status_code], ['耗时', `${d.latency_ms} ms`], ['来源 IP', d.client_ip], ['客户端', d.user_agent]
            ].map(([label, value]) => ({ label, value }));
        }
    },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        load: auditAPI.list, formatDateTime,
        async show(id) {
            if (this.busy) return;
            this.busy = true;
            try { this.detail = await auditAPI.get(id, { signal: this.controller.signal }); }
            catch (e) { if (!this.controller.signal.aborted) this.$toast(e.message, 'error'); }
            finally { this.busy = false; }
        },
        closeClear() {
            this.clearing = false;
            this.code = this.error = '';
        },
        async clear() {
            if (this.busy || !/^\d{6}$/.test(this.code)) return;
            this.busy = true;
            try {
                const result = await auditAPI.clear(this.code, { signal: this.controller.signal });
                this.closeClear();
                this.$toast('已清空 ' + result.deleted + ' 条记录', 'success');
                this.$refs.list?.refresh();
            } catch (e) { this.error = e.message; }
            finally { this.code = ''; this.busy = false; }
        }
    },
    template: `
    <section>
        <resource-page ref="list" title="操作日志" description="查询管理操作、安全事件和请求结果。日志不支持逐条删除。"
            :load="load" :columns="columns" :filters="filters">
            <template #actions><button class="c-btn danger" :disabled="busy" @click="clearing=true">清空全部日志</button></template>
            <template #filters="{filters:f}">
                <input v-model.trim="f.q" placeholder="关键词 / 请求 ID">
                <input v-model.trim="f.actor_email" placeholder="操作者邮箱">
                <input type="number" min="1" v-model.number="f.actor_user_id" placeholder="用户 ID">
                <input v-model.trim="f.action" placeholder="操作名称"><input v-model.trim="f.client_ip" placeholder="来源 IP">
                <select v-model="f.method"><option value="">所有请求方法</option><option v-for="m in ['GET','POST','PUT','PATCH','DELETE']" :key="m">{{m}}</option></select>
                <select v-model="f.auth_method"><option value="">所有认证方式</option><option value="jwt">JWT</option><option value="admin_api_key">Admin API Key</option><option value="mcp_oauth">MCP OAuth</option></select>
                <select v-model="f.success"><option value="">全部结果</option><option value="true">成功</option><option value="false">失败</option></select>
                <label class="c-field">开始时间<input type="datetime-local" v-model="f.start_time"></label>
                <label class="c-field">结束时间<input type="datetime-local" v-model="f.end_time"></label>
            </template>
            <template #cell-created_at="{row}">{{formatDateTime(row.created_at)}}</template>
            <template #cell-actor_email="{row}">{{row.actor_email || '—'}}<div class="c-muted">{{row.actor_role}} · {{row.auth_method}}</div></template>
            <template #cell-action="{row}">{{row.action}}<div class="c-muted break-all">{{row.method}} {{row.path}}</div></template>
            <template #cell-status_code="{row}"><status-badge :status="row.status_code >= 400 ? 'error' : 'success'" :label="String(row.status_code)" /></template>
            <template #row-actions="{row}"><button class="c-btn small" :disabled="busy" @click="show(row.id)">详情</button></template>
        </resource-page>
        <c-modal v-if="detail" :title="'操作详情 #' + detail.id" @close="detail=null">
            <detail-panel :items="fields" />
            <h3 class="mt-4 font-bold">请求内容（服务端脱敏）</h3>
            <pre class="whitespace-pre-wrap break-all text-xs">{{detail.request_body || '无请求内容'}}</pre>
            <div v-for="(v,k) in detail.extra" :key="k" class="break-all text-sm">{{k}}：{{v}}</div>
        </c-modal>
        <c-modal v-if="clearing" title="确认清空全部操作日志？" @close="!busy && closeClear()">
            <form class="c-stack" @submit.prevent="clear">
                <p class="c-error">此操作不可撤销，且不受当前筛选条件限制。请使用本人的动态验证码确认。</p>
                <input type="text" inputmode="numeric" pattern="[0-9]{6}" required maxlength="6" autocomplete="one-time-code" v-model.trim="code" placeholder="6 位 TOTP 验证码">
                <p v-if="error" class="c-error" role="alert">{{error}}</p>
                <div class="c-actions"><button type="button" class="c-btn" :disabled="busy" @click="closeClear">取消</button><button class="c-btn danger" :disabled="busy || code.length !== 6">永久清空</button></div>
            </form>
        </c-modal>
    </section>`
};
