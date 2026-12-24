import { nextTick, shallowRef } from 'vue';

const notice = shallowRef(null);
let timer;
export async function toast(message, type = 'success') {
    await nextTick();
    clearTimeout(timer);
    const dialog = Array.from(document.querySelectorAll('dialog[open]')).at(-1);
    notice.value = { message, type, target: dialog || document.body };
    timer = setTimeout(() => { notice.value = null; }, type === 'error' ? 6500 : 3200);
}
export default {
    setup() { return { notice }; },
    beforeUnmount() { clearTimeout(timer); },
    template: `<teleport v-if="notice" :to="notice.target"><button type="button" role="status" class="c-toast" :class="notice.type" @click="notice=null">{{ notice.message }}</button></teleport>`
};
