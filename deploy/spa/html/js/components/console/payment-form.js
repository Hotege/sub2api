import { adminPaymentAPI } from '../../api/admin/payment.js';
import { methodLabels } from '../../api/payment.js';

const types = {
    easypay: ['alipay', 'wxpay'], alipay: ['alipay'], wxpay: ['wxpay'],
    stripe: ['card', 'link', 'alipay', 'wxpay'], airwallex: ['airwallex']
};
const keys = {
    easypay: ['pid', 'pkey', 'apiBase', 'refundSuccessCode', 'cidAlipay', 'cidWxpay', 'notifyUrl', 'returnUrl'],
    alipay: ['appId', 'privateKey', 'publicKey', 'notifyUrl', 'returnUrl'],
    wxpay: ['appId', 'mchId', 'privateKey', 'apiV3Key', 'certSerial', 'publicKey', 'publicKeyId', 'notifyUrl'],
    stripe: ['secretKey', 'publishableKey', 'webhookSecret', 'currency'],
    airwallex: ['clientId', 'apiKey', 'webhookSecret', 'apiBase', 'countryCode', 'currency', 'accountId']
};
const labels = {
    pid: '商户 PID', pkey: '商户 PKey', apiBase: '接口地址', refundSuccessCode: '退款成功码', cidAlipay: '支付宝 CID',
    cidWxpay: '微信 CID', appId: 'App ID', privateKey: '应用私钥', publicKey: '支付平台公钥', mchId: '商户号',
    apiV3Key: 'API v3 密钥', certSerial: '商户证书序列号', publicKeyId: '公钥 ID', secretKey: 'Secret Key',
    publishableKey: 'Publishable Key', webhookSecret: 'Webhook 签名密钥', currency: '结算币种', clientId: 'Client ID',
    apiKey: 'API Key', countryCode: '国家代码', accountId: '关联账户 ID', notifyUrl: '异步通知地址', returnUrl: '支付返回地址'
};
const secrets = new Set(['pkey', 'privateKey', 'publicKey', 'apiV3Key', 'secretKey', 'webhookSecret', 'apiKey']);
const optional = new Set(['accountId', 'cidAlipay', 'cidWxpay']);
const limitLabels = { singleMin: '单笔最低', singleMax: '单笔最高', dailyLimit: '每日上限' };

function newProvider(key, row) {
    const config = {};
    if (key === 'easypay') config.refundSuccessCode = '1';
    if (key === 'airwallex') Object.assign(config, { apiBase: 'https://api.airwallex.com/api/v1', countryCode: 'CN' });
    if (keys[key].includes('currency')) config.currency = 'CNY';
    if (keys[key].includes('notifyUrl')) config.notifyUrl = location.origin + '/api/v1/payment/webhook/' + key;
    if (keys[key].includes('returnUrl')) config.returnUrl = location.origin + '/payment/result';
    for (const k of keys[key]) {
        if (!secrets.has(k) && row?.config?.[k] != null) config[k] = row.config[k];
    }
    return {
        provider_key: key, config, name: row?.name || '', sort_order: row?.sort_order || 0,
        supported_types: [...(row?.supported_types || types[key])], enabled: row?.enabled || false,
        payment_mode: row?.payment_mode || (key === 'easypay' ? 'qrcode' : ''),
        refund_enabled: row?.refund_enabled || false, allow_user_refund: row?.allow_user_refund || false
    };
}

