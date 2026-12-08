import { sharedClient } from '@/api/client';

/**
 * Efficiency workspace data layer (issue #210, RFC-012 stage 4). Read-only
 * consumption of the fusion-ops task-efficiency projection through the
 * gateway shell module proxy (stage 1c, fusion-ops#31/#32). Metadata only:
 * no raw prompts or tool payloads ever reach this layer. Missing/unknown
 * values stay null — never coerced to zero (design.md 口径: missing
 * measurement renders as an em dash).
 */

const OPS_PREFIX = '/shell/fusion-ops/api';

// ---------------------------------------------------------------------------
// Ops projection types (stage 1c wire shapes, internal/taskproj/usage.go)
// ---------------------------------------------------------------------------

export interface StageUsage {
    attempt_id: string;
    model_calls: number;
    known_tokens: number;
    estimated_tokens: number;
}

export interface TaskUsage {
    schema_version: number;
    accounting_version: number;
    tenant: string;
    work_item: string;
    product: string;
    task_type: string;
    attempts: number;
    model_calls: number;
    known_tokens: number;
    estimated_tokens: number;
    unknown_calls: number;
    zero_confirmed_calls: number;
    cache_read_tokens: number;
    completeness: string;
    outcome: string;
    first_seen: string;
    accepted_at: string | null;
    stages: StageUsage[];
    as_of: string;
    comparable: boolean;
}

export interface CohortUsage {
    label: string;
    sample_count: number;
    accepted_count: number;
    rejected_count: number;
    known_tokens: number;
    estimated_tokens: number;
    unknown_calls: number;
    tokens_per_accepted: number;
    complete: boolean;
}

export interface CohortCompare {
    baseline: CohortUsage;
    candidate: CohortUsage;
    delta_pct: number | null;
    verdict: string;
    comparable: boolean;
}

export interface WeeklyReport {
    schema_version: number;
    accounting_version: number;
    tenant: string;
    period: string;
    start: string;
    end: string;
    sample_count: number;
    accepted_count: number;
    known_tokens: number;
    unknown_calls: number;
    completeness: string;
    coverage_pct: number | null;
    top_costly_items: TaskUsage[];
    rework_items: ReworkRow[];
    as_of: string;
}

export interface ReworkRow {
    work_item: string;
    product: string;
    attempts: number;
    known_tokens: number;
    outcome: string;
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

const asInt = (v: unknown, fallback = 0): number =>
    typeof v === 'number' && Number.isFinite(v)
        ? Math.trunc(v)
        : typeof v === 'string' && v !== '' && Number.isFinite(Number(v))
          ? Math.trunc(Number(v))
          : fallback;
const asStr = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const asStrOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const asNumOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

export function parseTaskUsage(raw: unknown): TaskUsage | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const workItem = asStr(r.work_item);
    if (!workItem) return null;
    const stages = Array.isArray(r.stages) ? r.stages : [];
    return {
        schema_version: asInt(r.schema_version),
        accounting_version: asInt(r.accounting_version),
        tenant: asStr(r.tenant),
        work_item: workItem,
        product: asStr(r.product),
        task_type: asStr(r.task_type),
        attempts: asInt(r.attempts),
        model_calls: asInt(r.model_calls),
        known_tokens: asInt(r.known_tokens),
        estimated_tokens: asInt(r.estimated_tokens),
        unknown_calls: asInt(r.unknown_calls),
        zero_confirmed_calls: asInt(r.zero_confirmed_calls),
        cache_read_tokens: asInt(r.cache_read_tokens),
        completeness: asStr(r.completeness),
        outcome: asStr(r.outcome),
        first_seen: asStr(r.first_seen),
        accepted_at: asStrOrNull(r.accepted_at),
        stages: stages.map((s) => {
            const st = (s ?? {}) as Record<string, unknown>;
            return {
                attempt_id: asStr(st.attempt_id),
                model_calls: asInt(st.model_calls),
                known_tokens: asInt(st.known_tokens),
                estimated_tokens: asInt(st.estimated_tokens),
            };
        }),
        as_of: asStr(r.as_of),
        comparable: r.comparable === true,
    };
}

