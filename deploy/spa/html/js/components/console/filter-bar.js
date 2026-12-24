export default {
    emits: ['reset'],
    template: `<div class="c-actions"><button type="submit" class="c-btn primary">查询</button>
        <button class="c-btn" type="button" @click="$emit('reset')">重置</button></div>`
};
