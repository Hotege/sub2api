export function resolveCell(row, key) {
    return key.split('.').reduce((obj, part) => obj?.[part], row);
}

export default {
    props: { columns: { type: Array, default: () => [] }, rows: { type: Array, default: () => [] },
        loading: Boolean, selected: Array, rowKey: { type: String, default: 'id' } },
    emits: ['sort', 'update:selected'],
    data: () => ({ sortKey: '', order: '' }),
    computed: {
        all() { return this.rows?.length && this.rows.every(row => this.selected?.includes(row[this.rowKey])); }
    },
    methods: {
        cell: resolveCell,
        display(value, column, row) {
            if (column.format) return column.format(value, row);
            if (typeof value === 'boolean') return value ? '是' : '否';
            if (value && typeof value === 'object') return value.name ?? value.label ?? '—';
            return value ?? '—';
        },
        select(rows, checked) {
            const ids = new Set(this.selected);
            for (const row of rows) checked ? ids.add(row[this.rowKey]) : ids.delete(row[this.rowKey]);
            this.$emit('update:selected', [...ids]);
        },
        sort(key) {
            this.order = this.sortKey === key && this.order === 'asc' ? 'desc' : 'asc';
            this.sortKey = key;
            this.$emit('sort', key, this.order);
        }
    },
    template: `<empty-state v-if="loading || !rows?.length" :loading="loading"/>
        <div v-else class="c-table-wrap" tabindex="0"><table class="c-table">
        <thead><tr>
            <th v-if="selected"><input type="checkbox" aria-label="选择本页" :checked="all" @change="select(rows,$event.target.checked)"></th>
            <th v-for="col in columns" :key="col.key" :style="{width:col.width}">
                <button v-if="col.sortable" type="button" @click="sort(col.key)">{{ col.label }} {{ sortKey===col.key ? (order==='asc'?'↑':'↓') : '↕' }}</button>
                <template v-else>{{ col.label }}</template>
            </th><th v-if="$slots.actions">操作</th>
        </tr></thead>
        <tbody><tr v-for="(row,index) in rows" :key="row[rowKey] ?? index">
            <td v-if="selected"><input type="checkbox" :aria-label="'选择第 '+(index+1)+' 行'" :checked="selected.includes(row[rowKey])" @change="select([row],$event.target.checked)"></td>
            <td v-for="col in columns" :key="col.key" :class="col.class">
                <slot :name="'cell-'+col.key" :row="row" :value="cell(row,col.key)" :index="index">{{ display(cell(row,col.key), col, row) }}</slot>
            </td>
            <td v-if="$slots.actions"><div class="c-actions"><slot name="actions" :row="row" :index="index"/></div></td>
        </tr></tbody></table></div>`
};
