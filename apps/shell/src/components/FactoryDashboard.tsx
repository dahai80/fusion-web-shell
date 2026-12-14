import {
    type AdapterVerdict,
    DASHBOARD_STREAM_URL,
    type LeaseLifecycle,
    type LeaseState,
    type QuoteCalibration,
    leaseOf,
    parseDashboardEvent,
    ttlSecondsLeft,
} from '@/lib/factoryDashboard';
import { type SseStreamHandle, openSseStream } from '@/lib/sseStream';
import { useAuth } from '@/stores/auth';
import { t } from '@/stores/lang';
import { useEffect, useRef, useState } from 'react';

/** Stream wiring for issue #224: opens the gateway dashboard SSE, applies
 *  the typed envelope parser, and degrades honestly when the upstream is
 *  not there yet (404 / error keeps the cards in gateway-pending mode). */
function useDashboardStream(): {
    leases: LeaseState[];
    verdicts: AdapterVerdict[];
    quote: QuoteCalibration | null;
    degraded: boolean;
} {
    const token = useAuth((s) => s.token);
    const [leases, setLeases] = useState<LeaseState[]>([]);
    const [verdicts, setVerdicts] = useState<AdapterVerdict[]>([]);
    const [quote, setQuote] = useState<QuoteCalibration | null>(null);
    const [degraded, setDegraded] = useState(false);
    const retryRef = useRef<number | null>(null);
    const backoffRef = useRef(1000);

    useEffect(() => {
        if (!token) return;
        let handle: SseStreamHandle | null = null;
        let closed = false;
        const connect = (): void => {
            handle = openSseStream(
                DASHBOARD_STREAM_URL,
                token,
                (frame) => {
                    const ev = parseDashboardEvent(frame.data);
                    if (!ev) return;
                    backoffRef.current = 1000;
                    setDegraded(false);
                    if (ev.event_type === 'lease.state') {
                        const lease = leaseOf(ev.payload);
                        if (lease) {
                            setLeases((prev) => [
                                ...prev.filter((l) => l.lease_id !== lease.lease_id),
                                lease,
                            ]);
                        }
                    } else if (ev.event_type === 'eval.verdict') {
                        const p = ev.payload as Partial<AdapterVerdict>;
                        if (p.adapter_id) {
                            setVerdicts((prev) => [
                                ...prev.filter((v) => v.adapter_id !== p.adapter_id),
                                {
                                    adapter_id: String(p.adapter_id),
                                    pass_rate: Number(p.pass_rate ?? 0),
                                    waste: Number(p.waste ?? 0),
                                    p95_ms: Number(p.p95_ms ?? 0),
                                },
                            ]);
                        }
                    } else if (ev.event_type === 'quote.calibration') {
                        const p = ev.payload as Partial<QuoteCalibration>;
                        if (typeof p.p80_anchor === 'number' && p.complexity) {
                            setQuote({
                                p80_anchor: p.p80_anchor,
                                complexity: {
                                    low: Number(p.complexity.low ?? 1),
                                    mid: Number(p.complexity.mid ?? 1),
                                    high: Number(p.complexity.high ?? 1),
                                },
                                kv_discount: Number(p.kv_discount ?? 0),
                            });
                        }
                    }
                },
                () => {
                    setDegraded(true);
                    if (closed) return;
                    retryRef.current = window.setTimeout(connect, backoffRef.current);
                    backoffRef.current = Math.min(15000, backoffRef.current * 2);
                },
                () => {
                    // Server closed: same backoff path as an error.
                    setDegraded(true);
                    if (closed) return;
                    retryRef.current = window.setTimeout(connect, backoffRef.current);
                    backoffRef.current = Math.min(15000, backoffRef.current * 2);
                }
            );
        };
        connect();
        return () => {
            closed = true;
            if (retryRef.current !== null) clearTimeout(retryRef.current);
            handle?.close();
        };
    }, [token]);

    return { leases, verdicts, quote, degraded };
}

/** Shared gateway-pending notice (honest degrade, issue #224). */
function DegradedNote({ surface }: { surface: string }) {
    return (
        <div className="rounded-xl border border-dashed border-border bg-bg-muted/40 p-4 text-sm text-text-secondary">
            <span className="font-medium text-text-primary">{surface}</span>
            <span className="mx-2">·</span>
            {t(
                '数据面未就绪：等待 fusion-gateway 代理 supervisor dashboard 流（上游 issue 跟踪中）',
                'Data plane not ready: waiting for the fusion-gateway proxy of the supervisor dashboard stream (tracked upstream)'
            )}
        </div>
    );
}

const LEASE_STATE_CLS: Record<LeaseLifecycle, string> = {
    GRANTED: 'bg-success/15 text-success',
    EXPIRED: 'bg-warning/15 text-warning',
    REVOKED: 'bg-error/15 text-error',
    QUEUED_DRAINING: 'bg-running/15 text-running',
    DENIED: 'bg-error/15 text-error',
};

/** Live memory-lease states: lifecycle badge, holder, budget, watermark
 *  tier, TTL countdown (ticks every second, issue #224.1). */
