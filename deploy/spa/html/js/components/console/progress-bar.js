export default {
    props: ['value', 'max'],
    computed: { percent() { return this.max > 0 ? Math.min(100, Math.max(0, 100 * Number(this.value || 0) / this.max)) : 0; } },
    template: `<div role="progressbar" class="c-progress" :aria-valuenow="percent"><div :style="{width:percent+'%'}"></div></div>`
};
