import groupsAPI, { groupPlatforms } from '../../api/admin/groups.js';
import { formatCost, formatDateTime, formatNumber } from '../../format.js';

// All four management views use group selectors and the same cancelable editor lifecycle.
export const groupAdminMixin = {
    inject: ['consoleState'],
    data() {
        return {
            groups: [], groupsError: '', selected: [], modal: '', target: null, busy: false, pending: false, error: '',
            lifetime: new AbortController(), editor: null, groupRequest: null
        };
    },
    mounted() { this.loadGroups(); },
    beforeUnmount() { this.lifetime.abort(); this.editor?.abort(); this.groupRequest?.abort(); },
    methods: {
        cost: formatCost, date: formatDateTime, number: formatNumber,
        async loadGroups() {
            this.groupRequest?.abort();
            this.groupRequest = new AbortController();
            const { signal } = this.groupRequest;
            this.groupsError = '';
            try {
                const list = await groupsAPI.all({ signal }, true);
                if (!signal.aborted) this.groups = list;
            } catch (e) {
                if (!signal.aborted) this.groupsError = e.message;
            }
        },
        close() {
            if (this.busy) return;
            this.editor?.abort();
            this.modal = this.error = '';
            this.target = null;
            this.pending = false;
        },
        async show(modal, target, request) {
            if (this.busy) return;
            this.close();
            this.modal = modal;
            this.target = target;
            if (!request) return;
            this.editor = new AbortController();
            const { signal } = this.editor;
            this.pending = true;
            try {
                const result = await request({ signal });
                if (!signal.aborted) return result;
            } catch (e) {
                if (!signal.aborted) this.error = e.message;
            } finally { if (!signal.aborted) this.pending = false; }
        },
        async save(request, confirmation = '', message = '操作成功') {
            if (this.busy || this.pending) return;
            this.busy = true;
            const { signal } = this.lifetime;
            try {
                if (confirmation && !(await this.$confirm(confirmation))) return;
                if (signal.aborted) return;
                const result = await request({ signal });
                if (signal.aborted || result === false) return;
                this.modal = '';
                this.target = null;
                if (message) this.$toast(message, 'success');
                this.$refs.list?.refresh();
                return result ?? true;
            } catch (e) {
                if (!signal.aborted) this.$toast(e.message, 'error');
            } finally { this.busy = false; }
        }
    }
};

const limits = { daily_limit_usd: '每日', weekly_limit_usd: '每周', monthly_limit_usd: '每月' };
const prices = {
    image_price_1k: '1K 图片', image_price_2k: '2K 图片', image_price_4k: '4K 图片', image_price_8k: '8K 图片',
    video_price_480p: '480p 视频', video_price_720p: '720p 视频', video_price_1080p: '1080p 视频',
    web_search_price_per_call: '网络搜索 / 次', search_price_per_1k: '搜索 / 千次',
    audio_realtime_price_per_min: '实时语音 / 分钟', audio_tts_price_per_million_chars: 'TTS / 百万字符', audio_stt_price_per_hour: 'STT / 小时'
};

