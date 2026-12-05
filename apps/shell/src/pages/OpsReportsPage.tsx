import {
    type OpsReport,
    type OpsReportMeta,
    REPORT_KINDS,
    type ReportKind,
    fetchOpsReport,
    fetchOpsReports,
    renderReportHtml,
} from '@/lib/opsReports';
import { useAuth } from '@/stores/auth';
import { t, useLang } from '@/stores/lang';
import { EmptyState, ErrorState } from '@fusion/web-ui';
import { FileText, Lock, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

/**
 * Ops report viewer (issue #206): published daily/weekly/monthly ops
 * reports from the fusion-ops generator (fusion-ops#24) through the
 * gateway shell module proxy. List (newest first, kind filter) + rendered
 * report body (tables included). Admin-role gated; deep link via
 * /ops-reports?report=<id>.
 */

type LoadState = 'loading' | 'ready' | 'error';

const KIND_LABEL: Record<string, { zh: string; en: string }> = {
    daily: { zh: '日报', en: 'Daily' },
    weekly: { zh: '周报', en: 'Weekly' },
    monthly: { zh: '月报', en: 'Monthly' },
};

function fmtCreated(iso: string): string {
    if (!iso) return '—';
    const ts = Date.parse(iso);
    return Number.isNaN(ts) ? iso : new Date(ts).toLocaleString();
}

/** Read the ?report= deep link (single value, positive integer). */
function readReportParam(): number | null {
    const raw = new URLSearchParams(window.location.search).get('report');
    if (!raw) return null;
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : null;
}

export function OpsReportsPage() {
    useLang((l) => l.lang);
    const me = useAuth((s) => s.user);
    const isAdmin = Boolean(me && (me.roles.includes('admin') || me.permissions.includes('*')));
    const [state, setState] = useState<LoadState>('loading');
    const [error, setError] = useState<string | null>(null);
    const [kindFilter, setKindFilter] = useState<ReportKind | ''>('');
    const [reports, setReports] = useState<OpsReportMeta[]>([]);
    const [selectedId, setSelectedId] = useState<number | null>(readReportParam);
    const [detail, setDetail] = useState<OpsReport | null>(null);
    const [detailState, setDetailState] = useState<LoadState>('loading');

    const load = useCallback(async () => {
        setState('loading');
        try {
            setReports(await fetchOpsReports(kindFilter));
            setState('ready');
            setError(null);
        } catch (err) {
            console.warn('[ops-reports] list load failed', err);
            setError(err instanceof Error ? err.message : 'load failed');
            setState('error');
        }
    }, [kindFilter]);

    useEffect(() => {
        if (isAdmin) void load();
    }, [isAdmin, load]);

    // Detail follows the selection; deep link (?report=) seeds the first one.
    useEffect(() => {
        if (!isAdmin || selectedId === null) {
            setDetail(null);
            return;
        }
        let alive = true;
        setDetailState('loading');
        fetchOpsReport(selectedId)
            .then((r) => {
                if (!alive) return;
                setDetail(r);
                setDetailState(r ? 'ready' : 'error');
                if (!r) setError(`report ${selectedId} not found`);
            })
            .catch((err) => {
                if (!alive) return;
                console.warn('[ops-reports] detail load failed', err);
                setDetailState('error');
            });
        // Keep the URL shareable: /ops-reports?report=<id>.
        const url = selectedId === null ? '/ops-reports' : `/ops-reports?report=${selectedId}`;
        window.history.replaceState(null, '', url);
        return () => {
            alive = false;
        };
    }, [isAdmin, selectedId]);

    const select = (id: number | null) => {
        setSelectedId(id);
        setDetail(null);
        if (id === null) window.history.replaceState(null, '', '/ops-reports');
    };

    if (!isAdmin) {
        return (
            <div className="flex flex-1 items-center justify-center p-8">
                <div className="flex flex-col items-center gap-3 text-text-secondary">
                    <Lock size={28} aria-hidden />
                    <p className="text-sm">
                        {t('仅管理员可查看运营报表', 'Ops reports are admin-only')}
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
            <header className="flex items-center justify-between gap-3">
                <div>
                    <h1 className="text-lg font-medium text-text-primary">
                        {t('运营报表', 'Ops Reports')}
                    </h1>
                    <p className="text-xs text-text-secondary">
                        {t(
                            'fusion-ops 引擎发布的日报 / 周报 / 月报',
                            'daily / weekly / monthly reports published by the fusion-ops engine'
                        )}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void load()}
                    className="flex items-center gap-2 rounded-lg border border-border bg-bg-elevated px-3 py-1.5 text-sm text-text-primary hover:border-brand"
                >
                    <RefreshCw size={14} aria-hidden />
                    {t('刷新', 'Refresh')}
                </button>
            </header>

            <nav aria-label={t('报表类型', 'Report kind')} className="flex gap-2">
                {(['', ...REPORT_KINDS] as const).map((k) => (
                    <button
                        key={k || 'all'}
                        type="button"
                        onClick={() => setKindFilter(k as ReportKind | '')}
                        aria-pressed={kindFilter === k}
                        className={`rounded-full border px-3 py-1 text-xs ${
                            kindFilter === k
                                ? 'border-brand/40 bg-brand/10 text-brand'
                                : 'border-border bg-bg-elevated text-text-secondary hover:border-brand'
                        }`}
                    >
                        {k === ''
                            ? t('全部', 'All')
                            : t(KIND_LABEL[k]?.zh ?? k, KIND_LABEL[k]?.en ?? k)}
                    </button>
                ))}
            </nav>

            <div className="flex min-h-0 flex-1 gap-4">
                <section
                    aria-label={t('报表列表', 'Report list')}
                    className="w-72 shrink-0 overflow-y-auto rounded-xl border border-border bg-bg-elevated"
                >
                    {state === 'error' ? (
                        <ErrorState
                            message={error ?? t('加载失败', 'Load failed')}
                            retryLabel={t('重试', 'Retry')}
                            onRetry={() => void load()}
                        />
                    ) : state === 'loading' ? (
                        <p className="p-4 text-xs text-text-secondary">
                            {t('加载中…', 'Loading…')}
                        </p>
                    ) : reports.length === 0 ? (
                        <EmptyState
                            title={t('暂无报表', 'No reports yet')}
                            description={t(
                                '报表由 fusion-ops 定时生成，发布后在此显示',
                                'Reports are generated on a schedule by fusion-ops and appear here once published'
                            )}
                        />
                    ) : (
                        <ul className="divide-y divide-border">
                            {reports.map((r) => (
                                <li key={r.id}>
                                    <button
                                        type="button"
                                        onClick={() => select(r.id)}
                                        aria-current={selectedId === r.id ? 'true' : undefined}
                                        className={`w-full px-3 py-2.5 text-left hover:bg-brand/5 ${
                                            selectedId === r.id ? 'bg-brand/10' : ''
                                        }`}
                                    >
                                        <span className="flex items-center gap-2">
                                            <FileText
                                                size={14}
                                                aria-hidden
                                                className="shrink-0 text-text-secondary"
                                            />
                                            <span className="truncate text-sm text-text-primary">
                                                {r.title}
                                            </span>
                                        </span>
                                        <span className="mt-1 block pl-6 text-xs text-text-secondary">
                                            {KIND_LABEL[r.kind]?.en ?? r.kind} · {r.period} ·{' '}
                                            {fmtCreated(r.createdAt)}
                                        </span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section
                    aria-label={t('报表内容', 'Report body')}
                    className="min-w-0 flex-1 overflow-y-auto rounded-xl border border-border bg-bg-elevated p-4"
                >
                    {selectedId === null ? (
                        <EmptyState
                            title={t('选择一份报表', 'Select a report')}
                            description={t(
                                '左侧列表点选查看渲染后的报表',
                                'Pick a report on the left to view it rendered'
                            )}
                        />
                    ) : detailState === 'loading' ? (
                        <p className="text-xs text-text-secondary">{t('加载中…', 'Loading…')}</p>
                    ) : detailState === 'error' || !detail ? (
                        <ErrorState
                            message={error ?? t('报表加载失败', 'Report load failed')}
                            retryLabel={t('重试', 'Retry')}
                            onRetry={() => select(selectedId)}
                        />
                    ) : (
                        <article className="ops-report-body max-w-none text-sm text-text-primary">
                            <div
                                /* biome-ignore lint/security/noDangerouslySetInnerHtml: markdown escaped to plain syntax before parse, no raw HTML survives */
                                dangerouslySetInnerHTML={{
                                    __html: renderReportHtml(detail.bodyMd),
                                }}
                            />
                        </article>
                    )}
                </section>
            </div>
        </div>
    );
}
