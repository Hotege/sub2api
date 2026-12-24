export default {
    props: ['text', 'label'],
    methods: {
        async copy() {
            try {
                if (navigator.clipboard) await navigator.clipboard.writeText(String(this.text));
                else {
                    const area = document.createElement('textarea');
                    area.value = String(this.text);
                    this.$el.parentNode.appendChild(area);
                    try { area.select(); if (!document.execCommand('copy')) throw new Error(); }
                    finally { area.remove(); }
                }
                this.$toast('已复制');
            } catch { this.$toast('浏览器无法复制，请手动复制', 'error'); }
        }
    },
    template: `<button type="button" class="c-btn small" :disabled="!text" @click="copy"><slot>{{ label || '复制' }}</slot></button>`
};
