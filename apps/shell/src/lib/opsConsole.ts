import { sharedClient } from '@/api/client';
import { type SseStreamHandle, openSseStream } from './sseStream';

/**
 * Factory ops console data layer (issue #197, plan §4.3). Consumes the
 * cowork demand/delivery web API through the gateway shell module proxy —
 * the frontend renders only what the engine returns (site#102 zero-mock
 * rule); every field is defensively parsed and test-pinned.
 *
 * Refresh model (issue #204): run-derived card changes arrive as SSE
 * `run_update` frames from `GET /api/runs/{run_id}/events` for the runs
 * leads are bound to (cowork#672), debounced into a targeted reload. The
 * interval poller stays as the fallback for non-run-derived cards and for
 * degraded/no-stream states.
 */

const COWORK_PREFIX = '/shell/fusion-cowork/api';

/** Real lead statuses (demand store schema + match pipeline). */
export const LEAD_STATUSES = [
    'normalized',
    'parked',
    'matched',
    'drafted',
    'approved',
    'discarded',
    'spam',
    'duplicate',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export interface OpsLead {
    id: number;
    source: string;
    title: string;
    description: string;
    status: string;
    budgetHint: string;
    matchScore: number;
    matchReason: string;
    matchedCapabilities: string[];
    arrivedAt: number;
    draftA: string;
    draftB: string;
    draftMeta: DraftMeta;
    draftPick: string;
    draftFinal: string;
    editDistance: number;
    /** Bound pipeline run (cowork#672); null while the lead has not started one. */
    runId: string | null;
}

export interface DraftMeta {
    modelA: string;
    modelB: string;
    latencyA: number | null;
    latencyB: number | null;
    errors: string[];
}

interface RawLead {
    id?: unknown;
    source?: unknown;
    title?: unknown;
    description?: unknown;
    status?: unknown;
    budget_hint?: unknown;
    match_score?: unknown;
    match_reason?: unknown;
    matched_capabilities?: unknown;
    arrived_at?: unknown;
    draft_a?: unknown;
    draft_b?: unknown;
    draft_meta?: unknown;
    draft_pick?: unknown;
    draft_final?: unknown;
    draft_edit_distance?: unknown;
    run_id?: unknown;
}

/** Defensive parse of one demand-engine lead row. */
export function parseOpsLead(raw: unknown): OpsLead | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as RawLead;
    if (typeof r.id !== 'number') return null;
    const meta =
        r.draft_meta && typeof r.draft_meta === 'object'
            ? (r.draft_meta as Record<string, unknown>)
            : {};
    return {
        id: r.id,
        source: typeof r.source === 'string' ? r.source : '',
        title: typeof r.title === 'string' ? r.title : '',
        description: typeof r.description === 'string' ? r.description : '',
        status: typeof r.status === 'string' ? r.status : 'unknown',
        budgetHint: typeof r.budget_hint === 'string' ? r.budget_hint : '',
        matchScore: typeof r.match_score === 'number' ? r.match_score : 0,
        matchReason: typeof r.match_reason === 'string' ? r.match_reason : '',
        matchedCapabilities: Array.isArray(r.matched_capabilities)
            ? r.matched_capabilities.filter((c): c is string => typeof c === 'string')
            : [],
        arrivedAt: typeof r.arrived_at === 'number' ? r.arrived_at : 0,
        draftA: typeof r.draft_a === 'string' ? r.draft_a : '',
        draftB: typeof r.draft_b === 'string' ? r.draft_b : '',
        draftMeta: {
            modelA: typeof meta.model_a === 'string' ? meta.model_a : '',
            modelB: typeof meta.model_b === 'string' ? meta.model_b : '',
            latencyA: typeof meta.latency_a === 'number' ? meta.latency_a : null,
            latencyB: typeof meta.latency_b === 'number' ? meta.latency_b : null,
            errors: Array.isArray(meta.errors)
                ? meta.errors.filter((e): e is string => typeof e === 'string')
                : [],
        },
        draftPick: typeof r.draft_pick === 'string' ? r.draft_pick : '',
        draftFinal: typeof r.draft_final === 'string' ? r.draft_final : '',
        editDistance: typeof r.draft_edit_distance === 'number' ? r.draft_edit_distance : -1,
        runId: typeof r.run_id === 'string' && r.run_id ? r.run_id : null,
    };
}

