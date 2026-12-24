
import {
    fetchPublicSettings,
    readAuthSession,
    registerAccount,
    saveAuthSession
} from '../auth.js?v=20261226';

export default {
    name: 'RegisterPage',

    data() {
        return {
            session: null,
            settingsLoaded: false,
            registrationEnabled: false,
            settingsError: '',
            email: '',
            password: '',
            confirmPassword: '',
            loading: false,
            error: ''
        };
    },

    computed: {
        sessionUserLabel() {
            if (!this.session || !this.session.user) {
                return '未知账号';
            }
            return this.session.user.email || this.session.user.username || '未知账号';
        },

        submitDisabled() {
            return this.loading || !this.settingsLoaded || !this.registrationEnabled;
        }
    },

    created() {
        this.session = readAuthSession();
        if (!this.session) {
            this.loadSettings();
        }
    },

    methods: {
        async loadSettings() {
            try {
                const settings = await fetchPublicSettings();
                this.registrationEnabled = settings && settings.registration_enabled === true;
            } catch (error) {
                this.settingsError = error && error.message ? error.message : '读取注册配置失败';
                // 配置读取失败时仍允许尝试，最终以后端校验为准。
                this.registrationEnabled = true;
            } finally {
                this.settingsLoaded = true;
            }
        },

        async submit() {
            if (this.loading) {
                return;
            }

            this.error = '';

            const email = this.email.trim();
            const password = this.password;

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                this.error = '请输入有效的邮箱地址';
                return;
            }

            if (password.length < 6) {
                this.error = '密码至少需要 6 个字符';
                return;
            }

            if (password !== this.confirmPassword) {
                this.error = '两次输入的密码不一致';
                return;
            }

            if (!this.registrationEnabled) {
                this.error = '当前实例未开放注册';
                return;
            }

            const payload = { email, password };

            this.loading = true;
            try {
                const data = await registerAccount(payload);
                saveAuthSession(data);
                this.session = readAuthSession();
                this.password = '';
                this.confirmPassword = '';
                this.$router.replace('/console');
            } catch (error) {
                this.error = error && error.message ? error.message : '注册失败，请稍后重试';
            } finally {
                this.loading = false;
            }
        }
    },

    template: `
        <div class="relative overflow-hidden bg-[var(--paper)] text-[var(--ink)]">
            <div class="pointer-events-none absolute inset-0" style="background-image: radial-gradient(var(--dot-ink) 1px, transparent 1px); background-size: 22px 22px;"></div>

            <div class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <div class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">sign up</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">{{ session ? '已登录' : '注册' }}</h1>
                        <p class="mt-1 break-all text-sm text-[var(--muted)]">{{ session ? sessionUserLabel : '创建一个 Sub2API 账号' }}</p>
                    </div>

                    <!-- Already signed in -->
                    <div v-if="session" class="px-6 py-6">
                        <p class="text-sm text-[var(--muted)]">当前浏览器已有登录缓存，无需重复注册。</p>
                        <router-link to="/" class="mt-6 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]">
                            返回首页
                        </router-link>
                    </div>

                    <!-- Register form -->
                    <form v-else class="px-6 py-6" @submit.prevent="submit">
                        <div v-if="settingsLoaded && !registrationEnabled" class="mb-4 border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 py-2 text-sm text-[var(--muted)]">
                            当前实例未开放注册，请联系管理员。
                        </div>
                        <div v-else-if="settingsError" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
                            {{ settingsError }}（仍可尝试提交，最终以后端校验为准）
                        </div>

                        <div v-if="error" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ error }}</div>

                        <label class="block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">邮箱</span>
                            <input v-model="email" type="email" autocomplete="email" required placeholder="you@example.com" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <label class="mt-5 block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">密码</span>
                            <input v-model="password" type="password" autocomplete="new-password" required placeholder="至少 6 个字符" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <label class="mt-5 block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">确认密码</span>
                            <input v-model="confirmPassword" type="password" autocomplete="new-password" required placeholder="再次输入密码" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <button type="submit" :disabled="submitDisabled" class="group mt-6 inline-flex h-11 w-full items-center justify-center gap-2 border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-60">
                            {{ loading ? '注册中…' : (settingsLoaded ? '注册' : '读取配置中…') }}
                            <svg class="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                            </svg>
                        </button>

                        <div class="mt-4 flex items-center justify-between font-mono text-[13px] uppercase tracking-[0.15em]">
                            <router-link to="/login" class="text-[var(--accent)] transition-colors hover:underline">
                                返回登录
                            </router-link>
                            <router-link to="/" class="text-[var(--muted)] transition-colors hover:text-[var(--ink)]">
                                返回首页
                            </router-link>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    `
};
