
import {
    fetchPublicSettings,
    isTwoFactorRequired,
    loginWithPassword,
    loginWithTotp,
    logoutCurrentSession,
    readAuthSession,
    saveAuthSession
} from '../auth.js';
import CaptchaChallenge, { captchaConfig } from '../components/captcha-challenge.js';
import { parseSiteBrand } from '../site-brand.js';

export default {
    name: 'LoginPage',
    inject: ['siteBrand'],
    components: { CaptchaChallenge },

    data() {
        return {
            step: 'credentials',
            email: '',
            password: '',
            totpCode: '',
            tempToken: '',
            maskedEmail: '',
            disposed: false,
            settingsRequest: null,
            settingsLoaded: false,
            settingsError: '',
            captcha: null,
            captchaReady: false,
            captchaKey: 0,
            loading: false,
            error: '',
            session: null
        };
    },

    computed: {
        canSubmit() {
            return !this.loading && this.settingsLoaded && (!this.captcha || this.captchaReady);
        },
        sessionUserLabel() {
            if (!this.session || !this.session.user) {
                return '未知账号';
            }
            return this.session.user.email || this.session.user.username || '未知账号';
        }
    },

    created() {
        this.session = readAuthSession();
        this.loadCaptchaSettings();
    },

    beforeUnmount() {
        this.disposed = true;
        this.settingsRequest?.abort();
        this.settingsRequest = null;
    },

    methods: {
        async loadCaptchaSettings() {
            if (this.disposed || this.loading || this.settingsRequest) return;
            this.settingsLoaded = false;
            this.settingsError = '';
            this.captcha = null;
            this.captchaReady = false;
            const controller = new AbortController();
            this.settingsRequest = controller;
            const timer = setTimeout(() => controller.abort(), 15000);
            let settings;
            try {
                settings = await fetchPublicSettings(controller.signal);
                if (this.settingsRequest !== controller || this.session) return;
                this.captcha = captchaConfig(settings);
                this.settingsLoaded = true;
            } catch (error) {
                if (this.settingsRequest === controller) {
                    this.settingsError = controller.signal.aborted ? '加载登录配置超时' : error.message || '加载登录配置失败';
                }
            } finally {
                clearTimeout(timer);
                if (this.settingsRequest === controller) {
                    this.settingsRequest = null;
                    Object.assign(this.siteBrand, parseSiteBrand(settings));
                }
            }
        },

        async submitCredentials() {
            if (!this.canSubmit) return;

            this.error = '';
            const email = this.email.trim();

            if (!email || !this.password) {
                this.error = '请输入邮箱和密码';
                return;
            }

            this.loading = true;
            try {
                let proof;
                if (this.captcha) {
                    const challenge = this.$refs.captcha;
                    proof = await challenge?.verify();
                    if (!proof || challenge !== this.$refs.captcha) return;
                    this.captchaReady = false;
                }
                const data = await loginWithPassword(email, this.password, proof);

                if (isTwoFactorRequired(data)) {
                    this.tempToken = data.temp_token || '';
                    this.maskedEmail = data.user_email_masked || email;
                    this.totpCode = '';
                    this.step = 'twoFactor';
                    return;
                }

                this.completeLogin(data);
            } catch (error) {
                // Proofs are single-use. Remount to discard the widget and its callbacks.
                if (this.captcha) {
                    this.captchaReady = false;
                    this.captchaKey++;
                }
                this.error = error && error.message ? error.message : '登录失败，请稍后重试';
            } finally {
                this.loading = false;
            }
        },

        async submitTotp() {
            if (this.loading) {
                return;
            }

            this.error = '';
            const code = this.totpCode.trim();

            if (!/^\d{6}$/.test(code)) {
                this.error = '请输入 6 位动态验证码';
                return;
            }

            this.loading = true;
            try {
                const data = await loginWithTotp(this.tempToken, code);
                this.completeLogin(data);
            } catch (error) {
                this.error = error && error.message ? error.message : '验证失败，请稍后重试';
            } finally {
                this.loading = false;
            }
        },

        completeLogin(data) {
            saveAuthSession(data);
            this.session = readAuthSession();
            this.password = '';
            this.totpCode = '';
            const target = this.$route.query.redirect;
            const internal = typeof target === 'string' && !target.includes('\\') &&
                (/^\/console(?:\/|\?|#|$)/.test(target) || /^\/model-plaza\/?(?:\?|#|$)/.test(target));
            this.$router.replace(internal ? target : '/console');
        },

        backToCredentials() {
            this.step = 'credentials';
            this.captchaReady = false;
            this.tempToken = '';
            this.totpCode = '';
            this.error = '';
        },

        async logout() {
            await logoutCurrentSession();
            this.session = null;
            this.step = 'credentials';
            this.password = '';
            this.totpCode = '';
            this.error = '';
            this.loadCaptchaSettings();
        }
    },

    template: `
        <div class="relative overflow-hidden bg-[var(--paper)] text-[var(--ink)]">
            <div class="pointer-events-none absolute inset-0" style="background-image: radial-gradient(var(--dot-ink) 1px, transparent 1px); background-size: 22px 22px;"></div>

            <div class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <!-- Logged in -->
                <div v-if="session" class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">session active</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">已登录</h1>
                    </div>
                    <div class="px-6 py-6">
                        <p class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">当前缓存账号</p>
                        <p class="mt-2 break-all font-mono text-sm font-semibold">{{ sessionUserLabel }}</p>

                        <div class="mt-6 flex flex-col gap-3 sm:flex-row">
                            <router-link to="/" class="inline-flex h-11 flex-1 items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-5 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]">
                                返回首页
                            </router-link>
                            <button type="button" @click="logout" class="inline-flex h-11 flex-1 items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-5 font-mono text-sm font-semibold uppercase tracking-wider text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]">
                                退出登录
                            </button>
                        </div>
                    </div>
                </div>

                <!-- Login form -->
                <div v-else class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">{{ step === 'twoFactor' ? 'two-factor' : 'sign in' }}</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">{{ step === 'twoFactor' ? '两步验证' : '登录' }}</h1>
                        <p class="mt-1 break-all text-sm text-[var(--muted)]">
                            <template v-if="step === 'twoFactor'">请输入 {{ maskedEmail }} 的动态验证码</template>
                            <template v-else-if="siteBrand.name">使用 {{ siteBrand.name }} 账号继续</template>
                        </p>
                    </div>

                    <form v-if="step === 'credentials'" class="px-6 py-6" @submit.prevent="submitCredentials">
                        <div v-if="error" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ error }}</div>

                        <label class="block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">邮箱</span>
                            <input v-model="email" type="email" autocomplete="username" required placeholder="you@example.com" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <label class="mt-5 block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">密码</span>
                            <input v-model="password" type="password" autocomplete="current-password" required placeholder="••••••••" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <div v-if="settingsError" role="alert" class="mt-5 text-sm text-[var(--danger)]">
                            {{ settingsError }} <button type="button" class="underline" @click="loadCaptchaSettings">重试</button>
                        </div>
                        <div v-else-if="!settingsLoaded" role="status" class="mt-5 text-sm text-[var(--muted)]">正在加载登录配置…</div>
                        <CaptchaChallenge v-else-if="captcha" ref="captcha" :key="captchaKey" :config="captcha"
                            @ready="captchaReady = $event" @retry="loadCaptchaSettings" />

                        <button type="submit" :disabled="!canSubmit" class="group mt-6 inline-flex h-11 w-full items-center justify-center gap-2 border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-60">
                            {{ loading ? '登录中…' : '登录' }}
                            <svg class="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                            </svg>
                        </button>

                        <div class="mt-4 flex items-center justify-between font-mono text-[13px] uppercase tracking-[0.15em]">
                            <router-link to="/" class="text-[var(--muted)] transition-colors hover:text-[var(--ink)]">
                                返回首页
                            </router-link>
                            <router-link to="/register" class="text-[var(--accent)] transition-colors hover:underline">
                                注册账号
                            </router-link>
                        </div>
                    </form>

                    <form v-else class="px-6 py-6" @submit.prevent="submitTotp">
                        <div v-if="error" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ error }}</div>

                        <label class="block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">动态验证码</span>
                            <input v-model="totpCode" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required placeholder="000000" class="mt-2 h-12 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 text-center font-mono text-lg tracking-[0.5em] text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <button type="submit" :disabled="loading" class="mt-6 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-60">
                            {{ loading ? '验证中…' : '验证并登录' }}
                        </button>

                        <button type="button" @click="backToCredentials" class="mt-3 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-6 font-mono text-sm font-semibold uppercase tracking-wider text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]">
                            返回
                        </button>
                    </form>
                </div>
            </div>
        </div>
    `
};
