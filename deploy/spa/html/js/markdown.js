import { webUrl } from './site-brand.js';

// Render basic Markdown as Vue text nodes, never as templates or raw HTML.
export function markdownLines(content) {
    return content.split(/\r?\n/).map(line => {
        const heading = /^(#{1,6})\s+(.+)$/.exec(line);
        const body = heading ? heading[2] : line.replace(/^[-*+]\s+/, '• ');
        const parts = [];
        let start = 0;
        for (const match of body.matchAll(/\*\*([^*]+)\*\*|`([^`]+)`|\[([^\[\]]+)\]\(([^()\s]+)\)/g)) {
            if (match.index > start) parts.push({ text: body.slice(start, match.index) });
            const [, bold, code, label, href] = match;
            const link = href && webUrl(href);
            parts.push({ text: bold || code || (link ? label : match[0]), bold, code, href: link?.href });
            start = match.index + match[0].length;
        }
        if (!parts.length || start < body.length) parts.push({ text: body.slice(start) || '\u00a0' });
        return { level: heading?.[1].length || 0, parts };
    });
}
