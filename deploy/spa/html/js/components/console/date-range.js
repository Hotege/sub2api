import { daysAgoDateKey } from '../../format.js';

export default {
    props: { start: String, end: String }, emits: ['update:start', 'update:end', 'change'],
    methods: {
        set(a, b) {
            this.$emit('update:start', a); this.$emit('update:end', b); this.$emit('change', a, b);
        },
        shortcut(days) { this.set(daysAgoDateKey(days - 1), daysAgoDateKey(0)); }
    },
    template: `<div class="c-row"><input type="date" aria-label="开始日期" :max="end" :value="start" @change="set($event.target.value,end)">
        <span>至</span><input type="date" aria-label="结束日期" :min="start" :value="end" @change="set(start,$event.target.value)">
        <button v-for="n in [1,7,30]" type="button" class="c-btn small" @click="shortcut(n)">{{ n===1?'今天':'近'+n+'天' }}</button></div>`
};
