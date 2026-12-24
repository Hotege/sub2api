export default {
    props: { total: Number, page: { type: Number, default: 1 }, pageSize: { type: Number, default: 20 } },
    emits: ['update:page', 'update:pageSize', 'change'],
    inject: { consoleState: { default: null } },
    computed: {
        pages() { return Math.max(1, Math.ceil(this.total / this.pageSize)); },
        sizes() {
            const options = this.consoleState?.settings?.table_page_size_options || [10, 20, 50, 100];
            return [...new Set([...options, this.pageSize])].filter(n => Number.isInteger(n) && n > 0 && n <= 100).sort((a,b) => a-b);
        }
    },
    methods: {
        change(page, size = this.pageSize) {
            const next = Math.max(1, Math.min(Math.trunc(page) || 1, this.pages));
            this.$emit('update:pageSize', size);
            this.$emit('update:page', next);
            this.$emit('change', next, size);
        }
    },
    template: `<nav class="c-row c-pager" aria-label="分页">
        <span>共 {{ total }} 条</span>
        <select aria-label="每页条数" :value="pageSize" @change="change(1, Number($event.target.value))">
            <option v-for="n in sizes" :value="n">{{ n }} 条 / 页</option>
        </select>
        <button class="c-btn small" type="button" :disabled="page<=1" @click="change(page-1)">上一页</button>
        <input aria-label="页码" type="number" min="1" :max="pages" :value="page" @change="change($event.target.value)"> / {{ pages }}
        <button class="c-btn small" type="button" :disabled="page>=pages" @click="change(page+1)">下一页</button>
    </nav>`
};
