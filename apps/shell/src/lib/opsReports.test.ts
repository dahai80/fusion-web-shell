import { describe, expect, test } from 'bun:test';
import {
    BUSINESS_REPORT_KINDS,
    parseReport,
    parseReportMeta,
    renderReportHtml,
} from './opsReports';

describe('parseReportMeta', () => {
    test('maps the engine row', () => {
        const m = parseReportMeta({
            id: 7,
            kind: 'daily',
            period: '2026-12-04',
            title: '运营日报 — 2026-12-04',
            created_at: '2026-12-05T03:10:00Z',
        });
        expect(m).toEqual({
            id: 7,
            kind: 'daily',
            period: '2026-12-04',
            title: '运营日报 — 2026-12-04',
            createdAt: '2026-12-05T03:10:00Z',
        });
    });

    test('business report kinds are declared and parse identically', () => {
        expect(BUSINESS_REPORT_KINDS).toEqual([
            'business-daily',
            'business-weekly',
            'business-monthly',
        ]);
        const m = parseReportMeta({
            id: 12,
            kind: 'business-daily',
            period: '2026-12-05',
            title: '业务运营日报 — 2026-12-05',
            created_at: '2026-12-05T09:00:00+08:00',
        });
        expect(m?.kind).toBe('business-daily');
        expect(m?.title).toBe('业务运营日报 — 2026-12-05');
    });

    test('drops junk rows and coerces bad fields', () => {
        expect(parseReportMeta(null)).toBeNull();
        expect(parseReportMeta({ title: 'no id' })).toBeNull();
        expect(parseReportMeta({ id: 0 })).toBeNull();
        const m = parseReportMeta({ id: 3, kind: 42, period: null, title: 7 })!;
        expect(m.kind).toBe('');
        expect(m.period).toBe('');
        expect(m.title).toBe('');
    });
});

describe('parseReport', () => {
    test('carries the markdown body', () => {
        const r = parseReport({ id: 2, kind: 'weekly', period: '2026-W48', body_md: '# hi' });
        expect(r?.bodyMd).toBe('# hi');
        expect(parseReport({ id: 2 })?.bodyMd).toBe('');
        expect(parseReport({ id: 'x' })).toBeNull();
    });
});

describe('renderReportHtml', () => {
    test('renders headings, tables, bold and inline code', () => {
        const html = renderReportHtml(
            '# 日报\n\n| 探测项 | OK |\n|---|---|\n| site:/ | 278 |\n\n**告警**：`health_alert`'
        );
        expect(html).toContain('<h1>日报</h1>');
        expect(html).toContain('<table>');
        expect(html).toContain('<th>探测项</th>');
        expect(html).toContain('<strong>告警</strong>');
        expect(html).toContain('<code>health_alert</code>');
    });

    test('escapes raw HTML in the source before parsing (no injection)', () => {
        const html = renderReportHtml('# ok\n\n<script>void 0</script>\n\n<div onclick=x>y</div>');
        expect(html).not.toContain('<script>');
        expect(html).not.toContain('<div');
        expect(html).toContain('&lt;script&gt;');
    });

    test('blockquotes and autolink-free text keep markdown semantics', () => {
        expect(renderReportHtml('> 数据源：fusion_ops')).toContain('<blockquote>');
    });

    test('blockquote survives escaping', () => {
        expect(renderReportHtml('> 数据源：fusion_ops')).toContain('<blockquote>');
    });
});
