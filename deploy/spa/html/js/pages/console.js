
import { AUTH_KEYS, readAuthSession } from '../auth.js';
import { apiGet, apiPost } from '../api.js';
import { plazaAccess } from '../api/model-plaza.js';
import {
    CONSOLE_HOME,
    visiblePage,
    resolveAdminNavItems,
    resolveNavItems
} from '../console-nav.js';

import ConsoleSidebar from '../components/console/sidebar.js';
import AnnouncementCenter from '../components/console/announcement-center.js';

export default {
    name: 'ConsoleLayout',

    components: {
        ConsoleSidebar, AnnouncementCenter
    },

    provide() {
        const layout = this;
        return { consoleState: {
            get user() { return layout.user; },
            get settings() { return layout.settings; },
            get simpleMode() { return layout.simpleMode; },
            refreshProfile: this.refreshProfile, refreshSettings: this.refreshSettings,
            refreshBatchAccess: this.refreshBatchAccess
        } };
    },

    data() {
        return {
            session: null,
            user: null,
            settings: {},
            sidebarOpen: false,
            authMessage: '',
            ready: false, error: '', compliance: null, phrase: '', accepting: false, ackError: '',
            loadingBatch: false, lifecycle: null, batchController: null
        };
    },

    computed: {
        currentPath() {
            return this.$route.path.replace(/\/$/, '');
        },

        simpleMode() { return this.user?.run_mode === 'simple'; },
        showPlaza() { return plazaAccess(this.settings, this.user && { user: this.user }) === 'allowed'; },
        activeItem() {
            const path = this.$route.meta.payment ? '/console/purchase' :
                this.currentPath === '/console/mcp/authorize' ? '/console/mcp' : this.currentPath;
            return visiblePage([...this.adminNavItems, ...this.navItems], path);
        },
        denied() {
            if (this.$route.meta.requiresAdmin && !this.isAdmin) return '此管理页面仅对管理员开放。';
            if (this.settings.backend_mode_enabled && !this.isAdmin) return '本站仅开放管理后台。';
            if (this.$route.meta.modelPlaza && this.showPlaza) return '';
            if (this.currentPath === '/console/profile' || this.currentPath === CONSOLE_HOME) return '';
            if (!this.activeItem) return '此功能未启用或当前账户不可用。';
            return '';
        },

        currentTitle() {
            return this.activeItem?.label || this.$route.meta.title || '控制台';
        },

        navItems() {
            if (this.isAdmin && this.simpleMode) return [];
            return resolveNavItems(this.settings, { skipDashboard: this.isAdmin, simple: this.simpleMode });
        },

        adminNavItems() {
            return this.isAdmin ? resolveAdminNavItems(this.settings, this.simpleMode) : [];
        },

        siteName() {
            if (this.settings && this.settings.site_name) {
                return this.settings.site_name;
            }
            return 'SPA';
        },

        siteVersion() {
            return this.settings && this.settings.version ? String(this.settings.version) : '';
        },

        balance() {
            return this.user && typeof this.user.balance === 'number' ? this.user.balance : null;
        },

        userLabel() {
            if (!this.user) {
                return '未知账号';
            }
            return this.user.username || this.user.email || '未知账号';
        },

        isAdmin() {
            return Boolean(this.user && this.user.role === 'admin');
        }
    },

    watch: {
        '$route.fullPath'() {
            this.closeSidebar();
            this.openDashboard();
        }
    },

    created() {
        this.session = readAuthSession();
        this.initialize();
    },

    mounted() {
        window.addEventListener('spa:console-sidebar-toggle', this.toggleSidebar);
        window.addEventListener('spa:auth-refresh', this.handleAuthRefresh);
        window.addEventListener('spa:compliance-required', this.initialize);
        window.addEventListener('storage', this.handleStorageChange);
        document.addEventListener('keydown', this.handleKeydown);
    },

    beforeUnmount() {
        this.lifecycle?.abort();
        this.batchController?.abort();
        window.removeEventListener('spa:compliance-required', this.initialize);
        window.removeEventListener('spa:console-sidebar-toggle', this.toggleSidebar);
        window.removeEventListener('spa:auth-refresh', this.handleAuthRefresh);
        window.removeEventListener('storage', this.handleStorageChange);
        document.removeEventListener('keydown', this.handleKeydown);
    },

    methods: {
        toggleSidebar() {
            if (this.sidebarOpen) this.closeSidebar();
            else this.sidebarOpen = true;
        },

        closeSidebar() {
            // Move focus out before Vue makes the drawer inert.
            if (this.$refs.consoleDrawer?.contains(document.activeElement)) {
                document.getElementById('console-sidebar-toggle')?.focus({ preventScroll: true });
            }
            this.sidebarOpen = false;
        },

        handleKeydown(event) {
            if (event.key === 'Escape' && this.sidebarOpen) {
                this.closeSidebar();
            }
        },

        handleStorageChange(event) {
            const keys = ['auth_token', 'refresh_token', 'token_expires_at', 'auth_user'];
            if (!event.key || keys.includes(event.key)) {
                this.handleAuthRefresh();
            }
        },

        handleAuthRefresh() {
            const previous = this.session;
            this.session = readAuthSession();
            if (!this.session) {
                this.lifecycle?.abort();
                this.batchController?.abort();
                this.user = null;
                this.ready = false;
                this.closeSidebar();
                this.authMessage = '登录已过期，请重新登录';
            } else if (!previous || previous.user?.id !== this.session.user?.id) this.initialize();
        },

        openDashboard() {
            if (this.ready && this.isAdmin && this.currentPath === CONSOLE_HOME) {
                return this.$router.replace({ path: '/console/admin/dashboard', query: this.$route.query });
            }
        },

        async initialize() {
            this.lifecycle?.abort();
            this.batchController?.abort();
            this.lifecycle = new AbortController();
            const { signal } = this.lifecycle;
            this.ready = false;
            this.user = null;
            this.loadingBatch = false;
            this.settings = {};
            this.error = this.ackError = this.phrase = '';
            this.compliance = null;
            if (!this.session) return;
            try {
                // Never grant access based on a cached role. No admin requests
                // or business components before the server confirms identity.
                await this.refreshProfile();
                if (signal.aborted) return;
                if (this.isAdmin) {
                    const status = await apiGet('/admin/compliance', null, { signal });
                    if (signal.aborted) return;
                    if (status.required) { this.compliance = status; return; }
                }
                await this.refreshSettings();
                if (signal.aborted) return;
                if (!this.simpleMode && (!this.settings.backend_mode_enabled || this.isAdmin)) this.refreshBatchAccess();
                this.ready = true;
                this.openDashboard();
            } catch (error) {
                if (!signal.aborted) this.error = error.message;
            }
        },

        async acceptCompliance() {
            if (this.accepting || this.phrase.trim() !== this.compliance.ack_phrase_zh) return;
            this.accepting = true;
            try {
                await apiPost('/admin/compliance/accept', { phrase: this.phrase.trim(), language: 'zh' }, { signal: this.lifecycle.signal });
                await this.initialize();
            } catch (error) { this.ackError = error.message; }
            finally { this.accepting = false; }
        },

        async refreshProfile() {
            const { signal } = this.lifecycle;
            const profile = await apiGet('/auth/me', null, { signal });
            if (signal.aborted) return;
            this.user = profile;
            localStorage.setItem(AUTH_KEYS.user, JSON.stringify(profile));
            window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
            return profile;
        },

        async refreshSettings() {
            const { signal } = this.lifecycle;
            const settings = await apiGet('/settings/public', null, { signal });
            if (this.isAdmin && !signal.aborted) {
                const [admin, payment] = await Promise.all([
                    apiGet('/admin/settings', null, { signal }).catch(() => null),
                    apiGet('/admin/payment/config', null, { signal }).catch(() => null)
                ]);
                settings.ops_monitoring_enabled = admin?.ops_monitoring_enabled ?? true;
                settings.admin_payment_enabled = payment?.enabled ?? settings.payment_enabled;
                if (admin?.custom_menu_items) settings.custom_menu_items = admin.custom_menu_items;
            }
            if (!signal.aborted) this.settings = { ...settings, batch_image_enabled: !!this.settings.batch_image_enabled };
            return this.settings;
        },

        async refreshBatchAccess() {
            this.batchController?.abort();
            this.batchController = new AbortController();
            const { signal } = this.batchController;
            this.loadingBatch = true;
            try {
                let pages = 1;
                for (let page = 1; page <= pages; page++) {
                    const result = await apiGet('/keys', { page, page_size: 100, status: 'active', sort_by: 'created_at', sort_order: 'desc' }, { signal });
                    if (page === 1 && Number.isSafeInteger(result.pages)) pages = Math.max(1, result.pages);
                    const allowed = result.items?.some(key => key.status === 'active' && key.group?.platform === 'gemini' && key.group.allow_batch_image_generation === true);
                    if (allowed || !result.items?.length || page === pages) {
                        this.settings.batch_image_enabled = !!allowed;
                        break;
                    }
                }
            } catch (error) {
                if (!signal.aborted && this.currentPath === '/console/batch-image') this.$toast(error.message, 'error');
            } finally { if (!signal.aborted) this.loadingBatch = false; }
        }
    },

    template: `
        <div class="relative bg-[var(--paper)] text-[var(--ink)]">
            <div class="pointer-events-none absolute inset-0" style="background-image: radial-gradient(var(--dot-ink) 1px, transparent 1px); background-size: 22px 22px;"></div>

            <div v-if="!session" class="relative mx-auto flex min-h-[70vh] max-w-6xl items-center justify-center px-6 py-16 lg:px-8">
                <div class="w-full max-w-md border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-lg">
                    <div class="border-b-2 border-[var(--ink)] px-6 py-5">
                        <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.3em] text-[var(--muted)]">console</p>
                        <h1 class="mt-2 text-2xl font-black uppercase tracking-[-0.02em]">控制台</h1>
                        <p class="mt-1 text-sm text-[var(--muted)]">{{ authMessage || '请先登录后进入控制台' }}</p>
                    </div>
                    <div class="px-6 py-6">
                        <router-link :to="{path:'/login',query:{redirect:$route.fullPath}}" class="inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--accent)] px-6 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]">
                            去登录
                        </router-link>
                        <router-link to="/" class="mt-3 inline-flex h-11 w-full items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] px-6 font-mono text-sm font-semibold uppercase tracking-wider text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]">
                            返回首页
                        </router-link>
                    </div>
                </div>
            </div>

            <div v-else-if="!ready" class="console-ui relative mx-auto max-w-2xl px-6 py-16">
                <form v-if="compliance" class="c-card c-stack" @submit.prevent="acceptCompliance">
                    <h2>管理员合规确认 · {{ compliance.version }}</h2>
                    <a v-if="compliance.document_url_zh?.startsWith('https://')" class="c-btn" :href="compliance.document_url_zh" target="_blank" rel="noopener noreferrer">阅读部署与运营合规承诺 ↗</a>
                    <p>阅读并同意后，请输入以下完整文字：</p><strong>{{ compliance.ack_phrase_zh }}</strong>
                    <input v-model="phrase" required aria-label="合规确认文字">
                    <p v-if="ackError" class="c-error">{{ ackError }}</p>
                    <button class="c-btn primary" :disabled="accepting || phrase.trim()!==compliance.ack_phrase_zh">同意并继续</button>
                </form>
                <empty-state v-else :loading="!error" :error="error" @retry="initialize"/>
            </div>
            <div v-else class="relative mx-auto c-shell px-4 lg:px-8">
                <div class="flex min-h-[70vh]">
                    <aside class="hidden w-56 shrink-0 border-r-2 border-[var(--ink)] lg:block">
                        <div class="sticky top-16 max-h-[calc(100vh-4rem)] overflow-y-auto py-6 pr-3">
                            <console-sidebar
                                :items="navItems"
                                :admin-items="adminNavItems"
                                :is-admin="isAdmin"
                                :current-path="currentPath"
                                :site-name="siteName"
                                :version="siteVersion"
                                :balance="balance"
                            />
                        </div>
                    </aside>

                    <main class="min-w-0 flex-1 py-6 lg:pl-8">
                        <div class="mb-5 flex flex-wrap items-center justify-between gap-2">
                            <p class="font-mono text-[10px] font-semibold uppercase tracking-[0.25em] text-[var(--muted)]">
                                console / {{ currentTitle }}
                            </p>
                            <div class="flex min-w-0 flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                                <router-link v-if="showPlaza" to="/console/model-plaza" class="c-btn small" active-class="primary">模型广场</router-link>
                                <announcement-center v-if="!settings.backend_mode_enabled || isAdmin" :key="user.id"/>
                                <span class="break-all">{{ userLabel }}</span>
                                <span v-if="isAdmin" class="border border-[var(--ink)] bg-[var(--acid)] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[var(--ink)]">admin</span>
                            </div>
                        </div>

                        <div class="console-ui">
                            <empty-state v-if="(currentPath==='/console/batch-image' && loadingBatch) || (currentPath==='/console' && isAdmin)" loading/>
                            <div v-else-if="denied" class="c-card c-stack"><p class="c-error">{{ denied }}</p>
                                <router-link class="c-btn" to="/console">返回仪表盘</router-link></div>
                            <router-view v-else :key="$route.meta.payment ? $route.fullPath : currentPath"/>
                        </div>
                    </main>
                </div>
            </div>

            <div
                v-if="session && ready"
                ref="consoleDrawer"
                class="console-drawer fixed inset-0 z-40 overflow-hidden lg:hidden"
                :class="sidebarOpen ? 'pointer-events-auto' : 'pointer-events-none console-drawer-closed'"
                :inert="!sidebarOpen"
            >
                <div class="console-drawer-overlay absolute inset-0" style="background: rgba(19, 26, 25, 0.45);" @click="closeSidebar"></div>
                <aside class="console-drawer-panel absolute bottom-0 left-0 top-16 w-72 max-w-[85vw] overflow-y-auto border-r-2 border-[var(--ink)] bg-[var(--paper)] p-3 shadow-ink">
                    <console-sidebar
                        :items="navItems"
                        :admin-items="adminNavItems"
                        :is-admin="isAdmin"
                        :current-path="currentPath"
                        :site-name="siteName"
                        :version="siteVersion"
                        :balance="balance"
                        stagger
                        @navigate="closeSidebar"
                    />
                </aside>
            </div>
        </div>
    `
};
