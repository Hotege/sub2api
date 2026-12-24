import { mcpAPI, userPage } from '../../api/user.js';
import { formatDateTime } from '../../format.js';

export default {
    name: 'UserMCP', mixins: [userPage],
    data: () => ({ endpoint: '', grants: [] }),
    created() { this.load(); },
    methods: {
        time: formatDateTime,
        load() {
            this.read(async opts => {
                const [config, grants] = await Promise.all([mcpAPI.config(null, opts), mcpAPI.grants(null, opts)]);
                return { endpoint: config.resource, grants: grants || [] };
            });
        },
        status(grant) {
            if (grant.revoked_at) return '已撤销';
            if (grant.invalidated) return '已失效';
            if (Date.parse(grant.expires_at) <= Date.now()) return '已过期';
            return '有效';
        },
        async revoke(grant) {
            if (!await this.$confirm(`撤销「${grant.client_name}」的访问权限？客户端需要重新授权才能连接。`)) return;
            this.run(opts => mcpAPI.revoke(grant.id, opts), () => {
                this.$toast('已撤销授权', 'success'); this.load();
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="MCP" description="管理客户端连接和已授予的访问权限。">
                <button class="c-btn" @click="load" :disabled="loading || busy">刷新</button>
            </page-header>
            <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="load" />
            <template v-else>
                <div class="c-card c-stack">
                    <h2 class="font-bold">连接地址</h2>
                    <div class="c-row"><code class="break-all">{{ endpoint }}</code><copy-button :text="endpoint" /></div>
                    <p class="c-muted">在支持 OAuth 的 MCP 客户端中添加此远程服务器，然后在浏览器中确认授权。</p>
                </div>
                <h2 class="font-bold">授权记录 · {{ grants.length }}</h2>
                <empty-state v-if="!grants.length" />
                <article v-for="g in grants" :key="g.id" class="c-card c-stack">
                    <div class="c-row"><b>{{ g.client_name || g.client_id }}</b>
                        <status-badge :label="status(g)" :status="status(g) === '有效' ? 'active' : 'inactive'" />
                        <span>{{ g.scope === 'admin' ? '管理员' : '用户' }} · {{ g.read_only ? '只读' : '读写' }}</span>
                        <button class="c-btn small danger" v-if="status(g) === '有效'" @click="revoke(g)" :disabled="busy">撤销</button>
                    </div>
                    <div class="c-muted">授权 {{ time(g.created_at) }} · 上次使用 {{ time(g.last_used_at) }} · 到期 {{ time(g.expires_at) }}</div>
                </article>
            </template>
        </section>`
};
