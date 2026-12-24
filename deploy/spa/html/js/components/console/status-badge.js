const labels = { active: '启用', inactive: '停用', disabled: '已禁用', enabled: '已启用', success: '成功',
    error: '错误', failed: '失败', pending: '待处理', paid: '已支付', expired: '已过期', cancelled: '已取消',
    completed: '已完成', refunded: '已退款', processing: '处理中', used: '已使用', unused: '未使用',
    running: '运行中', stopped: '已停止', banned: '已封禁', true: '是', false: '否' };
export default {
    props: ['status', 'label'],
    computed: {
        key() { return String(this.status ?? '').toLowerCase(); },
        text() { return this.label || labels[this.key] || this.status || '—'; },
        tone() {
            if (/^(active|enabled|success|paid|completed|healthy|true|running)$/.test(this.key)) return 'good';
            if (/^(failed|error|banned|unhealthy|expired|quota_exhausted)$/.test(this.key)) return 'bad';
            return '';
        }
    },
    template: '<span class="c-badge" :class="tone">{{ text }}</span>'
};
