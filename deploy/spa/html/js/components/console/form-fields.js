export default {
    props: { fields: Array, modelValue: Object }, emits: ['update:modelValue'],
    methods: {
        update(field, value) { this.$emit('update:modelValue', { ...this.modelValue, [field.key]: value }); },
        optionValue(option) { return option !== null && typeof option === 'object' ? option.value : option; },
        attrs(f) {
            return { required: f.required, disabled: f.disabled, placeholder: f.placeholder, min: f.min,
                max: f.max, step: f.step ?? (f.type === 'number' ? 'any' : undefined), maxlength: f.maxlength,
                autocomplete: f.type === 'password' ? 'new-password' : undefined };
        }
    },
    template: `<div class="c-form">
        <label v-for="f in fields" :key="f.key" class="c-field" :class="{'c-wide':f.wide || f.type==='textarea'}">
            <span>{{ f.label }}{{ f.required ? ' *' : '' }}</span>
            <textarea v-if="f.type==='textarea'" v-bind="attrs(f)" :rows="f.rows||4" :value="modelValue[f.key]" @input="update(f,$event.target.value)"></textarea>
            <select v-else-if="f.type==='select'||f.type==='multiselect'" :multiple="f.type==='multiselect'" v-bind="attrs(f)"
                @change="update(f,f.type==='multiselect'?Array.from($event.target.selectedOptions,o=>optionValue(f.options[o.index])):optionValue(f.options[$event.target.selectedIndex]))">
                <option v-for="(o,i) in f.options" :key="i" :value="optionValue(o)" :disabled="o?.disabled"
                    :selected="f.type==='multiselect'?(modelValue[f.key]||[]).includes(optionValue(o)):modelValue[f.key]===optionValue(o)">{{ o?.label ?? o }}</option>
            </select>
            <input v-else-if="f.type==='checkbox'" type="checkbox" v-bind="attrs(f)" :checked="modelValue[f.key]" @change="update(f,$event.target.checked)">
            <input v-else :type="f.type||'text'" v-bind="attrs(f)" :value="modelValue[f.key]"
                @input="update(f,f.type==='number' && $event.target.value!=='' ? $event.target.valueAsNumber : $event.target.value)">
            <small v-if="f.help" class="c-muted">{{ f.help }}</small>
        </label>
    </div>`
};