export interface CatalogCapability {
    id: string;
    nameZh: string;
    nameEn: string;
    priceCny: number;
}

/** Quote card row: capability catalog price (plan §4.3 报价卡). */
export function parseCatalogPrice(
    catalog: unknown,
    capabilityId: string
): CatalogCapability | null {
    if (!catalog || typeof catalog !== 'object') return null;
    const caps = (catalog as { capabilities?: unknown }).capabilities;
    if (!Array.isArray(caps)) return null;
    for (const c of caps) {
        if (!c || typeof c !== 'object') continue;
        const row = c as Record<string, unknown>;
        if (row.id !== capabilityId) continue;
        return {
            id: capabilityId,
            nameZh: typeof row.name_zh === 'string' ? row.name_zh : capabilityId,
            nameEn: typeof row.name_en === 'string' ? row.name_en : capabilityId,
            priceCny: typeof row.price_cny === 'number' ? row.price_cny : 0,
        };
    }
    return null;
}

export interface DeliveryOrder {
    orderNo: string;
    leadId: number;
    capability: string;
    title: string;
    priceCny: number;
    stage: string;
    createdAt: number;
}

interface RawOrder {
    order_no?: unknown;
    lead_id?: unknown;
    capability?: unknown;
    title?: unknown;
    price_cny?: unknown;
    stage?: unknown;
    created_at?: unknown;
}

/** Defensive parse of GET /api/delivery/orders rows. */
export function parseDeliveryOrder(raw: unknown): DeliveryOrder | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as RawOrder;
    if (typeof r.order_no !== 'string' || !r.order_no) return null;
    return {
        orderNo: r.order_no,
        leadId: typeof r.lead_id === 'number' ? r.lead_id : 0,
        capability: typeof r.capability === 'string' ? r.capability : '',
        title: typeof r.title === 'string' ? r.title : '',
        priceCny: typeof r.price_cny === 'number' ? r.price_cny : 0,
        stage: typeof r.stage === 'string' ? r.stage : '',
        createdAt: typeof r.created_at === 'number' ? r.created_at : 0,
    };
}

export interface AbTelemetry {
    totalPicks: number;
    pickRateLocal: number;
    pickRateCloud: number;
    avgEditDistance: number;
}

/** A/B telemetry from GET /api/demand/metrics. */
export function parseAbTelemetry(payload: unknown): AbTelemetry {
    const p = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
    return {
        totalPicks: typeof p.total_picks === 'number' ? p.total_picks : 0,
        pickRateLocal: typeof p.pick_rate_local === 'number' ? p.pick_rate_local : 0,
        pickRateCloud: typeof p.pick_rate_cloud === 'number' ? p.pick_rate_cloud : 0,
        avgEditDistance: typeof p.avg_edit_distance === 'number' ? p.avg_edit_distance : 0,
    };
}

/** Ops metrics cards (plan §4.3) — computed from engine data only. */
export interface ConsoleMetrics {
    newLeads: number;
    pendingDraft: number;
    quoted: number;
    inDelivery: number;
    monthlyRevenueCny: number;
}

/**
 * Card counts from real lead rows + delivery orders.
 * 新线索 = normalized+parked; 待双草稿 = matched (awaiting generation);
 * 已报价 = drafted (quote visible, awaiting approval); 交付中 = delivery
 * orders past creation; 本月收入 = sum of this month's order price_cny.
 */
