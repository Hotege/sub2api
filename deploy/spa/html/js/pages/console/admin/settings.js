import { settingsAPI, accessAPI, backupAPI, settingsPatch, clone, equal, splitList } from '../../../api/admin/settings.js';
import { listGroups } from '../../../api/admin/security.js';
import { PaymentProviders } from '../../../components/console/payment-form.js';
import { formatDateTime } from '../../../format.js';

const text = (key, label, opts = {}) => ({ key, label, ...opts });
const area = (key, label) => text(key, label, { type: 'textarea' });
const flag = (key, label, help) => text(key, label, { type: 'checkbox', help });
const secret = (key, label) => text(key, label, { type: 'password' });
const num = (key, label, min = 0, max, step = 1) => text(key, label, { type: 'number', min, max, step });
const decimal = (key, label, max) => num(key, label, 0, max, 'any');
const select = (key, label, choices, multiple = false) => text(key, label, {
    type: multiple ? 'multiselect' : 'select',
    options: Array.isArray(choices) ? choices : Object.entries(choices).map(([value, label]) => ({ value, label }))
});
const list = (key, label, numeric = false) => text(key, label, { type: 'list', numeric });
const rows = (key, label, fields, init) => text(key, label, { type: 'rows', fields, init });
const group = (title, fields) => ({ title, fields });
const section = (title, groups, path = '') => ({ title, groups, path, fields: groups.flatMap(g => g.fields) });
const independent = (title, path, fields) => section(title, [group(title, fields)], path);
const scheduling = ['openai', 'anthropic', 'grok', 'kimi', 'zhipu', 'minimax', 'opencode_go', 'command_code', 'ollama_cloud'];
const platforms = [...scheduling, 'gemini', 'antigravity', 'deepseek', 'cline', 'typesafe'];
const oauth = (prefix, extra = []) => [
    flag(prefix + '_enabled', '启用登录'), text(prefix + '_client_id', 'Client ID'), secret(prefix + '_client_secret', 'Client Secret'),
    text(prefix + '_redirect_url', '回调地址'), ...extra
];
const sources = { '': '全局默认', email: '邮箱', linuxdo: 'LinuxDo', github: 'GitHub', google: 'Google', oidc: 'OIDC', wechat: '微信', dingtalk: '钉钉' };
function defaultSettings(source, label) {
    const p = source ? `auth_source_default_${source}_` : 'default_';
    return group(label, [
        ...(source ? [flag(p + 'grant_on_signup', '注册时发放'), flag(p + 'grant_on_first_bind', '首次绑定时发放')] : [num('default_user_rpm_limit', '默认每分钟请求数（0 为不限）')]),
        decimal(p + 'balance', '初始余额（¥）'), num(p + 'concurrency', '默认并发数', 1),
        rows(p + 'subscriptions', '默认订阅', [num('group_id', '订阅组 ID', 1), num('validity_days', '有效天数', 1)], { group_id: '', validity_days: 30 }),
        text(p + 'platform_quotas', '平台额度（¥）', { type: 'quotas' })
    ]);
}

function policyRules(fast) {
    const actions = { pass: '放行', filter: '过滤', block: '拦截', ...(fast ? { force_priority: '强制优先' } : {}) };
    return rows(fast ? 'openai_fast_policy_settings' : 'rules', '策略规则', [
        fast ? select('service_tier', '服务层级', ['all', 'priority', 'flex', 'ultrafast', 'missing']) : text('beta_token', 'Beta 标记'),
        select('scope', '范围', ['all', 'oauth', 'apikey', 'bedrock']), select('action', '操作', actions),
        text('error_message', '拦截提示'), list('model_whitelist', '模型白名单'), ...(fast ? [list('user_ids', '用户 ID', true)] : []),
        select('fallback_action', '不在白名单时', { '': '默认', ...actions }), text('fallback_error_message', '回退提示')
    ], { ...(fast ? { service_tier: 'all' } : { beta_token: '' }), scope: 'all', action: 'pass' });
}