export const PaymentProviders = {
    name: 'PaymentProviders',
    data: () => ({
        methodLabels, types, limitLabels, rows: [], loading: false, busy: false, error: '', alert: '',
        controller: new AbortController(), editing: null, form: null, savedCurrency: '', custom: [], limits: {},
        columns: [
            { key: 'name', label: '渠道名称' }, { key: 'provider_key', label: '提供商', format: v => methodLabels[v] || v },
            { key: 'supported_types', label: '支付方式', format: v => (v || []).map(key => methodLabels[key] || key).join('、') },
            { key: 'refund_enabled', label: '支持退款' }, { key: 'enabled', label: '状态' }
        ]
    }),
    computed: {
        key() { return this.form.provider_key; },
        fields() {
            return keys[this.key].map(key => {
                const sensitive = secrets.has(key);
                const keep = (sensitive && this.editing) || (key === 'currency' && this.savedCurrency);
                return {
                    key, label: labels[key], required: !keep && !optional.has(key),
                    type: ['privateKey', 'publicKey'].includes(key) ? 'textarea' : sensitive ? 'password' : key.endsWith('Url') || key === 'apiBase' ? 'url' : 'text',
                    placeholder: keep ? '留空保留现有值' : '', wide: key.endsWith('Url')
                };
            });
        },
        webhook() { return location.origin + '/api/v1/payment/webhook/' + this.key; },
        limitTypes() {
            if (this.key === 'stripe') return ['stripe'];
            return [...this.form.supported_types.filter(v => types[this.key].includes(v)), ...this.custom.map(m => m.type).filter(Boolean)];
        }
    },
    created() { this.load(); },
    beforeUnmount() { this.controller.abort(); },
    methods: {
        async load() {
            this.loading = true;
            this.error = '';
            try { this.rows = await adminPaymentAPI.getProviders({ signal: this.controller.signal }); }
            catch (e) { this.error = e.message; }
            finally { this.loading = false; }
        },
        edit(key, row) {
            if (!Object.hasOwn(keys, key)) { this.$toast('当前渠道类型不支持编辑', 'error'); return; }
            this.alert = '';
            try {
                const limits = JSON.parse(row?.limits || '{}');
                const custom = key === 'easypay' ? JSON.parse(row?.config?.customMethods || '[]') : [];
                if (!Array.isArray(custom) || !limits || typeof limits !== 'object' || Array.isArray(limits)) throw new Error();
                this.limits = Object.assign(Object.create(null), limits);
                this.custom = custom;
                this.editing = row?.id;
                this.form = newProvider(key, row);
                const currency = this.form.config.currency;
                this.savedCurrency = currency?.toUpperCase() === 'USD' ? currency : '';
                if (this.savedCurrency) this.form.config.currency = '';
            } catch { this.$toast('渠道限额或自定义方式格式无效，请检查后再编辑。', 'error'); }
        },
        setLimit(type, field, value) {
            const next = { ...this.limits[type] };
            if (Number(value) > 0) next[field] = Number(value);
            else delete next[field];
            if (Object.keys(next).length) this.limits[type] = next;
            else delete this.limits[type];
        },
        payload() {
            const data = { ...this.form, name: this.form.name.trim(), config: {} };
            if (!data.name) throw new Error('请填写渠道名称。');
            for (const field of this.fields) {
                const value = this.form.config[field.key]?.trim() || (field.key === 'currency' ? this.savedCurrency : '');
                if (field.required && !value) throw new Error(`请填写${field.label}。`);
                if (value || field.key === 'accountId') data.config[field.key] = value;
            }
            if (this.key === 'easypay') {
                const enabled = data.supported_types.filter(v => types.easypay.includes(v));
                for (const m of this.custom) {
                    if (!/^[a-z0-9_-]+$/.test(m.type) || /^(alipay|wxpay)/.test(m.type) || enabled.includes(m.type) ||
                        !/^[a-z0-9_.-]+$/.test(m.upstreamType)) throw new Error('请检查自定义方式代码，不能与现有方式重复或使用保留前缀。');
                    enabled.push(m.type);
                }
                data.supported_types = enabled;
                data.config.customMethods = this.custom.length ? JSON.stringify(this.custom) : '';
            }
            if (!data.supported_types.length) throw new Error('请选择至少一种支付方式。');
            if (!data.refund_enabled) data.allow_user_refund = false;
            for (const value of Object.values(this.limits)) {
                if (value.singleMax > 0 && value.singleMin > value.singleMax) throw new Error('单笔最低限额不能高于最高限额。');
            }
            data.limits = Object.keys(this.limits).length ? JSON.stringify(this.limits) : '';
            return data;
        },
        async change(action, row) {
            if (this.busy) return;
            this.busy = true;
            this.alert = '';
            const options = { signal: this.controller.signal };
            try {
                if (action === 'save') {
                    const data = this.payload();
                    if (!await this.$confirm(`确认保存支付渠道「${data.name}」？${data.enabled ? '该渠道将用于实际收款。' : ''}`) || options.signal.aborted) return;
                    if (this.editing) await adminPaymentAPI.updateProvider(this.editing, data, options);
                    else await adminPaymentAPI.createProvider(data, options);
                    this.form = null;
                } else {
                    const verb = action === 'remove' ? '删除' : row.enabled ? '停用' : '启用';
                    if (!await this.$confirm(`确认${verb}支付渠道「${row.name}」？`) || options.signal.aborted) return;
                    if (action === 'remove') await adminPaymentAPI.deleteProvider(row.id, options);
                    else await adminPaymentAPI.updateProvider(row.id, { enabled: !row.enabled }, options);
                }
                this.$toast('支付渠道已更新', 'success');
                await this.load();
            } catch (e) {
                if (this.form) this.alert = e.message;
                else if (!options.signal.aborted) this.$toast(e.message, 'error');
            } finally { this.busy = false; }
        }
    },
    template: `
      <section class="c-stack">
        <div class="c-row justify-between"><b>支付渠道</b><button class="c-btn" type="button" :disabled="busy || loading" @click="edit('easypay')">新增渠道</button></div>
        <empty-state v-if="error" :error="error" @retry="load" />
        <data-table v-else :loading="loading" :rows="rows" :columns="columns">
          <template #cell-enabled="{row}"><status-badge :status="row.enabled?'active':'inactive'" :label="row.enabled?'启用':'停用'"/></template>
          <template #actions="{row}">
            <button type="button" class="c-btn small" :disabled="busy" @click="edit(row.provider_key,row)">编辑</button>
            <button type="button" class="c-btn small" :disabled="busy" @click="change('toggle',row)">{{ row.enabled?'停用':'启用' }}</button>
            <button type="button" class="c-btn small danger" :disabled="busy" @click="change('remove',row)">删除</button>
          </template>
        </data-table>
        <teleport to="body"><c-modal v-if="form" :title="editing?'编辑支付渠道':'新增支付渠道'" :busy="busy" @close="form=null" wide>
          <form class="c-stack" @submit.prevent="change('save')">
            <fieldset class="c-stack min-w-0" :disabled="busy">
              <div class="c-form">
                <label class="c-field">渠道名称<input v-model.trim="form.name" required /></label>
                <label class="c-field">提供商<select :disabled="!!editing" :value="key" @change="edit($event.target.value)"><option v-for="(_,value) in types" :value="value" :key="value">{{ methodLabels[value] }}</option></select></label>
                <label class="c-field">排序<input v-model.number="form.sort_order" type="number" required step="1" /></label>
                <label class="c-field" v-if="key==='easypay' || key==='alipay'">支付模式
                  <select v-model="form.payment_mode" v-if="key==='easypay'"><option value="qrcode">二维码</option><option value="popup">弹窗</option></select>
                  <select v-model="form.payment_mode" v-else><option value="">默认</option><option value="redirect">跳转收银台</option></select>
                </label>
              </div>
              <div class="c-row"><b>支持方式</b><label v-for="t in types[key]" :key="t"><input v-model="form.supported_types" type="checkbox" :value="t" /> {{methodLabels[t] || t}}</label></div>
              <div v-if="key==='easypay'" class="c-stack">
                <div class="c-row" v-for="(m,i) in custom" :key="i">
                  <input v-model.trim="m.type" required placeholder="自定义方式代码" aria-label="自定义方式代码" />
                  <input v-model.trim="m.upstreamType" required placeholder="上游类型" aria-label="上游类型" />
                  <input v-model.trim="m.displayName" placeholder="展示名称" aria-label="展示名称" />
                  <button class="c-btn danger small" type="button" @click="custom.splice(i,1)">移除</button>
                </div>
                <button class="c-btn small" type="button" @click="custom.push({type:'',upstreamType:'',displayName:''})">添加自定义方式</button>
              </div>
              <form-fields v-model="form.config" :fields="fields" />
              <p class="c-muted break-all" v-if="key==='stripe'||key==='airwallex'">请在商户控制台配置 Webhook：{{ webhook }} <copy-button :text="webhook" /></p>
              <details>
                <summary>各方式限额（留空使用默认值）</summary>
                <div v-for="(type,i) in limitTypes" :key="i" class="c-stack mt-3">
                  <b>{{ methodLabels[type] || type }}</b>
                  <div class="c-row"><label v-for="(label,field) in limitLabels" :key="field" class="c-field">{{ label }}<input type="number" min="0" step="0.01" :value="limits[type]?.[field]" @input="setLimit(type,field,$event.target.value)" /></label></div>
                </div>
              </details>
              <div class="c-row"><label><input type="checkbox" v-model="form.enabled" /> 启用渠道</label>
                <label><input type="checkbox" v-model="form.refund_enabled" /> 支持退款</label>
                <label v-if="form.refund_enabled"><input type="checkbox" v-model="form.allow_user_refund" /> 允许用户申请退款</label>
              </div>
              <p v-if="alert" class="c-error">{{ alert }}</p>
              <button type="submit" class="c-btn primary">保存渠道</button>
            </fieldset>
          </form>
        </c-modal></teleport>
      </section>`
};

export default PaymentProviders;