export function computeConsoleMetrics(
    leads: OpsLead[],
    orders: DeliveryOrder[],
    now: number = Date.now()
): ConsoleMetrics {
    let newLeads = 0;
    let pendingDraft = 0;
    let quoted = 0;
    for (const l of leads) {
        if (l.status === 'normalized' || l.status === 'parked') newLeads += 1;
        else if (l.status === 'matched') pendingDraft += 1;
        else if (l.status === 'drafted') quoted += 1;
    }
    const monthStart = new Date(now);
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    let inDelivery = 0;
    let monthlyRevenueCny = 0;
    for (const o of orders) {
        if (o.stage && o.stage !== 'created') inDelivery += 1;
        if (o.createdAt * 1000 >= monthStart.getTime()) monthlyRevenueCny += o.priceCny;
    }
    return { newLeads, pendingDraft, quoted, inDelivery, monthlyRevenueCny };
}

/** Draft arm view model — one side of the A/B pair. */
export interface DraftArm {
    slot: 'a' | 'b';
    model: string;
    latencySec: number | null;
    charCount: number;
    text: string;
}

export function draftArms(lead: OpsLead): DraftArm[] {
    return [
        {
            slot: 'a',
            model: lead.draftMeta.modelA || 'local',
            latencySec: lead.draftMeta.latencyA,
            charCount: lead.draftA.length,
            text: lead.draftA,
        },
        {
            slot: 'b',
            model: lead.draftMeta.modelB || 'cloud',
            latencySec: lead.draftMeta.latencyB,
            charCount: lead.draftB.length,
            text: lead.draftB,
        },
    ];
}

/** Privacy routing: pick 'a' = local-only, 'b' = cloud-touched (warning). */
export function privacyRouting(lead: OpsLead): 'local' | 'cloud' | 'undecided' {
    if (lead.draftPick === 'a') return 'local';
    if (lead.draftPick === 'b') return 'cloud';
    return 'undecided';
}

interface ListPayload {
    leads?: unknown;
    orders?: unknown;
    count?: unknown;
}

async function getJson<T>(path: string): Promise<T> {
    return sharedClient().get<T>(path, { quiet: true });
}

/** Lead inbox from GET /api/demand/leads (real DB, real statuses). */
export async function fetchOpsLeads(status = ''): Promise<OpsLead[]> {
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    const payload = await getJson<ListPayload>(`${COWORK_PREFIX}/demand/leads${q}`);
    const rows = Array.isArray(payload?.leads) ? payload.leads : [];
    return rows.map(parseOpsLead).filter((l): l is OpsLead => l !== null);
}

/** Lead detail (same endpoint shape as list rows). */
export async function fetchOpsLead(leadId: number): Promise<OpsLead | null> {
    const payload = await getJson<unknown>(`${COWORK_PREFIX}/demand/leads/${leadId}`);
    return parseOpsLead(payload);
}

/** Capability catalog for quote cards. */
export async function fetchOpsCatalog(): Promise<unknown> {
    return getJson<unknown>(`${COWORK_PREFIX}/demand/catalog`);
}

/** A/B telemetry. */
export async function fetchOpsTelemetry(): Promise<AbTelemetry> {
    return parseAbTelemetry(await getJson<unknown>(`${COWORK_PREFIX}/demand/metrics`));
}

/** Delivery rail from GET /api/delivery/orders. */
export async function fetchDeliveryOrders(stage = ''): Promise<DeliveryOrder[]> {
    const q = stage ? `?stage=${encodeURIComponent(stage)}` : '';
    const payload = await getJson<ListPayload>(`${COWORK_PREFIX}/delivery/orders${q}`);
    const rows = Array.isArray(payload?.orders) ? payload.orders : [];
    return rows.map(parseDeliveryOrder).filter((o): o is DeliveryOrder => o !== null);
}

export interface ApproveResult {
    ok: boolean;
    status: number;
    detail: string;
}

/**
 * Approve a drafted lead: pick a/b, optionally edited text. 409 = not in
 * drafted state; 400 = invalid pick. Detail surfaced verbatim.
 */