// Editable fields follow the admin DTO; credentials are represented in GET
// responses solely by a *_configured flag.
const sections = {
    site: section('站点与品牌', [
        group('站点信息', [text('site_name', '站点名称'), text('site_logo', 'Logo 地址或数据 URL'),
            { ...area('site_subtitle', '副标题'), rows: 2 },
            text('frontend_url', '前端地址'), text('api_base_url', 'API 地址'), text('doc_url', '文档地址'), text('contact_info', '联系方式'),
            { ...area('home_content', '首页内容'), rows: 8,
                help: '填写后替换首页主体，保留导航和页脚。支持纯文本、基础 Markdown（标题、列表、粗体、行内代码、链接）或静态 HTML（不执行脚本）。单独填写 http:// 或 https:// 地址可嵌入网页，目标网站需允许嵌入。' },
            flag('compact_home_enabled', '简洁首页', '仅在首页内容留空时生效。开启后隐藏 API 调用示例和支持的模型。'),
            flag('hide_ccs_import_button', '隐藏 CCS 导入按钮')]),
        group('列表与访问', [num('table_default_page_size', '默认每页条数', 1), list('table_page_size_options', '分页选项', true),
            flag('backend_mode_enabled', '仅后台模式', '开启后普通用户将不能访问控制台。')])
    ]),
    menus: section('导航与自定义端点', [
        group('自定义菜单', [rows('custom_menu_items', '菜单项', [text('id', '标识（留空自动生成）'), text('label', '菜单名称', { required: true }),
            text('url', '网页地址或 md:slug', { required: true }), select('visibility', '显示位置', { user: '用户', admin: '管理员' }),
            num('sort_order', '排序'), flag('hide_open_button', '隐藏打开按钮'), area('icon_svg', 'SVG 图标')],
        { id: '', label: '', url: '', visibility: 'user', sort_order: 0, icon_svg: '', hide_open_button: false })]),
        group('自定义端点', [rows('custom_endpoints', '端点', [text('name', '名称'), text('endpoint', '地址'), text('description', '描述')], { name: '', endpoint: '', description: '' })])
    ]),
    features: section('功能与监控', [
        group('业务功能', [flag('available_channels_enabled', '可用渠道'), flag('subscription_enabled', '订阅功能'),
            flag('plugin_management_enabled', '插件管理'), flag('risk_control_enabled', '安全审计'), flag('allow_user_view_error_requests', '用户查看错误请求'),
            flag('purchase_subscription_enabled', '外部购买入口'), text('purchase_subscription_url', '外部购买地址'),
            flag('model_plaza_enabled', '模型广场'), flag('model_plaza_require_auth', '模型广场要求登录'), area('model_plaza_description', '模型广场描述')]),
        group('渠道监控', [flag('channel_monitor_enabled', '启用渠道监控'), select('channel_monitor_mode', '数据模式', { v1: 'V1 主动检测', v2: 'V2 被动监控' }),
            num('channel_monitor_default_interval_seconds', '默认间隔（秒）'), flag('channel_monitor_show_quota', '显示额度'),
            flag('channel_monitor_hide_throughput', '隐藏吞吐量'), flag('channel_monitor_hide_user_ranking', '隐藏用户排名')]),
        group('运维监控', [flag('ops_monitoring_enabled', '运维监控'), flag('ops_realtime_monitoring_enabled', '实时监控'),
            select('ops_query_mode_default', '默认查询方式', { auto: '自动', raw: '原始数据', preagg: '预聚合' }), num('ops_metrics_interval_seconds', '指标采集间隔（秒）')])
    ]),
    signup: section('注册与登录', [
        group('账户注册', [flag('registration_enabled', '允许注册'), flag('email_verify_enabled', '邮箱验证'), flag('password_reset_enabled', '允许重置密码'),
            flag('invitation_code_enabled', '邀请码'), flag('promo_code_enabled', '优惠码'), flag('force_email_on_third_party_signup', '第三方注册要求邮箱'),
            flag('registration_email_domain_quota_enabled', '非白名单域名限量注册'), list('registration_email_suffix_whitelist', '注册邮箱后缀白名单')]),
        group('登录协议', [flag('login_agreement_enabled', '启用登录协议'), select('login_agreement_mode', '确认方式', { modal: '弹窗', checkbox: '勾选' }),
            text('login_agreement_updated_at', '协议更新时间'), rows('login_agreement_documents', '协议', [text('id', '标识'), text('title', '标题'), area('content_md', '正文（Markdown）')], { id: '', title: '', content_md: '' })])
    ]),
    blacklist: independent('注册邮箱黑名单', 'registration-email-blacklist', [list('emails', '精确匹配的邮箱（清空即移除全部）')]),
    security: section('身份与安全', [
        group('登录保护', [flag('totp_enabled', '双因素认证'), flag('passkey_enabled', '通行密钥登录'), flag('session_binding_enabled', '会话绑定 IP 和客户端'),
            flag('step_up_enabled', '敏感操作要求二次验证'), num('audit_log_retention_days', '审计日志保留天数')]),
        group('客户端 IP', [flag('api_key_acl_trust_forwarded_ip', '信任反代转发的 IP', '仅在可信网关已正确重写请求头时开启。'), list('forwarded_client_ip_headers', '客户端 IP 请求头')]),
        group('会话策略', [flag('cyber_session_block_enabled', '启用会话拦截'), num('cyber_session_block_ttl_seconds', '拦截时长（秒）'), area('cyber_policy_user_allowlist', '用户白名单')])
    ]),
    captcha: section('人机验证', [
        group('Cloudflare Turnstile', [flag('turnstile_enabled', '启用 Turnstile'), text('turnstile_site_key', 'Site Key'), secret('turnstile_secret_key', 'Secret Key')]),
        group('腾讯天御', [flag('tencent_captcha_enabled', '启用天御'), select('tencent_captcha_region', '站点', { cn: '中国站', intl: '国际站' }),
            text('tencent_captcha_app_id', 'App ID'), secret('tencent_captcha_app_secret_key', 'App Secret Key'), secret('tencent_captcha_cloud_secret_id', 'Cloud Secret ID'), secret('tencent_captcha_cloud_secret_key', 'Cloud Secret Key')]),
        group('阿里云验证码 2.0', [flag('aliyun_captcha_enabled', '启用阿里云验证'), select('aliyun_captcha_region', '地域', { cn: '中国内地', sgp: '新加坡' }),
            text('aliyun_captcha_access_key_id', 'Access Key ID'), secret('aliyun_captcha_access_key_secret', 'Access Key Secret'), text('aliyun_captcha_scene_id', '场景 ID'), text('aliyun_captcha_prefix', '前缀')])
    ]),
    oauth: section('第三方登录', [
        group('LinuxDo', oauth('linuxdo_connect')),
        ...['github', 'google'].map(name => group(name === 'github' ? 'GitHub' : 'Google', oauth(name + '_oauth', [text(name + '_oauth_frontend_redirect_url', '前端回调地址')]))),
        group('钉钉', oauth('dingtalk_connect', [select('dingtalk_connect_corp_restriction_policy', '企业范围', { none: '不限制', internal_only: '仅内部企业' }),
            text('dingtalk_connect_internal_corp_id', '内部企业 ID'), flag('dingtalk_connect_bypass_registration', '内部员工免注册'),
            ...Object.entries({ corp_email: '企业邮箱', display_name: '显示名称', dept: '部门' }).flatMap(([k, l]) => [
                flag(`dingtalk_connect_sync_${k}`, '同步' + l), text(`dingtalk_connect_sync_${k}_attr_key`, l + '属性键'), text(`dingtalk_connect_sync_${k}_attr_name`, l + '属性名')])])),
        group('微信', [flag('wechat_connect_enabled', '启用微信登录'), select('wechat_connect_mode', '模式', { open: 'PC 应用', mp: '公众号', mobile: '移动应用' }),
            text('wechat_connect_app_id', 'App ID'), secret('wechat_connect_app_secret', 'App Secret'),
            ...Object.entries({ open: 'PC 应用', mp: '公众号', mobile: '移动应用' }).flatMap(([k, l]) => [
                flag(`wechat_connect_${k}_enabled`, '启用' + l), text(`wechat_connect_${k}_app_id`, l + ' App ID'), secret(`wechat_connect_${k}_app_secret`, l + ' App Secret')]),
            text('wechat_connect_scopes', '授权范围'), text('wechat_connect_redirect_url', '回调地址'), text('wechat_connect_frontend_redirect_url', '前端回调地址')])
    ]),
    oidc: section('OIDC 登录', [group('OpenID Connect', oauth('oidc_connect', [
        text('oidc_connect_provider_name', '提供商名称'), text('oidc_connect_frontend_redirect_url', '前端回调地址'),
        ...Object.entries({ issuer: '签发方', discovery: '发现', authorize: '授权', token: '令牌', userinfo: '用户信息', jwks: 'JWKS' }).map(([k, l]) => text(`oidc_connect_${k}_url`, l + '地址')),
        text('oidc_connect_scopes', '授权范围'), select('oidc_connect_token_auth_method', '令牌认证方式', ['client_secret_post', 'client_secret_basic', 'none']),
        flag('oidc_connect_use_pkce', '启用 PKCE'), flag('oidc_connect_validate_id_token', '验证 ID Token'), flag('oidc_connect_require_email_verified', '要求邮箱已验证'),
        text('oidc_connect_allowed_signing_algs', '允许的签名算法'), num('oidc_connect_clock_skew_seconds', '时钟偏差（秒）'),
        text('oidc_connect_userinfo_email_path', '邮箱字段路径'), text('oidc_connect_userinfo_id_path', '用户 ID 字段路径'), text('oidc_connect_userinfo_username_path', '用户名字段路径')
    ]))]),
    defaults: section('初始额度与订阅', Object.entries(sources).map(([key, label]) => defaultSettings(key, label))),
    mail: section('邮件与通知', [
        group('SMTP 服务', [text('smtp_host', '服务器'), num('smtp_port', '端口', 1, 65535), text('smtp_username', '用户名'), secret('smtp_password', '密码'),
            text('smtp_from_email', '发件邮箱', { type: 'email' }), text('smtp_from_name', '发件人'), flag('smtp_use_tls', '使用 TLS')]),
        group('通知', [flag('balance_low_notify_enabled', '低余额通知'), decimal('balance_low_notify_threshold', '默认余额阈值'), text('balance_low_notify_recharge_url', '充值地址'),
            flag('subscription_expiry_notify_enabled', '订阅到期通知'), flag('account_quota_notify_enabled', '账号限额通知'),
            rows('account_quota_notify_emails', '接收邮箱', [text('email', '邮箱（留空为主邮箱）', { type: 'email' }), flag('disabled', '暂停通知')], { email: '', disabled: false, verified: false })])
    ]),
    templates: { title: '邮件模板' },
    affiliate: section('邀请返利', [group('奖励规则', [flag('affiliate_enabled', '启用邀请返利'), flag('affiliate_admin_recharge_enabled', '管理员充值参与返利'),
        decimal('affiliate_rebate_rate', '返利比例 (%)', 100), num('affiliate_rebate_freeze_hours', '冻结时长（小时）'), num('affiliate_rebate_duration_days', '返利期限（天）'), decimal('affiliate_rebate_per_invitee_cap', '每位受邀人返利上限')])]),
    payment: section('支付与充值', [
        group('支付设置', [flag('payment_enabled', '启用支付'), flag('payment_balance_disabled', '禁用余额充值'), decimal('payment_min_amount', '最低金额'), decimal('payment_max_amount', '最高金额'),
            decimal('payment_daily_limit', '每日限额'), num('payment_order_timeout_minutes', '订单超时（分钟）'), num('payment_max_pending_orders', '待支付订单上限'),
            num('payment_balance_recharge_multiplier', '余额充值倍率', 0.000001, undefined, 0.000001),
            num('payment_recharge_fee_rate', '充值手续费 (%)', 0, 100, 0.01), select('payment_load_balance_strategy', '负载均衡', { 'round-robin': '轮询', 'least-amount': '最少金额' }),
            select('payment_enabled_types', '启用的支付类型', ['alipay', 'wxpay', 'alipay_direct', 'wxpay_direct', 'stripe', 'easypay', 'airwallex'], true)]),
        group('支付方式', [flag('payment_visible_method_alipay_enabled', '显示支付宝'), select('payment_visible_method_alipay_source', '支付宝来源', { '': '未配置', official_alipay: '官方', easypay_alipay: '易支付' }),
            flag('payment_visible_method_wxpay_enabled', '显示微信支付'), select('payment_visible_method_wxpay_source', '微信支付来源', { '': '未配置', official_wxpay: '官方', easypay_wxpay: '易支付' }),
            flag('payment_alipay_force_qrcode', '移动端强制支付宝扫码'), flag('payment_alipay_mobile_precreate_deep_link', '移动端预下单唤起支付宝')]),
        group('充值优惠', [select('payment_recharge_bonus_mode', '优惠模式', { bonus: '赠金', discount: '折扣' }), area('payment_recharge_bonus_notice', '优惠提示'),
            rows('payment_recharge_bonus_tiers', '优惠档位', [num('min_amount', '最低金额', 0, undefined, 0.01), num('bonus_percent', '优惠百分比', 0, 1000, 0.01)], { min_amount: 0, bonus_percent: 0 })]),
        group('订单展示', [text('payment_product_name_prefix', '商品名前缀'), text('payment_product_name_suffix', '商品名后缀'), text('payment_help_image_url', '帮助图片地址'), area('payment_help_text', '支付帮助')]),
        group('取消频率限制', [flag('payment_cancel_rate_limit_enabled', '限制取消频率'), num('payment_cancel_rate_limit_max', '次数上限'), num('payment_cancel_rate_limit_window', '窗口长度'),
            select('payment_cancel_rate_limit_unit', '单位', { minute: '分钟', hour: '小时', day: '天' }), select('payment_cancel_rate_limit_window_mode', '窗口模式', { rolling: '滚动', fixed: '固定' })])
    ]),
    providers: { title: '支付渠道' },
    models: section('模型与调度', [
        group('模型配置', [flag('enable_model_fallback', '启用模型回退'), ...['anthropic', 'openai', 'gemini', 'antigravity'].map(k => text('fallback_model_' + k, k + ' 回退模型')),
            text('grok_default_text_model', 'Grok 默认文本模型'), select('grok_default_base_url_mode', 'Grok 默认地址模式', ['cli', 'api', 'us-east-1', 'us-west-2', 'eu-west-1']),
            flag('grok_cross_client_model_map_enabled', 'Grok 跨客户端模型映射'), select('openai_ttft_mode', 'OpenAI 首 Token 耗时', { visible: '可见文本', semantic: '语义内容' }),
            flag('allow_ungrouped_key_scheduling', '允许未分组密钥调度'), text('account_scheduling_thresholds', '平台调度阈值 (%)', { type: 'thresholds' })]),
        group('OpenAI 调度', [flag('openai_low_upstream_rate_priority_enabled', '优先低上游倍率'),
            { ...decimal('openai_oauth_scheduling_rate_multiplier', 'OAuth 调度倍率（留空恢复默认）'), nullable: true },
            flag('openai_advanced_scheduler_enabled', '高级调度'), flag('openai_advanced_scheduler_sticky_weighted_enabled', '加权粘性'), flag('openai_advanced_scheduler_subscription_priority_enabled', '订阅优先'),
            text('openai_advanced_scheduler_lb_top_k', '负载均衡 Top K'),
            ...Object.entries({ priority: '优先级', load: '负载', queue: '队列', error_rate: '错误率', ttft: '首 Token', reset: '重置', quota_headroom: '剩余额度', upstream_cost: '上游成本', previous_response: '上一响应', session_sticky: '会话粘性' }).map(([k, l]) => text(`openai_advanced_scheduler_weight_${k}`, l + '权重'))])
    ]),
    client: section('客户端兼容', [
        group('版本与请求处理', [text('min_claude_code_version', 'Claude Code 最低版本'), text('max_claude_code_version', 'Claude Code 最高版本'),
            text('claude_code_client_version', 'Claude Code 客户端版本'), flag('claude_code_version_auto_sync_enabled', '自动同步 Claude Code 版本'),
            text('antigravity_user_agent_version', 'Antigravity 版本'), text('openai_codex_client_version', 'Codex 客户端版本'),
            flag('openai_codex_version_auto_sync_enabled', '自动同步 Codex 版本'), text('min_codex_version', 'Codex 最低版本'), text('max_codex_version', 'Codex 最高版本'),
            flag('enable_metadata_passthrough', '透传元数据'), flag('enable_cch_signing', '启用 CCH 签名'), flag('enable_anthropic_cache_ttl_1h_injection', '使用 1 小时缓存'),
            flag('rewrite_message_cache_control', '重写消息缓存控制'), flag('enable_client_dateline_normalization', '客户端日期规范化')]),
        group('提示词', [flag('enable_identity_patch', '启用身份补丁'), area('identity_patch_prompt', '身份补丁提示词'),
            flag('enable_claude_oauth_system_prompt_injection', '启用 Claude OAuth 系统提示词'), area('claude_oauth_system_prompt', '系统提示词'), area('claude_oauth_system_prompt_blocks', '系统提示词块')])
    ]),
    fast: section('OpenAI Fast / Flex', [group('服务层级策略', [policyRules(true)])]),
    beta: independent('Beta 策略', 'beta-policy', [policyRules(false)]),
    rate: independent('面板限流', 'panel-rate-limit', [flag('enabled', '启用限流'), flag('exempt_admin', '管理员豁免'), num('user_rpm', '用户 RPM'), num('heavy_rpm', '重查询 RPM'), num('public_ip_rpm', '公共接口每 IP 的 RPM')]),
    overload: independent('529 过载冷却', 'overload-cooldown', [flag('enabled', '启用冷却'), num('cooldown_minutes', '冷却时长（分钟）')]),
    limit: independent('429 限流冷却', 'rate-limit-429-cooldown', [flag('enabled', '启用冷却'), num('cooldown_seconds', '冷却时长（秒）')]),
    images: independent('OpenAI 图片冷却', 'openai-images-oauth-unavailable-cooldown', [num('cooldown_minutes', 'OAuth 图片不可用冷却时长（分钟）')]),
    stream: independent('流式超时', 'stream-timeout', [flag('enabled', '启用超时处理'), select('action', '处理方式', { temp_unsched: '暂停调度', error: '标记错误', none: '不处理' }),
        num('temp_unsched_minutes', '暂停调度（分钟）'), num('threshold_count', '触发次数'), num('threshold_window_minutes', '时间窗口（分钟）')]),
    rectifier: independent('请求整流器', 'rectifier', [flag('enabled', '启用整流'), flag('thinking_signature_enabled', '思考签名'), flag('thinking_budget_enabled', '思考预算'),
        flag('apikey_signature_enabled', 'API Key 签名'), list('apikey_signature_patterns', '签名匹配模式')]),
    search: independent('联网搜索', 'web-search-emulation', [flag('enabled', '启用搜索模拟'), rows('providers', '搜索供应商', [
        select('type', '供应商', ['brave', 'tavily', 'exa', 'searchapi']), secret('api_key', 'API Key'), num('quota_limit', '配额上限'), num('proxy_id', '代理 ID'),
        num('subscribed_at', '订阅时间（Unix 秒）'), num('expires_at', '到期时间（Unix 秒）')], { type: 'brave', api_key: '', quota_limit: null, proxy_id: null, subscribed_at: null, expires_at: null })]),
    access: { title: '管理 API 密钥' },
    backup: { title: '备份与对象存储' }
};

