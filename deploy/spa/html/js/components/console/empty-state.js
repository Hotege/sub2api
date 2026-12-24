export default {
    props: { loading: Boolean, error: [String, Object], message: String, onRetry: Function },
    template: `<div class="c-card c-empty" role="status" :class="error?'c-error':'c-muted'">
        <span v-if="loading">正在加载…</span>
        <template v-else-if="error">{{ error.message || error }} <button v-if="onRetry" class="c-btn small" type="button" @click="onRetry()">重试</button></template>
        <slot v-else>{{ message || '暂无数据' }}</slot>
    </div>`
};
