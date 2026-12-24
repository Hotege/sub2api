import { recordsPage } from './affiliate-invites.js';

export default recordsPage('rebates', '返利记录', {
    order: '订单', inviter: '邀请人', invitee: '受邀人', order_amount: '订单金额', pay_amount: '实付金额',
    rebate_amount: '返利金额', payment_type: '支付方式', order_status: '订单状态', created_at: '返利时间'
}, 'rebate_amount');