export async function approveOpsLead(
    leadId: number,
    pick: 'a' | 'b',
    editedText: string
): Promise<ApproveResult> {
    try {
        await sharedClient().post(
            `${COWORK_PREFIX}/demand/leads/${leadId}/approve`,
            { pick, text: editedText },
            { quiet: true }
        );
        console.log(
            `[ops-console] lead ${leadId} approved pick=${pick} edited=${Boolean(editedText)}`
        );
        return { ok: true, status: 200, detail: '' };
    } catch (err) {
        const status = (err as { status?: number }).status ?? 0;
        const detail = (err as { message?: string }).message ?? 'approve failed';
        console.warn(`[ops-console] lead ${leadId} approve failed status=${status}: ${detail}`);
        return { ok: false, status, detail };
    }
}

/** Discard a lead with a reason (real engine endpoint). */
export async function discardOpsLead(leadId: number, reason: string): Promise<ApproveResult> {
    try {
        await sharedClient().post(
            `${COWORK_PREFIX}/demand/leads/${leadId}/discard`,
            { reason },
            { quiet: true }
        );
        console.log(`[ops-console] lead ${leadId} discarded`);
        return { ok: true, status: 200, detail: '' };
    } catch (err) {
        const status = (err as { status?: number }).status ?? 0;
        const detail = (err as { message?: string }).message ?? 'discard failed';
        console.warn(`[ops-console] lead ${leadId} discard failed status=${status}: ${detail}`);
        return { ok: false, status, detail };
    }
}

/**
 * Trigger the per-lead dual-draft (cowork#652). 409 = parked/not_matched
 * (send force=true for parked) or already drafted. The endpoint is inline
 * (no run events), so callers refresh from the response directly.
 */
export async function draftOpsLead(leadId: number, force = false): Promise<ApproveResult> {
    try {
        await sharedClient().post(
            `${COWORK_PREFIX}/demand/leads/${leadId}/draft`,
            { force, notify: false },
            // Dual-draft is two inline LLM generations — the default 15s
            // timeout aborts mid-generation (local 27B measured ~46s) while
            // the engine keeps running, leaving the card stale.
            { quiet: true, timeoutMs: 120000 }
        );
        console.log(`[ops-console] lead ${leadId} draft triggered force=${force}`);
        return { ok: true, status: 200, detail: '' };
    } catch (err) {
        const status = (err as { status?: number }).status ?? 0;
        const detail = (err as { message?: string }).message ?? 'draft failed';
        console.warn(`[ops-console] lead ${leadId} draft failed status=${status}: ${detail}`);
        return { ok: false, status, detail };
    }
}

// ── Run event streams (issue #204) ──

export const RUN_STREAM_MAX = 8;
export const RUN_STREAM_BACKOFF_BASE_MS = 1000;
export const RUN_STREAM_BACKOFF_MAX_MS = 30000;
export const RUN_STREAM_ACTIVITY_DEBOUNCE_MS = 300;

type OpenStream = (
    url: string,
    token: string,
    onFrame: (frame: { event: string; data: string }) => void,
    onError: (err: unknown) => void,
    onEnd?: () => void
) => SseStreamHandle;

export interface RunStreamManagerOpts {
    token: string;
    /** Debounced tick on run activity — caller reloads the cards. */
    onActivity: () => void;
    /** Live-stream count changes; 0 = degraded, page polls faster. */
    onHealthChange: (liveCount: number) => void;
    maxStreams?: number;
    /** Test seam — defaults to the shared Bearer fetch-stream reader. */
    openImpl?: OpenStream;
    /** Test seams for the timing constants (defaults: 300ms / 1000ms). */
    activityDebounceMs?: number;
    backoffMs?: number;
}

export interface RunStreamManager {
    /** Diff the wanted run set: open added, close removed, no churn on keep. */
    update(runIds: string[]): void;
    closeAll(): void;
}

