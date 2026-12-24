import { userAPI, userPage } from '../../api/user.js';

function webURL(value) {
    try {
        const url = new URL(value);
        if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url;
    } catch { /* malformed menu URL */ }
    return null;
}

function asset(slug, value) {
    const url = webURL(value);
    if (url) return url.href;
    const parts = value.split('/').filter(p => p && p !== '.');
    if (!parts.length || value.startsWith('/') || value.includes(':') || value.includes('\\') || parts.includes('..')) return '';
    return `/api/v1/pages/${encodeURIComponent(slug)}/images/${parts.map(encodeURIComponent).join('/')}`;
}

// Render text and a small set of explicit elements, never page-provided HTML
// or Vue templates. Fenced code blocks preserve whitespace and can be copied.
function blocks(markdown, slug) {
    const result = [];
    let fence = null;
    const finish = () => { result.push({ type: 'code', text: fence.join('\n') }); fence = null; };
    for (const line of markdown.split(/\r?\n/)) {
        if (line.startsWith('```')) {
            if (fence) finish(); else fence = [];
        } else if (fence) {
            fence.push(line);
        } else if (line.trim()) {
            const title = /^(#{1,6})\s+(.+)$/.exec(line);
            if (title) {
                result.push({ type: 'heading', level: title[1].length, text: title[2] });
                continue;
            }
            const tokens = [];
            let pos = 0;
            const text = line.replace(/^[-*+]\s+/, '• ');
            for (const match of text.matchAll(/(!?)\[([^\[\]]*)\]\(([^()\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g)) {
                if (match.index > pos) tokens.push({ text: text.slice(pos, match.index) });
                const [, image, label, href, bold, code] = match;
                if (bold || code) tokens.push({ type: bold ? 'strong' : 'code', text: bold || code });
                else {
                    const src = image ? asset(slug, href) : webURL(href)?.href;
                    tokens.push(src ? { type: image ? 'image' : 'link', src, text: label } : { text: match[0] });
                }
                pos = match.index + match[0].length;
            }
            if (pos < text.length) tokens.push({ text: text.slice(pos) });
            result.push({ type: 'paragraph', tokens });
        }
    }
    if (fence) finish();
    return result;
}

export default {
    name: 'CustomPage', mixins: [userPage], data: () => ({ content: [] }),
    computed: {
        item() {
            const items = this.consoleState.settings.custom_menu_items || [];
            return items.find(i => String(i.id) === this.$route.params.id && (i.visibility === 'user' || this.consoleState.user.role === 'admin'));
        },
        slug() { return this.item?.page_slug || (this.item?.url?.startsWith('md:') ? this.item.url.slice(3) : ''); },
        embedded() {
            const url = webURL(this.item?.url);
            if (!url || this.slug) return '';
            // External content must never receive the current session token.
            url.searchParams.set('theme', 'light');
            url.searchParams.set('lang', 'zh');
            url.searchParams.set('ui_mode', 'embedded');
            return url.href;
        }
    },
    watch: { slug: { immediate: true, handler() { this.load(); } } },
    methods: {
        load() {
            const slug = this.slug;
            if (slug) this.read(async opts => ({ content: blocks(await userAPI.markdown(slug, opts), slug) }));
        }
    },
    template: `
        <section class="c-stack">
            <page-header :title="item?.label || '自定义页面'">
                <a v-if="embedded && !item.hide_open_button" :href="embedded" class="c-btn" target="_blank" rel="noopener noreferrer">在新窗口打开</a>
            </page-header>
            <template v-if="slug">
                <empty-state v-if="loading || error || !content.length" :loading="loading" :error="error" @retry="load" />
                <article v-else class="c-card c-stack break-words">
                    <template v-for="(block,index) in content" :key="index">
                        <component v-if="block.type==='heading'" :is="'h'+block.level" class="font-bold" :class="block.level===1?'text-2xl':'text-lg'">{{ block.text }}</component>
                        <div v-else-if="block.type==='code'" class="bg-[var(--paper-deep)] p-3"><copy-button :text="block.text" /><pre class="overflow-auto">{{ block.text }}</pre></div>
                        <p v-else><template v-for="(t,j) in block.tokens" :key="j">
                            <a v-if="t.type==='link'" :href="t.src" rel="noopener noreferrer" target="_blank" class="underline text-[var(--accent)]">{{ t.text }}</a>
                            <img v-else-if="t.type==='image'" :src="t.src" loading="lazy" referrerpolicy="no-referrer" :alt="t.text" class="max-w-full">
                            <strong v-else-if="t.type==='strong'">{{ t.text }}</strong><code v-else-if="t.type==='code'">{{ t.text }}</code><span v-else>{{ t.text }}</span>
                        </template></p>
                    </template>
                </article>
            </template>
            <iframe v-else-if="embedded" :src="embedded" :title="item.label" referrerpolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" class="w-full h-[75vh] border-2 border-current"></iframe>
            <p v-else class="c-error">页面不存在，或尚未配置有效的链接。</p>
        </section>`
};