const customTypes = ['thresholds', 'quotas', 'rows', 'list'];
const numericList = value => {
    const numbers = splitList(value).map(Number);
    if (numbers.some(n => !Number.isSafeInteger(n) || n <= 0)) throw new Error('请输入逗号或换行分隔的正整数');
    return numbers;
};
const emptyRule = () => ({ all_groups: false, include_ungrouped: false, permissions: [], group_ids: [], platforms: [], account_types: [] });

// A fresh, detached copy per section keeps sensitive drafts local. Unknown quota
// platforms are retained, since replacing a nested object also removes missing keys.
function normalize(source, fields) {
    const result = {};
    for (const f of fields) {
        const value = source[f.key];
        if (f.type === 'password') result[f.key] = '';
        else if (f.type === 'rows') {
            const items = f.key === 'openai_fast_policy_settings' ? value?.rules : value;
            result[f.key] = clone(items || []).map(row => {
                if (f.key === 'providers') {
                    row.api_key = '';
                    delete row.quota_used; // Live usage is read-only; it must not cause a save conflict.
                }
                return row;
            });
        } else if (f.type === 'quotas') {
            const limits = clone(value || {});
            for (const p of [...platforms, ...Object.keys(limits)]) limits[p] ||= { daily: null, weekly: null, monthly: null };
            result[f.key] = limits;
        } else if (f.type === 'thresholds') {
            result[f.key] = { ...Object.fromEntries(scheduling.map(k => [k, 100])), ...value };
        } else if (value !== undefined) result[f.key] = clone(value);
    }
    return result;
}

