
import { logoutCurrentSession, readAuthSession } from '../auth.js';
import { plazaAccess } from '../api/model-plaza.js';

export default {
    inject: ['plaza'],
    props: { brand: Object },
    data() {
        return {
            session: null,
            failedLogo: '',
            menuOpen: false,
            loggingOut: false
        };
    },

    computed: {
        showPlaza() {
            return this.$route.path === '/' && plazaAccess(this.plaza.settings, this.session) === 'allowed';
        },

        loginTarget() {
            return this.$route.meta.modelPlaza ? { path: '/login', query: { redirect: this.$route.fullPath } } : '/login';
        },

        displayName() {
            if (!this.session || !this.session.user) {
                return '账户';
            }

            const user = this.session.user;
            if (user.username) {
                return user.username;
            }
            if (user.email) {
                return user.email.split('@')[0];
            }
            return '账户';
        },

        balanceText() {
            const balance = this.session && this.session.user ? Number(this.session.user.balance) : 0;
            return `¥${Number.isFinite(balance) ? balance.toFixed(2) : '0.00'}`;
        },

        isConsole() {
            const path = this.$route ? this.$route.path : '';
            return this.$route.meta.requiresAuth && (path === '/console' || path.indexOf('/console/') === 0);
        }
    },

    watch: {
        '$route.fullPath'() {
            this.refreshSession();
            this.closeMenu();
        }
    },

    created() {
        this.refreshSession();
    },

    mounted() {
        document.addEventListener('click', this.handleClickOutside);
        document.addEventListener('keydown', this.handleKeydown);
        window.addEventListener('focus', this.refreshSession);
        window.addEventListener('storage', this.onStorageChange);
        document.addEventListener('visibilitychange', this.onVisibilityChange);
        window.addEventListener('spa:auth-refresh', this.refreshSession);
    },

    beforeUnmount() {
        document.removeEventListener('click', this.handleClickOutside);
        document.removeEventListener('keydown', this.handleKeydown);
        window.removeEventListener('focus', this.refreshSession);
        window.removeEventListener('storage', this.onStorageChange);
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
        window.removeEventListener('spa:auth-refresh', this.refreshSession);
    },

    methods: {
        refreshSession() {
            this.session = readAuthSession();
            if (!this.session) {
                this.menuOpen = false;
            }
        },

        requestAuthRefresh() {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('spa:auth-refresh'));
            }
        },

        toggleConsoleSidebar() {
            if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('spa:console-sidebar-toggle'));
            }
        },

        toggleMenu() {
            this.refreshSession();
            if (!this.session) {
                return;
            }
            this.menuOpen = !this.menuOpen;
        },

        closeMenu() {
            this.menuOpen = false;
        },

        handleClickOutside(event) {
            const root = this.$refs.userMenu;
            if (!this.menuOpen || !root) {
                return;
            }
            if (!root.contains(event.target)) {
                this.menuOpen = false;
            }
        },

        handleKeydown(event) {
            if (event.key === 'Escape') {
                this.menuOpen = false;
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

        async logout() {
            if (this.loggingOut) {
                return;
            }

            this.menuOpen = false;
            this.loggingOut = true;
            try {
                await logoutCurrentSession();
            } finally {
                this.session = null;
                this.loggingOut = false;
                if (this.$route.path !== '/login') {
                    this.$router.replace('/login');
                }
            }
        }
    },

    template: `
        <header class="sticky top-0 z-50 border-b-2 border-[var(--ink)] bg-[var(--paper)]">
            <div class="mx-auto flex h-16 items-center justify-between gap-4 px-6 lg:px-8" :class="isConsole?'c-shell':'max-w-6xl'">
                <!-- Brand: inside the console the logo is replaced by the sidebar toggle on narrow screens -->
                <button
                    v-if="isConsole"
                    id="console-sidebar-toggle"
                    type="button"
                    class="group flex h-9 w-9 items-center justify-center border-2 border-[var(--ink)] bg-[var(--paper)] transition-colors hover:bg-[var(--paper-deep)] lg:hidden"
                    @click="toggleConsoleSidebar"
                    aria-label="打开控制台菜单"
                >
                    <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                        <path stroke-linecap="round" stroke-linejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
                    </svg>
                </button>

                <router-link
                    :class="isConsole ? 'hidden lg:flex' : 'flex'"
                    to="/"
                    class="group min-w-0 items-center gap-2.5"
                    @click="requestAuthRefresh"
                >
                    <img v-if="brand?.logo && brand.logo !== failedLogo" :src="brand.logo" alt="" referrerpolicy="no-referrer"
                        class="h-9 w-9 shrink-0 object-contain" @error="failedLogo = brand.logo">
                    <span v-else class="h-2.5 w-2.5 shrink-0 bg-[var(--accent)] transition-transform duration-200 group-hover:rotate-45"></span>
                    <span class="truncate text-lg font-black tracking-[-0.03em] text-[var(--ink)]">
                        {{ brand ? brand.name : 'SPA' }}
                    </span>
                </router-link>

                <!-- User menu -->
                <div class="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
                    <router-link v-if="showPlaza" to="/model-plaza" class="text-xs font-bold hover:text-[var(--accent)] hover:underline">模型广场</router-link>
                    <a v-if="brand?.docs" :href="brand.docs" target="_blank" rel="noopener noreferrer"
                        class="text-xs font-bold hover:underline"><span class="hidden sm:inline">使用</span>文档</a>
                    <router-link v-if="session" to="/console" class="font-mono text-xs font-bold text-[var(--accent)]">{{ isConsole ? balanceText : '控制台' }}</router-link>
                    <div v-if="session" ref="userMenu" class="relative">
                        <button
                            type="button"
                            @click="toggleMenu"
                            class="inline-flex h-10 max-w-[16rem] items-center gap-1.5 px-2 font-mono text-xs font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)]"
                            :aria-expanded="menuOpen"
                            aria-haspopup="menu"
                        >
                            <span class="truncate" :class="showPlaza ? 'max-w-[3rem] sm:max-w-[9rem]' : brand?.docs ? 'max-w-[4rem] sm:max-w-[9rem]' : 'max-w-[9rem]'">{{ displayName }}</span>
                            <svg
                                class="h-3.5 w-3.5 shrink-0 transition-transform duration-200"
                                :class="{ 'rotate-180': menuOpen }"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                stroke-width="2"
                            >
                                <path stroke-linecap="round" stroke-linejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
                            </svg>
                        </button>

                        <div
                            v-if="menuOpen"
                            role="menu"
                            class="absolute right-0 top-full z-50 mt-2 w-44 border-2 border-[var(--ink)] bg-[var(--paper)] shadow-ink-sm"
                        >
                            <div class="border-b-2 border-[var(--ink)] px-3 py-2">
                                <p class="font-mono text-[9px] font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">账户余额</p>
                                <p class="mt-0.5 font-mono text-base font-bold text-[var(--ink)]">{{ balanceText }}</p>
                            </div>

                            <router-link class="block border-b border-[var(--ink)] px-3 py-2 text-sm" to="/console/profile" @click="closeMenu">个人资料</router-link>
                            <button
                                type="button"
                                @click="logout"
                                :disabled="loggingOut"
                                class="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--paper-deep)] hover:text-[var(--danger)] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                <span>{{ loggingOut ? '退出中…' : '退出登录' }}</span>
                                <svg class="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    <router-link
                        v-else
                        :to="loginTarget"
                        class="group inline-flex h-10 items-center justify-center gap-2 border-2 border-[var(--ink)] bg-[var(--accent)] px-5 font-mono text-sm font-bold uppercase tracking-wider text-[var(--paper)] shadow-ink transition-all hover:translate-x-[2px] hover:translate-y-[2px]"
                    >
                        登录
                    </router-link>
                </div>
            </div>
        </header>
    `
};
