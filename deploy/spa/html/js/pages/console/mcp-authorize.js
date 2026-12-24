import { mcpAPI, userPage } from '../../api/user.js';

const required = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'resource'];
function parse(query) {
    const invalid = new Error('授权请求参数无效，请从客户端重新发起。');
    for (const [key, value] of Object.entries(query)) {
        if (![...required, 'state', 'scope'].includes(key) || typeof value !== 'string' || value.length > 4096) throw invalid;
    }
    if (required.some(key => !query[key]) || query.response_type !== 'code' || query.code_challenge_method !== 'S256' ||
        !/^[a-zA-Z0-9_-]{43}$/.test(query.code_challenge) || (query.scope && query.scope !== 'mcp')) throw invalid;
    return Object.freeze({ ...query });
}
function destination(value) {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) throw new Error('无效的回调地址');
    return url;
}

export default {
    name: 'MCPAuthorize', mixins: [userPage],
    data: () => ({ consent: null, request: null, scope: 'user', readOnly: true }),
    watch: { '$route.fullPath': { immediate: true, handler() { this.load(); } } },
    methods: {
        load() {
            this.actionTask?.abort();
            this.consent = this.request = null;
            this.scope = 'user'; this.readOnly = true;
            this.read(async opts => {
                const request = parse(this.$route.query);
                const consent = await mcpAPI.preview(request, opts);
                if (['client_id', 'resource', 'redirect_uri'].some(key => request[key] !== consent[key]) ||
                    consent.scope !== 'mcp' || typeof consent.client_name !== 'string') throw new Error('授权预览与客户端请求不匹配');
                destination(consent.redirect_uri);
                return { consent, request };
            });
        },
        decide(approved) {
            if (!this.request || this.loading) return;
            const expected = destination(this.consent.redirect_uri);
            const body = {
                authorization: this.request, approved,
                scope: approved && this.consoleState.user.role === 'admin' ? this.scope : 'user',
                read_only: !approved || this.readOnly
            };
            this.run(opts => mcpAPI.decide(body, opts), result => {
                const redirect = destination(result.redirect_url);
                if (redirect.origin !== expected.origin || redirect.pathname !== expected.pathname) throw new Error('回调地址与确认的地址不一致');
                location.assign(redirect.href);
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="MCP 授权确认" description="仅允许你信任的客户端访问账户。" />
            <empty-state v-if="!consent" :loading="loading" :error="error" @retry="load" />
            <div class="c-card c-stack" v-else>
                <h2 class="text-xl font-bold">{{ consent.client_name }}</h2>
                <detail-panel :items="[{label:'当前账号',value:consoleState.user.email},{label:'客户端 ID',value:consent.client_id},{label:'资源',value:consent.resource},{label:'回调地址',value:consent.redirect_uri}]" />
                <label class="c-field">访问范围<select :disabled="busy" v-model="scope"><option value="user">我的账户</option><option v-if="consoleState.user.role === 'admin'" value="admin">管理员</option></select></label>
                <label class="c-field">权限<select :disabled="busy" v-model="readOnly"><option :value="true">只读</option><option :value="false">读写</option></select></label>
                <p v-if="scope === 'admin' || !readOnly" class="c-error">{{ scope === 'admin' ? '客户端将获得管理员范围的访问权限。' : '' }}{{ !readOnly ? '客户端可以代表你修改数据。' : '' }}</p>
                <div class="c-actions"><button class="c-btn" :disabled="busy" @click="decide(false)">拒绝</button>
                    <button class="c-btn primary" :disabled="busy" @click="decide(true)">允许访问</button></div>
            </div>
        </section>`
};
