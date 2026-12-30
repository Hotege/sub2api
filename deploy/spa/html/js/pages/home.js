
import {
    acceptAdminCompliance,
    fetchAdminCompliance,
    logoutCurrentSession,
    readAuthSession
} from '../auth.js?v=20261226';
import { apiGet } from '../api.js?v=20261231';

let copyResetTimer = null;
const publicSettingsRequests = new WeakMap();

const text = value => typeof value === 'string' ? value.trim() : '';

function webUrl(value) {
    if (!/^https?:\/\/[^\s/\\][^\s\\]*$/i.test(value)) return null;
    try {
        const url = new URL(value);
        return url.username || url.password ? null : url;
    } catch { return null; }
}

function logoUrl(value) {
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i.test(value)) return value;
    if (/^data:image\/svg\+xml(?:;charset=utf-8)?,.+/i.test(value)) return value;
    if (/^\/(?![\/\\])[^\s\\]*$/.test(value)) return value;
    return webUrl(value)?.href || '';
}

function messagesEndpoint(value, origin) {
    const url = webUrl(value);
    if (!url) return origin + '/v1/messages';
    const path = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
    // The sample wraps this URL in single quotes when copied into a shell.
    return (url.origin + path + '/v1/messages').replaceAll("'", '%27');
}

// Render basic Markdown as Vue text nodes, never as templates or raw HTML.
function markdownLines(content) {
    return content.split(/\r?\n/).map(line => {
        const heading = /^(#{1,6})\s+(.+)$/.exec(line);
        const body = heading ? heading[2] : line.replace(/^[-*+]\s+/, '• ');
        const parts = [];
        let start = 0;
        for (const match of body.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`|\[([^\[\]]+)\]\(([^()\s]+)\)/g)) {
            if (match.index > start) parts.push({ text: body.slice(start, match.index) });
            const [, bold, code, label, href] = match;
            const link = href && webUrl(href);
            parts.push({ text: bold || code || (link ? label : match[0]), bold, code, href: link?.href });
            start = match.index + match[0].length;
        }
        if (!parts.length || start < body.length) parts.push({ text: body.slice(start) || '\u00a0' });
        return { level: heading?.[1].length || 0, parts };
    });
}

export function homeSettings(settings, origin) {
    const content = text(settings.home_content);
    const url = webUrl(content);
    const home = {
        brand: {
            name: text(settings.site_name) || 'Sub2API',
            logo: logoUrl(text(settings.site_logo)),
            docs: webUrl(text(settings.doc_url))?.href || '',
            contact: text(settings.contact_info)
        },
        subtitle: text(settings.site_subtitle) || 'Subscription to API Conversion Platform',
        endpoint: messagesEndpoint(text(settings.api_base_url), origin),
        mode: settings.compact_home_enabled === true ? 'compact' : 'default'
    };
    if (!content) return home;
    if (url) {
        // Do not embed this SPA's own homepage recursively.
        if (url.origin === origin && ['/', '/index.html'].includes(url.pathname)) return home;
        return { ...home, mode: 'url', url: url.href };
    }
    if (/<(?:!doctype\s+html|[a-z][\w-]*(?:\s[^<>]*)?\/?)>/i.test(content)) {
        return { ...home, mode: 'html', html: content };
    }
    return { ...home, mode: 'text', lines: markdownLines(content) };
}

export default {
    name: 'HomePage',
    inject: ['setHomeBrand'],

    data() {
        return {
            copied: false,
            session: null,
            home: null,
            complianceLoading: false,
            complianceRequired: false,
            complianceError: '',
            complianceStatus: null,
            compliancePhrase: '',
            complianceSubmitting: false,
            complianceSubmitError: '',
            models: [
                { name: 'Claude', mark: 'C' },
                { name: 'GPT', mark: 'G' },
                { name: 'Gemini', mark: 'G' },
                { name: 'Antigravity', mark: 'A' }
            ]
        };
    },

    computed: {
        command() {
            return [
                `curl -X POST '${this.home.endpoint}' \\`,
                '  -H "Authorization: Bearer sk-••••" \\',
                '  -d \'{"model":"claude-sonnet","messages":[{"role":"user","content":"Hello"}]}\''
            ].join('\n');
        },

        expectedCompliancePhrase() {
            if (this.complianceStatus && this.complianceStatus.ack_phrase_zh) {
                return this.complianceStatus.ack_phrase_zh;
            }
            return '我已阅读、理解并同意 Sub2API 部署与运营合规承诺';
        },

        complianceDocumentUrl() {
            if (this.complianceStatus && this.complianceStatus.document_url_zh) {
                return this.complianceStatus.document_url_zh;
            }
            return 'https://github.com/Wei-Shaw/sub2api/blob/main/docs/legal/admin-compliance.zh.md';
        },

        canAcceptCompliance() {
            const typed = this.compliancePhrase.trim();
            return typed.length > 0 && typed === this.expectedCompliancePhrase;
        }
    },

    created() {
        this.session = readAuthSession();
        this.loadPublicSettings();
        if (this.session && this.session.user && this.session.user.role === 'admin') {
            this.loadComplianceStatus();
        }
    },

    mounted() {
        window.addEventListener('focus', this.refreshSession);
        window.addEventListener('storage', this.onStorageChange);
        document.addEventListener('visibilitychange', this.onVisibilityChange);
        window.addEventListener('spa:auth-refresh', this.refreshSession);
    },

    methods: {
        async loadPublicSettings() {
            const previous = publicSettingsRequests.get(this);
            if (previous) previous.abort();
            const controller = new AbortController();
            publicSettingsRequests.set(this, controller);
            const timeout = setTimeout(() => controller.abort(), 8000);
            let settings;
            try {
                settings = await apiGet('/settings/public', null, { signal: controller.signal });
            } catch {
                // A failed or timed-out request should still leave a usable landing page.
            } finally {
                clearTimeout(timeout);
            }
            if (publicSettingsRequests.get(this) !== controller) return;
            publicSettingsRequests.delete(this);
            this.home = homeSettings(settings || {}, window.location.origin);
            this.setHomeBrand(this.home.brand);
        },

        refreshSession() {
            const previousAdmin = Boolean(
                this.session && this.session.user && this.session.user.role === 'admin'
            );
            const next = readAuthSession();
            this.session = next;

            if (!next) {
                this.complianceLoading = false;
                this.complianceRequired = false;
                this.complianceError = '';
                this.complianceStatus = null;
                this.compliancePhrase = '';
                this.complianceSubmitError = '';
                return;
            }

            const isAdmin = Boolean(next.user && next.user.role === 'admin');
            if (isAdmin && !previousAdmin) {
                this.loadComplianceStatus();
            }
        },

        onStorageChange(event) {
            const keys = ['auth_token', 'refresh_token', 'token_expires_at', 'auth_user'];
            if (!event.key || keys.includes(event.key)) {
                this.refreshSession();
            }
        },

        onVisibilityChange() {
            if (!document.hidden) {
                this.refreshSession();
            }
        },

        async copyCommand() {
            try {
                if (navigator.clipboard && window.isSecureContext) {
                    await navigator.clipboard.writeText(this.command);
                } else {
                    const textarea = document.createElement('textarea');
                    textarea.value = this.command;
                    textarea.setAttribute('readonly', '');
                    textarea.style.position = 'fixed';
                    textarea.style.opacity = '0';
                    document.body.appendChild(textarea);
                    textarea.select();
                    document.execCommand('copy');
                    document.body.removeChild(textarea);
                }
                this.copied = true;
                window.clearTimeout(copyResetTimer);
                copyResetTimer = window.setTimeout(() => {
                    this.copied = false;
                }, 2000);
            } catch (error) {
                this.copied = false;
            }
        },

        async loadComplianceStatus() {
            this.complianceLoading = true;
            this.complianceError = '';

            try {
                const status = await fetchAdminCompliance();
                this.complianceStatus = status;
                this.complianceRequired = Boolean(status && status.required);
            } catch (error) {
                this.complianceError = error && error.message ? error.message : '读取合规确认状态失败';
            } finally {
                this.complianceLoading = false;
            }
        },

        async acceptCompliance() {
            if (this.complianceSubmitting || !this.canAcceptCompliance) {
                return;
            }

            this.complianceSubmitError = '';
            this.complianceSubmitting = true;

            try {
                const status = await acceptAdminCompliance(this.compliancePhrase.trim(), 'zh');
                this.complianceStatus = status;
                this.complianceRequired = Boolean(status && status.required);
                if (!this.complianceRequired) {
                    this.compliancePhrase = '';
                }
            } catch (error) {
                this.complianceSubmitError = error && error.message ? error.message : '合规确认提交失败';
            } finally {
                this.complianceSubmitting = false;
            }
        },

        async logoutAdmin() {
            await logoutCurrentSession();
            this.session = null;
            this.complianceRequired = false;
            this.$router.replace('/login');
        }
    },

    beforeUnmount() {
        const settingsController = publicSettingsRequests.get(this);
        if (settingsController) settingsController.abort();
        publicSettingsRequests.delete(this);
        this.setHomeBrand(null);
        window.clearTimeout(copyResetTimer);
        window.removeEventListener('focus', this.refreshSession);
        window.removeEventListener('storage', this.onStorageChange);
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
        window.removeEventListener('spa:auth-refresh', this.refreshSession);
    },

    template: `
        <div class="relative overflow-hidden bg-[var(--paper)] text-[var(--ink)]">
            <div class="pointer-events-none absolute inset-0" style="background-image: radial-gradient(var(--dot-ink) 1px, transparent 1px); background-size: 22px 22px;"></div>

            <!-- Administrator compliance gate -->
            <div v-if="complianceLoading" class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <div class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] px-6 py-10 text-center shadow-ink-lg">
                    <p class="font-mono text-xs font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">checking compliance…</p>
                </div>
            </div>

            <div v-else-if="complianceError" class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <div class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">admin compliance</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">合规状态读取失败</h1>
                    </div>
                    <div class="px-6 py-6">
                        <div class="border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ complianceError }}</div>
                        <button type="button" @click="loadComplianceStatus" class="mt-6 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]">
                            重试
                        </button>
                        <button type="button" @click="logoutAdmin" class="mt-3 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-6 font-mono text-sm font-semibold uppercase tracking-wider text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]">
                            退出登录
                        </button>
                    </div>
                </div>
            </div>

            <div v-else-if="complianceRequired" class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <div class="w-full max-w-2xl border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">admin compliance</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">部署与运营合规确认</h1>
                        <p class="mt-1 text-sm text-[var(--muted)]">继续使用管理员控制台前，请阅读并同意合规承诺。</p>
                    </div>
                    <div class="px-6 py-6">
                        <div class="border-2 border-[var(--ink)] bg-[var(--paper-deep)] p-4 text-sm leading-6 text-[var(--muted)]">
                            <p class="font-semibold text-[var(--ink)]">你的账号是管理员，首次进入控制台前需要完成合规确认。</p>
                            <p class="mt-2">确认会记录确认版本、时间、管理员账户标识、IP 与 User-Agent，仅用于合规留痕。</p>
                            <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                                <span class="font-mono text-[11px] uppercase tracking-[0.15em]">version {{ complianceStatus && complianceStatus.version }}</span>
                                <a :href="complianceDocumentUrl" target="_blank" rel="noopener noreferrer" class="font-semibold text-[var(--accent)] underline underline-offset-4">查看完整合规文件</a>
                            </div>
                        </div>

                        <div class="mt-6">
                            <p class="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--muted)]">请逐字输入以下确认短语</p>
                            <div class="mt-2 border-2 border-[var(--ink)] bg-[var(--paper-deep)] px-3 py-2 font-mono text-sm leading-6 break-all text-[var(--ink)]">{{ expectedCompliancePhrase }}</div>
                            <input v-model="compliancePhrase" type="text" autocomplete="off" placeholder="在此输入上方短语" class="mt-3 h-11 w-full border-2 border-[var(--ink)] bg-[var(--paper)] px-3 font-mono text-sm text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]" />
                        </div>

                        <div v-if="complianceSubmitError" class="mt-4 border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-3 py-2 text-sm text-[var(--danger)]">{{ complianceSubmitError }}</div>

                        <button type="button" @click="acceptCompliance" :disabled="!canAcceptCompliance || complianceSubmitting" class="mt-6 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px] disabled:cursor-not-allowed disabled:opacity-60">
                            {{ complianceSubmitting ? '提交中…' : '同意并继续' }}
                        </button>
                        <button type="button" @click="logoutAdmin" class="mt-3 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-6 font-mono text-sm font-semibold uppercase tracking-wider text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]">
                            退出登录
                        </button>
                    </div>
                </div>
            </div>

            <div v-else-if="!home" class="relative grid min-h-[70vh] place-items-center" role="status">正在加载首页…</div>

            <section v-else-if="home.mode === 'url'" class="relative bg-[var(--paper)]">
                <div class="px-6 py-2 text-right text-sm">
                    <a :href="home.url" target="_blank" rel="noopener noreferrer" class="underline underline-offset-4">在新窗口打开</a>
                </div>
                <iframe :src="home.url" :title="home.brand.name" sandbox="allow-scripts" referrerpolicy="no-referrer"
                    class="block h-[calc(100dvh-7rem)] min-h-[60vh] w-full border-0"></iframe>
            </section>

            <iframe v-else-if="home.mode === 'html'" :srcdoc="home.html" :title="home.brand.name" sandbox="" referrerpolicy="no-referrer"
                class="relative block h-[calc(100dvh-4rem)] min-h-[60vh] w-full border-0 bg-[var(--paper)]"></iframe>

            <article v-else-if="home.mode === 'text'" class="relative mx-auto min-h-[70vh] max-w-3xl px-6 py-16 leading-8 [overflow-wrap:anywhere]">
                <component v-for="(line, i) in home.lines" :key="i" :is="line.level ? 'h' + line.level : 'p'"
                    class="whitespace-pre-wrap" :class="line.level ? ['mb-4 mt-6 font-black', line.level === 1 ? 'text-4xl' : 'text-2xl'] : ''">
                    <template v-for="(part, j) in line.parts" :key="j">
                        <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="text-[var(--accent)] underline">{{ part.text }}</a>
                        <strong v-else-if="part.bold">{{ part.text }}</strong>
                        <code v-else-if="part.code" class="bg-[var(--paper-deep)] px-1">{{ part.text }}</code>
                        <span v-else>{{ part.text }}</span>
                    </template>
                </component>
            </article>

            <template v-else>
            <section class="relative mx-auto max-w-6xl px-6 pb-20 pt-24 text-center lg:px-8"
                :class="{ 'flex min-h-[75vh] flex-col items-center justify-center': home.mode === 'compact' }">
                <img v-if="home.mode === 'compact' && home.brand.logo" :src="home.brand.logo" alt="" referrerpolicy="no-referrer"
                    class="mb-6 h-20 w-20 object-contain" @error="home.brand.logo = ''">
                <h1 class="max-w-full text-balance font-black tracking-[-0.04em] text-[var(--ink)] [overflow-wrap:anywhere]"
                    :class="home.mode === 'compact' ? 'text-4xl sm:text-5xl' : 'text-6xl sm:text-7xl lg:text-8xl'">
                    {{ home.brand.name }}
                </h1>
                <p class="mt-6 max-w-full whitespace-pre-wrap font-mono text-xs font-semibold tracking-[0.35em] text-[var(--ink)] [overflow-wrap:anywhere]">
                    {{ home.subtitle }}
                </p>

                <div class="mt-10 flex justify-center">
                    <router-link :to="session ? '/console' : '/login'" class="group inline-flex h-12 items-center justify-center gap-2 border-2 border-[var(--ink)] bg-[var(--accent)] px-7 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]">
                        {{ session ? '前往控制台' : '快速开始' }}
                        <svg class="h-4 w-4 transition-transform group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                            <path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
                        </svg>
                    </router-link>
                </div>

                <!-- Terminal -->
                <div v-if="home.mode === 'default'" class="relative mx-auto mt-16 max-w-3xl text-left">
                    <div class="overflow-hidden border-2 border-[var(--ink)] bg-[var(--terminal)] shadow-ink-lg">
                        <div class="flex items-center justify-between gap-3 border-b-2 border-[var(--terminal-line)] px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.2em] text-[var(--terminal-muted)]">
                            <span class="inline-flex items-center gap-2">
                                <span class="h-1.5 w-1.5 bg-[var(--accent)]"></span>
                                live
                            </span>
                            <span class="truncate">post /v1/messages</span>
                            <button type="button" @click="copyCommand" class="inline-flex items-center gap-1.5 border border-[var(--terminal-border)] px-2 py-1 text-[11px] text-[var(--terminal-text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]">
                                <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                </svg>
                                {{ copied ? '已复制' : '复制' }}
                            </button>
                        </div>
                        <div class="px-5 py-5 font-mono text-[13px] leading-7 text-[var(--terminal-text)] sm:px-6" style="background-image: radial-gradient(var(--dot-light) 1px, transparent 1px); background-size: 16px 16px;">
                            <div class="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-4 [overflow-wrap:anywhere]">
                                <span class="text-[var(--terminal-dim)]">01</span>
                                <div class="whitespace-pre-wrap"><span class="text-[var(--ink)]">❯</span> curl <span class="text-[var(--accent)]">-X POST</span> <span class="text-[var(--muted)]">'{{ home.endpoint }}'</span> \\</div>

                                <span class="text-[var(--terminal-dim)]">02</span>
                                <div class="whitespace-pre-wrap">  <span class="text-[var(--accent)]">-H</span> <span class="text-[var(--muted)]">"Authorization: Bearer sk-••••"</span> \\</div>

                                <span class="text-[var(--terminal-dim)]">03</span>
                                <div class="whitespace-pre-wrap">  <span class="text-[var(--accent)]">-d</span> <span class="text-[var(--muted)]">'{"model":"claude-sonnet","messages":[...]}'</span></div>

                                <span class="text-[var(--terminal-dim)]">04</span>
                                <div class="text-[var(--terminal-muted)]"># routing to an available upstream…</div>

                                <span class="text-[var(--terminal-dim)]">05</span>
                                <div class="whitespace-pre-wrap"><span class="bg-[var(--accent)] px-2 py-0.5 font-bold text-[var(--paper)]">200 OK</span> <span class="text-[var(--muted)]">{ "content": "Hello!" }</span></div>

                                <span class="text-[var(--terminal-dim)]">06</span>
                                <div><span class="text-[var(--ink)]">❯</span> <span class="inline-block h-3.5 w-1.5 animate-pulse align-middle bg-[var(--accent)]"></span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <!-- Supported models -->
            <section v-if="home.mode === 'default'" class="relative border-t-2 border-[var(--ink)] bg-[var(--paper-deep)] py-12">
                <div class="mx-auto max-w-6xl px-6 lg:px-8">
                    <div class="flex items-center gap-4">
                        <span class="h-2 w-2 bg-[var(--accent)]"></span>
                        <span class="font-mono text-[11px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">已支持的模型</span>
                        <span class="h-px flex-1 bg-[var(--ink-faint)]"></span>
                    </div>
                    <div class="mt-7 flex flex-wrap gap-3">
                        <div v-for="model in models" :key="model.name" class="inline-flex items-center gap-3 border-2 border-[var(--ink)] bg-[var(--paper)] px-3 py-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--ink)] shadow-ink-sm transition-transform hover:-translate-y-0.5">
                            <span class="flex h-6 w-6 items-center justify-center bg-[var(--ink)] text-[10px] font-bold text-[var(--acid)]">{{ model.mark }}</span>
                            {{ model.name }}
                        </div>
                    </div>
                </div>
            </section>
            </template>
        </div>
    `
};