export default {
    name: 'AdminGroupForm',
    props: { group: Object, groups: Array, busy: Boolean },
    emits: ['save'],
    inject: ['consoleState'],
    data() {
        const g = this.group || {};
        const form = {
            name: '', description: '', platform: 'openai', subscription_type: 'standard', is_exclusive: false,
            rate_multiplier: 1, rpm_limit: 0, peak_rate_enabled: false, peak_start: '09:00', peak_end: '18:00', peak_rate_multiplier: 1
        };
        for (const key of [...Object.keys(form), ...Object.keys(limits), ...Object.keys(prices),
            'allow_image_generation', 'allow_batch_image_generation', 'long_context_pricing_enabled', 'require_oauth_only',
            'require_privacy_set', 'claude_code_only', 'allow_messages_dispatch', 'allow_live']) {
            if (g[key] != null) form[key] = g[key];
        }
        return {
            platforms: groupPlatforms, form, original: { ...form }, limits, prices, sources: [],
            allowlist: !!g.model_allowlist?.enabled, models: (g.model_allowlist?.models || []).join('\n'),
            candidates: [], loading: false, controller: null
        };
    },
    computed: {
        simple() { return this.consoleState.simpleMode; },
        available() { return this.groups.filter(g => g.id !== this.group?.id && g.platform === this.form.platform); }
    },
    beforeUnmount() { this.controller?.abort(); },
    methods: {
        changePlatform() {
            this.controller?.abort();
            this.candidates = [];
            this.sources = [];
            this.models = '';
            this.allowlist = false;
            for (const key of ['claude_code_only', 'allow_live', 'allow_batch_image_generation', 'allow_messages_dispatch']) delete this.form[key];
        },
        async getModels() {
            this.loading = true;
            this.controller = new AbortController();
            try {
                const result = await groupsAPI.candidates(this.group?.id || 0, this.form.platform, { signal: this.controller.signal });
                this.candidates = result.models || [];
                if (!this.candidates.length) this.$toast('当前平台暂无候选模型');
            } catch (e) {
                if (e.name !== 'AbortError') this.$toast(e.message, 'error');
            } finally { this.loading = false; }
        },
        submit() {
            const body = { ...this.form };
            if (this.simple) {
                this.$emit('save', { name: body.name, description: body.description, platform: body.platform });
                return;
            }
            if (this.group) {
                for (const field of Object.keys(body)) if (body[field] === this.original[field]) delete body[field];
            } else if (!body.peak_rate_enabled) {
                for (const field of ['peak_start', 'peak_end', 'peak_rate_multiplier']) delete body[field];
            }
            for (const key of Object.keys(limits)) if (body[key] === '') body[key] = null;
            for (const key of Object.keys(prices)) if (body[key] === '') body[key] = -1;
            const models = [...new Set(this.models.split(/[\s,，]+/).filter(Boolean))];
            if (this.allowlist && !models.length) return this.$toast('启用白名单前请添加模型', 'error');
            if (this.allowlist !== !!this.group?.model_allowlist?.enabled || this.models !== (this.group?.model_allowlist?.models || []).join('\n')) {
                body.model_allowlist = { enabled: this.allowlist, models };
            }
            if (this.sources.length) body.copy_accounts_from_group_ids = this.sources;
            this.$emit('save', body);
        }
    },
    template: `
        <form class="c-stack" @submit.prevent="submit">
            <fieldset class="c-form" :disabled="busy">
                <label class="c-field">名称<input v-model.trim="form.name" required></label>
                <label class="c-field">平台<select v-model="form.platform" :disabled="!!group" @change="changePlatform"><option v-for="(name,id) in platforms" :value="id" :disabled="simple && id==='composite'">{{ name }}</option></select></label>
                <label class="c-field c-wide">说明<textarea v-model.trim="form.description" rows="2"></textarea></label>
                <template v-if="!simple">
                    <label class="c-field">计费类型<select v-model="form.subscription_type"><option value="standard">余额计费</option><option value="subscription">订阅计费</option></select></label>
                    <label class="c-field">分组倍率<input type="number" step="any" min="0" v-model.number="form.rate_multiplier" required></label>
                    <label class="c-field">RPM 限制（0 不限）<input type="number" min="0" v-model.number="form.rpm_limit" required></label>
                    <label><input type="checkbox" v-model="form.is_exclusive"> 仅授权用户可用</label>
                    <template v-if="form.subscription_type==='subscription'">
                        <label class="c-field" v-for="(title,key) in limits">{{ title }}额度（USD）<input type="number" step="any" min="0" v-model.number="form[key]" placeholder="不限"></label>
                    </template>
                    <details class="c-wide c-card"><summary>模型访问与分发</summary>
                        <div class="c-stack">
                            <label><input type="checkbox" v-model="form.require_oauth_only"> 仅 OAuth 账号</label>
                            <label><input type="checkbox" v-model="form.require_privacy_set"> 要求已设置隐私选项</label>
                            <label v-if="form.platform==='anthropic'"><input type="checkbox" v-model="form.claude_code_only"> 仅 Claude Code</label>
                            <label v-if="form.platform==='openai'"><input type="checkbox" v-model="form.allow_messages_dispatch"> 启用 Messages 分发</label>
                            <label v-if="form.platform==='gemini'"><input type="checkbox" v-model="form.allow_live"> 开放 Live</label>
                            <label><input type="checkbox" v-model="allowlist"> 启用模型白名单</label>
                            <template v-if="allowlist">
                                <textarea v-model="models" placeholder="每行一个模型 ID" rows="4"></textarea>
                                <button type="button" class="c-btn small" @click="getModels" :disabled="loading">加载候选模型</button>
                                <div class="c-row" style="max-height:12rem;overflow:auto"><button type="button" class="c-btn small" v-for="model in candidates" @click="models += '\\n'+model">+ {{ model }}</button></div>
                            </template>
                        </div>
                    </details>
                    <details class="c-wide c-card"><summary>峰时、长上下文和多媒体计费</summary>
                        <div class="c-form">
                            <label><input type="checkbox" v-model="form.long_context_pricing_enabled"> 长上下文计费</label>
                            <label><input type="checkbox" v-model="form.peak_rate_enabled"> 启用峰时倍率</label>
                            <template v-if="form.peak_rate_enabled">
                                <label class="c-field">开始<input type="time" required v-model="form.peak_start"></label>
                                <label class="c-field">结束<input type="time" required v-model="form.peak_end"></label>
                                <label class="c-field">峰时倍率<input type="number" step="any" min="0" required v-model.number="form.peak_rate_multiplier"></label>
                            </template>
                            <label><input type="checkbox" v-model="form.allow_image_generation"> 允许生图</label>
                            <label v-if="form.platform==='gemini'"><input type="checkbox" v-model="form.allow_batch_image_generation"> 允许批量生图</label>
                            <label class="c-field" v-for="(title,key) in prices">{{ title }}（USD）<input type="number" min="0" step="any" placeholder="默认" v-model.number="form[key]"></label>
                        </div>
                    </details>
                    <details v-if="available.length" class="c-wide c-card"><summary>从其他分组复制账号</summary>
                        <p v-if="group" class="c-error">选择后会替换当前分组已有的账号关联。</p>
                        <div class="c-row"><label v-for="g in available" :key="g.id"><input type="checkbox" v-model="sources" :value="g.id"> {{ g.name }}</label></div>
                    </details>
                </template>
            </fieldset>
            <button type="submit" class="c-btn primary" :disabled="busy">{{ busy ? '提交中…' : group ? '保存修改' : '创建分组' }}</button>
        </form>`
};
