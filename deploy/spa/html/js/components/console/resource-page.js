// load(params, { signal }) returns a server page { items, total } or an array
// for client pagination. Mutations call refresh() to keep the current page;
// a new search resets the page and each request clears any previous selection.
export default {
    props: {
        title: String, description: String, load: { type: Function, required: true },
        columns: Array, filters: { type: Object, default: () => ({}) }, selected: Array
    },
    emits: ['update:selected', 'loaded'],
    inject: { consoleState: { default: null } },
    data() {
        const preferred = Number(this.consoleState?.settings?.table_default_page_size);
        const size = Number.isInteger(preferred) && preferred > 0 && preferred <= 100 ? preferred : 20;
        return { query: { ...this.filters }, sort: {}, items: [], total: 0, page: 1, size,
            error: '', loading: false, controller: null };
    },
    mounted() { this.refresh(); },
    beforeUnmount() { this.controller?.abort(); },
    computed: {
        cells() { return Object.keys(this.$slots).filter(key => key.startsWith('cell-')); }
    },
    methods: {
        search() { this.page = 1; return this.refresh(); },
        reset() { this.query = { ...this.filters }; this.sort = {}; this.search(); },
        sortBy(key, order) { this.sort = { sort_by: key, sort_order: order }; this.search(); },
        async refresh() {
            this.controller?.abort();
            this.controller = new AbortController();
            const { signal } = this.controller;
            this.loading = true;
            this.error = '';
            if (this.selected?.length) this.$emit('update:selected', []);
            try {
                const result = await this.load({ ...this.query, ...this.sort, page: this.page, page_size: this.size }, { signal });
                if (signal.aborted) return;
                const list = Array.isArray(result) ? result : result?.items;
                if (!Array.isArray(list)) throw new Error('服务器未返回有效列表');
                this.total = Number(result.total ?? list.length);
                const last = Math.max(1, Math.ceil(this.total / this.size));
                if (this.page > last) { this.page = last; return this.refresh(); }
                this.items = Array.isArray(result) ? list.slice((this.page - 1) * this.size, this.page * this.size) : list;
                this.$emit('loaded', result);
            } catch (error) {
                if (!signal.aborted) { this.error = error.message; this.items = []; this.total = 0; }
            } finally {
                if (!signal.aborted) this.loading = false;
            }
        }
    },
    template: `<section class="c-stack">
        <page-header :title="title" :description="description">
            <slot name="actions" :refresh="refresh"/><button type="button" class="c-btn" :disabled="loading" @click="refresh">刷新</button>
        </page-header>
        <form v-if="$slots.filters" class="c-card c-row" @submit.prevent="search">
            <slot name="filters" :filters="query" :refresh="search"/>
            <filter-bar @reset="reset"/>
        </form>
        <slot :items="items" :total="total" :refresh="refresh" :filters="query"/>
        <empty-state v-if="error" :error="error" @retry="refresh"/>
        <div v-else class="c-stack">
            <data-table :rows="items" :columns="columns" :loading="loading" @sort="sortBy" :selected="selected" @update:selected="$emit('update:selected',$event)">
                <template v-for="key in cells" #[key]="props"><slot :name="key" v-bind="props"/></template>
                <template v-if="$slots['row-actions']" #actions="props"><slot name="row-actions" v-bind="props"/></template>
            </data-table>
            <c-pagination v-model:page="page" v-model:page-size="size" :total="total" @change="refresh"/>
        </div>
    </section>`
};