function serialize(data, fields) {
    const body = clone(data);
    for (const f of fields) {
        if (!(f.key in body)) continue;
        if (f.type === 'quotas') {
            for (const limits of Object.values(body[f.key])) {
                for (const k of ['daily', 'weekly', 'monthly']) if (limits[k] === '') limits[k] = null;
            }
        }
        if (f.type !== 'rows') continue;
        for (const row of body[f.key]) {
            for (const col of f.fields) {
                if (col.type === 'number' && row[col.key] === '') {
                    if (f.key === 'providers') row[col.key] = null;
                    else throw new Error('请填写' + col.label);
                }
            }
            if (f.key === 'providers') {
                delete row.api_key_configured;
                delete row.quota_used;
            }
        }
        if (f.key === 'openai_fast_policy_settings') body[f.key] = { rules: body[f.key] };
    }
    return body;
}

const SectionForm = {
    name: 'SettingsSection',
    props: { config: Object, name: String },
    inject: ['consoleState'],
    data() {
        return {
            controller: new AbortController(), raw: null, initial: {}, draft: {}, dataError: '', error: '', busy: false,
            email: '', search: '', results: null, quotaWindows: { daily: '每日', weekly: '每周', monthly: '每月' }
        };
    },
    computed: {
        opts() { return { signal: this.controller.signal }; },
        dirty() { return this.config.fields.filter(f => !equal(this.draft[f.key], this.initial[f.key])); },
        groups() {
            return this.config.groups.map(g => ({
                title: g.title, fields: this.formFields(g.fields, this.raw), custom: g.fields.filter(f => customTypes.includes(f.type))
            }));
        }
    },
    created() { this.load(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        clone,
        formFields(fields, source) {
            return fields.filter(f => !customTypes.includes(f.type)).map(f => {
                if (f.type !== 'password') return f;
                return { ...f, placeholder: source?.[f.key + '_configured'] ? '已配置，留空保持不变' : '未配置' };
            });
        },
        read() {
            return this.config.path ? settingsAPI.getSection(this.config.path, this.opts) : settingsAPI.get(this.opts);
        },
        populate(result) {
            this.raw = result;
            this.initial = normalize(result, this.config.fields);
            this.draft = clone(this.initial);
            this.dataError = this.error = '';
        },
        async load() {
            if (this.busy || (this.dirty.length && !await this.$confirm('重新读取会放弃本页未保存的修改，继续？'))) return;
            this.busy = true;
            this.dataError = '';
            try { this.populate(await this.read()); }
            catch (e) { this.dataError = e.message; }
            finally { this.busy = false; }
        },
        async action(fn) {
            if (this.busy) return;
            this.busy = true;
            this.error = '';
            try { await fn(); }
            catch (e) {
                if (this.opts.signal.aborted) return;
                this.error = e.message;
                this.$toast(this.error, 'error');
            } finally { this.busy = false; }
        },
        changeList(row, f, event) {
            try {
                row[f.key] = f.numeric ? numericList(event.target.value) : splitList(event.target.value);
                event.target.setCustomValidity('');
            } catch (e) { event.target.setCustomValidity(e.message); event.target.reportValidity(); }
        },
        updateRow(f, i, row) {
            if (f.key === 'account_quota_notify_emails' && this.draft[f.key][i].email !== row.email) row.verified = false;
            if (f.key === 'providers' && this.draft[f.key][i].type !== row.type) {
                row.api_key = '';
                row.api_key_configured = !!this.initial.providers.find(p => p.type === row.type)?.api_key_configured;
            }
            this.draft[f.key][i] = row;
        },
        validate() {
            const d = this.draft;
            if ([d.turnstile_enabled, d.aliyun_captcha_enabled, d.tencent_captcha_enabled].filter(Boolean).length > 1) throw new Error('只能开启一家验证码服务');
            if (d.payment_min_amount > d.payment_max_amount && d.payment_max_amount > 0) throw new Error('最低金额不能超过最高金额');
            if (d.payment_recharge_bonus_mode === 'discount' && d.payment_recharge_bonus_tiers.some(t => t.bonus_percent >= 100)) throw new Error('折扣模式下优惠比例必须小于 100%');
            if (d.providers && new Set(d.providers.map(row => row.type)).size !== d.providers.length) throw new Error('同一搜索供应商不能重复添加');
            if (this.name === 'oidc' && this.raw.oidc_connect_client_secret_configured && !d.oidc_connect_client_secret &&
                ['issuer', 'discovery', 'token'].some(k => this.initial[`oidc_connect_${k}_url`] !== d[`oidc_connect_${k}_url`])) {
                throw new Error('更换 OIDC 服务地址需重新填写 Client Secret');
            }
            if (this.name === 'mail' && this.raw.smtp_password_configured && this.initial.smtp_host !== d.smtp_host && !d.smtp_password) throw new Error('更换 SMTP 服务器需重新填写密码');
        },
        save() {
            this.action(async () => {
                this.validate();
                if (!this.dirty.length || !await this.$confirm(`保存以下设置？${this.dirty.map(f => f.label).join('、')}`)) return;
                const { fields, path } = this.config;
                const latest = normalize(await this.read(), fields);
                if (path && !equal(this.initial, latest)) throw new Error('设置已发生变化，请重新读取后再编辑');
                const changes = path ? this.draft : settingsPatch(fields, this.initial, this.draft, latest);
                if (!Object.keys(changes).length) throw new Error('没有可以保存的修改');
                const payload = serialize(changes, fields);
                const result = path ? await settingsAPI.saveSection(path, payload, this.opts) : await settingsAPI.save(payload, this.opts);
                this.populate(result);
                this.$toast('已保存' + this.config.title, 'success');
                if (!path) await this.consoleState.refreshSettings();
            });
        },
        smtp(send) {
            this.action(async () => {
                this.validate();
                const fields = this.config.groups[0].fields;
                const message = Object.fromEntries(fields.map(f => [f.key, this.draft[f.key]]));
                if (send) await settingsAPI.send({ ...message, email: this.email }, this.opts);
                else await settingsAPI.smtp(message, this.opts);
                this.$toast(send ? '测试邮件已发送' : '连接成功', 'success');
            });
        },
        testSearch() {
            this.action(async () => { this.results = await settingsAPI.testSearch(this.search, this.opts); });
        },
        resetSearch(row) {
            this.action(async () => {
                if (!await this.$confirm(`确定重置 ${row.type} 的搜索用量？`)) return;
                await settingsAPI.resetSearch(row.type, this.opts);
                this.populate(await this.read());
                this.$toast('用量已重置', 'success');
            });
        }
    },
    template: `
    <div class="c-stack">
        <empty-state v-if="!raw" :loading="busy" :error="dataError" @retry="load" />
        <form v-else @submit.prevent="save">
            <fieldset :disabled="busy" class="min-w-0 c-stack">
                <p class="c-error" v-if="dataError">{{dataError}}</p>
                <p v-if="name==='security'" class="c-muted">TOTP 加密密钥：{{raw.totp_encryption_key_configured?'已配置':'未配置'}} · 通行密钥：{{raw.passkey_configured ? raw.passkey_rp_id : '未配置'}}</p>
                <p v-if="name==='blacklist'" class="c-muted">最多 {{raw.max}} 条，按邮箱身份匹配。</p>
                <p v-if="name==='captcha'" class="c-muted">仅可启用一家服务。开启前请确认登录页已接入对应的验证组件。</p>
                <article v-for="g in groups" :key="g.title" class="c-card c-stack">
                    <h3 class="font-bold">{{g.title}}</h3>
                    <form-fields v-if="g.fields.length" v-model="draft" :fields="g.fields" />
                    <div v-for="f in g.custom" :key="f.key" class="c-stack">
                        <label v-if="f.type==='list'" class="c-field">{{f.label}} · 每行一项
                            <textarea rows="4" :value="(draft[f.key]||[]).join('\\n')" @change="changeList(draft,f,$event)" @input="$event.target.setCustomValidity('')"></textarea>
                        </label>
                        <details v-else-if="f.type==='quotas'">
                            <summary class="font-bold cursor-pointer">{{f.label}} · 留空不限制，零为禁用</summary>
                            <div class="c-table-wrap"><table class="c-table"><thead><tr><th>平台</th><th v-for="(label,k) in quotaWindows" :key="k">{{label}}</th></tr></thead>
                                <tbody><tr v-for="(limits,p) in draft[f.key]" :key="p"><td>{{p}}</td>
                                    <td v-for="(label,k) in quotaWindows" :key="k"><input type="number" min="0" step="any" :aria-label="p+label" placeholder="不限" v-model.number="limits[k]"></td>
                                </tr></tbody>
                            </table></div>
                        </details>
                        <details v-else-if="f.type==='thresholds'"><summary class="font-bold cursor-pointer">{{f.label}}</summary>
                            <div class="c-form mt-3"><label v-for="(_,p) in draft[f.key]" :key="p" class="c-field">{{p}}<input type="number" required min="1" max="100" v-model.number="draft[f.key][p]"></label></div>
                        </details>
                        <template v-else>
                            <div class="c-row"><strong>{{f.label}} ({{draft[f.key].length}})</strong><button type="button" class="c-btn small" @click="draft[f.key].push(clone(f.init))">添加</button></div>
                            <section v-for="(row,i) in draft[f.key]" :key="i" class="c-stack border-t pt-3">
                                <div class="c-row"><span class="c-muted">#{{i+1}}</span>
                                    <button type="button" class="c-btn small" :disabled="!i" @click="draft[f.key].splice(i-1,0,draft[f.key].splice(i,1)[0])">上移</button>
                                    <button type="button" class="c-btn small danger" @click="draft[f.key].splice(i,1)">移除</button>
                                    <template v-if="f.key==='providers'"><span>已用 {{raw.providers?.find(p=>p.type===row.type)?.quota_used || 0}}</span><button type="button" class="c-btn small" :disabled="dirty.length>0" @click="resetSearch(row)">重置用量</button></template>
                                </div>
                                <form-fields :model-value="row" @update:model-value="updateRow(f,i,$event)" :fields="formFields(f.fields,row)" />
                                <label v-for="col in f.fields.filter(c=>c.type==='list')" :key="col.key" class="c-field">{{col.label}}（逗号分隔）
                                    <input :value="(row[col.key]||[]).join(',')" @change="changeList(row,col,$event)" @input="$event.target.setCustomValidity('')">
                                </label>
                            </section>
                        </template>
                    </div>
                    <div class="c-row" v-if="g.title==='SMTP 服务'">
                        <button type="button" class="c-btn" @click="smtp(false)">测试连接</button><input type="email" placeholder="测试收件地址" v-model.trim="email">
                        <button type="button" class="c-btn" @click="smtp(true)" :disabled="!email">发送测试邮件</button>
                    </div>
                    <template v-if="name==='search'"><div class="c-row"><input v-model.trim="search" placeholder="输入测试词"><button type="button" class="c-btn" :disabled="!search || dirty.length>0" @click="testSearch">测试已保存配置</button></div>
                        <div v-for="r in results?.results" :key="r.url" class="break-all"><strong>{{r.title}}</strong><p class="c-muted">{{r.url}}</p>{{r.snippet}}</div>
                    </template>
                </article>
                <p v-if="error" class="c-error" role="alert">{{error}}</p>
                <div class="c-actions"><button type="button" class="c-btn" @click="load">重新读取</button>
                    <button class="c-btn primary" :disabled="!dirty.length">{{busy?'处理中…':'保存本页设置 ('+dirty.length+')'}}</button>
                </div>
            </fieldset>
        </form>
    </div>`
};

const panelActions = {
    data() { return { controller: new AbortController(), busy: false, error: '' }; },
    computed: { opts() { return { signal: this.controller.signal }; } },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        async action(fn) {
            if (this.busy) return;
            this.busy = true;
            this.error = '';
            try { await fn(); }
            catch (e) { if (!this.opts.signal.aborted) this.error = e.message; }
            finally { this.busy = false; }
        }
    }
};

