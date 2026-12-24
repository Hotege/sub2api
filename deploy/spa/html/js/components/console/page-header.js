export default {
    props: { title: String, description: String },
    template: `<header class="c-heading"><div><h1>{{ title }}</h1><p class="c-muted" v-if="description">{{ description }}</p></div>
        <div v-if="$slots.default" class="c-actions"><slot/></div></header>`
};
