import { userAPI, userPage } from '../../api/user.js';
import { formatDateTime, formatMoney } from '../../format.js';
import SecurityForm from '../../components/console/security-form.js';

const bindingSession = 'spa:profile-binding';
const providers = { linuxdo: 'Linux DO', oidc: 'OIDC', dingtalk: '钉钉', wechat: '微信' };
export default {
    name: 'UserProfile', mixins: [userPage], components: { SecurityForm },
    data: () => ({
        tab: 'account', username: '', avatar: '', enabled: false, threshold: 0,
        oldPassword: '', newPassword: '', repeat: '', email: '', code: '', password: '', pending: ''
    }),
    computed: {
        user() { return this.consoleState.user; },
        settings() { return this.consoleState.settings; },
        tabs() {
            const tabs = [{ label: '基本信息', value: 'account' }, { label: '登录绑定', value: 'binding' }, { label: '账户安全', value: 'security' }];
            if (this.settings.balance_low_notify_enabled) tabs.push({ label: '余额提醒', value: 'notify' });
            return tabs;
        },
        identities() {
            return Object.entries(providers).map(([provider, name]) => ({
                provider, name: provider === 'oidc' ? this.settings.oidc_oauth_provider_name || name : name,
                enabled: this.settings[provider + '_oauth_enabled'], info: this.user.auth_bindings?.[provider]
            })).filter(row => row.info?.bound || row.enabled);
        },
        binding() { return this.tab === 'binding'; }
    },
    watch: {
        user: { immediate: true, handler(user) {
            this.username = user?.username || '';
            this.avatar = user?.avatar_url || '';
            this.enabled = user?.balance_notify_enabled ?? true;
            this.threshold = user?.balance_notify_threshold || 0;
        } },
        tab() { this.clear(); }
    },
    mounted() {
        const provider = this.$route.query.bind_callback;
        if (!Object.hasOwn(providers, provider) || typeof provider !== 'string') return;
        this.tab = 'binding';
        const error = new URLSearchParams(this.$route.hash.slice(1)).get('error') || this.$route.query.error;
        this.$router.replace('/console/profile');
        try {
            const session = JSON.parse(sessionStorage.getItem(bindingSession) || 'null');
            sessionStorage.removeItem(bindingSession);
            if (error || session?.provider !== provider || session.user !== this.user.id || session.expires < Date.now()) {
                throw new Error('账号绑定已取消或过期，请重新发起。');
            }
            this.pending = provider;
        } catch (e) { this.$toast(e.message, 'error'); }
    },
    methods: {
        providersName: provider => providers[provider], time: formatDateTime, money: formatMoney,
        clear() { this.email = this.code = this.password = this.oldPassword = this.newPassword = this.repeat = ''; },
        saved() {
            this.clear();
            this.$toast('已保存', 'success');
            return this.consoleState.refreshProfile();
        },
        update() {
            const body = this.tab === 'notify' ? { balance_notify_enabled: this.enabled, balance_notify_threshold: Number(this.threshold) }
                : { username: this.username, ...(this.avatar !== (this.user.avatar_url || '') ? { avatar_url: this.avatar } : {}) };
            this.run(opts => userAPI.update(body, opts), this.saved);
        },
        changePassword() {
            if (this.repeat !== this.newPassword) return this.$toast('两次新密码不一致', 'error');
            this.run(opts => userAPI.changePassword({ old_password: this.oldPassword, new_password: this.newPassword }, opts), () => {
                this.clear(); this.$toast('密码已修改', 'success');
            });
        },
        sendCode() {
            const send = this.binding ? userAPI.bindCode : userAPI.notifyCode;
            this.run(opts => send({ email: this.email }, opts), () => this.$toast('验证码已发送', 'success'));
        },
        verify() {
            this.run(opts => this.binding
                ? userAPI.bindEmail({ email: this.email, verify_code: this.code, password: this.password }, opts)
                : userAPI.verifyEmail({ email: this.email, code: this.code }, opts), this.saved);
        },
        toggle(entry) {
            this.run(opts => userAPI.toggleEmail({ email: entry.email, disabled: !entry.disabled }, opts), this.saved);
        },
        async remove(email) {
            if (await this.$confirm(`移除通知邮箱 ${email}？`)) this.run(opts => userAPI.removeEmail(email, opts), this.saved);
        },
        async unbind(row) {
            if (await this.$confirm(`确认解除 ${row.name} 绑定？解绑后无法再使用该账号登录。`)) {
                this.run(opts => userAPI.unbind(row.provider, opts), this.saved);
            }
        },
        startBinding(provider) {
            this.run(async opts => {
                const result = await userAPI.bindStart({ provider, redirect_to: '/console/profile' }, opts);
                const url = new URL(result.authorize_url, location.origin);
                if (url.origin !== location.origin || url.pathname !== `/api/v1/auth/oauth/${provider}/bind/start`) throw new Error('无效的绑定地址');
                if (provider === 'wechat') {
                    const mode = /MicroMessenger/i.test(navigator.userAgent) ? 'mp' : 'open';
                    if (this.settings[`wechat_oauth_${mode}_enabled`] === false) throw new Error('当前浏览器不支持站点设置的微信绑定方式');
                    url.searchParams.set('mode', mode);
                }
                await userAPI.bindToken(undefined, opts);
                return url;
            }, url => {
                sessionStorage.setItem(bindingSession, JSON.stringify({ provider, user: this.user.id, expires: Date.now() + 600000 }));
                location.assign(url.href);
            });
        },
        completeBinding() {
            this.run(async opts => {
                const result = await userAPI.bindExchange({ adopt_avatar: false, adopt_display_name: false }, { ...opts, auth: false });
                if (result?.error || result?.access_token || result?.requires_2fa) throw new Error('未完成本次绑定，请重新发起。');
            }, async () => {
                const provider = this.pending;
                this.pending = '';
                await this.consoleState.refreshProfile();
                if (!this.user.auth_bindings?.[provider]?.bound) throw new Error('请刷新页面确认绑定状态');
                this.$toast('已完成绑定', 'success');
            });
        }
    },
    template: `
        <section class="c-stack">
            <page-header title="个人资料" :description="user.email + ' · ID ' + user.id" />
            <c-tabs :model-value="tab" :items="tabs" @change="!busy && (tab=$event)" />
            <template v-if="tab === 'account'">
                <section class="c-card c-stack">
                    <div class="c-row"><img v-if="user.avatar_url" :src="user.avatar_url" referrerpolicy="no-referrer" alt="头像" width="64" height="64" class="border-2 border-current">
                        <div><h2 class="text-xl font-bold">{{ user.username || user.email }}</h2><p class="c-muted">注册于 {{ time(user.created_at) }}</p></div></div>
                    <div class="c-row"><b>{{ '$' + money(user.balance) }}</b> · 并发 {{ user.concurrency }} · RPM {{ user.rpm_limit || '不限' }}</div>
                </section>
                <form class="c-card c-stack" @submit.prevent="update">
                    <label class="c-field">用户名<input required v-model.trim="username" maxlength="64"></label>
                    <label class="c-field">头像地址<input type="url" v-model.trim="avatar" placeholder="https://…，留空删除头像"></label>
                    <div><button class="c-btn primary" :disabled="busy || !username">保存资料</button></div>
                </form>
                <p v-if="settings.contact_info" class="c-card whitespace-pre-wrap">联系支持：{{ settings.contact_info }}</p>
            </template>
            <template v-else-if="tab === 'security'">
                <form class="c-card c-stack" @submit.prevent="changePassword">
                    <h2 class="font-bold">修改密码</h2>
                    <label class="c-field">当前密码<input required type="password" v-model="oldPassword" autocomplete="current-password"></label>
                    <label class="c-field">新密码<input type="password" required minlength="6" v-model="newPassword" autocomplete="new-password"></label>
                    <label class="c-field">确认新密码<input type="password" required minlength="6" v-model="repeat" autocomplete="new-password"></label>
                    <div><button class="c-btn primary" :disabled="busy">修改密码</button></div>
                </form>
                <security-form />
            </template>
            <template v-else>
                <section class="c-card c-stack" v-if="binding">
                    <h2 class="font-bold">登录方式</h2>
                    <p>邮箱 · {{ user.email_bound ? user.email : '尚未绑定' }}</p>
                    <div v-for="row in identities" :key="row.provider" class="c-row">
                        <b>{{ row.name }}</b><span>{{ row.info?.bound ? row.info.display_name || row.info.subject_hint || '已绑定' : '未绑定' }}</span>
                        <button class="c-btn small danger" v-if="row.info?.can_unbind" :disabled="busy" @click="unbind(row)">解绑</button>
                        <button class="c-btn small" v-else-if="row.enabled && row.info?.can_bind" :disabled="busy" @click="startBinding(row.provider)">绑定</button>
                    </div>
                </section>
                <template v-else>
                    <form class="c-card c-stack" @submit.prevent="update">
                        <label><input type="checkbox" v-model="enabled"> 余额低于阈值时通知我</label>
                        <label class="c-field">提醒阈值 ($)<input type="number" min="0" step="any" v-model.number="threshold" :placeholder="'0 表示默认阈值 ' + settings.balance_low_notify_threshold"></label>
                        <p class="c-muted">0 表示使用系统默认阈值 {{ '$' + money(settings.balance_low_notify_threshold) }}。</p>
                        <div><button class="c-btn primary" :disabled="busy">保存提醒设置</button></div>
                    </form>
                    <div v-for="entry in user.balance_notify_extra_emails" :key="entry.email" class="c-card c-row">
                        {{ entry.email || user.email }}
                        <button class="c-btn small" v-if="!entry.verified" :disabled="busy" @click="email=entry.email; sendCode()">发送验证</button>
                        <button class="c-btn small" v-else :disabled="busy" @click="toggle(entry)">{{ entry.disabled ? '启用' : '停用' }}</button>
                        <button class="c-btn small danger" v-if="entry.email && entry.email !== user.email" :disabled="busy" @click="remove(entry.email)">移除</button>
                    </div>
                </template>
                <form v-if="!binding || !user.email_bound" class="c-card c-stack" @submit.prevent="verify">
                    <h2 class="font-bold">{{ binding ? '绑定登录邮箱' : '添加通知邮箱' }}</h2>
                    <label class="c-field">邮箱<input type="email" required v-model.trim="email"></label>
                    <div class="c-row"><input v-model.trim="code" required placeholder="邮箱验证码" autocomplete="one-time-code">
                        <button type="button" class="c-btn" :disabled="busy || !email" @click="sendCode">发送验证码</button></div>
                    <label v-if="binding" class="c-field">设置密码<input type="password" autocomplete="new-password" required minlength="6" v-model="password"></label>
                    <div><button class="c-btn primary" :disabled="busy">确认绑定</button></div>
                </form>
            </template>
            <c-modal v-if="pending" title="确认账号绑定" :busy="busy" @close="pending=''">
                <p>将 {{ providersName(pending) }} 绑定到当前账号 {{ user.email }}，保留原头像和昵称？</p>
                <template #footer><button class="c-btn primary" :disabled="busy" @click="completeBinding">确认绑定</button></template>
            </c-modal>
        </section>`
};
