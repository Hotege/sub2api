
/**
 * Display formatting helpers shared by the console components.
 * Logic mirrors frontend/src/utils/format.ts where applicable.
 */

const pad = (value) => String(value).padStart(2, '0');

export function formatMoney(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) {
        return '0.00';
    }
    return amount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

export function formatCost(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) {
        return '0.0000';
    }
    return amount.toFixed(4);
}

export function formatNumber(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) {
        return '0';
    }
    return amount.toLocaleString();
}

export function formatTokens(value) {
    const tokens = Number(value);
    if (!Number.isFinite(tokens) || tokens <= 0) {
        return '0';
    }
    if (tokens >= 1000000) {
        return `${(tokens / 1000000).toFixed(1)}M`;
    }
    if (tokens >= 1000) {
        return `${(tokens / 1000).toFixed(1)}K`;
    }
    return String(Math.round(tokens));
}

export function formatDuration(ms) {
    const duration = Number(ms);
    if (!Number.isFinite(duration) || duration <= 0) {
        return '—';
    }
    if (duration >= 1000) {
        return `${(duration / 1000).toFixed(2)}s`;
    }
    return `${Math.round(duration)}ms`;
}

export function formatDateTime(value) {
    if (!value) {
        return '—';
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '—';
    }

    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDateKey(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '';
    }
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function daysAgoDateKey(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return formatDateKey(date);
}

export function formatShortDate(value) {
    const text = String(value || '');
    return text.length >= 10 ? text.slice(5) : text;
}
