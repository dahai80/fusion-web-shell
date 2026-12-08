import { describe, expect, it } from 'bun:test';
import {
    type BudgetState,
    type CohortCompare,
    EFFICIENCY_PROFILES,
    type TaskUsage,
    type WeeklyReport,
    effNumber,
    effPercent,
    efficiencyBudget,
    efficiencyRoute,
    parseCohortCompare,
    parseEpisodeManifestMeta,
    parseEvalReportMeta,
    parseTaskItem,
    parseTaskUsage,
    parseWeekly,
    peekGateDecision,
} from './efficiency';

describe('parseTaskUsage', () => {
    const full = {
        schema_version: 1,
        accounting_version: 1,
        tenant: 'default',
        work_item: 'feat-02',
        product: 'fusion-code',
        task_type: 'coding',
        attempts: 2,
        model_calls: 9,
        known_tokens: 42000,
        estimated_tokens: 3000,
        unknown_calls: 1,
        zero_confirmed_calls: 0,
        cache_read_tokens: 26000,
        completeness: 'partial',
        outcome: 'pending',
        first_seen: '2026-12-01T00:00:00Z',
        accepted_at: null,
        stages: [{ attempt_id: 'a1', model_calls: 4, known_tokens: 20000, estimated_tokens: 0 }],
        as_of: '2026-12-08T00:00:00Z',
        comparable: false,
    };

    it('parses a complete row', () => {
        const u = parseTaskUsage(full);
        expect(u).not.toBeNull();
        expect((u as TaskUsage).work_item).toBe('feat-02');
        expect((u as TaskUsage).accepted_at).toBeNull();
        expect((u as TaskUsage).stages).toHaveLength(1);
    });

    it('rejects junk and missing work_item', () => {
        expect(parseTaskUsage(null)).toBeNull();
        expect(parseTaskUsage('nope')).toBeNull();
        expect(parseTaskUsage({ ...full, work_item: 42 })).toBeNull();
    });

    it('coerces missing numeric fields to safe defaults, keeps null accepted_at', () => {
        const u = parseTaskUsage({ work_item: 'x', known_tokens: '7' });
        expect(u).not.toBeNull();
        expect((u as TaskUsage).known_tokens).toBe(7);
        expect((u as TaskUsage).unknown_calls).toBe(0);
        expect((u as TaskUsage).stages).toEqual([]);
        expect((u as TaskUsage).accepted_at).toBeNull();
    });
});

describe('parseCohortCompare', () => {
    const arm = (label: string) => ({
        label,
        sample_count: 4,
        accepted_count: 3,
        rejected_count: 1,
        known_tokens: 1000,
        estimated_tokens: 0,
        unknown_calls: 0,
        tokens_per_accepted: 333,
        complete: true,
    });
    const full = {
        baseline: arm('baseline'),
        candidate: arm('candidate'),
        delta_pct: -12.5,
        verdict: 'candidate_more_efficient',
        comparable: true,
    };

    it('parses a comparable verdict', () => {
        const c = parseCohortCompare(full);
        expect(c).not.toBeNull();
        expect((c as CohortCompare).verdict).toBe('candidate_more_efficient');
        expect((c as CohortCompare).delta_pct).toBe(-12.5);
    });

    it('keeps null delta for insufficient_evidence', () => {
        const c = parseCohortCompare({
            ...full,
            delta_pct: null,
            verdict: 'insufficient_evidence',
            comparable: false,
        });
        expect((c as CohortCompare).delta_pct).toBeNull();
    });

    it('rejects rows without both arms', () => {
        expect(parseCohortCompare(null)).toBeNull();
        expect(parseCohortCompare({ baseline: arm('b') })).toBeNull();
    });
});

describe('parseWeekly', () => {
    const full = {
        schema_version: 1,
        accounting_version: 1,
        tenant: 'default',
        period: '2026-W49',
        start: '2026-12-01T00:00:00Z',
        end: '2026-12-08T00:00:00Z',
        sample_count: 5,
        accepted_count: 3,
        known_tokens: 90000,
        unknown_calls: 2,
        completeness: 'partial',
        coverage_pct: 96.4,
        top_costly_items: [],
        rework_items: [
            {
                work_item: 'feat-02',
                product: 'fusion-code',
                attempts: 3,
                known_tokens: 12000,
                outcome: 'pending',
            },
        ],
        as_of: '2026-12-08T01:00:00Z',
    };

    it('parses the weekly aggregate', () => {
        const w = parseWeekly(full);
        expect(w).not.toBeNull();
        expect((w as WeeklyReport).period).toBe('2026-W49');
        expect((w as WeeklyReport).rework_items).toHaveLength(1);
        expect((w as WeeklyReport).coverage_pct).toBe(96.4);
    });

    it('rejects junk', () => {
        expect(parseWeekly(null)).toBeNull();
        expect(parseWeekly({ nope: 1 })).toBeNull();
    });
});

