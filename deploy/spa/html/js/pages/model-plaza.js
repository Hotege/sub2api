import { readAuthSession } from '../auth.js';
import { getModelPlaza, groupRate, plazaAccess } from '../api/model-plaza.js';
import { parseSiteBrand } from '../site-brand.js';
import { markdownLines } from '../markdown.js';
import ModelPricing from '../components/model-pricing.js';

const filters = () => ({ query: '', platform: '', groupId: '', rate: '' });
const viewer = () => {
    const session = readAuthSession();
    return session ? session.user?.id ?? 'authenticated' : null;
};

export default {
    name: 'ModelPlaza',
    components: { ModelPricing },
    inject: { siteBrand: {}, consoleState: { default: null } },
    data: () => ({
        ...filters(), groups: [], description: [], loading: false, error: '', request: null, viewerId: null
    }),
    computed: {
        settings() { return this.consoleState?.settings || this.$route.meta.plazaSettings; },
        loginLink() { return { path: '/login', query: { redirect: this.$route.fullPath } }; },
        platforms() { return [...new Set(this.groups.map(g => g.platform).filter(Boolean))].sort(); },
        platformGroups() { return this.groups.filter(g => !this.platform || g.platform === this.platform); },
        rates() { return [...new Set(this.platformGroups.map(groupRate))].sort((a, b) => a - b); },
        groupOptions() { return this.platformGroups.filter(g => this.rate === '' || groupRate(g) === this.rate); },
        results() {
            const search = this.query.trim().toLowerCase();
            return this.groupOptions.filter(group => this.groupId === '' || group.id === this.groupId)
                .map(group => search ? { ...group, models: group.models.filter(m => m.name.toLowerCase().includes(search)) } : group)
                .filter(group => group.models.length)
                .sort((a, b) => groupRate(a) - groupRate(b) || a.name.localeCompare(b.name));
        },
        modelCount() { return new Set(this.results.flatMap(g => g.models.map(m => m.name))).size; }
    },
    created() {
        if (!this.consoleState) Object.assign(this.siteBrand, parseSiteBrand(this.settings));
        this.load();
    },
    mounted() {
        // ConsoleLayout already tears down its children when the account changes.
        if (!this.consoleState) {
            window.addEventListener('storage', this.checkViewer);
            window.addEventListener('spa:auth-refresh', this.checkViewer);
            window.addEventListener('focus', this.checkViewer);
        }
    },
    beforeUnmount() {
        this.request?.abort();
        this.request = null;
        window.removeEventListener('storage', this.checkViewer);
        window.removeEventListener('spa:auth-refresh', this.checkViewer);
        window.removeEventListener('focus', this.checkViewer);
    },
    methods: {
        groupRate,
        reset() { Object.assign(this, filters()); },
        checkViewer() {
            if (viewer() === this.viewerId) return;
            this.reset();
            this.load();
        },
        async load() {
            this.request?.abort();
            this.groups = [];
            this.description = [];
            this.viewerId = viewer();
            this.error = '';
            this.loading = true;
            const controller = this.request = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15000);
            try {
                if (this.settings) {
                    const access = plazaAccess(this.settings, readAuthSession());
                    if (access === 'login') return this.$router.replace(this.loginLink);
                    if (access !== 'allowed') return this.$router.replace(this.viewerId === null ? '/' : '/console');
                }
                const data = await getModelPlaza(controller.signal);
                if (this.request !== controller) return;
                if (viewer() !== this.viewerId) return this.checkViewer();
                this.groups = data.groups || [];
                if (this.platform && !this.platforms.includes(this.platform)) this.platform = '';
                if (this.rate !== '' && !this.rates.includes(this.rate)) this.rate = '';
                if (this.groupId !== '' && !this.groupOptions.some(group => group.id === this.groupId)) this.groupId = '';
                if (data.description?.trim()) this.description = markdownLines(data.description.trim());
            } catch (error) {
                if (this.request !== controller) return;
                if (error.status === 401) return this.$router.replace(this.loginLink);
                if (error.status === 404 || error.status === 403) {
                    if (error.status === 404) this.consoleState?.refreshSettings().catch(() => {});
                    return this.$router.replace(readAuthSession() ? '/console' : '/');
                }
                this.error = controller.signal.aborted ? '加载模型广场超时' : error.message || '加载模型广场失败';
            } finally {
                clearTimeout(timeout);
                if (this.request === controller) {
                    this.loading = false;
                    this.request = null;
                }
            }
        }
    },
    template: `
        <div :class="{ 'plaza-public': !consoleState }">
            <section class="console-ui c-stack model-plaza">
                <header class="c-heading">
                    <div>
                        <div v-if="!consoleState" class="plaza-kicker">MODEL PLAZA</div>
                        <h1>模型广场</h1>
                        <p class="c-muted">Token 价格按每百万 Token 展示，其他计费方式以标注单位为准。实付价已包含所示倍率。</p>
                    </div>
                    <div class="c-row">
                        <router-link v-if="!consoleState && viewerId === null" class="c-btn primary" :to="loginLink">登录查看专属价格</router-link>
                        <button type="button" class="c-btn" @click="load" :disabled="loading">刷新</button>
                    </div>
                </header>
                <empty-state v-if="loading || error" :loading="loading" :error="error" @retry="load"/>
                <template v-else>
                    <aside v-if="description.length" class="c-card c-ann-body" aria-label="价格说明">
                        <component v-for="(line, i) in description" :key="i" :is="line.level ? 'h' + Math.min(6, line.level + 1) : 'p'">
                            <template v-for="(part, j) in line.parts" :key="j">
                                <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer">{{ part.text }}</a>
                                <strong v-else-if="part.bold">{{ part.text }}</strong>
                                <code v-else-if="part.code">{{ part.text }}</code>
                                <span v-else>{{ part.text }}</span>
                            </template>
                        </component>
                    </aside>
                    <div class="c-card plaza-filters" role="search">
                        <label class="c-field">搜索模型<input v-model="query" type="search" placeholder="输入模型名称或 ID"></label>
                        <label class="c-field">平台<select v-model="platform" @change="rate = ''; groupId = ''">
                            <option value="">全部平台</option><option v-for="p in platforms" :key="p" :value="p">{{ p }}</option>
                        </select></label>
                        <label class="c-field">分组<select v-model="groupId">
                            <option value="">全部分组</option><option v-for="g in groupOptions" :key="g.id" :value="g.id">{{ g.name }}</option>
                        </select></label>
                        <label class="c-field">生效倍率<select v-model="rate" @change="groupId = ''">
                            <option value="">全部倍率</option><option v-for="r in rates" :key="r" :value="r">×{{ r }}</option>
                        </select></label>
                        <button type="button" class="c-btn" @click="reset">重置筛选</button>
                    </div>
                    <p class="c-muted" aria-live="polite">{{ results.length }} 个分组 · {{ modelCount }} 个模型{{ viewerId === null ? ' · 当前仅展示公开分组' : '' }}</p>
                    <empty-state v-if="!results.length" :message="groups.length ? '未找到匹配的模型，请调整筛选条件。' : '暂无可展示的模型。'"/>
                    <article v-for="group in results" :key="group.id" class="c-card plaza-group">
                        <header>
                            <div class="c-row">
                                <h2>{{ group.name }}</h2>
                                <span v-if="group.platform" class="c-badge">{{ group.platform }}</span>
                                <span class="c-badge good" v-if="group.subscription_type === 'subscription'">订阅</span>
                                <span class="c-badge plaza-special" v-if="group.is_exclusive">专属分组</span>
                                <span class="c-badge plaza-special" v-if="group.user_rate_multiplier != null">个人倍率 <s>×{{ group.rate_multiplier }}</s> ×{{ groupRate(group) }}</span>
                                <span class="c-badge good" v-else>分组倍率 ×{{ groupRate(group) }}</span>
                                <span class="c-muted">{{ group.models.length }} 个模型</span>
                            </div>
                            <p v-if="group.description">{{ group.description }}</p>
                            <p v-if="group.peak_rate_enabled && group.peak_start && group.peak_end">
                                高峰 {{ group.peak_start }}–{{ group.peak_end }}（{{ settings?.server_utc_offset ? 'UTC' + settings.server_utc_offset : '服务器时间' }}）
                                在下表价格基础上另乘 ×{{ group.peak_rate_multiplier }}，分时价格也适用。
                            </p>
                        </header>
                        <model-pricing :group="group"/>
                    </article>
                </template>
            </section>
        </div>`
};
