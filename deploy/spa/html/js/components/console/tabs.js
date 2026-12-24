export default {
    props: ['items', 'modelValue'], emits: ['update:modelValue', 'change'],
    template: `<div class="c-tabs"><button v-for="item in items" :key="item.value" type="button" :aria-pressed="item.value===modelValue"
        @click="$emit('update:modelValue',item.value);$emit('change',item.value)">{{ item.label }}</button></div>`
};