function parseCohortUsage(raw: unknown): CohortUsage | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    return {
        label: asStr(r.label),
        sample_count: asInt(r.sample_count),
        accepted_count: asInt(r.accepted_count),
        rejected_count: asInt(r.rejected_count),
        known_tokens: asInt(r.known_tokens),
        estimated_tokens: asInt(r.estimated_tokens),
        unknown_calls: asInt(r.unknown_calls),
        tokens_per_accepted: asInt(r.tokens_per_accepted),
        complete: r.complete === true,
    };
}

export function parseCohortCompare(raw: unknown): CohortCompare | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const baseline = parseCohortUsage(r.baseline);
    const candidate = parseCohortUsage(r.candidate);
    if (!baseline || !candidate) return null;
    return {
        baseline,
        candidate,
        delta_pct: asNumOrNull(r.delta_pct),
        verdict: asStr(r.verdict, 'insufficient_evidence'),
        comparable: r.comparable === true,
    };
}

function parseReworkRow(raw: unknown): ReworkRow | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const item = asStr(r.work_item);
    if (!item) return null;
    return {
        work_item: item,
        product: asStr(r.product),
        attempts: asInt(r.attempts),
        known_tokens: asInt(r.known_tokens),
        outcome: asStr(r.outcome),
    };
}

export function parseWeekly(raw: unknown): WeeklyReport | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (!asStr(r.period)) return null;
    const costly = Array.isArray(r.top_costly_items) ? r.top_costly_items : [];
    const rework = Array.isArray(r.rework_items) ? r.rework_items : [];
    return {
        schema_version: asInt(r.schema_version),
        accounting_version: asInt(r.accounting_version),
        tenant: asStr(r.tenant),
        period: asStr(r.period),
        start: asStr(r.start),
        end: asStr(r.end),
        sample_count: asInt(r.sample_count),
        accepted_count: asInt(r.accepted_count),
        known_tokens: asInt(r.known_tokens),
        unknown_calls: asInt(r.unknown_calls),
        completeness: asStr(r.completeness),
        coverage_pct: asNumOrNull(r.coverage_pct),
        top_costly_items: costly.map(parseTaskUsage).filter((u): u is TaskUsage => u !== null),
        rework_items: rework.map(parseReworkRow).filter((u): u is ReworkRow => u !== null),
        as_of: asStr(r.as_of),
    };
}

// ---------------------------------------------------------------------------
// Fetchers (read-only, tenant-pinned; empty/wildcard tenant rejected upstream)
// ---------------------------------------------------------------------------

export async function fetchTaskUsage(tenant: string, item: string): Promise<TaskUsage | null> {
    if (!tenant || tenant === '*' || !item) return null;
    const q = `?tenant=${encodeURIComponent(tenant)}&item=${encodeURIComponent(item)}`;
    try {
        const payload = await sharedClient().get<unknown>(`${OPS_PREFIX}/task-usage${q}`, {
            quiet: true,
        });
        return parseTaskUsage(payload);
    } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
    }
}

export async function fetchCohortCompare(
    tenant: string,
    baseline: string,
    candidate: string
): Promise<CohortCompare | null> {
    if (!tenant || tenant === '*' || !baseline || !candidate) return null;
    const q = `?tenant=${encodeURIComponent(tenant)}&baseline=${encodeURIComponent(baseline)}&candidate=${encodeURIComponent(candidate)}`;
    try {
        const payload = await sharedClient().get<unknown>(`${OPS_PREFIX}/task-cohort-compare${q}`, {
            quiet: true,
        });
        return parseCohortCompare(payload);
    } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
    }
}

