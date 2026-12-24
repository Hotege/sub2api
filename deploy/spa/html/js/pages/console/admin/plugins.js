import { plugins, resourceActions } from '../../../api/admin/resources.js';

export default {
    name: 'AdminPlugins',
    mixins: [resourceActions],
    data: () => ({
        plugins, current: {}, rollout: 100, accept: false, session: null, height: 640,
        pending: new Map(), frameLoaded: false, result: null,
        states: { enabled: '运行中', disabled: '停用', starting: '启动中', error: '错误', incompatible: '不兼容' },
        columns: [{ key: 'name', label: '插件' }, { key: 'signature_status', label: '签名' },
            { key: 'compatibility', label: '兼容性' }, { key: 'state', label: '运行状态' }, { key: 'bindings', label: '已启用能力' }]
    }),
    mounted() { window.addEventListener('message', this.receive); },
    beforeUnmount() {
        window.removeEventListener('message', this.receive);
        this.closeSession();
    },
    methods: {
        upload(event) {
            const file = event.target.files[0];
            event.target.value = '';
            if (file) this.run(async options => {
                await plugins.upload(file, options);
                this.done('已安装插件');
            }, `确认安装 ${file.name}？只应安装来自可信来源的插件包。`);
        },
        prepare(row) {
            this.current = row;
            this.accept = false;
            this.rollout = row.bindings?.find(b => b.capability === 'openai.oauth.outbound_transport.v1')?.rollout_percent || 100;
            this.dialog = 'enable';
        },
        enable() {
            this.run(async options => {
                await plugins.enable(this.current.id, { rollout_percent: this.rollout, accept_untested: this.accept }, options);
                this.done('插件已启用');
            }, `确认启用插件并应用到 ${this.rollout}% 的流量？`);
        },
        disable(row) {
            this.run(async options => {
                await plugins.disable(row.id, options);
                this.done('插件已停用');
            }, `确定停用「${row.name}」？`);
        },
        inspect(row, test) {
            this.run(async options => {
                this.current = row;
                this.result = await (test ? plugins.test(row.id, options) : plugins.status(row.id, options));
                this.dialog = 'status';
            });
        },
        configure(row) {
            this.run(async options => {
                const session = await plugins.session(row.id, options);
                const url = new URL(session.url, window.location.origin);
                if (!session.bridge_token || url.origin !== window.location.origin || !/^\/api\/v1\/plugin-ui\/[^/]+\/index\.html$/.test(url.pathname)) {
                    throw new Error('插件配置会话无效');
                }
                this.current = row;
                this.session = session;
                this.height = 640;
                this.dialog = 'config';
            });
        },
        closeSession() {
            this.dialog = '';
            this.session = null;
            this.frameLoaded = false;
            for (const controller of this.pending.values()) controller.abort();
            this.pending.clear();
        },
        onLoad() {
            // Don't post a pending response to a different document after iframe navigation.
            if (this.frameLoaded) this.closeSession();
            else this.frameLoaded = true;
        },
        async receive(event) {
            const session = this.session;
            const source = this.$refs.plugin?.contentWindow;
            const data = event.data;
            if (!source || !session || event.origin !== 'null' || event.source !== source ||
                data?.source !== 'sub2api-plugin-ui' || data.bridge_token !== session.bridge_token) return;
            if (data.type === 'ui.resize' && Number.isFinite(data.height)) this.height = Math.max(480, Math.min(960, data.height));
            if (data.type === 'ui.notify' && typeof data.message === 'string') {
                this.$toast(`${this.current.name} · ${data.message.slice(0, 500)}`, data.level === 'error' ? 'error' : 'success');
            }
            const key = typeof data.request_id === 'string' ? data.request_id.trim() : '';
            if (!['config.load', 'config.save', 'config.test', 'plugin.status'].includes(data.type) ||
                !key || key.length > 256 || this.pending.has(key) || this.pending.size >= 6) return;
            const controller = new AbortController();
            this.pending.set(key, controller);
            const timeout = setTimeout(() => controller.abort(), 30000);
            const options = { signal: controller.signal };
            const id = this.current.id;
            let reply;
            try {
                if (data.type === 'config.load') reply = { ok: true, config: await plugins.config(id, options) };
                if (data.type === 'config.save') {
                    if (!data.config || typeof data.config !== 'object' || Array.isArray(data.config)) throw new Error('插件配置格式错误');
                    reply = { ok: true, config: await plugins.save(id, data.config, options) };
                }
                if (data.type === 'config.test') {
                    const result = await plugins.test(id, options);
                    reply = { ok: result.success, result };
                }
                if (data.type === 'plugin.status') reply = { ok: true, result: await plugins.status(id, options) };
            } catch (error) {
                reply = { ok: false, error: error.message };
            } finally {
                clearTimeout(timeout);
                if (this.pending.get(key) === controller) this.pending.delete(key);
            }
            // Sandboxed frames have opaque origins. Restrict replies by source, session and request.
            if (this.session !== session || this.$refs.plugin?.contentWindow !== source || controller.signal.aborted) return;
            source.postMessage({ source: 'sub2api-plugin-host', bridge_token: session.bridge_token,
                type: data.type + '.result', request_id: key, ...reply }, '*');
        }
    },
    template: `
        <resource-page ref="list" title="插件管理" description="安装可信插件，检查签名与运行状态，配置灰度流量。" :load="plugins.list" :columns="columns">
            <template #actions>
                <input type="file" ref="uploadFile" hidden accept=".s2plugin,application/zip" @change="upload">
                <button class="c-btn primary" :disabled="busy" @click="$refs.uploadFile.click()">安装插件</button>
            </template>
            <template #cell-name="{row}"><strong>{{ row.name }} · {{ row.version }}</strong><p>{{ row.author }}</p><p class="c-muted">{{ row.description }}</p></template>
            <template #cell-signature_status="{value}">{{ value==='trusted' ? '可信' : '未签名' }}</template>
            <template #cell-compatibility="{value}">{{ !value?.compatible ? '不兼容' : value.tested ? '已验证' : '未验证' }}<p class="c-muted">{{ value?.message }}</p></template>
            <template #cell-state="{row}"><status-badge :status="row.state" :label="states[row.state]" /><p>{{ row.last_error || row.runtime_message }}</p></template>
            <template #cell-bindings="{row}"><p v-for="item in (row.bindings||[]).filter(b=>b.enabled)" :key="item.id">{{ item.platform }} / {{ item.account_type }} · {{ item.rollout_percent }}%</p></template>
            <template #row-actions="{row}">
                <button class="c-btn small" :disabled="busy" @click="configure(row)">配置</button>
                <button class="c-btn small" :disabled="busy" @click="inspect(row,false)">状态</button>
                <button class="c-btn small" :disabled="busy" @click="inspect(row,true)">测试</button>
                <button class="c-btn small" :disabled="busy || !row.compatibility?.compatible" @click="prepare(row)">{{ row.state==='enabled'?'调整流量':'启用' }}</button>
                <button v-if="row.state!=='disabled'" class="c-btn small" :disabled="busy" @click="disable(row)">停用</button>
                <button class="c-btn small danger" :disabled="busy || row.state==='enabled'" @click="removeItem(plugins,row)">卸载</button>
            </template>
        </resource-page>
        <c-modal v-if="dialog==='enable'" :title="'启用 · '+current.name" @close="!busy && (dialog='')">
            <form class="c-stack" @submit.prevent="enable">
                <label class="c-field">流量比例 (%)<input type="number" required min="1" max="100" v-model.number="rollout"></label>
                <label v-if="!current.compatibility?.tested"><input type="checkbox" v-model="accept" required> 此版本未经验证，仍然启用</label>
                <p class="c-error" v-if="current.signature_status!=='trusted'">该插件未签名，请仔细检查来源。</p>
                <button class="c-btn primary" :disabled="busy">应用</button>
            </form>
        </c-modal>
        <c-modal v-if="dialog==='status'" :title="current.name" @close="dialog=''">
            <strong>{{ (result.success ?? result.healthy) ? '正常' : '异常' }}</strong> {{ result.message }}
            <p v-if="result.latency_ms!=null">耗时 {{ result.latency_ms }} ms</p>
        </c-modal>
        <c-modal v-if="dialog==='config'" wide :title="'配置 · '+current.name" @close="closeSession">
            <iframe ref="plugin" :title="current.name" :src="session.url" sandbox="allow-scripts" referrerpolicy="no-referrer" :height="height" class="w-full" @load="onLoad"></iframe>
        </c-modal>`
};
