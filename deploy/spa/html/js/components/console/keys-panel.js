import { formatDateTime } from '../../format.js';

const addresses = text => [...new Set(text.split(/[,，\s]+/).filter(Boolean))];
const expiry = date => date ? formatDateTime(date).replace(' ', 'T') : '';

export default {
    name: 'KeysPanel',
    props: { item: Object, groups: Array, rates: Object, busy: Boolean },
    emits: ['save', 'close'],
    data() {
        const key = this.item || {};
        return {
            form: {
                name: key.name || '', group_id: key.group_id ?? '',
                custom_key: '', expires_in_days: '', expires_at: expiry(key.expires_at),
                quota: key.quota || 0, rate_limit_5h: key.rate_limit_5h || 0,
                rate_limit_1d: key.rate_limit_1d || 0, rate_limit_7d: key.rate_limit_7d || 0,
                ip_whitelist: (key.ip_whitelist || []).join('\n'), ip_blacklist: (key.ip_blacklist || []).join('\n')
            },
            limits: { quota: '总额度', rate_limit_5h: '5 小时限额', rate_limit_1d: '1 天限额', rate_limit_7d: '7 天限额' }
        };
    },
    methods: {
        submit() {
            const f = this.form;
            if (!f.name || !f.group_id) return this.$toast('请填写名称并选择分组', 'error');
            const payload = {
                name: f.name, group_id: f.group_id,
                ip_whitelist: addresses(f.ip_whitelist), ip_blacklist: addresses(f.ip_blacklist)
            };
            for (const field of Object.keys(this.limits)) payload[field] = Number(f[field]);
            if (this.item) {
                // The backend distinguishes a missing date (unchanged) from an empty date (clear).
                if (f.expires_at !== expiry(this.item.expires_at)) {
                    payload.expires_at = f.expires_at ? new Date(f.expires_at).toISOString() : '';
                }
            } else {
                if (f.custom_key) payload.custom_key = f.custom_key;
                if (f.expires_in_days) payload.expires_in_days = f.expires_in_days;
            }
            this.$emit('save', payload);
        }
    },
    template: `
        <c-modal :title="item ? '编辑 API 密钥' : '创建 API 密钥'" @close="!busy && $emit('close')">
            <form class="c-form" @submit.prevent="submit">
                <label class="c-field">密钥名称<input required maxlength="64" v-model.trim="form.name" placeholder="例如：开发环境"></label>
                <label class="c-field">分组<select v-model="form.group_id" required>
                    <option disabled value="">请选择分组</option>
                    <option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }} · {{ g.platform }} · {{ rates[g.id] ?? g.rate_multiplier }}×</option>
                </select></label>
                <p v-if="!groups.length" class="c-muted c-wide">暂无可用分组，请检查订阅或联系管理员。</p>
                <label v-if="!item" class="c-field">自定义密钥（可选）
                    <input type="password" autocomplete="new-password" pattern="[A-Za-z0-9_\\-]{16,}" title="至少 16 位字母、数字、下划线或连字符" v-model.trim="form.custom_key" placeholder="留空自动生成">
                </label>
                <label v-if="!item" class="c-field">有效天数<input type="number" min="1" v-model.number="form.expires_in_days" placeholder="留空永久有效"></label>
                <label v-else class="c-field c-wide">到期时间（本地时间，清空取消到期）<input type="datetime-local" v-model="form.expires_at"></label>
                <p class="c-muted c-wide">按美元设置额度，0 表示不限额。</p>
                <label v-for="(label,key) in limits" :key="key" class="c-field">{{ label }} ($)<input required type="number" min="0" step="any" v-model.number="form[key]"></label>
                <label class="c-field">IP 白名单<textarea rows="3" v-model="form.ip_whitelist" placeholder="每行一个 IP 或 CIDR"></textarea></label>
                <label class="c-field">IP 黑名单<textarea rows="3" v-model="form.ip_blacklist" placeholder="每行一个 IP 或 CIDR"></textarea></label>
                <div class="c-actions c-wide"><button type="button" class="c-btn" :disabled="busy" @click="$emit('close')">取消</button>
                    <button class="c-btn primary" :disabled="busy || !groups.length">{{ busy ? '提交中…' : '保存' }}</button></div>
            </form>
        </c-modal>`
};
