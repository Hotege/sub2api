// Native modal dialogs keep keyboard focus inside the topmost dialog, including
// a confirmation or TOTP challenge opened above an edit form.
export default {
    props: { title: String, busy: Boolean, wide: Boolean }, emits: ['close'],
    mounted() { this.$refs.dialog.showModal(); },
    beforeUnmount() { this.$refs.dialog.close(); },
    methods: { close() { if (!this.busy) this.$emit('close'); } },
    template: `<dialog ref="dialog" class="c-dialog console-ui" :class="{'is-wide':wide}" :aria-label="title" @cancel.prevent="close" @submit.stop>
        <header class="c-heading"><h2>{{ title }}</h2><button type="button" class="c-btn small" aria-label="关闭" :disabled="busy" @click="close">✕</button></header>
        <div class="c-dialog-content"><slot/></div><footer v-if="$slots.footer" class="c-actions"><slot name="footer"/></footer>
    </dialog>`
};
