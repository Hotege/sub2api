import { usageAPI } from '../../api/user.js';
import { findNavItem } from '../../console-nav.js';
import { formatDateTime } from '../../format.js';
import { markdownLines } from '../../markdown.js';

const REFRESH_MS = 20 * 60 * 1000;
const READ_BATCH = 4;

export default {
    name: 'AnnouncementCenter',
    data: () => ({
        bell: findNavItem('/console/admin/announcements').icon,
        items: [], listOpen: false, selected: null,
        popups: [], position: 0, shown: new Set(),
        loading: false, saving: false, loadError: '', readError: '',
        lastFetch: 0, lifecycle: new AbortController()
    }),
    computed: {
        unread() { return this.items.filter(item => !item.read_at); },
        lines() { return markdownLines(this.selected?.content || ''); }
    },
    watch: {
        '$route.fullPath'() { this.refresh(); }
    },
    mounted() {
        document.addEventListener('visibilitychange', this.onVisibility);
        this.refresh();
    },
    beforeUnmount() {
        document.removeEventListener('visibilitychange', this.onVisibility);
        this.lifecycle.abort();
    },
    methods: {
        time: formatDateTime,
        onVisibility() {
            if (document.visibilityState === 'visible') this.refresh();
        },
        async refresh(force = false) {
            if (this.loading || this.saving || this.selected || this.lifecycle.signal.aborted) return;
            if (!force && (this.listOpen || Date.now() - this.lastFetch < REFRESH_MS)) return;
            this.loading = true;
            this.loadError = '';
            try {
                const signal = AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(15000)]);
                const items = await usageAPI.announcements(null, { signal });
                signal.throwIfAborted();
                // Keep deduplication scoped to the current account and visible announcements.
                const shown = new Set();
                const popups = [];
                for (const item of items) {
                    if (item.notify_mode !== 'popup' || item.read_at) continue;
                    if (this.shown.has(item.id)) shown.add(item.id);
                    else popups.push(item);
                }
                this.items = items;
                this.shown = shown;
                this.popups = popups;
                this.position = 0;
                this.lastFetch = Date.now();
                // Never interrupt a manually opened list with an automatic dialog.
                if (!this.listOpen) this.nextPopup();
            } catch (error) {
                if (this.lifecycle.signal.aborted) return;
                this.lastFetch = 0;
                this.loadError = error.name === 'TimeoutError' ? '公告加载超时' : error.message;
            } finally { this.loading = false; }
        },
        nextPopup() {
            this.selected = null;
            while (this.position < this.popups.length) {
                const item = this.popups[this.position++];
                if (item.read_at || this.shown.has(item.id)) continue;
                this.shown.add(item.id);
                this.selected = item;
                break;
            }
        },
        openList() {
            this.listOpen = true;
            return this.refresh(true);
        },
        openDetail(item) {
            this.selected = item;
            this.readError = '';
            if (!item.read_at) return this.markRead([item]);
        },
        close() {
            this.readError = '';
            if (this.listOpen && this.selected) {
                this.selected = null;
                return;
            }
            this.listOpen = false;
            this.nextPopup();
        },
        async acknowledge() {
            if (await this.markRead([this.selected])) this.close();
        },
        async markRead(items) {
            if (this.loading || this.saving || this.lifecycle.signal.aborted) return false;
            this.saving = true;
            this.readError = '';
            try {
                // The API marks one announcement per request. Bound both concurrency and total wait.
                const signal = AbortSignal.any([this.lifecycle.signal, AbortSignal.timeout(15000)]);
                let failed = 0;
                for (let i = 0; i < items.length; i += READ_BATCH) {
                    signal.throwIfAborted();
                    const results = await Promise.allSettled(items.slice(i, i + READ_BATCH).map(async item => {
                        await usageAPI.markRead(item.id, { signal });
                        signal.throwIfAborted();
                        item.read_at = new Date().toISOString();
                    }));
                    failed += results.filter(result => result.status === 'rejected').length;
                }
                signal.throwIfAborted();
                if (failed) this.readError = `${failed} 条公告未能标为已读，请重试。`;
                return !failed;
            } catch (error) {
                if (!this.lifecycle.signal.aborted) this.readError = error.name === 'TimeoutError' ? '标记已读超时，请重试。' : error.message;
                return false;
            } finally { this.saving = false; }
        }
    },
    template: `
        <button type="button" class="c-btn small c-ann-trigger" aria-haspopup="dialog" @click="openList"
            :aria-label="unread.length ? '公告，' + unread.length + ' 条未读' : '公告'">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path :d="bell" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>公告
            <span v-if="unread.length" class="c-badge c-ann-unread">{{ unread.length }}</span>
        </button>

        <c-modal v-if="listOpen && !selected" title="公告中心" :busy="saving" @close="close">
            <div class="c-stack">
                <div class="c-row c-ann-summary">
                    <span class="c-muted" aria-live="polite">共 {{ items.length }} 条 · {{ unread.length }} 条未读</span>
                    <button v-if="unread.length" class="c-btn small" :disabled="loading || saving" @click="markRead(unread)">
                        {{ saving ? '正在标记…' : '全部已读' }}
                    </button>
                </div>
                <p v-if="readError" class="c-error" role="alert">{{ readError }}</p>
                <empty-state v-if="loading || loadError || !items.length" :loading="loading" :error="loadError"
                    message="暂无公告" @retry="refresh(true)"/>
                <div v-if="!loading && items.length" class="c-ann-list">
                    <button v-for="item in items" :key="item.id" class="c-ann-item" :disabled="saving" @click="openDetail(item)">
                        <span class="c-badge" :class="{'c-ann-unread': !item.read_at}">{{ item.read_at ? '已读' : '未读' }}</span>
                        <span><strong>{{ item.title }}</strong><time class="c-muted">{{ time(item.created_at) }}</time></span>
                        <span aria-hidden="true">→</span>
                    </button>
                </div>
            </div>
        </c-modal>

        <c-modal v-if="selected" :key="selected.id" :title="listOpen ? '公告详情' : '系统公告'" :busy="saving" @close="close">
            <article class="c-stack">
                <div class="c-row">
                    <span class="c-badge" :class="{'c-ann-unread': !selected.read_at}">{{ selected.read_at ? '已读' : '未读' }}</span>
                    <time class="c-muted">{{ time(selected.created_at) }}</time>
                </div>
                <h2>{{ selected.title }}</h2>
                <div class="c-ann-body">
                    <component v-for="(line, i) in lines" :key="i" :is="line.level ? 'h' + Math.min(6, line.level + 2) : 'p'">
                        <template v-for="(part, j) in line.parts" :key="j">
                            <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer">{{ part.text }}</a>
                            <strong v-else-if="part.bold">{{ part.text }}</strong>
                            <code v-else-if="part.code">{{ part.text }}</code>
                            <span v-else>{{ part.text }}</span>
                        </template>
                    </component>
                </div>
                <p v-if="readError" class="c-error" role="alert">{{ readError }}</p>
            </article>
            <template #footer>
                <span v-if="!listOpen && popups.length > 1" class="c-ann-position c-muted">{{ position }} / {{ popups.length }}</span>
                <button v-if="listOpen" class="c-btn" :disabled="saving" @click="close">返回列表</button>
                <button v-if="!listOpen || readError" class="c-btn primary" :disabled="saving" @click="acknowledge">
                    {{ saving ? '正在标记…' : listOpen ? '重试标为已读' : '我已知晓' }}
                </button>
            </template>
        </c-modal>`
};
