import accountsAPI from '../../api/admin/accounts.js';
import { platforms } from '../../api/admin/groups.js';

export const accountTypes = { apikey: 'API Key', oauth: 'OAuth', 'setup-token': 'Setup Token', upstream: '上游中转', bedrock: 'AWS Bedrock', service_account: 'Vertex AI' };
const providerTypes = {
    openai: ['apikey', 'oauth'], anthropic: ['apikey', 'oauth', 'setup-token', 'bedrock', 'service_account'],
    gemini: ['apikey', 'oauth', 'service_account'], antigravity: ['oauth', 'upstream'], grok: ['apikey', 'oauth']
};
const defaults = {
    anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com', gemini: 'https://generativelanguage.googleapis.com',
    grok: 'https://api.x.ai/v1', kimi: 'https://api.moonshot.cn/v1', zhipu: 'https://open.bigmodel.cn/api/paas/v4',
    deepseek: 'https://api.deepseek.com', minimax: 'https://api.minimaxi.com/v1', opencode_go: 'https://opencode.ai/zen/go/v1',
    typesafe: 'https://api.typesafe.ai', command_code: 'https://api.commandcode.ai/provider/v1',
    cline: 'https://api.cline.bot/api/v1', ollama_cloud: 'https://ollama.com/v1'
};
const quotaFields = { quota_limit: '总额度', quota_daily_limit: '日额度', quota_weekly_limit: '周额度' };

