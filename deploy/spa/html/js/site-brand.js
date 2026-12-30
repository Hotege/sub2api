export const text = value => typeof value === 'string' ? value.trim() : '';

export function webUrl(value) {
    if (!/^https?:\/\/[^\s/\\][^\s\\]*$/i.test(value)) return null;
    try {
        const url = new URL(value);
        return url.username || url.password ? null : url;
    } catch { return null; }
}

function logoUrl(value) {
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i.test(value)) return value;
    if (/^data:image\/svg\+xml(?:;charset=utf-8)?,.+/i.test(value)) return value;
    if (/^\/(?![\/\\])[^\s\\]*$/.test(value)) return value;
    return webUrl(value)?.href || '';
}

export function parseSiteBrand(settings) {
    return {
        name: text(settings?.site_name) || 'Sub2API',
        logo: logoUrl(text(settings?.site_logo)),
        docs: webUrl(text(settings?.doc_url))?.href || '',
        contact: text(settings?.contact_info)
    };
}

export function pageTitle(meta, brand) {
    if (meta.siteTitle !== undefined) return [meta.siteTitle, brand.name].filter(Boolean).join(' · ');
    return meta.title ? `${meta.title} · 控制台` : 'SPA';
}
