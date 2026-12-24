import { proxies, resourceActions } from '../../../api/admin/resources.js';
import { formatDateTime } from '../../../format.js';

const protocols = ['http', 'https', 'socks5', 'socks5h'];

function parseProxy(line, index) {
    try {
        const url = new URL(line);
        const protocol = url.protocol.slice(0, -1);
        const port = Number(url.port || ({ http: 80, https: 443 })[protocol]);
        if (!protocols.includes(protocol) || !url.hostname || !port || url.search || url.hash || (url.pathname && url.pathname !== '/')) throw new Error();
        return { protocol, host: url.hostname, port, username: decodeURIComponent(url.username), password: decodeURIComponent(url.password) };
    } catch {
        throw new Error(`第 ${index + 1} 行代理地址无效`);
    }
}

export default {
    name: 'AdminProxies',
    mixins: [resourceActions],
    data: () => ({
        proxies, protocols, selected: [], current: {}, form: {}, clearPassword: false, batch: '', backups: [], accounts: [], result: {},
        statuses: { active: '启用', inactive: '停用', expired: '已过期' },
        columns: [{ key: 'name', label: '代理', sortable: true }, { key: 'host', label: '地址' },
            { key: 'status', label: '状态' }, { key: 'latency_ms', label: '延迟 / 质量' },
            { key: 'account_count', label: '关联账号' }, { key: 'expires_at', label: '到期时间', sortable: true }],
        accountColumns: [{ key: 'id', label: 'ID' }, { key: 'name', label: '账号' }, { key: 'platform', label: '平台' }, { key: 'type', label: '类型' }],
        qualityColumns: [{ key: 'target', label: '目标' }, { key: 'status', label: '状态' }, { key: 'http_status', label: 'HTTP' },
            { key: 'latency_ms', label: '延迟 (ms)' }, { key: 'message', label: '说明' }]
    }),
    methods: {
        time: formatDateTime,
        close() {
            if (this.busy) return;
            this.form = {};
            this.batch = '';
            this.dialog = '';
        },
        edit(row = {}) {
            this.run(async options => {
                this.current = row;
                this.clearPassword = false;
                this.form = { name: row.name || '', protocol: row.protocol || 'http', host: row.host || '', port: row.port || 8080,
                    username: row.username || '', password: '', expires_at: this.localTime(row.expires_at),
                    fallback_mode: row.fallback_mode || 'none', backup_proxy_id: row.backup_proxy_id || null, expiry_warn_days: row.expiry_warn_days ?? 3 };
                this.backups = (await proxies.all(options)).filter(p => p.id !== row.id);
                this.dialog = 'edit';
            });
        },
        save() {
            this.run(async options => {
                const body = { ...this.form, expires_at: this.unixTime(this.form.expires_at) || null };
                if (body.fallback_mode !== 'proxy') body.backup_proxy_id = null;
                if (this.current.id) {
                    if (this.clearPassword) body.password = '';
                    else if (!body.password) delete body.password;
                    await proxies.update(this.current.id, body, options);
                } else await proxies.create(body, options);
                this.form = {};
                this.done();
            }, this.form.fallback_mode === 'direct' ? '回退为直连时将不再经过代理，确认保存？' : '');
        },
        createMany() {
            this.run(async options => {
                const lines = this.batch.trim().split(/\r?\n/).filter(s => s.trim());
                if (!lines.length || lines.length > 100) throw new Error('每次请输入 1 至 100 个代理');
                const result = await proxies.batch(lines.map(parseProxy), options);
                this.batch = '';
                this.done(`已创建 ${result.created} 个，跳过 ${result.skipped} 个`);
            });
        },
        removeMany() {
            const ids = this.selected.slice();
            this.run(async options => {
                const result = await proxies.removeMany(ids, options);
                this.selected = [];
                this.done(`已删除 ${result.deleted_ids?.length || 0} 个，跳过 ${result.skipped?.length || 0} 个`);
                if (result.skipped?.length) this.$toast(result.skipped[0].reason, 'error');
            }, `确定删除选中的 ${ids.length} 个代理？`);
        },
        toggle(row) {
            const active = row.status === 'active';
            this.run(async options => {
                await proxies.update(row.id, { status: active ? 'inactive' : 'active' }, options);
                this.done('状态已更新');
            }, `确定${active ? '停用' : '启用'}「${row.name}」？`);
        },
        inspect(row, mode) {
            this.run(async options => {
                this.current = row;
                if (mode === 'accounts') this.accounts = await proxies.accounts(row.id, options);
                else {
                    this.result = await proxies[mode](row.id, options);
                    this.$refs.list?.refresh();
                }
                this.dialog = mode;
            });
        }
    },
    template: `
        <resource-page ref="list" title="IP 管理" description="管理上游账号的代理地址、有效期和回退策略。" :load="proxies.list" :columns="columns" :filters="{ search:'', protocol:'', status:'' }" v-model:selected="selected">
            <template #actions>
                <button class="c-btn danger" v-if="selected.length" :disabled="busy" @click="removeMany">删除选中 ({{ selected.length }})</button>
                <button class="c-btn" :disabled="busy" @click="dialog='batch'">批量新增</button>
                <button class="c-btn primary" :disabled="busy" @click="edit()">新增代理</button>
            </template>
            <template #filters="{filters}">
                <input v-model.trim="filters.search" placeholder="搜索代理" aria-label="搜索代理">
                <select v-model="filters.protocol" aria-label="协议"><option value="">所有协议</option><option v-for="p in protocols" :value="p">{{ p }}</option></select>
                <select v-model="filters.status" aria-label="状态"><option value="">所有状态</option><option v-for="(name,key) in statuses" :value="key">{{ name }}</option></select>
            </template>
            <template #cell-host="{row}"><code>{{ row.protocol }}://{{ row.host }}:{{ row.port }}</code><p class="c-muted">{{ row.ip_address }} {{ row.country }} {{ row.city }}</p></template>
            <template #cell-status="{value}"><status-badge :status="value" :label="statuses[value]" /></template>
            <template #cell-latency_ms="{row}">{{ row.latency_status==='failed' ? '连接失败' : row.latency_ms!=null ? row.latency_ms+' ms' : '未检查' }} {{ row.quality_grade }}</template>
            <template #cell-account_count="{row}"><button class="underline" :disabled="busy" @click="inspect(row,'accounts')">{{ row.account_count ?? '查看' }}</button></template>
            <template #cell-expires_at="{value}">{{ value ? time(value) : '永久' }}</template>
            <template #row-actions="{row}">
                <button class="c-btn small" :disabled="busy" @click="inspect(row,'test')">连接测试</button>
                <button class="c-btn small" :disabled="busy" @click="inspect(row,'quality')">质量</button>
                <button class="c-btn small" :disabled="busy" @click="edit(row)">编辑</button>
                <button v-if="row.status!=='expired'" class="c-btn small" :disabled="busy" @click="toggle(row)">{{ row.status==='active' ? '停用' : '启用' }}</button>
                <button class="c-btn small danger" :disabled="busy" @click="removeItem(proxies,row)">删除</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='edit'" :title="current.id ? '编辑代理' : '新增代理'" @close="close">
            <form class="c-form" @submit.prevent="save" autocomplete="off">
                <label class="c-field">名称<input v-model.trim="form.name" required></label>
                <label class="c-field">协议<select v-model="form.protocol"><option v-for="p in protocols" :value="p">{{ p }}</option></select></label>
                <label class="c-field">主机<input v-model.trim="form.host" required></label>
                <label class="c-field">端口<input v-model.number="form.port" type="number" min="1" max="65535" required></label>
                <label class="c-field">用户名<input v-model.trim="form.username"></label>
                <label class="c-field">密码<input v-model="form.password" type="password" :disabled="clearPassword" autocomplete="new-password" :placeholder="current.id ? '留空不修改' : '可选'"></label>
                <label v-if="current.id" class="c-wide"><input type="checkbox" v-model="clearPassword"> 清除已保存的密码</label>
                <label class="c-field">到期时间<input v-model="form.expires_at" type="datetime-local" step="1"></label>
                <label class="c-field">提前提醒（天）<input v-model.number="form.expiry_warn_days" type="number" min="0" required></label>
                <label class="c-field">回退策略<select v-model="form.fallback_mode"><option value="none">不回退</option><option value="proxy">备用代理</option><option value="direct">直接连接</option></select></label>
                <label v-if="form.fallback_mode==='proxy'" class="c-field">备用代理<select v-model="form.backup_proxy_id" required>
                    <option v-for="p in backups" :value="p.id">{{ p.name }} · {{ p.host }}:{{ p.port }}</option>
                </select></label>
                <button class="c-btn primary c-wide" :disabled="busy">保存</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='batch'" title="批量新增代理" @close="close">
            <form class="c-stack" @submit.prevent="createMany">
                <label class="c-field">每行一个代理地址，最多 100 个。用户名、密码中的特殊字符需 URL 编码。
                    <textarea v-model="batch" rows="8" placeholder="协议://用户名:密码@主机:端口" required spellcheck="false"></textarea>
                </label>
                <button class="c-btn primary" :disabled="busy">批量创建</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='accounts'" :title="current.name+' · 关联账号'" @close="close"><data-table :columns="accountColumns" :rows="accounts" /></c-modal>
        <c-modal v-if="dialog==='test' || dialog==='quality'" :title="current.name+' · 检查结果'" @close="close">
            <div class="c-stack">
                <strong v-if="dialog==='test'">{{ result.success ? '连接成功' : '连接失败' }} · {{ result.message }}</strong>
                <strong v-else>{{ result.grade }} · {{ result.score }} 分 · {{ result.summary }}</strong>
                <p>{{ result.exit_ip || result.ip_address }} {{ result.country }} {{ result.region }} {{ result.city }} · {{ result.latency_ms ?? result.base_latency_ms ?? '—' }} ms</p>
                <data-table v-if="result.items" :columns="qualityColumns" :rows="result.items" />
            </div>
        </c-modal>`
};
