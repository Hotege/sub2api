const scripts = {
    turnstile: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    tencent: 'https://turing.captcha.qcloud.com/TJCaptcha.js',
    tencentIntl: 'https://ca.turing.captcha.qcloud.com/TJNCaptcha-global.js',
    aliyun: 'https://o.alicdn.com/captcha-frontend/aliyunCaptcha/AliyunCaptcha.js'
};
const pendingScripts = new Map();
let nextId = 0;

// null means explicitly disabled, not a failed settings request or a missing key.
export function captchaConfig(settings) {
    const invalid = '人机验证配置异常，请联系管理员';
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error(invalid);
    const flags = [settings.turnstile_enabled, settings.tencent_captcha_enabled, settings.aliyun_captcha_enabled];
    if (flags.some(flag => flag !== undefined && typeof flag !== 'boolean') || flags.filter(Boolean).length > 1) {
        throw new Error(invalid);
    }
    const required = value => {
        if (typeof value !== 'string' || !value.trim()) throw new Error(invalid);
        return value.trim();
    };
    if (settings.turnstile_enabled) return { provider: 'turnstile', siteKey: required(settings.turnstile_site_key) };
    if (settings.tencent_captcha_enabled) return {
        provider: settings.tencent_captcha_region === 'intl' ? 'tencentIntl' : 'tencent',
        appId: required(settings.tencent_captcha_app_id)
    };
    if (settings.aliyun_captcha_enabled) return {
        provider: 'aliyun', region: settings.aliyun_captcha_region === 'sgp' ? 'sgp' : 'cn',
        sceneId: required(settings.aliyun_captcha_scene_id), prefix: required(settings.aliyun_captcha_prefix)
    };
    return null;
}

async function loadSDK({ provider, region, prefix }) {
    const tencent = provider === 'tencent' || provider === 'tencentIntl';
    if (provider === 'aliyun') window.AliyunCaptchaConfig = { region, prefix };
    const available = () => tencent ? window.TencentCaptcha :
        provider === 'aliyun' ? window.initAliyunCaptcha : window.turnstile?.render;
    if (!available()) {
        if (!pendingScripts.has(provider)) {
            const loading = new Promise((resolve, reject) => {
                const script = document.createElement('script');
                script.src = scripts[provider];
                script.async = true;
                const finish = ok => {
                    clearTimeout(timeout);
                    script.onload = script.onerror = null;
                    if (ok) return resolve();
                    script.remove();
                    reject(new Error('人机验证加载失败，请检查网络后重试'));
                };
                const timeout = setTimeout(() => finish(false), 15000);
                script.onerror = () => finish(false);
                script.onload = () => finish(!!available());
                document.head.appendChild(script);
            });
            pendingScripts.set(provider, loading.finally(() => pendingScripts.delete(provider)));
        }
        await pendingScripts.get(provider);
    }
    // Both Tencent scripts define the same global, with incompatible constructors.
    if (tencent && (window.TCaptchaGlobal === true) !== (provider === 'tencentIntl')) {
        throw new Error('腾讯验证码区域已变更，请刷新页面');
    }
}