const EmailTemplates = {
    mixins: [panelActions],
    data() { return { events: [], locales: [], event: '', locale: '', draft: null, initial: null, preview: null }; },
    computed: {
        dirty() { return !equal(this.initial, this.draft); },
        srcdoc() {
            // Untrusted HTML belongs in an opaque sandbox, never in v-html.
            return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">${this.preview.html}`;
        }
    },
    created() { this.load(); },
    methods: {
        setDraft(value) { this.initial = clone(value); this.draft = value; this.preview = null; },
        load() {
            this.action(async () => {
                if (this.dirty && !await this.$confirm('丢弃未保存的模板修改？')) return;
                if (!this.events.length) {
                    const data = await settingsAPI.templates(this.opts);
                    this.events = (data.events || []).map(e => typeof e === 'string' ? { value: e } : e);
                    this.locales = data.locales || [];
                    this.event = this.events[0]?.value;
                    this.locale = this.locales[0];
                }
                if (!this.event || !this.locale) throw new Error('暂无可编辑模板');
                this.setDraft(await settingsAPI.template(this.event, this.locale, this.opts));
            });
        },
        run(mode) {
            this.action(async () => {
                const { event, locale, subject, html } = this.draft;
                if (mode === 'preview') {
                    this.preview = await settingsAPI.preview({ event, locale, subject, html }, this.opts);
                    return;
                }
                if (!await this.$confirm((mode === 'restore' ? '恢复官方模板并丢弃全部修改' : '保存当前模板') + `：${event} / ${locale}？`)) return;
                const current = await settingsAPI.template(event, locale, this.opts);
                if (current.subject !== this.initial.subject || current.html !== this.initial.html) throw new Error('模板已被修改，请重新读取');
                const result = mode === 'restore' ? await settingsAPI.restore(event, locale, this.opts)
                    : await settingsAPI.update(event, locale, { subject, html }, this.opts);
                this.setDraft(result);
                this.$toast('模板已更新', 'success');
            });
        }
    },
    template: `
    <fieldset :disabled="busy" class="c-card c-stack min-w-0">
        <div class="c-row">
            <select v-model="event" aria-label="邮件事件"><option v-for="e in events" :key="e.value" :value="e.value">{{e.label || e.value}}</option></select>
            <select v-model="locale" aria-label="模板语言"><option v-for="lang in locales" :key="lang">{{lang}}</option></select>
            <button class="c-btn" @click="load">读取模板</button>
        </div>
        <p v-if="error" class="c-error">{{error}}</p>
        <template v-if="draft">
            <h3 class="font-bold">正在编辑：{{draft.event}} / {{draft.locale}} · {{draft.is_custom?'自定义':'官方模板'}}</h3>
            <label class="c-field">邮件标题<input v-model="draft.subject"></label>
            <p class="c-muted break-all">可用变量：{{(draft.placeholders || []).join('、')}}</p>
            <label class="c-field">正文 HTML<textarea v-model="draft.html" rows="15" class="font-mono"></textarea></label>
            <div class="c-row">
                <button class="c-btn" @click="run('preview')">生成预览</button>
                <button class="c-btn danger" @click="run('restore')" :disabled="!draft.is_custom">恢复官方模板</button>
                <button class="c-btn primary" :disabled="!dirty" @click="run('save')">保存模板</button>
            </div>
            <template v-if="preview"><strong>{{preview.subject}}</strong><iframe title="邮件预览" class="w-full h-96" sandbox="" referrerpolicy="no-referrer" :srcdoc="srcdoc"></iframe></template>
        </template>
    </fieldset>`
};