export function MemoryLeaseMonitor({
    leases,
    degraded,
}: {
    leases: LeaseState[];
    degraded: boolean;
}) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    return (
        <section
            data-factory-leases
            className="rounded-2xl border border-border bg-bg-elevated p-4 shadow-sm"
        >
            <h3 className="text-sm font-semibold text-text-primary">
                {t('内存租约监视器', 'Memory Lease Monitor')}
            </h3>
            {degraded && leases.length === 0 ? (
                <div className="mt-3">
                    <DegradedNote surface="MemoryLeaseMonitor" />
                </div>
            ) : leases.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">
                    {t('暂无活跃租约', 'No active leases')}
                </p>
            ) : (
                <ul className="mt-3 space-y-2">
                    {leases.map((l) => {
                        const ttl = ttlSecondsLeft(l.expires_at_ms, now);
                        return (
                            <li
                                key={l.lease_id}
                                className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 px-3 py-2 text-sm"
                            >
                                <span
                                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${LEASE_STATE_CLS[l.state]}`}
                                >
                                    {l.state}
                                </span>
                                <span className="font-mono text-xs text-text-secondary">
                                    {l.lease_id}
                                </span>
                                <span className="text-text-primary">{l.holder_id}</span>
                                {typeof l.budget_mb === 'number' ? (
                                    <span className="text-xs text-text-secondary">
                                        {t('预算', 'budget')} {l.budget_mb}MB
                                    </span>
                                ) : null}
                                {l.watermark_tier ? (
                                    <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs text-brand">
                                        {l.watermark_tier}
                                    </span>
                                ) : null}
                                {ttl !== null ? (
                                    <span className="ml-auto font-mono text-xs text-text-secondary">
                                        TTL {ttl}s
                                    </span>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}

/** Per-adapter eval verdicts: pass rate, waste, P95 (issue #224.2). */
export function AdapterEvalCard({
    verdicts,
    degraded,
}: {
    verdicts: AdapterVerdict[];
    degraded: boolean;
}) {
    return (
        <section
            data-factory-evals
            className="rounded-2xl border border-border bg-bg-elevated p-4 shadow-sm"
        >
            <h3 className="text-sm font-semibold text-text-primary">
                {t('适配器评估', 'Adapter Evaluations')}
            </h3>
            {degraded && verdicts.length === 0 ? (
                <div className="mt-3">
                    <DegradedNote surface="AdapterEvalCard" />
                </div>
            ) : verdicts.length === 0 ? (
                <p className="mt-2 text-xs text-text-muted">
                    {t('暂无评估结论', 'No verdicts yet')}
                </p>
            ) : (
                <table className="mt-3 w-full text-left text-sm">
                    <thead>
                        <tr className="text-xs text-text-muted">
                            <th className="py-1">{t('适配器', 'Adapter')}</th>
                            <th className="py-1">{t('通过率', 'Pass rate')}</th>
                            <th className="py-1">{t('浪费', 'Waste')}</th>
                            <th className="py-1">P95</th>
                        </tr>
                    </thead>
                    <tbody>
                        {verdicts.map((v) => (
                            <tr key={v.adapter_id} className="border-t border-border/60">
                                <td className="py-1.5 font-mono text-xs">{v.adapter_id}</td>
                                <td className="py-1.5">{Math.round(v.pass_rate * 100)}%</td>
                                <td className="py-1.5">{Math.round(v.waste * 100)}%</td>
                                <td className="py-1.5 font-mono text-xs">{v.p95_ms}ms</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
}

/** Quote calibration view: P80 anchor, complexity coefficients, KV
 *  discount (issue #224.3). */
export function QuoteCalibrationCard({
    quote = null,
    degraded,
}: {
    quote?: QuoteCalibration | null;
    degraded: boolean;
}) {
    return (
        <section
            data-factory-quote
            className="rounded-2xl border border-border bg-bg-elevated p-4 shadow-sm"
        >
            <h3 className="text-sm font-semibold text-text-primary">
                {t('报价校准', 'Quote Calibration')}
            </h3>
            {degraded && !quote ? (
                <div className="mt-3">
                    <DegradedNote surface="QuoteCalibrationCard" />
                </div>
            ) : !quote ? (
                <p className="mt-2 text-xs text-text-muted">
                    {t('暂无校准数据', 'No calibration yet')}
                </p>
            ) : (
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div>
                        <dt className="text-xs text-text-muted">P80 {t('锚点', 'anchor')}</dt>
                        <dd className="font-mono">{quote.p80_anchor}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-text-muted">KV {t('折扣', 'discount')}</dt>
                        <dd className="font-mono">{Math.round(quote.kv_discount * 100)}%</dd>
                    </div>
                    <div className="col-span-2">
                        <dt className="text-xs text-text-muted">
                            {t('复杂度系数', 'Complexity coefficients')}
                        </dt>
                        <dd className="mt-1 flex gap-2 font-mono text-xs">
                            <span className="rounded-full bg-bg-muted px-2 py-0.5">
                                low {quote.complexity.low}
                            </span>
                            <span className="rounded-full bg-bg-muted px-2 py-0.5">
                                mid {quote.complexity.mid}
                            </span>
                            <span className="rounded-full bg-bg-muted px-2 py-0.5">
                                high {quote.complexity.high}
                            </span>
                        </dd>
                    </div>
                </dl>
            )}
        </section>
    );
}

/** Full Tier-1 factory dashboard strip (issue #224): mounts the three
 *  surfaces on one shared typed SSE stream. */
export function FactoryDashboardStrip() {
    const { leases, verdicts, quote, degraded } = useDashboardStream();
    return (
        <div data-factory-dashboard className="grid gap-3 lg:grid-cols-3">
            <MemoryLeaseMonitor leases={leases} degraded={degraded} />
            <AdapterEvalCard verdicts={verdicts} degraded={degraded} />
            <QuoteCalibrationCard quote={quote} degraded={degraded} />
        </div>
    );
}
