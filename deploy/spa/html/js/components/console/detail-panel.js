export default {
    props: { items: Array },
    template: `<dl class="c-details"><div v-for="(item,i) in items" :key="i"><dt>{{ item.label }}</dt><dd>{{ item.value ?? '—' }}</dd></div></dl>`
};