export default {
    name: 'CaptchaChallenge',
    props: {
        config: { type: Object, required: true },
        actionHint: { type: String, default: '点击登录后将进行人机验证' }
    },
    emits: ['ready', 'retry'],
    data() {
        return {
            id: `login-captcha-${++nextId}`, loading: true, error: '', disposed: false,
            proof: null, expires: null, destroyWidget: null, finishPopup: null
        };
    },
    async mounted() {
        try {
            await loadSDK(this.config);
            if (this.disposed) return;
            this.loading = false;
            switch (this.config.provider) {
                case 'turnstile': this.renderTurnstile(); break;
                case 'tencentIntl': this.showTencent(true); break;
                case 'aliyun': this.initAliyun(); this.$emit('ready', true); break;
                case 'tencent': this.$emit('ready', true); break;
            }
        } catch (error) {
            if (!this.disposed) this.fail(error.message || '人机验证加载失败');
        }
    },
    beforeUnmount() {
        this.disposed = true;
        clearTimeout(this.expires);
        this.finishPopup?.(null);
        this.destroyWidget?.();
    },
    methods: {
        fail(message = '人机验证失败，请重试') {
            if (this.disposed) return;
            this.loading = false;
            this.proof = null;
            this.error = message;
            this.$emit('ready', false);
            this.finishPopup?.(null);
        },
        verified(proof) {
            if (this.disposed) return;
            this.proof = proof;
            this.error = '';
            this.$emit('ready', true);
        },
        renderTurnstile() {
            const container = this.$refs.container;
            const id = window.turnstile.render(container, {
                sitekey: this.config.siteKey, theme: 'auto', size: container.clientWidth < 300 ? 'compact' : 'flexible',
                callback: token => token ? this.verified({ turnstile_token: token }) : this.fail(),
                'expired-callback': () => this.fail('人机验证已过期，请重新验证'),
                'timeout-callback': () => this.fail('人机验证超时，请重试'),
                'error-callback': () => { this.fail(); return true; }
            });
            this.destroyWidget = () => window.turnstile.remove(id);
        },
        showTencent(international) {
            const pending = this.finishPopup;
            const callback = result => {
                if (this.disposed || (!international && pending !== this.finishPopup)) return;
                if (result.ret === 2) {
                    if (international) this.fail('已取消人机验证');
                    else pending(null);
                    return;
                }
                const ticket = result.ticket?.trim();
                const randstr = result.randstr?.trim();
                if (result.ret !== 0 || !ticket || !randstr || ticket.startsWith('trerror_') || result.errorCode !== undefined) {
                    this.fail();
                    return;
                }
                const proof = { tencent_captcha_ticket: ticket, tencent_captcha_randstr: randstr };
                if (!international) return pending(proof);
                this.verified(proof);
                clearTimeout(this.expires);
                this.expires = setTimeout(() => this.fail('人机验证已过期，请重新验证'), 240000);
            };
            const instance = international
                ? new window.TencentCaptcha(this.$refs.container, this.config.appId, callback,
                    { enableAutoCheck: false, userLanguage: 'zh-cn', type: 'popup' })
                : new window.TencentCaptcha(this.config.appId, callback, { userLanguage: 'zh-cn' });
            this.destroyWidget = () => instance.destroy();
            instance.show();
        },
        initAliyun() {
            this.destroyWidget = () => {
                document.getElementById('aliyunCaptcha-mask')?.remove();
                document.getElementById('aliyunCaptcha-window-popup')?.remove();
            };
            window.initAliyunCaptcha({
                SceneId: this.config.sceneId, prefix: this.config.prefix, mode: 'popup', language: 'cn',
                element: `#${this.id}`, button: `#${this.id}-trigger`,
                captchaVerifyCallback: param => {
                    // The backend verifies this one-use parameter on /auth/login.
                    if (param) this.finishPopup?.({ turnstile_token: param });
                    else this.fail();
                    return { captchaResult: !!param };
                },
                onBizResultCallback() {}, getInstance() {}
            });
        },
        verify() {
            if (this.loading || this.error || this.disposed || this.finishPopup) return null;
            if (this.config.provider === 'turnstile' || this.config.provider === 'tencentIntl') {
                const proof = this.proof;
                this.proof = null;
                this.$emit('ready', false);
                return proof;
            }
            return new Promise(resolve => {
                let watch;
                const timeout = setTimeout(() => this.fail('人机验证超时，请重试'), 120000);
                this.finishPopup = proof => {
                    clearTimeout(timeout);
                    clearInterval(watch);
                    this.finishPopup = null;
                    resolve(proof);
                    if (this.config.provider === 'tencent') {
                        this.destroyWidget?.();
                        this.destroyWidget = null;
                    }
                };
                try {
                    if (this.config.provider === 'tencent') return this.showTencent(false);
                    // Aliyun binds its trigger asynchronously and has no close callback.
                    const started = Date.now();
                    let opened = false;
                    watch = setInterval(() => {
                        const popup = document.getElementById('aliyunCaptcha-window-popup');
                        if (popup && window.getComputedStyle(popup).display !== 'none') opened = true;
                        else if (opened) this.finishPopup(null);
                        else if (Date.now() - started > 8000) this.fail('无法打开人机验证，请重试');
                        else this.$refs.trigger.click();
                    }, 300);
                    this.$refs.trigger.click();
                } catch {
                    this.fail();
                }
            });
        }
    },
    template: `
        <div class="mt-5 text-sm text-[var(--muted)]">
            <div v-if="loading" role="status">正在加载人机验证…</div>
            <div v-else-if="error" role="alert" class="text-[var(--danger)]">
                {{ error }} <button type="button" class="underline" @click="$emit('retry')">重试</button>
            </div>
            <div v-else-if="config.provider === 'tencent' || config.provider === 'aliyun'">{{ actionHint }}</div>
            <div ref="container" :id="id"></div>
            <button v-if="config.provider === 'aliyun'" ref="trigger" :id="id + '-trigger'" type="button" hidden></button>
        </div>
    `
};