describe('policy simulators (prototype model.js parity)', () => {
    it('budget state machine matches prototype thresholds', () => {
        expect(efficiencyBudget(0, 0, 1, 'single_file_fix')).toBe<BudgetState>('NORMAL');
        expect(efficiencyBudget(70, 0, 1, 'single_file_fix')).toBe<BudgetState>('WARN_COMPACT');
        expect(efficiencyBudget(69, 0, 1, 'single_file_fix', 26)).toBe<BudgetState>('WARN_COMPACT');
        expect(efficiencyBudget(85, 0, 1, 'single_file_fix')).toBe<BudgetState>('DEGRADE');
        expect(efficiencyBudget(50, 2, 1, 'single_file_fix')).toBe<BudgetState>('DEGRADE');
        expect(efficiencyBudget(100, 0, 1, 'single_file_fix')).toBe<BudgetState>('CIRCUIT_BREAK');
        expect(efficiencyBudget(10, 3, 1, 'single_file_fix')).toBe<BudgetState>('CIRCUIT_BREAK');
        expect(efficiencyBudget(10, 0, 8, 'single_file_fix')).toBe<BudgetState>('CIRCUIT_BREAK');
        expect(efficiencyBudget(99, 0, 1, 'lightweight')).toBe<BudgetState>('DEGRADE');
    });

    it('profiles carry the prototype caps', () => {
        expect(EFFICIENCY_PROFILES.single_file_fix).toEqual([8, 45000, 32000, 24000]);
    });

    it('route decision order matches prototype', () => {
        expect(efficiencyRoute(true, false, true, false, false)).toEqual({
            dest: 'Local MLX',
            reason: 'Warm prefix retained',
        });
        expect(efficiencyRoute(true, true, false, true, false)).toEqual({
            dest: 'LAN CUDA',
            reason: 'Trusted LAN available',
        });
        expect(efficiencyRoute(true, true, false, false, false)).toEqual({
            dest: 'Queue locally',
            reason: 'Privacy forbids cloud fallback',
        });
        expect(efficiencyRoute(true, false, false, false, false)).toEqual({
            dest: 'Local MLX',
            reason: 'Local-only constraint',
        });
        expect(efficiencyRoute(false, true, false, false, false)).toEqual({
            dest: 'Cloud',
            reason: 'Interactive queue exceeds 5 s',
        });
        expect(efficiencyRoute(false, false, false, false, true)).toEqual({
            dest: 'Cloud',
            reason: 'Harness requested escalation',
        });
        expect(efficiencyRoute(false, false, false, false, false)).toEqual({
            dest: 'Local MLX',
            reason: 'Local capacity available',
        });
    });
});

describe('formatters', () => {
    it('missing measurement is an em dash, never zero', () => {
        expect(effNumber(null)).toBe('—');
        expect(effNumber(undefined)).toBe('—');
        expect(effPercent(null)).toBe('—');
    });
    it('renders values with prototype precision', () => {
        expect(effNumber(42000)).toBe('42,000');
        expect(effNumber(12.34)).toBe('12.3');
        expect(effPercent(0.7521)).toBe('75.2%');
        expect(effPercent(0)).toBe('0.0%');
    });
});

describe('issue #32 surfaces', () => {
    it('parses a task item summary row', () => {
        const row = parseTaskItem({
            tenant_id: 'default',
            product: 'fusion-code',
            work_item_id: 'feat-02',
            task_type: 'coding',
            business_ref: '',
            outcome: 'accepted',
            accepted_at: '2026-12-07T00:00:00Z',
            first_seen_at: '2026-12-06T00:00:00Z',
            model_calls: 9,
            unknown_calls: 1,
            known_tokens: 42000,
        });
        expect(row).not.toBeNull();
        expect(row?.work_item_id).toBe('feat-02');
        expect(row?.accepted_at).toBe('2026-12-07T00:00:00Z');
    });
    it('rejects item rows without work_item_id', () => {
        expect(parseTaskItem({ product: 'x' })).toBeNull();
        expect(parseTaskItem(null)).toBeNull();
    });
    it('parses eval report metadata', () => {
        const m = parseEvalReportMeta({
            name: 'report-20261206.json',
            run_id: 'nightly-20261206',
            created_at: '2026-12-06T03:30:14Z',
            size: 13030,
        });
        expect(m?.name).toBe('report-20261206.json');
        expect(m?.run_id).toBe('nightly-20261206');
        expect(parseEvalReportMeta({ name: '' })).toBeNull();
    });
    it('parses episode manifest metadata', () => {
        const m = parseEpisodeManifestMeta({
            name: 'sft-dryrun.jsonl.from_eval.json',
            source: 'fusion-eval',
            records_total: 19,
            records_passed: 19,
        });
        expect(m?.records_passed).toBe(19);
        expect(parseEpisodeManifestMeta({ nope: 1 })).toBeNull();
    });
    it('peeks gate decision from a served eval report body', () => {
        expect(peekGateDecision({ gate_decision: { decision: 'PROMOTE' } })).toBe('PROMOTE');
        expect(peekGateDecision({})).toBeNull();
        expect(peekGateDecision(null)).toBeNull();
    });
});