export async function fetchTaskWeekly(
    tenant: string,
    start: string,
    end: string
): Promise<WeeklyReport | null> {
    if (!tenant || tenant === '*' || !start || !end) return null;
    const q = `?tenant=${encodeURIComponent(tenant)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;
    try {
        const payload = await sharedClient().get<unknown>(`${OPS_PREFIX}/task-weekly${q}`, {
            quiet: true,
        });
        return parseWeekly(payload);
    } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
    }
}

// ---------------------------------------------------------------------------
// Policy simulators (deterministic, client-side — ported from the approved
// prototype model.js; no backend call, no side effects)
// ---------------------------------------------------------------------------

// Columns: turn cap, compute cap (E tokens), context ceiling, soft-compact trigger.
export const EFFICIENCY_PROFILES: Record<string, [number, number, number, number]> = {
    lightweight: [2, 12000, 16000, 12000],
    single_file_fix: [8, 45000, 32000, 24000],
    cross_file_feature: [18, 120000, 48000, 32000],
    repo_audit: [25, 180000, 64000, 40000],
};

export type BudgetState = 'NORMAL' | 'WARN_COMPACT' | 'DEGRADE' | 'CIRCUIT_BREAK';

export function efficiencyBudget(
    pct: number,
    repeats: number,
    turns: number,
    profile: string,
    waste = 0
): BudgetState {
    const cap = EFFICIENCY_PROFILES[profile];
    if (!cap) return 'NORMAL';
    const [turnMax] = cap;
    if (pct >= 100 || turns >= turnMax || repeats >= 3) return 'CIRCUIT_BREAK';
    if (pct >= 85 || repeats >= 2) return 'DEGRADE';
    return pct >= 70 || waste > 25 ? 'WARN_COMPACT' : 'NORMAL';
}

export interface RouteDecision {
    dest: string;
    reason: string;
}

export function efficiencyRoute(
    privacy: boolean,
    busy: boolean,
    affinity: boolean,
    lan: boolean,
    degrade: boolean
): RouteDecision {
    if (!busy && affinity) return { dest: 'Local MLX', reason: 'Warm prefix retained' };
    if (busy && lan) return { dest: 'LAN CUDA', reason: 'Trusted LAN available' };
    if (privacy && busy) return { dest: 'Queue locally', reason: 'Privacy forbids cloud fallback' };
    if (privacy) return { dest: 'Local MLX', reason: 'Local-only constraint' };
    if (busy || degrade)
        return {
            dest: 'Cloud',
            reason: busy ? 'Interactive queue exceeds 5 s' : 'Harness requested escalation',
        };
    return { dest: 'Local MLX', reason: 'Local capacity available' };
}

// ---------------------------------------------------------------------------
// Formatters (prototype ui.jsx: missing measurement is an em dash, never 0)
// ---------------------------------------------------------------------------

export function effNumber(n: number | null | undefined): string {
    if (n == null) return '—';
    return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

export function effPercent(n: number | null | undefined): string {
    if (n == null) return '—';
    return `${(n * 100).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// Workspace read surface (fusion-ops#32, v0.0.25): task item discovery,
// eval report serving, episode manifest serving
// ---------------------------------------------------------------------------

export interface TaskItemSummary {
    tenant_id: string;
    product: string;
    work_item_id: string;
    task_type: string;
    business_ref: string;
    outcome: string;
    accepted_at: string | null;
    first_seen_at: string;
    model_calls: number;
    unknown_calls: number;
    known_tokens: number;
}

export interface EvalReportMeta {
    name: string;
    run_id: string;
    created_at: string;
    modified_at: string;
    size: number;
}

export interface EpisodeManifestMeta {
    name: string;
    source: string;
    records_total: number | null;
    records_passed: number | null;
    modified_at: string;
    size: number;
}

export function parseTaskItem(raw: unknown): TaskItemSummary | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const id = asStr(r.work_item_id);
    if (!id) return null;
    return {
        tenant_id: asStr(r.tenant_id),
        product: asStr(r.product),
        work_item_id: id,
        task_type: asStr(r.task_type),
        business_ref: asStr(r.business_ref),
        outcome: asStr(r.outcome),
        accepted_at: asStrOrNull(r.accepted_at),
        first_seen_at: asStr(r.first_seen_at),
        model_calls: asInt(r.model_calls),
        unknown_calls: asInt(r.unknown_calls),
        known_tokens: asInt(r.known_tokens),
    };
}

function parseFileMeta(
    raw: unknown
): { name: string; created_at: string; modified_at: string; size: number } | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    const name = asStr(r.name);
    if (!name) return null;
    return {
        name,
        created_at: asStr(r.created_at),
        modified_at: asStr(r.modified_at),
        size: asInt(r.size),
    };
}