function localTime(value) {
    if (!value) return '';
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const AdminAccess = {
    mixins: [panelActions],
    data() {
        return {
            items: [], permissions: [], groups: [], legacy: null, loaded: false, draft: null, editing: '',
            expiration: '', ips: '', phrase: '', secret: '', platforms,
            types: ['oauth', 'setup-token', 'apikey', 'upstream', 'bedrock', 'service_account']
        };
    },
    computed: {
        dirty() { return Boolean(this.draft || this.secret); },
        globals() { return this.permissions.filter(p => p.scope === 'global'); },
        scoped() { return this.permissions.filter(p => p.scope === 'account' || p.scope === 'group'); }
    },
    created() { this.load(); },
    methods: {
        emptyRule, formatDateTime,
        load() { this.action(() => this.refresh()); },
        async refresh() {
            const data = await accessAPI.list(this.opts);
            this.permissions = data.permissions || [];
            this.items = data.items || [];
            this.loaded = true;
            this.groups = await listGroups(this.opts) || [];
            this.legacy = await accessAPI.legacy(this.opts);
        },
        edit(item) {
            this.editing = item?.id || '';
            this.phrase = '';
            this.ips = (item?.allowed_ips || []).join('\n');
            this.expiration = localTime(item?.expires_at);
            this.draft = {
                name: item?.name || '', description: item?.description || '', enabled: item?.enabled ?? true,
                expires_at: item?.expires_at || null,
                policy: {
                    full_access: !!item?.policy?.full_access,
                    global_permissions: [...(item?.policy?.global_permissions || [])],
                    rules: (item?.policy?.rules || []).map(r => {
                        const rule = clone(r);
                        for (const k of ['permissions', 'group_ids', 'account_types', 'platforms']) rule[k] ||= [];
                        return rule;
                    })
                }
            };
        },
        save() {
            this.action(async () => {
                const body = clone(this.draft);
                if (!body.name.trim()) throw new Error('请输入密钥名称');
                if (body.policy.full_access && this.phrase !== '确认授予完整权限') throw new Error('请完整输入授权确认文字');
                if (!await this.$confirm('确认保存此密钥的权限范围、启用状态和 IP 限制？')) return;
                body.confirm_full_access = body.policy.full_access;
                body.allowed_ips = splitList(this.ips);
                if (this.expiration !== localTime(body.expires_at)) body.expires_at = this.expiration ? new Date(this.expiration).toISOString() : null;
                if (this.editing) await accessAPI.update(this.editing, body, this.opts);
                else this.secret = (await accessAPI.create(body, this.opts)).key;
                this.draft = null;
                this.$toast('管理密钥已保存', 'success');
                await this.refresh();
            });
        },
        change(op, label, item) {
            this.action(async () => {
                if (!await this.$confirm(`确认${label} ${item?.name || '旧版管理密钥'}？原凭据将无法继续使用。`)) return;
                const result = item ? await accessAPI[op](item.id, this.opts) : await accessAPI[op](this.opts);
                this.secret = result?.key || '';
                this.$toast(label + '成功', 'success');
                await this.refresh();
            });
        }
    },
    template: `
    <fieldset class="c-stack min-w-0" :disabled="busy">
        <p class="c-muted">优先为每个应用单独创建密钥并限制权限、分组和来源 IP。关联共享账号时请核对所有受影响分组。</p>
        <p class="c-error" v-if="error">{{error}}</p>
        <div v-if="secret" class="c-card c-stack"><strong>密钥仅显示一次，请立即保存。</strong><code class="break-all">{{secret}}</code>
            <div class="c-row"><copy-button :text="secret"/><button type="button" class="c-btn" @click="secret=''">已保存，隐藏</button></div>
        </div>
        <template v-if="!draft">
            <div class="c-row"><button class="c-btn primary" :disabled="!loaded || !!secret" @click="edit()">创建管理密钥</button><button class="c-btn" @click="load">刷新</button></div>
            <article class="c-card c-stack" v-for="item in items" :key="item.id">
                <strong>{{item.name}} · {{item.key_prefix}}… · {{item.revoked_at?'已吊销':item.enabled?'已启用':'已停用'}}</strong>
                <p>{{item.description}}</p><p class="c-muted">到期：{{item.expires_at ? formatDateTime(item.expires_at) : '永久'}} · 最近使用：{{formatDateTime(item.last_used_at)}} {{item.last_used_ip}}</p>
                <p v-if="item.policy?.full_access" class="c-error">完整管理员权限</p>
                <p v-else>全局权限 {{item.policy?.global_permissions?.length || 0}} 项，范围规则 {{item.policy?.rules?.length || 0}} 条</p>
                <div class="c-row" v-if="!secret && !item.revoked_at">
                    <button class="c-btn small" @click="edit(item)">编辑权限与状态</button>
                    <button class="c-btn small" @click="change('rotate','轮换',item)">轮换</button>
                    <button class="c-btn small danger" @click="change('revoke','吊销',item)">吊销</button>
                </div>
                <button v-if="item.revoked_at && !secret" class="c-btn danger" @click="change('remove','永久删除记录',item)">删除记录</button>
            </article>
            <details v-if="legacy && !secret" class="c-card"><summary class="cursor-pointer">旧版管理密钥 · {{legacy.masked_key || '未配置'}}</summary>
                <p class="c-muted">此密钥拥有完整管理权限，推荐使用上方的受限密钥。</p>
                <div class="c-row mt-3"><button class="c-btn danger" @click="change('regenerate','重新生成')">重新生成</button><button v-if="legacy.exists" class="c-btn danger" @click="change('disable','删除')">删除</button></div>
            </details>
        </template>
        <form v-else class="c-card c-stack" @submit.prevent="save">
            <div class="c-form">
                <label class="c-field">名称<input maxlength="100" required v-model.trim="draft.name"></label>
                <label class="c-field">过期时间<input type="datetime-local" v-model="expiration"></label>
                <label class="c-field">描述<textarea maxlength="1000" v-model="draft.description"></textarea></label>
                <label class="c-field">允许的 IP / CIDR（每行一个）<textarea v-model="ips"></textarea></label>
                <label><input type="checkbox" v-model="draft.enabled"> 启用</label>
                <label><input type="checkbox" v-model="draft.policy.full_access" @change="phrase=''"> 完整管理员权限</label>
            </div>
            <label v-if="draft.policy.full_access" class="c-field c-error">所有范围限制将失效。请输入“确认授予完整权限”以继续。<input v-model="phrase" autocomplete="off"></label>
            <template v-else>
                <details><summary class="cursor-pointer font-bold">全局权限（已选 {{draft.policy.global_permissions.length}} 项）</summary>
                    <div class="c-form mt-2"><label v-for="p in globals" :key="p.id"><input type="checkbox" v-model="draft.policy.global_permissions" :value="p.id"> {{p.label}} · {{p.id}}</label></div>
                </details>
                <article v-for="(r,i) in draft.policy.rules" :key="i" class="c-stack border-t pt-3">
                    <div class="c-row"><strong>规则 {{i+1}}</strong><button type="button" class="c-btn small danger" @click="draft.policy.rules.splice(i,1)">移除</button></div>
                    <div class="c-row"><label><input type="checkbox" v-model="r.all_groups"> 全部分组</label><label><input type="checkbox" v-model="r.include_ungrouped"> 包含未分组账号</label></div>
                    <div v-if="!r.all_groups" class="c-row"><label v-for="g in groups" :key="g.id"><input type="checkbox" v-model="r.group_ids" :value="g.id"> {{g.name}}</label></div>
                    <strong>账号类型</strong><div class="c-row"><label v-for="t in types" :key="t"><input type="checkbox" v-model="r.account_types" :value="t"> {{t}}</label></div>
                    <strong>平台（不选为全部）</strong><div class="c-row"><label v-for="p in platforms" :key="p"><input type="checkbox" v-model="r.platforms" :value="p"> {{p}}</label></div>
                    <strong>账号与分组权限</strong><div class="c-form"><label v-for="p in scoped" :key="p.id"><input type="checkbox" v-model="r.permissions" :value="p.id"> {{p.label}} · {{p.id}}</label></div>
                </article>
                <button class="c-btn" type="button" @click="draft.policy.rules.push(emptyRule())">新增范围规则</button>
            </template>
            <div class="c-actions"><button type="button" class="c-btn" @click="draft=null">取消</button><button class="c-btn primary">保存管理密钥</button></div>
        </form>
    </fieldset>`
};

const storageFields = [text('endpoint', 'S3 端点'), text('region', '区域'), text('access_key_id', 'Access Key ID'),
    secret('secret_access_key', 'Secret Access Key（留空保留）'), flag('force_path_style', '使用路径风格')];
const backupNames = { records: '备份记录', 's3-config': '备份存储', 'image-storage': '图片存储', schedule: '定时计划' };
const BackupSettings = {
    mixins: [panelActions],
    data() {
        return {
            path: 'records', tabs: Object.entries(backupNames).map(([value, label]) => ({ value, label })),
            draft: null, initial: null, records: [], days: 14, links: [], restore: null, password: '',
            columns: [{ key: 'file_name', label: '名称' }, { key: 'started_at', label: '开始时间', format: v => formatDateTime(v) },
                { key: 'size_bytes', label: '大小 (MiB)', format: v => (v / 1048576).toFixed(2) }, { key: 'status', label: '状态' }]
        };
    },
    computed: {
        dirty() { return !equal(this.initial, this.draft); },
        fields() {
            if (this.path === 'schedule') return [flag('enabled', '定时备份'), text('cron_expr', 'Cron 表达式'), num('retain_days', '保留天数'), num('retain_count', '保留份数')];
            const image = this.path === 'image-storage';
            return [
                ...(image ? [flag('enabled', '启用图片存储'), flag('reuse_backup_s3', '复用备份 S3 凭据'),
                    text('public_base_url', '公开地址'), num('presign_expiry_hours', '预签名有效时长（小时）'), num('max_download_bytes', '下载上限（字节）')] : []),
                text('bucket', '存储桶'), text('prefix', '存储前缀'), ...(!image || !this.draft?.reuse_backup_s3 ? storageFields : [])
            ];
        }
    },
    created() { this.load(this.path); },
    methods: {
        formatDateTime,
        async read() {
            const response = await backupAPI.read(this.path, this.opts);
            const config = this.path === 'image-storage' ? response.config : response;
            if (this.path === 'schedule') {
                config.monthly_archive ||= { enabled: false, include_month_end: false, retain_count: 0 };
                config.monthly_archive.days ||= [];
            } else config.secret_access_key = '';
            return config;
        },
        async refresh() {
            if (this.path === 'records') this.records = (await backupAPI.list(this.opts)).items || [];
            else {
                this.initial = await this.read();
                this.draft = clone(this.initial);
            }
        },
        load(path) {
            this.action(async () => {
                if (this.dirty && !await this.$confirm('丢弃未保存的备份设置？')) return;
                this.path = path;
                this.links = [];
                this.initial = this.draft = null;
                await this.refresh();
            });
        },
        save(test) {
            this.action(async () => {
                const d = clone(this.draft);
                if (this.path !== 'schedule' && !(this.path === 'image-storage' && d.reuse_backup_s3)) {
                    if ((d.endpoint !== this.initial.endpoint || d.access_key_id !== this.initial.access_key_id) && !d.secret_access_key) throw new Error('变更端点或 Access Key ID 时请重新输入凭据');
                }
                if (!d.secret_access_key) delete d.secret_access_key;
                if (test) {
                    const result = await backupAPI.test(this.path, d, this.opts);
                    if (!result.ok) throw new Error(result.message);
                    this.$toast('连接成功', 'success');
                    return;
                }
                if (!await this.$confirm(`确认更新${backupNames[this.path]}？请确保目标存储桶和访问权限正确。`)) return;
                if (!equal(this.initial, await this.read())) throw new Error('配置已被修改，请重新读取');
                await backupAPI.save(this.path, d, this.opts);
                this.$toast('备份设置已保存', 'success');
                await this.refresh();
            });
        },
        create() {
            this.action(async () => {
                if (!await this.$confirm(`确认创建数据库备份？${this.days ? '保留 ' + this.days + ' 天。' : '备份永不过期。'}`)) return;
                await backupAPI.create(this.days, this.opts);
                this.$toast('已提交备份任务，请刷新查看进度', 'success');
                await this.refresh();
            });
        },
        download(row) {
            this.action(async () => {
                const result = await backupAPI.download(row.id, this.opts);
                const links = result.url ? [{ index: 1, url: result.url }] : result.parts;
                if (!links?.length || links.some(link => !/^https?:\/\//i.test(link.url))) throw new Error('未返回有效的下载地址');
                this.links = links;
            });
        },
        remove(row) {
            this.action(async () => {
                const archived = !!row.monthly_archive?.dates?.length;
                if (!await this.$confirm(`永久删除${archived?'月度归档及其备份':'备份'} ${row.file_name || row.id}？此操作不可撤销。`)) return;
                await backupAPI.remove(row.id, archived, this.opts);
                await this.refresh();
            });
        },
        recover() {
            this.action(async () => {
                try {
                    if (!await this.$confirm('最后确认：用所选备份覆盖当前数据库及安全设置？')) return;
                    await backupAPI.restore(this.restore.id, this.password, this.opts);
                    this.restore = null;
                    this.$toast('已提交恢复任务，请刷新查看进度', 'success');
                    await this.refresh();
                } finally { this.password = ''; }
            });
        }
    },
    template: `
    <fieldset class="c-stack min-w-0" :disabled="busy">
        <c-tabs :items="tabs" :model-value="path" @update:model-value="load" />
        <div class="c-row"><button class="c-btn" @click="load(path)">刷新</button><span class="c-muted" v-if="busy">处理中…</span></div>
        <p v-if="error" class="c-error">{{error}}</p>
        <template v-if="path==='records'">
            <form class="c-row" @submit.prevent="create"><label class="c-field">保留天数（0 永久）<input type="number" min="0" v-model.number="days" required></label><button class="c-btn primary">创建备份</button></form>
            <data-table :columns="columns" :rows="records" :loading="busy">
                <template #cell-file_name="{row}">{{row.file_name || row.id}}<div class="c-muted">到期：{{formatDateTime(row.expires_at)}} · {{row.triggered_by}}</div></template>
                <template #cell-status="{row}">{{row.status}} {{row.progress}} {{row.restore_status}} <p class="c-error">{{row.error_message || row.restore_error}}</p></template>
                <template #actions="{row}">
                    <template v-if="row.status==='completed'"><button class="c-btn small" @click="download(row)">下载</button><button class="c-btn small danger" @click="restore=row">恢复</button></template>
                    <button v-if="['completed','failed'].includes(row.status)" class="c-btn small danger" @click="remove(row)">删除</button>
                </template>
            </data-table>
            <c-modal v-if="links.length" title="临时下载链接（请勿分享）" @close="links=[]"><div class="c-row"><a v-for="part in links" :key="part.index" :href="part.url" class="c-btn" target="_blank" rel="noopener noreferrer">下载分片 {{part.index}}</a></div></c-modal>
            <c-modal v-if="restore" title="恢复数据库" :busy="busy" @close="restore=null;password=''">
                <form class="c-stack" @submit.prevent="recover"><p class="c-error">将以 {{restore.file_name}} 整库覆盖当前数据，包括用户及安全设置。该操作不可撤销。</p>
                    <input type="password" autocomplete="current-password" v-model="password" required placeholder="当前管理员密码">
                    <p v-if="error" class="c-error">{{error}}</p><button class="c-btn danger">恢复数据库</button>
                </form>
            </c-modal>
        </template>
        <form v-else-if="draft" class="c-card c-stack" @submit.prevent="save(false)">
            <form-fields v-model="draft" :fields="fields" />
            <template v-if="path==='schedule'">
                <label><input type="checkbox" v-model="draft.monthly_archive.enabled"> 启用月度归档</label>
                <template v-if="draft.monthly_archive.enabled">
                    <div class="c-row"><label v-for="n in 31" :key="n"><input type="checkbox" :value="n" v-model="draft.monthly_archive.days"> {{n}} 日</label></div>
                    <label><input type="checkbox" v-model="draft.monthly_archive.include_month_end"> 包含月末</label>
                    <label class="c-field">保留份数（0 永久）<input type="number" min="0" required v-model.number="draft.monthly_archive.retain_count"></label>
                </template>
            </template>
            <div class="c-actions"><button v-if="path!=='schedule'" class="c-btn" type="button" @click="save(true)">测试连接</button><button class="c-btn primary" :disabled="!dirty">保存配置</button></div>
        </form>
    </fieldset>`
};

export default {
    name: 'AdminSettings',
    components: { SectionForm, EmailTemplates, PaymentProviders, AdminAccess, BackupSettings },
    data() { return { sections, tab: 'site' }; },
    methods: {
        async switchTo(event) {
            const next = event.target.value;
            event.target.value = this.tab;
            if (this.$refs.panel?.busy) return;
            const value = this.$refs.panel?.dirty;
            const dirty = Array.isArray(value) ? value.length > 0 : Boolean(value);
            if (dirty && !await this.$confirm('切换分类会丢弃未保存的设置或尚未复制的密钥，继续？')) return;
            this.tab = next;
        }
    },
    template: `
    <section class="c-stack">
        <page-header title="系统设置" description="按分类独立保存。密码及密钥留空时保留原配置。" />
        <div class="c-row"><label class="c-field">设置分类
            <select :value="tab" @change="switchTo"><option v-for="(item,key) in sections" :key="key" :value="key">{{item.title}}</option></select>
        </label></div>
        <payment-providers v-if="tab==='providers'" ref="panel" />
        <email-templates v-else-if="tab==='templates'" ref="panel" />
        <admin-access v-else-if="tab==='access'" ref="panel" />
        <backup-settings v-else-if="tab==='backup'" ref="panel" />
        <section-form v-else ref="panel" :key="tab" :config="sections[tab]" :name="tab" />
    </section>`
};