function localDate(seconds) {
    if (!seconds) return '';
    const date = new Date(seconds * 1000);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function initialCredentials(platform, type) {
    if (type === 'bedrock') return { auth_mode: 'sigv4', aws_region: 'us-east-1' };
    if (type === 'service_account') return { location: 'global', tier_id: 'vertex' };
    if (type !== 'apikey') return {};
    const credentials = { base_url: defaults[platform] || '' };
    if (!providerTypes[platform] && platform !== 'typesafe') {
        credentials.account_mode = ({ opencode_go: 'go', ollama_cloud: 'ollama_legacy' })[platform] || 'payg';
        credentials.api_protocol = 'chat_completions';
    }
    return credentials;
}

export default {
    name: 'AdminAccountForm',
    props: { account: Object, groups: Array, proxies: Array, busy: Boolean },
    emits: ['save'],
    data() {
        const a = this.account || {};
        const form = {
            name: a.name || '', notes: a.notes || '', platform: a.platform || 'openai', type: a.type || 'apikey',
            proxy_id: a.proxy_id || 0, priority: a.priority ?? 1, concurrency: a.concurrency ?? 3, rate_multiplier: a.rate_multiplier ?? 1,
            load_factor: a.load_factor ?? '', group_ids: [...(a.group_ids || a.groups?.map(g => g.id) || [])],
            auto_pause_on_expired: a.auto_pause_on_expired ?? true, expires_at: localDate(a.expires_at)
        };
        const credentials = a.id ? { ...a.credentials } : initialCredentials(form.platform, form.type);
        const quota = Object.fromEntries(Object.keys(quotaFields).map(k => [k, a[k] ?? a.extra?.[k] ?? '']));
        return {
            form, original: { ...form, group_ids: [...form.group_ids] }, platforms, accountTypes, credentials,
            quota, quotaFields, originalQuota: { ...quota }, mappings: Object.entries(credentials.model_mapping || {}),
            auth: null, callback: '', token: null, oauthType: credentials.oauth_type || 'code_assist', project: credentials.project_id || '',
            working: false, error: '', controller: new AbortController()
        };
    },
    computed: {
        types() { return this.account ? [this.account.type] : providerTypes[this.form.platform] || ['apikey']; },
        provider() { return this.form.type === 'setup-token' ? this.form.type : this.form.platform; },
        oauth() { return ['oauth', 'setup-token'].includes(this.form.type); },
        keyType() { return ['apikey', 'upstream'].includes(this.form.type); },
        keyRequired() { return !this.account || this.credentials.base_url !== this.account.credentials?.base_url; },
        authParams() {
            const params = {};
            if (this.form.proxy_id) params.proxy_id = this.form.proxy_id;
            if (this.form.platform === 'gemini') {
                params.oauth_type = this.oauthType;
                if (this.project) params.project_id = this.project;
            }
            return params;
        }
    },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        clearAuth() { this.auth = this.token = null; this.callback = this.error = ''; },
        changeType(platformChanged) {
            if (platformChanged) {
                this.form.type = this.types[0];
                this.form.group_ids = [];
            }
            this.clearAuth();
            this.credentials = initialCredentials(this.form.platform, this.form.type);
            this.mappings = [];
        },
        async authorize(exchange) {
            if (this.working) return;
            this.working = true;
            this.error = '';
            const options = { signal: this.controller.signal };
            try {
                if (!exchange) {
                    this.clearAuth();
                    const auth = await accountsAPI.authorize(this.provider, this.authParams, options);
                    const url = new URL(auth.auth_url);
                    if (url.protocol !== 'https:' || !auth.session_id) throw new Error('授权地址无效');
                    this.auth = { url: url.href, id: auth.session_id, state: auth.state || url.searchParams.get('state') };
                    return;
                }
                let code = this.callback;
                if (/^https?:\/\//i.test(code)) {
                    const query = new URL(code).searchParams;
                    if (this.auth.state && query.get('state') !== this.auth.state) throw new Error('授权状态不一致，请使用本次授权的回调地址');
                    code = query.get('code');
                }
                if (!code) throw new Error('请填写授权码或授权后的完整回调地址');
                const token = await accountsAPI.exchange(this.provider, { ...this.authParams, code, session_id: this.auth.id, state: this.auth.state || undefined }, options);
                if (!token?.access_token) throw new Error('授权未返回有效令牌');
                this.token = token;
                this.auth = null;
                this.callback = '';
            } catch (e) {
                if (e.name !== 'AbortError') this.error = e.message;
            } finally { this.working = false; }
        },
        submit() {
            this.error = '';
            const body = { ...this.form };
            const credentials = { ...this.credentials };
            const extra = { ...this.account?.extra };
            if (this.account) {
                for (const field of Object.keys(body)) if (JSON.stringify(body[field]) === JSON.stringify(this.original[field])) delete body[field];
            } else if (!body.proxy_id) delete body.proxy_id;
            if ('expires_at' in body) body.expires_at = body.expires_at ? Math.floor(new Date(body.expires_at).getTime() / 1000) : 0;
            if (body.load_factor === '') body.load_factor = this.account ? 0 : undefined;
            if (this.oauth && !this.account?.parent_account_id) {
                if (this.auth || (!this.account && !this.token)) { this.error = '请先完成平台授权'; return; }
                if (this.token) {
                    for (const key of ['access_token', 'refresh_token', 'id_token', 'token_type', 'expires_at', 'scope', 'client_id', 'email', 'project_id', 'oauth_type', 'tier_id', 'plan_type', 'organization_id', 'chatgpt_account_id', 'chatgpt_user_id', 'subscription_expires_at', 'org_uuid', 'account_uuid', 'team_id', 'sub', 'subscription_tier', 'entitlement_status']) {
                        if (this.token[key]) credentials[key] = this.token[key];
                    }
                    Object.assign(extra, this.token.extra || {});
                    for (const key of ['email', 'name', 'privacy_mode', 'org_uuid', 'account_uuid']) if (this.token[key]) extra[key] = this.token[key];
                }
            }
            if (this.form.type === 'service_account' && credentials.service_account_json) {
                try {
                    const data = JSON.parse(credentials.service_account_json);
                    if (!data.client_email || !data.private_key || !data.project_id) throw new Error();
                    credentials.project_id = data.project_id;
                    credentials.client_email = data.client_email;
                } catch { this.error = '服务账号文件须包含 client_email、private_key、project_id'; return; }
            }
            if (this.keyType) {
                for (const [field, value] of Object.entries(this.quota)) {
                    if (value === this.originalQuota[field]) continue;
                    if (value === '') delete extra[field]; else extra[field] = value;
                }
            }
            if (this.mappings.length || credentials.model_mapping) {
                const mapping = Object.fromEntries(this.mappings);
                if (Object.keys(mapping).length !== this.mappings.length) { this.error = '映射中存在重复的请求模型'; return; }
                credentials.model_mapping = mapping;
            }
            // Credentials are redacted on GET. Omission, not an empty string, preserves secrets on PUT.
            for (const key of ['api_key', 'aws_secret_access_key', 'aws_session_token', 'service_account_json']) if (!credentials[key]) delete credentials[key];
            if (!this.account || JSON.stringify(credentials) !== JSON.stringify(this.account.credentials || {})) body.credentials = credentials;
            if (JSON.stringify(extra) !== JSON.stringify(this.account?.extra || {})) body.extra = extra;
            this.$emit('save', body);
        }
    },
    template: `
        <form class="c-stack" @submit.prevent="submit" autocomplete="off">
            <fieldset class="c-form" :disabled="busy || working">
                <label class="c-field c-wide">账号名称<input v-model.trim="form.name" required></label>
                <label class="c-field">平台<select v-model="form.platform" :disabled="!!account" @change="changeType(true)"><option v-for="(name,id) in platforms" :value="id">{{ name }}</option></select></label>
                <label class="c-field">接入方式<select v-model="form.type" :disabled="!!account" @change="changeType(false)"><option v-for="id in types" :value="id">{{ accountTypes[id] }}</option></select></label>
                <label class="c-field c-wide" v-if="!account?.parent_account_id">出口代理<select v-model="form.proxy_id" @change="clearAuth"><option :value="0">直连</option><option v-if="form.proxy_id && !proxies.some(p=>p.id===form.proxy_id)" :value="form.proxy_id">原代理 #{{ form.proxy_id }}</option><option v-for="p in proxies" :value="p.id">{{ p.name }} · {{ p.host }}:{{ p.port }}</option></select></label>
                <div v-if="oauth && !account?.parent_account_id" class="c-wide c-card c-stack">
                    <template v-if="form.platform==='gemini'">
                        <label class="c-field">授权方式<select v-model="oauthType" @change="clearAuth"><option value="code_assist">Code Assist</option><option value="ai_studio">AI Studio</option><option value="google_one">Google One</option></select></label>
                        <label class="c-field">项目 ID<input v-model.trim="project" @input="clearAuth"></label>
                    </template>
                    <p v-if="token">已完成授权，保存后生效。</p>
                    <button class="c-btn" type="button" @click="authorize(false)">{{ working ? '请稍候…' : account || token || auth ? '重新发起授权' : '生成授权链接' }}</button>
                    <template v-if="auth">
                        <a class="c-btn" :href="auth.url" target="_blank" rel="noopener noreferrer">打开授权页面 ↗</a>
                        <label class="c-field">回调地址或授权码<input type="password" v-model.trim="callback" autocomplete="new-password"></label>
                        <button class="c-btn" type="button" @click="authorize(true)" :disabled="!callback">验证授权</button>
                    </template>
                </div>
                <template v-if="keyType">
                    <label class="c-field c-wide">上游地址<input type="url" v-model.trim="credentials.base_url" required></label>
                    <p v-if="account && keyRequired" class="c-muted c-wide">更改上游地址时必须填写新密钥。</p>
                </template>
                <template v-if="form.type==='bedrock'">
                    <label class="c-field">AWS 区域<input v-model.trim="credentials.aws_region" required></label>
                    <label class="c-field">认证<select v-model="credentials.auth_mode" :disabled="!!account"><option value="sigv4">SigV4</option><option value="apikey">API Key</option></select></label>
                    <template v-if="credentials.auth_mode==='sigv4'">
                        <label class="c-field">Access Key ID<input v-model.trim="credentials.aws_access_key_id" required></label>
                        <label class="c-field">Secret Access Key<input type="password" autocomplete="new-password" v-model.trim="credentials.aws_secret_access_key" :required="!account"></label>
                        <label class="c-field c-wide">Session Token（可选）<input type="password" autocomplete="new-password" v-model.trim="credentials.aws_session_token"></label>
                    </template>
                </template>
                <template v-if="form.type==='service_account'">
                    <label class="c-field">区域<input v-model.trim="credentials.location" required></label>
                    <label class="c-field" v-if="form.platform==='gemini'"><input type="checkbox" v-model="credentials.auth_mode" true-value="apikey" false-value="" :disabled="!!account"> 使用 Vertex API Key</label>
                    <label v-if="credentials.auth_mode==='apikey'" class="c-field">项目 ID<input v-model.trim="credentials.project_id"></label>
                    <label v-else class="c-field c-wide">服务账号凭证（JSON）<input type="password" autocomplete="new-password" v-model.trim="credentials.service_account_json" :required="!account"></label>
                </template>
                <label v-if="keyType || credentials.auth_mode==='apikey'" class="c-field c-wide">API Key<input type="password" autocomplete="new-password" :placeholder="keyRequired ? '输入新密钥' : '留空保留现有密钥'" v-model.trim="credentials.api_key" :required="keyRequired"></label>
                <label class="c-field">并发上限<input type="number" min="1" v-model.number="form.concurrency" required></label>
                <label class="c-field">优先级<input type="number" min="0" v-model.number="form.priority" required></label>
                <label class="c-field">成本倍率<input type="number" min="0" step="any" v-model.number="form.rate_multiplier" required></label>
                <label class="c-field">负载因子<input type="number" min="1" v-model.number="form.load_factor" placeholder="跟随并发"></label>
                <label class="c-field">到期时间<input type="datetime-local" v-model="form.expires_at"></label>
                <label><input type="checkbox" v-model="form.auto_pause_on_expired"> 到期自动暂停</label>
                <div class="c-wide c-stack" v-if="groups.length"><strong>关联分组</strong><div class="c-row" style="max-height:12rem;overflow:auto">
                    <label v-for="g in groups" :key="g.id"><input type="checkbox" v-model="form.group_ids" :value="g.id"> {{ g.name }} · {{ g.platform }}</label>
                </div></div>
                <details v-if="keyType" class="c-wide c-card"><summary>额度限制（USD）</summary>
                    <div class="c-form"><label class="c-field" v-for="(title,key) in quotaFields">{{ title }}<input type="number" step="any" min="0" v-model.number="quota[key]" placeholder="不限"></label></div>
                </details>
                <details class="c-wide c-card"><summary>模型映射 · {{ mappings.length }}</summary>
                    <div class="c-stack"><div class="c-row" v-for="(pair,index) in mappings" :key="index">
                        <input v-model.trim="pair[0]" placeholder="请求模型" required> → <input v-model.trim="pair[1]" placeholder="上游模型" required>
                        <button class="c-btn small" type="button" @click="mappings.splice(index,1)">移除</button>
                    </div><button class="c-btn small" type="button" @click="mappings.push(['',''])">添加映射</button></div>
                </details>
                <label class="c-field c-wide">备注<textarea rows="2" v-model.trim="form.notes"></textarea></label>
            </fieldset>
            <p v-if="error" class="c-error" role="alert">{{ error }}</p>
            <button type="submit" class="c-btn primary" :disabled="busy || working">{{ busy ? '提交中…' : account ? '保存修改' : '创建账号' }}</button>
        </form>`
};