export function parseEvalReportMeta(raw: unknown): EvalReportMeta | null {
    const base = parseFileMeta(raw);
    if (!base) return null;
    const r = (raw ?? {}) as Record<string, unknown>;
    return { ...base, run_id: asStr(r.run_id) };
}

export function parseEpisodeManifestMeta(raw: unknown): EpisodeManifestMeta | null {
    const base = parseFileMeta(raw);
    if (!base) return null;
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
        ...base,
        source: asStr(r.source),
        records_total: r.records_total == null ? null : asInt(r.records_total),
        records_passed: r.records_passed == null ? null : asInt(r.records_passed),
    };
}

/** Gate decision peek from a served eval_report_v1 body (null when absent). */
export function peekGateDecision(body: unknown): string | null {
    if (!body || typeof body !== 'object') return null;
    const gd = (body as Record<string, unknown>).gate_decision;
    if (!gd || typeof gd !== 'object') return null;
    return asStrOrNull((gd as Record<string, unknown>).decision);
}

interface FileListPayload {
    files?: unknown;
    count?: unknown;
}

async function fetchFileList(path: string): Promise<unknown[] | null> {
    // 503 = serving directory unconfigured upstream; 404 = upstream fusion-ops
    // predates the #32 surface. Both are honest degraded states -> null;
    // anything else propagates.
    try {
        const payload = await sharedClient().get<FileListPayload>(path, { quiet: true });
        return Array.isArray(payload?.files) ? payload.files : [];
    } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 503 || status === 404) return null;
        throw err;
    }
}

/** Tenant-pinned work-item discovery list (newest first). */
export async function fetchTaskItems(
    tenant: string,
    limit = 50,
    product = ''
): Promise<TaskItemSummary[]> {
    if (!tenant || tenant === '*') return [];
    const q = `?tenant=${encodeURIComponent(tenant)}&limit=${limit}${product ? `&product=${encodeURIComponent(product)}` : ''}`;
    const payload = await sharedClient().get<{ items?: unknown }>(`${OPS_PREFIX}/task-items${q}`, {
        quiet: true,
    });
    const rows = Array.isArray(payload?.items) ? payload.items : [];
    return rows.map(parseTaskItem).filter((r): r is TaskItemSummary => r !== null);
}

/** Eval report list from the configured serving dir; null = unconfigured. */
export async function fetchEvalReports(limit = 50): Promise<EvalReportMeta[] | null> {
    const rows = await fetchFileList(`${OPS_PREFIX}/eval-reports?limit=${limit}`);
    if (rows === null) return null;
    return rows.map(parseEvalReportMeta).filter((r): r is EvalReportMeta => r !== null);
}

/** Full eval_report_v1 body; 404 -> null. */
export async function fetchEvalReport(name: string): Promise<unknown | null> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(name)) return null;
    try {
        return await sharedClient().get<unknown>(
            `${OPS_PREFIX}/eval-reports/${encodeURIComponent(name)}`,
            { quiet: true }
        );
    } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
    }
}

/** Episode manifest list; null = unconfigured. */
export async function fetchEpisodeManifests(limit = 50): Promise<EpisodeManifestMeta[] | null> {
    const rows = await fetchFileList(`${OPS_PREFIX}/episode-manifests?limit=${limit}`);
    if (rows === null) return null;
    return rows.map(parseEpisodeManifestMeta).filter((r): r is EpisodeManifestMeta => r !== null);
}

/** Full episode manifest body; 404 -> null. */
export async function fetchEpisodeManifest(name: string): Promise<unknown | null> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(name)) return null;
    try {
        return await sharedClient().get<unknown>(
            `${OPS_PREFIX}/episode-manifests/${encodeURIComponent(name)}`,
            { quiet: true }
        );
    } catch (err) {
        if ((err as { status?: number }).status === 404) return null;
        throw err;
    }
}
