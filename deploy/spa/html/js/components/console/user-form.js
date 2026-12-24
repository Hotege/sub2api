export default {
    name: 'AdminUserForm',
    props: { user: Object, groups: Array, busy: Boolean },
    emits: ['save'],
    inject: ['consoleState'],
    data() {
        const u = this.user || {};
        return {
            form: {
                email: u.email || '', username: u.username || '', password: '', notes: u.notes || '',
                concurrency: u.concurrency ?? 5, rpm_limit: u.rpm_limit ?? 0, role: u.role || 'user',
                restrict_public_groups: !!u.restrict_public_groups, allowed_groups: [...(u.allowed_groups || [])]
            },
            balance: '', rates: { ...u.group_rates }, filter: ''
        };
    },
    computed: {
        visible() {
            const query = this.filter.trim().toLowerCase();
            return this.groups.filter(g => [g.name, g.platform, g.id].join(' ').toLowerCase().includes(query));
        }
    },
    methods: {
        submit() {
            const body = { ...this.form };
            if (!body.password) delete body.password;
            if (!this.user) {
                if (this.balance !== '') body.balance = this.balance;
            } else {
                const rates = {};
                for (const [id, value] of Object.entries(this.rates)) {
                    const rate = value === '' ? null : value;
                    if (rate !== (this.user.group_rates?.[id] ?? null)) rates[id] = rate;
                }
                if (Object.keys(rates).length) body.group_rates = rates;
                // Avoid touching group permissions, especially when editing an admin.
                if (JSON.stringify(body.allowed_groups) === JSON.stringify(this.user.allowed_groups || [])) delete body.allowed_groups;
                for (const key of Object.keys(body)) if (body[key] === this.user[key]) delete body[key];
            }
            this.$emit('save', body);
        }
    },
    template: `
        <form class="c-stack" @submit.prevent="submit">
            <fieldset class="c-form" :disabled="busy">
                <label class="c-field">邮箱<input type="email" v-model.trim="form.email" required autocomplete="off"></label>
                <label class="c-field">用户名<input v-model.trim="form.username" autocomplete="off"></label>
                <label class="c-field">{{ user ? '新密码（留空不变）' : '密码' }}<input type="password" v-model="form.password" autocomplete="new-password" minlength="6" :required="!user"></label>
                <label class="c-field">角色<select v-model="form.role" :disabled="user?.id === consoleState.user.id"><option value="user">普通用户</option><option value="admin">管理员</option></select></label>
                <label class="c-field" v-if="!user">初始余额（留空用系统默认）<input type="number" step="any" min="0" v-model.number="balance"></label>
                <label class="c-field">并发上限<input type="number" min="0" v-model.number="form.concurrency" required></label>
                <label class="c-field">RPM 限制（0 不限）<input type="number" min="0" v-model.number="form.rpm_limit" required></label>
                <label class="c-field c-wide">管理员备注<textarea v-model.trim="form.notes" rows="2"></textarea></label>
                <div class="c-wide c-stack" v-if="groups.length">
                    <label><input type="checkbox" v-model="form.restrict_public_groups"> 仅允许使用勾选的公开分组</label>
                    <p class="c-muted">专属分组需勾选授权，订阅分组由有效订阅授权。{{ user ? '专属倍率留空恢复分组倍率。' : '' }}</p>
                    <input v-model="filter" placeholder="查找分组或平台" aria-label="查找分组">
                    <div class="c-table-wrap" style="max-height:16rem;overflow:auto">
                        <table class="c-table"><thead><tr><th>分组权限</th><th>默认倍率</th><th v-if="user">专属倍率</th></tr></thead>
                            <tbody><tr v-for="g in visible" :key="g.id">
                                <td><label><input type="checkbox" v-model="form.allowed_groups" :value="g.id" :disabled="g.subscription_type === 'subscription'"> {{ g.name }} · {{ g.subscription_type === 'subscription' ? '订阅' : g.is_exclusive ? '专属' : '公开' }}</label></td>
                                <td>×{{ g.rate_multiplier }}</td>
                                <td v-if="user"><input type="number" v-model.number="rates[g.id]" step="any" min="0.000001" :aria-label="g.name+' 专属倍率'" placeholder="默认"></td>
                            </tr></tbody>
                        </table>
                    </div>
                </div>
            </fieldset>
            <button type="submit" class="c-btn primary" :disabled="busy">{{ busy ? '提交中…' : user ? '保存修改' : '创建用户' }}</button>
        </form>`
};
