import { ref } from 'vue';

const request = ref(null);
let resolveCurrent;
function finish(value) {
    resolveCurrent?.(value);
    resolveCurrent = null;
    request.value = null;
}
export function confirmAction(message, totp = false) {
    if (request.value) return Promise.resolve(false);
    return new Promise(resolve => {
        resolveCurrent = resolve;
        request.value = { message, totp, code: '' };
    });
}
export default {
    setup() { return { request, finish }; },
    watch: { '$route.fullPath'() { finish(false); } },
    beforeUnmount() { finish(false); },
    template: `<c-modal v-if="request" :title="request.totp?'身份验证':'确认操作'" @close="finish(false)">
        <form @submit.prevent="finish(request.totp?request.code:true)" class="c-stack">
            <p style="white-space:pre-line">{{ request.message }}</p>
            <input v-if="request.totp" autofocus required autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 位动态验证码" v-model="request.code">
            <div class="c-actions"><button type="button" class="c-btn" @click="finish(false)">取消</button>
            <button class="c-btn primary" type="submit">确认</button></div>
        </form>
    </c-modal>`
};
