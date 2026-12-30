
import {
    fetchPublicSettings,
    readAuthSession,
    registerAccount,
    saveAuthSession,
    sendVerifyCode
} from '../auth.js';
import CaptchaChallenge, { captchaConfig } from '../components/captcha-challenge.js';
import { parseSiteBrand } from '../site-brand.js';

const validEmail = email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

export default {
    name: 'RegisterPage',
    inject: ['siteBrand'],
    components: { CaptchaChallenge },

    data() {
        return {
            session: null,
            disposed: false,
            settingsRequest: null,
            settingsLoaded: false,
            registrationEnabled: false,
            settingsError: '',
            captcha: null,
            captchaReady: false,
            captchaKey: 0,
            emailVerifyEnabled: false,
            sending: false,
            sentTo: '',
            verifyCode: '',
            countdown: 0,
            countdownTimer: null,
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

        formDisabled() {
            return this.loading || this.sending || !this.settingsLoaded || !this.registrationEnabled;
        },

        sendDisabled() {
            return this.formDisabled || !this.emailVerifyEnabled || this.countdown > 0 ||
                (!!this.captcha && !this.captchaReady);
        },

        submitDisabled() {
            if (this.formDisabled) return true;
            if (this.emailVerifyEnabled) {
                return !this.sentTo || this.sentTo !== this.email.trim() || !/^\d{6}$/.test(this.verifyCode.trim());
            }
            return !!this.captcha && !this.captchaReady;
        }
    },

    watch: {
        email(value) {
            if (this.sentTo && this.sentTo !== value.trim()) {
                this.clearEmailCode();
                this.resetCaptcha();
            }
        }
    },

    created() {
        this.session = readAuthSession();
        this.loadSettings();
    },

    beforeUnmount() {
        this.disposed = true;
        this.settingsRequest?.abort();
        clearInterval(this.countdownTimer);
    },

    methods: {
        async loadSettings() {
            if (this.disposed || this.settingsRequest || this.sending || this.loading) return;
            this.settingsError = '';
            this.settingsLoaded = false;
            this.registrationEnabled = false;
            this.captcha = null;
            this.captchaReady = false;
            const controller = new AbortController();
            this.settingsRequest = controller;
            const timeout = setTimeout(() => controller.abort(), 15000);
            let settings;
            try {
                settings = await fetchPublicSettings(controller.signal);
                if (this.disposed || this.session) return;
                if (typeof settings?.registration_enabled !== 'boolean') throw new Error('注册配置异常');
                this.registrationEnabled = settings.registration_enabled;
                this.emailVerifyEnabled = this.registrationEnabled && settings.email_verify_enabled === true;
                if (!this.emailVerifyEnabled) this.clearEmailCode();
                if (this.registrationEnabled) this.captcha = captchaConfig(settings);
                this.settingsLoaded = true;
            } catch (error) {
                if (!this.disposed) this.settingsError = controller.signal.aborted ? '读取注册配置超时' : error.message || '读取注册配置失败';
            } finally {
                clearTimeout(timeout);
                this.settingsRequest = null;
                if (!this.disposed) Object.assign(this.siteBrand, parseSiteBrand(settings));
            }
        },

        clearEmailCode() {
            clearInterval(this.countdownTimer);
            this.countdown = 0;
            this.sentTo = '';
            this.verifyCode = '';
        },

        resetCaptcha() {
            this.captchaReady = false;
            this.captchaKey++;
        },

        async getProof() {
            if (!this.captcha) return {};
            const challenge = this.$refs.captcha;
            const proof = await challenge?.verify();
            if (!proof || challenge !== this.$refs.captcha) return null;
            this.captchaReady = false;
            return proof;
        },

        async requestCode() {
            if (this.sendDisabled) return;
            const email = this.email.trim();
            if (!validEmail(email)) {
                this.error = '请输入有效的邮箱地址';
                return;
            }
            this.error = '';
            this.sending = true;
            try {
                const proof = await this.getProof();
                if (!proof || this.disposed || email !== this.email.trim()) return;
                const result = await sendVerifyCode(email, proof);
                if (this.disposed || email !== this.email.trim()) return;
                this.clearEmailCode();
                this.sentTo = email;
                this.countdown = Number.isInteger(result?.countdown) && result.countdown > 0 ? result.countdown : 60;
                const deadline = Date.now() + this.countdown * 1000;
                this.countdownTimer = setInterval(() => {
                    this.countdown = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
                    if (!this.countdown) clearInterval(this.countdownTimer);
                }, 1000);
            } catch (error) {
                this.error = error.message || '发送邮箱验证码失败，请重试';
                this.resetCaptcha();
            } finally {
                this.sending = false;
            }
        },

        async submit() {
            if (this.submitDisabled) return;
            this.error = '';

            const email = this.email.trim();
            const password = this.password;

            if (!validEmail(email)) {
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

            const payload = { email, password };

            this.loading = true;
            try {
                // With email verification the one-use captcha was consumed by send-verify-code.
                if (this.emailVerifyEnabled) {
                    payload.verify_code = this.verifyCode.trim();
                } else if (this.captcha) {
                    const proof = await this.getProof();
                    if (!proof || this.disposed) return;
                    Object.assign(payload, proof);
                }
                const data = await registerAccount(payload);
                if (this.disposed) return;
                this.clearEmailCode();
                saveAuthSession(data);
                this.session = readAuthSession();
                this.password = '';
                this.confirmPassword = '';
                this.$router.replace('/console');
            } catch (error) {
                if (this.captcha && !this.emailVerifyEnabled) this.resetCaptcha();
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
                        <p class="mt-1 break-all text-sm text-[var(--muted)]">
                            <template v-if="session">{{ sessionUserLabel }}</template>
                            <template v-else-if="siteBrand.name">创建一个 {{ siteBrand.name }} 账号</template>
                        </p>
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
                        <div v-else-if="settingsError" role="alert" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">
                            {{ settingsError }} <button type="button" class="underline" @click="loadSettings">重试</button>
                        </div>

                        <div v-if="error" class="mb-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ error }}</div>

                        <label class="block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">邮箱</span>
                            <input v-model="email" type="email" autocomplete="email" :readonly="sending || loading" required placeholder="you@example.com" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <label class="mt-5 block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">密码</span>
                            <input v-model="password" type="password" autocomplete="new-password" required placeholder="至少 6 个字符" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <label class="mt-5 block">
                            <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">确认密码</span>
                            <input v-model="confirmPassword" type="password" autocomplete="new-password" required placeholder="再次输入密码" class="mt-2 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </label>

                        <template v-if="captcha && !countdown">
                            <p v-if="sentTo" class="mt-5 text-sm text-[var(--muted)]">仅在重新获取邮箱验证码时需要再次完成人机验证。</p>
                            <CaptchaChallenge ref="captcha" :key="captchaKey" :config="captcha"
                                :action-hint="emailVerifyEnabled ? '获取邮箱验证码前将进行人机验证' : '点击注册后将进行人机验证'"
                                @ready="captchaReady = $event" @retry="loadSettings" />
                        </template>

                        <div v-if="settingsLoaded && emailVerifyEnabled" class="mt-5">
                            <label for="register-verify-code" class="font-mono text-[11px] font-semibold tracking-[0.2em] text-[var(--muted)]">邮箱验证码</label>
                            <div class="mt-2 flex gap-2">
                                <input id="register-verify-code" v-model="verifyCode" type="text" inputmode="numeric" autocomplete="one-time-code"
                                    required maxlength="6" pattern="[0-9]{6}" placeholder="6 位验证码" :disabled="!sentTo || sending"
                                    class="h-11 min-w-0 flex-1 border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 font-mono text-sm outline-none focus:border-[var(--accent)]" />
                                <button type="button" :disabled="sendDisabled" @click="requestCode"
                                    class="h-11 border-2 border-[var(--ink)] px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60">
                                    {{ sending ? '发送中…' : countdown ? countdown + ' 秒后重发' : sentTo ? '重新发送' : '获取验证码' }}
                                </button>
                            </div>
                            <p v-if="sentTo" role="status" class="mt-2 break-all text-sm text-[var(--muted)]">验证码已发送至 {{ sentTo }}，请查收。</p>
                        </div>

                        <button type="submit" :disabled="submitDisabled" class="group mt-6 inline-flex h-11 w-full items-center justify-center gap-2 border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-60">
                            {{ loading ? '注册中…' : (settingsRequest ? '读取配置中…' : '注册') }}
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
