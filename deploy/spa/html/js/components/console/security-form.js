import { securityAPI, userPage } from '../../api/user.js';
import { formatDateTime } from '../../format.js';

// Match the native frontend's WebAuthn JSON representation on browsers that
// don't yet provide parseCreationOptionsFromJSON() and credential.toJSON().
function fromBase64URL(value) {
    const raw = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
    return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}
function toBase64URL(buffer) {
    let raw = '';
    for (const byte of new Uint8Array(buffer)) raw += String.fromCharCode(byte);
    return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
async function createCredential(options, signal) {
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON?.(options) ?? {
        ...options, challenge: fromBase64URL(options.challenge),
        user: { ...options.user, id: fromBase64URL(options.user.id) },
        excludeCredentials: (options.excludeCredentials || []).map(k => ({ ...k, id: fromBase64URL(k.id) }))
    };
    const key = await navigator.credentials.create({ publicKey, signal });
    if (!key) throw new Error('已取消通行密钥注册');
    return key.toJSON?.() ?? {
        id: key.id, rawId: toBase64URL(key.rawId), type: key.type,
        authenticatorAttachment: key.authenticatorAttachment, clientExtensionResults: key.getClientExtensionResults(),
        response: {
            attestationObject: toBase64URL(key.response.attestationObject), clientDataJSON: toBase64URL(key.response.clientDataJSON),
            transports: key.response.getTransports?.() || []
        }
    };
}

export default {
    name: 'SecurityForm', mixins: [userPage],
    data: () => ({
        totp: {}, method: '', proof: '', code: '', setup: null, keys: [], editing: null,
        supported: Boolean(window.PublicKeyCredential && navigator.credentials)
    }),
    computed: {
        passkeysEnabled() { return this.consoleState.settings.passkey_enabled; }
    },
    created() { this.load(); },
    methods: {
        time: formatDateTime,
        load() {
            return this.read(async opts => {
                const [totp, keys] = await Promise.all([
                    securityAPI.status(null, opts), this.passkeysEnabled ? securityAPI.passkeys(null, opts) : []
                ]);
                return { totp, keys: keys || [] };
            });
        },
        open() {
            this.run(opts => securityAPI.verification(null, opts), result => { this.method = result.method; });
        },
        close() { this.setup = null; this.code = this.method = this.proof = ''; this.editing = null; },
        done() { this.close(); this.$toast('安全设置已更新', 'success'); return this.load(); },
        send() {
            this.run(opts => securityAPI.sendCode(undefined, opts), () => this.$toast('验证码已发送', 'success'));
        },
        async verify() {
            const proof = this.method === 'email' ? { email_code: this.proof } : { password: this.proof };
            if (this.totp.enabled) {
                if (!await this.$confirm('关闭双因素认证后，登录将不再需要动态验证码。确认关闭？')) return;
                return this.run(opts => securityAPI.disable(proof, opts), this.done);
            }
            if (this.setup) {
                return this.run(opts => securityAPI.enable({ totp_code: this.code, setup_token: this.setup.setup_token }, opts), this.done);
            }
            this.run(opts => securityAPI.setup(proof, opts), result => { this.proof = ''; this.setup = result; });
        },
        edit(mode, key) { this.editing = { mode, id: key?.id, name: key?.name || '', password: '' }; },
        save() {
            const { mode, id, name, password } = this.editing;
            this.run(async opts => {
                if (mode === '删除') return securityAPI.remove(id, password, opts);
                if (mode === '重命名') return securityAPI.rename(id, name, opts);
                const { options, session_token } = await securityAPI.begin({ password }, opts);
                const credential = await createCredential(options.publicKey, opts.signal);
                return securityAPI.finish({ name, session_token, credential }, opts);
            }, this.done);
        }
    },
    template: `
        <div class="c-stack">
            <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="load" />
            <template v-else>
                <section class="c-card c-stack">
                    <div class="c-row"><h2 class="font-bold">双因素认证</h2><status-badge :status="totp.enabled ? 'active' : 'inactive'" :label="totp.enabled ? '已开启' : '未开启'" /></div>
                    <p class="c-muted" v-if="totp.enabled_at">启用时间 {{ time(totp.enabled_at * 1000) }}</p>
                    <div v-if="totp.feature_enabled || totp.enabled"><button class="c-btn" :disabled="busy" @click="open">{{ totp.enabled ? '关闭' : '设置' }}双因素认证</button></div>
                    <p v-else class="c-muted">站点尚未启用此功能。</p>
                </section>
                <section class="c-card c-stack" v-if="passkeysEnabled">
                    <div class="c-row"><h2 class="font-bold">通行密钥</h2>
                        <button class="c-btn small" :disabled="busy || !supported" @click="edit('添加')">添加通行密钥</button></div>
                    <p v-if="!supported" class="c-muted">请使用支持 WebAuthn 的浏览器并通过 HTTPS 访问。</p>
                    <p v-else-if="!keys.length" class="c-muted">尚未添加通行密钥。</p>
                    <div class="c-row" v-for="key in keys" :key="key.id">
                        <b>{{ key.name }}</b><span>上次使用 {{ time(key.last_used_at) }}</span>
                        <button class="c-btn small" @click="edit('重命名', key)">重命名</button>
                        <button class="c-btn small danger" @click="edit('删除', key)">删除</button>
                    </div>
                </section>
            </template>
            <c-modal v-if="method" :title="totp.enabled ? '关闭双因素认证' : '开启双因素认证'" :busy="busy" @close="close">
                <form class="c-stack" @submit.prevent="verify">
                    <template v-if="setup">
                        <p>在验证器中手动添加此密钥，选择基于时间的验证码。请勿与他人分享。</p>
                        <div class="c-row"><code class="break-all">{{ setup.secret }}</code><copy-button :text="setup.secret" /></div>
                        <label class="c-field">动态验证码<input autofocus required pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" v-model.trim="code"></label>
                    </template>
                    <template v-else-if="method === 'email'">
                        <label class="c-field">邮箱验证码<input required v-model.trim="proof" autocomplete="one-time-code"></label>
                        <button type="button" class="c-btn" :disabled="busy" @click="send">发送验证码</button>
                    </template>
                    <label class="c-field" v-else>当前密码<input type="password" required v-model="proof" autocomplete="current-password"></label>
                    <button class="c-btn primary" :disabled="busy">{{ totp.enabled ? '确认关闭' : setup ? '验证并启用' : '下一步' }}</button>
                </form>
            </c-modal>
            <c-modal v-if="editing" :title="editing.mode + '通行密钥'" :busy="busy" @close="close">
                <form class="c-stack" @submit.prevent="save">
                    <p v-if="editing.mode === '删除'">确认永久删除「{{ editing.name }}」？此密钥将无法继续登录。</p>
                    <label v-else class="c-field">名称<input required v-model.trim="editing.name" maxlength="64"></label>
                    <label v-if="editing.mode !== '重命名'" class="c-field">当前密码<input type="password" required autocomplete="current-password" v-model="editing.password"></label>
                    <button class="c-btn" :class="editing.mode === '删除' ? 'danger' : 'primary'" :disabled="busy">确认{{ editing.mode }}</button>
                </form>
            </c-modal>
        </div>`
};