interface StreamEntry {
    handle: SseStreamHandle | null;
    failures: number;
    timer: ReturnType<typeof setTimeout> | null;
    live: boolean;
}

/**
 * One Bearer-authenticated SSE stream per bound lead run (capped — lead
 * runs are few; cap guards against pathological inboxes). Run events
 * debounce into a single onActivity tick; per-stream drops reconnect with
 * capped exponential backoff. Health is reported so the page can fall back
 * to a faster poll cadence while no stream is live.
 */
export function createRunStreamManager(opts: RunStreamManagerOpts): RunStreamManager {
    const open: OpenStream = opts.openImpl ?? openSseStream;
    const maxStreams = opts.maxStreams ?? RUN_STREAM_MAX;
    const activityMs = opts.activityDebounceMs ?? RUN_STREAM_ACTIVITY_DEBOUNCE_MS;
    const backoffMs = opts.backoffMs ?? RUN_STREAM_BACKOFF_BASE_MS;
    const entries = new Map<string, StreamEntry>();
    let activityTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const emitHealth = () => {
        let live = 0;
        for (const entry of entries.values()) {
            if (entry.live) live += 1;
        }
        opts.onHealthChange(live);
    };

    const scheduleActivity = () => {
        if (closed || activityTimer !== null) return;
        activityTimer = setTimeout(() => {
            activityTimer = null;
            opts.onActivity();
        }, activityMs);
    };

    const openStream = (runId: string) => {
        if (closed) return;
        const entry = entries.get(runId);
        if (!entry) return;
        entry.timer = null;
        console.log(`[ops-console] subscribing run events: ${runId}`);
        entry.handle = open(
            `/shell/fusion-cowork/api/runs/${runId}/events`,
            opts.token,
            (frame) => {
                if (!entry.live) {
                    entry.live = true;
                    entry.failures = 0;
                    emitHealth();
                }
                // Engine event types: node_start/node_end/run_paused/... with
                // `run_update` only as the fallback name — any non-ping frame
                // means run state moved, so schedule a card reload.
                if (frame.event !== 'ping') {
                    scheduleActivity();
                }
            },
            (err) => {
                console.warn(`[ops-console] run stream error ${runId}:`, err);
                dropStream(runId, entry);
            },
            () => {
                console.warn(`[ops-console] run stream ended ${runId}`);
                dropStream(runId, entry);
            }
        );
    };

    const dropStream = (runId: string, entry: StreamEntry) => {
        entry.handle = null;
        entry.live = false;
        emitHealth();
        if (closed) return;
        const delay = Math.min(
            RUN_STREAM_BACKOFF_MAX_MS,
            backoffMs * 2 ** Math.min(entry.failures, 5)
        );
        entry.failures += 1;
        console.warn(`[ops-console] run stream reconnect ${runId} in ${delay}ms`);
        entry.timer = setTimeout(() => openStream(runId), delay);
    };

    return {
        update(runIds: string[]) {
            if (closed) return;
            const unique = [...new Set(runIds.filter((id) => id))];
            if (unique.length > maxStreams) {
                console.warn(
                    `[ops-console] run stream cap ${maxStreams} reached, ${unique.length - maxStreams} runs unwatched`
                );
            }
            const wanted = new Set(unique.slice(0, maxStreams));
            for (const [runId, entry] of entries) {
                if (wanted.has(runId)) continue;
                if (entry.timer !== null) clearTimeout(entry.timer);
                entry.handle?.close();
                entries.delete(runId);
            }
            for (const runId of wanted) {
                if (!entries.has(runId)) {
                    entries.set(runId, { handle: null, failures: 0, timer: null, live: false });
                    openStream(runId);
                }
            }
            emitHealth();
        },
        closeAll() {
            closed = true;
            if (activityTimer !== null) clearTimeout(activityTimer);
            for (const entry of entries.values()) {
                if (entry.timer !== null) clearTimeout(entry.timer);
                entry.handle?.close();
            }
            entries.clear();
            emitHealth();
        },
    };
}
