/** Factory dashboard data plane (issue #224): typed DashboardEventV1
 *  envelope client matching fusion-core contracts/v1/dashboard_event.schema.json.
 *  The stream endpoint is exposed by fusion-gateway proxying the supervisor
 *  admin stream; until the upstream lands, consumers render in degraded
 *  mode (honest gateway-pending notice). */

export type DashboardEventType = 'lease.state' | 'eval.verdict' | 'quote.calibration';

/** Typed envelope (contract v1): payload shapes per issue #224 deliverables. */
export interface DashboardEventV1 {
    schema_version: '1.0.0';
    event_type: DashboardEventType;
    ts: string;
    source: string;
    payload: Record<string, unknown>;
}

export type LeaseLifecycle = 'GRANTED' | 'EXPIRED' | 'REVOKED' | 'QUEUED_DRAINING' | 'DENIED';

export interface LeaseState {
    lease_id: string;
    holder_id: string;
    role: string;
    state: LeaseLifecycle;
    budget_mb?: number;
    watermark_tier?: string;
    expires_at_ms?: number;
}

export interface AdapterVerdict {
    adapter_id: string;
    pass_rate: number;
    waste: number;
    p95_ms: number;
}

export interface QuoteCalibration {
    p80_anchor: number;
    complexity: { low: number; mid: number; high: number };
    kv_discount: number;
}

const EVENT_TYPES: readonly DashboardEventType[] = [
    'lease.state',
    'eval.verdict',
    'quote.calibration',
];

/** Validate a raw SSE data string against the envelope contract; null when
 *  the frame is not a DashboardEventV1 (wrong version / unknown type / junk). */
export function parseDashboardEvent(data: string): DashboardEventV1 | null {
    let raw: unknown;
    try {
        raw = JSON.parse(data);
    } catch {
        return null;
    }
    if (typeof raw !== 'object' || raw === null) return null;
    const ev = raw as Record<string, unknown>;
    if (ev.schema_version !== '1.0.0') return null;
    if (
        typeof ev.event_type !== 'string' ||
        !EVENT_TYPES.includes(ev.event_type as DashboardEventType)
    ) {
        return null;
    }
    if (typeof ev.ts !== 'string' || !ev.ts) return null;
    if (typeof ev.source !== 'string' || !ev.source) return null;
    if (typeof ev.payload !== 'object' || ev.payload === null) return null;
    return {
        schema_version: '1.0.0',
        event_type: ev.event_type as DashboardEventType,
        ts: ev.ts,
        source: ev.source,
        payload: ev.payload as Record<string, unknown>,
    };
}

/** Coerce a raw lease.state payload into a LeaseState (defensive: the
 *  upstream emitter is still landing, fields may be partial). */
export function leaseOf(payload: Record<string, unknown>): LeaseState | null {
    const id = payload.lease_id;
    const state = payload.state;
    if (typeof id !== 'string' || !id) return null;
    const ok = ['GRANTED', 'EXPIRED', 'REVOKED', 'QUEUED_DRAINING', 'DENIED'];
    if (typeof state !== 'string' || !ok.includes(state)) return null;
    return {
        lease_id: id,
        holder_id: typeof payload.holder_id === 'string' ? payload.holder_id : '-',
        role: typeof payload.role === 'string' ? payload.role : '-',
        state: state as LeaseState['state'],
        budget_mb: typeof payload.budget_mb === 'number' ? payload.budget_mb : undefined,
        watermark_tier:
            typeof payload.watermark_tier === 'string' ? payload.watermark_tier : undefined,
        expires_at_ms:
            typeof payload.expires_at_ms === 'number' ? payload.expires_at_ms : undefined,
    };
}

/** Seconds left on a lease TTL; expired floors to 0, missing expiry is null. */
export function ttlSecondsLeft(
    expiresAtMs: number | null | undefined,
    nowMs: number
): number | null {
    if (typeof expiresAtMs !== 'number') return null;
    return Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
}

/** Gateway stream path (upstream issue filed: proxy to the supervisor admin
 *  dashboard stream once it exists; 404 keeps the card degraded). */
export const DASHBOARD_STREAM_URL = '/api/v1/factory/dashboard/stream';
