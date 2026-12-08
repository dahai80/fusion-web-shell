import {
    type BudgetState,
    type CohortCompare,
    EFFICIENCY_PROFILES,
    type EpisodeManifestMeta,
    type EvalReportMeta,
    type RouteDecision,
    type TaskItemSummary,
    type TaskUsage,
    type WeeklyReport,
    effNumber,
    efficiencyBudget,
    efficiencyRoute,
    fetchCohortCompare,
    fetchEpisodeManifest,
    fetchEpisodeManifests,
    fetchEvalReport,
    fetchEvalReports,
    fetchTaskItems,
    fetchTaskUsage,
    fetchTaskWeekly,
    peekGateDecision,
} from '@/lib/efficiency';
import { useAuth } from '@/stores/auth';
import { t, useLang } from '@/stores/lang';
import { Compass, Fingerprint, Gauge, GitFork, Layers, Lock, Scale, Search } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/**
 * Efficiency workspace (issue #210, RFC-012 stage 4): read-only operator
 * screens matching the approved prototype (fusion-efficiency/prototype).
 * Overview / Trace explorer consume the ops task projection (stage 1c);
 * Budgets / Routing are deterministic client-side policy simulators;
 * Evaluation consumes task-cohort-compare today and the eval-report
 * serving surface when it lands (fusion-ops#32); Sample review degrades
 * honestly until episode-manifest serving lands. Metadata only, no side
 * effects: no publish, no training trigger, no cloud authorization.
 */

type ScreenName = 'overview' | 'explorer' | 'budgets' | 'routing' | 'evaluation' | 'samples';

const SCREENS: [
    ScreenName,
    typeof Compass,
    { zh: string; en: string },
    { zh: string; en: string },
][] = [
    [
        'overview',
        Compass,
        { zh: '概览', en: 'Overview' },
        { zh: '工作区简报', en: 'Workspace briefing' },
    ],
    [
        'explorer',
        Fingerprint,
        { zh: '轨迹浏览', en: 'Trace explorer' },
        { zh: '按尝试查看证据', en: 'Evidence by attempt' },
    ],
    [
        'budgets',
        Gauge,
        { zh: '预算', en: 'Budgets' },
        { zh: '运行时防护', en: 'Runtime safeguards' },
    ],
    [
        'routing',
        GitFork,
        { zh: '路由', en: 'Routing' },
        { zh: '隐私先于价格', en: 'Privacy before price' },
    ],
    [
        'evaluation',
        Scale,
        { zh: '评测', en: 'Evaluation' },
        { zh: '结算经济学', en: 'Resolution economics' },
    ],
    [
        'samples',
        Layers,
        { zh: '样本审查', en: 'Sample review' },
        { zh: '数据集资格', en: 'Dataset eligibility' },
    ],
];

// --- local UI primitives (prototype ui.jsx classnames) ---

function EffCard({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="min-w-0 space-y-4 rounded-2xl border border-zinc-200/80 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                {title}
            </h2>
            {children}
        </section>
    );
}

function EffButton({
    children,
    active,
    disabled,
    onClick,
}: { children: ReactNode; active?: boolean; disabled?: boolean; onClick?: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-50 motion-reduce:transition-none ${active ? 'border-indigo-300 bg-indigo-50 text-indigo-900 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-100' : 'border-zinc-200 bg-white hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'}`}
        >
            {children}
        </button>
    );
}

function EffChoice({
    label,
    value,
    options,
    optionLabels,
    change,
}: {
    label: string;
    value: string;
    options: string[];
    optionLabels?: string[];
    change: (v: string) => void;
}) {
    return (
        <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            {label}
            <select
                aria-label={label}
                className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                value={value}
                onChange={(e) => change(e.target.value)}
            >
                {options.map((o, i) => (
                    <option key={o} value={o}>
                        {optionLabels?.[i] ?? o}
                    </option>
                ))}
            </select>
        </label>
    );
}

function EffGrid({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
    return (
        <div className="max-w-full overflow-x-auto">
            <table className="w-full text-left text-sm">
                <thead>
                    <tr>
                        {head.map((h) => (
                            <th
                                key={h}
                                scope="col"
                                className="whitespace-nowrap border-b border-zinc-200 p-2 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                            >
                                {h}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, i) => (
                        <tr
                            key={i}
                            className="border-b border-zinc-100 last:border-0 dark:border-zinc-800"
                        >
                            {row.map((v, k) => (
                                <td
                                    key={k}
                                    className="p-2 tabular-nums text-zinc-900 dark:text-zinc-100"
                                >
                                    {v}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function EffNote({ children }: { children: ReactNode }) {
    return (
        <p
            role="status"
            className="rounded-xl border-l-4 border-indigo-400 bg-indigo-50 p-3 text-sm text-indigo-950 dark:bg-indigo-950 dark:text-indigo-100"
        >
            {children}
        </p>
    );
}

// --- screens ---

function isoDay(d: Date): string {
    return d.toISOString().slice(0, 10);
}

function OverviewScreen({ tenant, jump }: { tenant: string; jump: (s: ScreenName) => void }) {
    const [weekly, setWeekly] = useState<WeeklyReport | null>(null);
    const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

    useEffect(() => {
        let alive = true;
        setState('loading');
        const end = new Date();
        const start = new Date(end.getTime() - 6 * 86400000);
        fetchTaskWeekly(tenant, isoDay(start), isoDay(new Date(end.getTime() + 86400000)))
            .then((w) => {
                if (!alive) return;
                setWeekly(w);
                setState('ready');
            })
            .catch((err) => {
                if (!alive) return;
                console.warn('[efficiency] weekly load failed', err);
                setState('error');
            });
        return () => {
            alive = false;
        };
    }, [tenant]);

    if (state === 'error') {
        return (
            <EffCard title={t('工作区简报', 'Workspace briefing')}>
                <EffNote>
                    {t(
                        '任务用量读取失败：确认 fusion-ops 任务投影服务可用后重试。',
                        'Task usage read failed: confirm the fusion-ops task projection service is reachable and retry.'
                    )}
                </EffNote>
            </EffCard>
        );
    }

    // No tasks in the window: guide the operator to produce the first trace
    // instead of showing zeros (design.md production states).
    if (state === 'ready' && weekly && weekly.sample_count === 0) {
        return (
            <EffCard title={t('工作区简报', 'Workspace briefing')}>
                <EffNote>
                    {t(
                        '本周尚无任务记录。运行首个 fusion-code / fusion-console 任务产生 trace 后，此处显示结算摘要。',
                        'No task records this week yet. Run the first fusion-code / fusion-console task to produce a trace; the settlement summary appears here afterwards.'
                    )}
                </EffNote>
                <EffButton onClick={() => jump('explorer')}>
                    {t('打开轨迹浏览', 'Open trace explorer')}
                </EffButton>
            </EffCard>
        );
    }

    const tiles: [string, string][] =
        state === 'ready' && weekly
            ? [
                  [t('任务样本', 'Task samples'), effNumber(weekly.sample_count)],
                  [t('已验收', 'Accepted'), effNumber(weekly.accepted_count)],
                  [t('已确认 tokens', 'Confirmed tokens'), effNumber(weekly.known_tokens)],
                  [t('未知用量调用', 'Unknown-usage calls'), effNumber(weekly.unknown_calls)],
                  [t('重做重点项', 'Rework-heavy items'), effNumber(weekly.rework_items.length)],
                  [
                      t('覆盖率', 'Coverage'),
                      weekly.coverage_pct == null ? '—' : `${weekly.coverage_pct.toFixed(1)}%`,
                  ],
              ]
            : [];
    return (
        <>
            <EffCard title={t('工作区简报', 'Workspace briefing')}>
                <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-300">
                    {t(
                        '最近 7 天任务结算摘要（元数据）。缺测显示 — 而不是 0。',
                        'Settlement summary for the last 7 days (metadata only). Missing measurements render as an em dash, never zero.'
                    )}
                </p>
                {state === 'loading' ? (
                    <p className="text-xs text-zinc-500">{t('加载中…', 'Loading…')}</p>
                ) : (
                    <div className="grid gap-3 sm:grid-cols-3">
                        {tiles.map(([k, v]) => (
                            <div key={k} className="rounded-xl bg-zinc-50 p-4 dark:bg-zinc-800">
                                <p className="text-xs text-zinc-600 dark:text-zinc-300">{k}</p>
                                <strong className="text-2xl tabular-nums text-zinc-900 dark:text-zinc-100">
                                    {v}
                                </strong>
                            </div>
                        ))}
                    </div>
                )}
            </EffCard>
            {weekly && weekly.rework_items.length > 0 && (
                <EffCard title={t('需复查：重做重点项', 'Needs investigation: rework-heavy items')}>
                    <EffGrid
                        head={[
                            t('任务', 'Task'),
                            t('产品', 'Product'),
                            t('尝试次数', 'Attempts'),
                            t('已确认 tokens', 'Confirmed tokens'),
                            t('结果', 'Outcome'),
                        ]}
                        rows={weekly.rework_items.map((r) => [
                            r.work_item,
                            r.product,
                            r.attempts,
                            effNumber(r.known_tokens),
                            r.outcome,
                        ])}
                    />
                    <EffButton onClick={() => jump('explorer')}>
                        {t('打开轨迹证据', 'Open trace evidence')}
                    </EffButton>
                </EffCard>
            )}
            {weekly && (
                <p className="text-xs text-zinc-500">
                    {t('投影截至', 'Projection as of')}{' '}
                    {weekly.as_of ? new Date(weekly.as_of).toLocaleString() : '—'}
                    {' · '}
                    {weekly.period}
                    {weekly.completeness === 'partial'
                        ? ` · ${t('部分结算', 'partially settled')}`
                        : ''}
                </p>
            )}
        </>
    );
}

function ExplorerScreen({ tenant }: { tenant: string }) {
    const [item, setItem] = useState('');
    const [usage, setUsage] = useState<TaskUsage | null>(null);
    const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle');
    const [items, setItems] = useState<TaskItemSummary[] | null>(null);

    // Work-item discovery list (fusion-ops#32 v0.0.25). Only rendered when
    // it returns rows; an empty tenant keeps the manual-lookup-only flow.
    useEffect(() => {
        let alive = true;
        fetchTaskItems(tenant)
            .then((rows) => {
                if (alive) setItems(rows);
            })
            .catch((err) => {
                console.warn('[efficiency] task items load failed', err);
                if (alive) setItems(null);
            });
        return () => {
            alive = false;
        };
    }, [tenant]);

    const loadId = useCallback(
        (id: string) => {
            if (!id) return;
            setItem(id);
            setState('loading');
            fetchTaskUsage(tenant, id)
                .then((u) => {
                    setUsage(u);
                    setState(u ? 'ready' : 'missing');
                })
                .catch((err) => {
                    console.warn('[efficiency] task usage load failed', err);
                    setState('error');
                });
        },
        [tenant]
    );

    const load = useCallback(() => loadId(item.trim()), [item, loadId]);

    return (
        <>
            {items !== null && items.length > 0 && (
                <EffCard title={t('最近任务', 'Recent tasks')}>
                    <EffGrid
                        head={[
                            t('任务', 'Task'),
                            t('产品', 'Product'),
                            t('结果', 'Outcome'),
                            t('模型调用', 'Model calls'),
                            t('未知用量', 'Unknown usage'),
                            t('已确认 tokens', 'Confirmed tokens'),
                            '',
                        ]}
                        rows={items.slice(0, 20).map((r) => [
                            r.work_item_id,
                            r.product,
                            r.outcome || '—',
                            r.model_calls,
                            r.unknown_calls,
                            effNumber(r.known_tokens),
                            <EffButton
                                key={r.work_item_id}
                                active={item === r.work_item_id}
                                onClick={() => loadId(r.work_item_id)}
                            >
                                {t('查看', 'Inspect')}
                            </EffButton>,
                        ])}
                    />
                </EffCard>
            )}
            <EffCard title={t('按任务查账单', 'Per-task bill')}>
                <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-300">
                    {t(
                        '输入任务 ID（work_item）读取其结算账单；也可从上方最近任务列表点选。',
                        'Enter a task ID (work_item) to read its settled bill, or pick one from the recent tasks above.'
                    )}
                </p>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                        {t('任务 ID', 'Task ID')}
                        <input
                            value={item}
                            onChange={(e) => setItem(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && load()}
                            placeholder="feat-02"
                            className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                    </label>
                    <EffButton onClick={load} disabled={!item.trim() || state === 'loading'}>
                        <Search size={16} aria-hidden />
                        {t('查询', 'Look up')}
                    </EffButton>
                </div>
                {state === 'loading' && (
                    <p className="text-xs text-zinc-500">{t('加载中…', 'Loading…')}</p>
                )}
                {state === 'missing' && (
                    <EffNote>
                        {t(
                            '该任务在投影中不存在，或当前租户无记录。',
                            'The task is absent from the projection, or the current tenant has no record of it.'
                        )}
                    </EffNote>
                )}
                {state === 'error' && (
                    <EffNote>
                        {t(
                            '读取失败：确认 fusion-ops 任务投影服务可用后重试。',
                            'Read failed: confirm the fusion-ops task projection service is reachable and retry.'
                        )}
                    </EffNote>
                )}
            </EffCard>
            {usage && (
                <EffCard title={`${t('轨迹', 'Trace')} · ${usage.work_item}`}>
                    <EffNote>
                        {usage.completeness === 'partial'
                            ? t('部分结算', 'Partially settled')
                            : t('完整结算', 'Fully settled')}
                        {' · '}
                        {usage.outcome || '—'}
                        {' · '}
                        {t('尝试', 'attempts')} {usage.attempts}
                        {' · '}
                        {t('投影截至', 'as of')}{' '}
                        {usage.as_of ? new Date(usage.as_of).toLocaleString() : '—'}
                    </EffNote>
                    <EffGrid
                        head={[t('归因', 'Attribution'), t('值', 'Value'), t('口径', 'Definition')]}
                        rows={[
                            [
                                t('已确认 tokens', 'Confirmed tokens'),
                                effNumber(usage.known_tokens),
                                t(
                                    'provider 上报（reported / confirmed_zero）',
                                    'provider-reported (reported / confirmed_zero)'
                                ),
                            ],
                            [
                                t('估算 tokens', 'Estimated tokens'),
                                effNumber(usage.estimated_tokens),
                                t(
                                    '缺上报时的估算下界',
                                    'estimated lower bound when reporting is missing'
                                ),
                            ],
                            [
                                t('缓存读取', 'Cache read'),
                                effNumber(usage.cache_read_tokens),
                                t('prompt 子集', 'subset of prompt'),
                            ],
                            [
                                t('未知用量调用', 'Unknown-usage calls'),
                                effNumber(usage.unknown_calls),
                                t('计入下界，不当 0', 'counted in the lower bound, never as 0'),
                            ],
                            [
                                t('确认零用量调用', 'Zero-confirmed calls'),
                                effNumber(usage.zero_confirmed_calls),
                                t('有证据的零用量', 'zero usage with evidence'),
                            ],
                            [
                                t('模型调用', 'Model calls'),
                                effNumber(usage.model_calls),
                                t('全部尝试合计', 'across all attempts'),
                            ],
                            [
                                t('可比较', 'Comparable'),
                                usage.comparable ? t('是', 'yes') : t('否', 'no'),
                                t(
                                    '完整且可进入 cohort 对比',
                                    'complete and eligible for cohort comparison'
                                ),
                            ],
                        ]}
                    />
                    {usage.stages.length > 0 && (
                        <EffGrid
                            head={[
                                t('尝试', 'Attempt'),
                                t('模型调用', 'Model calls'),
                                t('已确认 tokens', 'Confirmed tokens'),
                                t('估算 tokens', 'Estimated tokens'),
                            ]}
                            rows={usage.stages.map((s) => [
                                s.attempt_id,
                                s.model_calls,
                                effNumber(s.known_tokens),
                                effNumber(s.estimated_tokens),
                            ])}
                        />
                    )}
                </EffCard>
            )}
        </>
    );
}

const BUDGET_ACTION: Record<BudgetState, { zh: string; en: string }> = {
    NORMAL: { zh: '在预留预算内继续。', en: 'Continue within the reserved budget.' },
    WARN_COMPACT: {
        zh: '压缩较早轮次；保留 system 指令与最近三轮。',
        en: 'Compact older turns; keep system instructions and three recent turns.',
    },
    DEGRADE: {
        zh: '停用探索性工具；请求修复或人工介入。',
        en: 'Stop exploratory tools; request a fix or human input.',
    },
    CIRCUIT_BREAK: {
        zh: '派发前停止；返回部分 diff 与证据。',
        en: 'Stop before dispatch; return the partial diff and evidence.',
    },
};

function BudgetsScreen() {
    const [profile, setProfile] = useState('single_file_fix');
    const [pct, setPct] = useState('70');
    const [waste, setWaste] = useState('0');
    const [repeats, setRepeats] = useState('0');
    const [turns, setTurns] = useState('1');
    const [turnMax = 8, cap = 45000, windowTokens = 32000, trigger = 24000] =
        EFFICIENCY_PROFILES[profile] ?? [];
    const state = efficiencyBudget(
        Number(pct),
        Number(repeats),
        Number(turns),
        profile,
        Number(waste)
    );
    return (
        <>
            <EffCard title={t('预算工作台', 'Budget workbench')}>
                <div className="flex flex-wrap gap-3">
                    <EffChoice
                        label={t('任务档', 'Profile')}
                        value={profile}
                        options={Object.keys(EFFICIENCY_PROFILES)}
                        change={(v) => {
                            setProfile(v);
                            setTurns('1');
                        }}
                    />
                    <EffChoice
                        label={t('已用计算预算（%）', 'Compute budget used (%)')}
                        value={pct}
                        options={['0', '69', '70', '84', '85', '99', '100']}
                        change={setPct}
                    />
                    <EffChoice
                        label={t('浪费（%）', 'Waste (%)')}
                        value={waste}
                        options={['0', '20', '25', '26']}
                        change={setWaste}
                    />
                    <EffChoice
                        label={t('无 diff 的连续同错', 'Repeated errors without diff')}
                        value={repeats}
                        options={['0', '1', '2', '3']}
                        change={setRepeats}
                    />
                    <EffChoice
                        label={t('轮次', 'Turn')}
                        value={turns}
                        options={Array.from({ length: turnMax }, (_, i) => String(i + 1))}
                        change={setTurns}
                    />
                </div>
                <EffNote>
                    {state} · {t(BUDGET_ACTION[state].zh, BUDGET_ACTION[state].en)}
                </EffNote>
            </EffCard>
            <EffCard title={t('策略预览', 'Policy preview')}>
                <EffGrid
                    head={[t('约束', 'Constraint'), t('值', 'Value')]}
                    rows={[
                        [t('轮次上限', 'Turn limit'), turnMax],
                        [t('计算 token 上限（E）', 'Compute token limit (E)'), effNumber(cap)],
                        [t('软压缩触发', 'Soft compact at'), effNumber(trigger)],
                        [t('上下文天花板', 'Context ceiling'), effNumber(windowTokens)],
                        [
                            t('工具输出上限', 'Tool guard'),
                            t(
                                '2,000 tokens；保留错误证据',
                                '2,000 tokens; preserve error evidence'
                            ),
                        ],
                        [
                            t('硬驱逐', 'Hard eviction'),
                            `${t('压缩后达', 'At')} ${effNumber(Math.floor(windowTokens * 0.9))} ${t('tokens 时', 'tokens after compaction')}`,
                        ],
                    ]}
                />
            </EffCard>
        </>
    );
}

function RoutingScreen() {
    const [privacy, setPrivacy] = useState('Local only');
    const [load, setLoad] = useState('Busy');
    const [lan, setLan] = useState('Offline');
    const [aff, setAff] = useState('Cold');
    const [mode, setMode] = useState('NORMAL');
    const decision: RouteDecision = efficiencyRoute(
        privacy === 'Local only',
        load === 'Busy',
        aff === 'Warm',
        lan === 'Online',
        mode === 'DEGRADE'
    );
    const destZh: Record<string, string> = {
        'Local MLX': t('本地 MLX', 'Local MLX'),
        'LAN CUDA': 'LAN CUDA',
        Cloud: t('云端', 'Cloud'),
        'Queue locally': t('本地排队', 'Queue locally'),
    };
    const reasonZh: Record<string, string> = {
        'Warm prefix retained': t('保留热前缀', 'Warm prefix retained'),
        'Trusted LAN available': t('受信 LAN 可用', 'Trusted LAN available'),
        'Privacy forbids cloud fallback': t(
            '隐私约束禁止云端兜底',
            'Privacy forbids cloud fallback'
        ),
        'Local-only constraint': t('仅本地约束', 'Local-only constraint'),
        'Interactive queue exceeds 5 s': t('交互排队超过 5 秒', 'Interactive queue exceeds 5 s'),
        'Harness requested escalation': t('Harness 请求升级', 'Harness requested escalation'),
        'Local capacity available': t('本地容量可用', 'Local capacity available'),
    };
    return (
        <>
            <EffCard title={t('路由演练', 'Routing rehearsal')}>
                <div className="flex flex-wrap gap-3">
                    <EffChoice
                        label={t('数据边界', 'Data boundary')}
                        value={privacy}
                        options={['Local only', 'Cloud permitted']}
                        optionLabels={[t('仅本地', 'Local only'), t('允许云端', 'Cloud permitted')]}
                        change={setPrivacy}
                    />
                    <EffChoice
                        label={t('本地 MLX', 'Local MLX')}
                        value={load}
                        options={['Ready', 'Busy']}
                        optionLabels={[t('就绪', 'Ready'), t('繁忙', 'Busy')]}
                        change={setLoad}
                    />
                    <EffChoice
                        label={t('受信 LAN', 'Trusted LAN')}
                        value={lan}
                        options={['Online', 'Offline']}
                        optionLabels={[t('在线', 'Online'), t('离线', 'Offline')]}
                        change={setLan}
                    />
                    <EffChoice
                        label={t('前缀 > 8K', 'Prefix > 8K')}
                        value={aff}
                        options={['Cold', 'Warm']}
                        optionLabels={[t('冷', 'Cold'), t('暖', 'Warm')]}
                        change={setAff}
                    />
                    <EffChoice
                        label="Harness"
                        value={mode}
                        options={['NORMAL', 'DEGRADE']}
                        change={setMode}
                    />
                </div>
                <EffNote>
                    {destZh[decision.dest] ?? decision.dest} ·{' '}
                    {reasonZh[decision.reason] ?? decision.reason}
                </EffNote>
            </EffCard>
            <EffCard title={t('记账边界', 'Accounting boundary')}>
                <EffGrid
                    head={[
                        t('后端', 'Backend'),
                        t('成本口径', 'Cost basis'),
                        t('解读', 'Interpretation'),
                    ]}
                    rows={[
                        [
                            t('本地 MLX', 'Local MLX'),
                            'GPU s × $0.0004',
                            t('机会成本；不是账单', 'Opportunity cost; not an invoice'),
                        ],
                        [
                            'LAN CUDA',
                            t('节点费率', 'Node-specific cost rate'),
                            t('配置费率前未知', 'Unknown until rate is configured'),
                        ],
                        [
                            t('云端', 'Cloud'),
                            t(
                                '未缓存输入 + 缓存输入 + 计费输出',
                                'Uncached input + cached input + billed output'
                            ),
                            t('需要 provider 价格版本', 'Provider price version required'),
                        ],
                    ]}
                />
            </EffCard>
        </>
    );
}

const VERDICT_LABEL: Record<string, { zh: string; en: string }> = {
    candidate_more_efficient: { zh: '候选更省', en: 'Candidate more efficient' },
    candidate_less_efficient: { zh: '候选更耗', en: 'Candidate less efficient' },
    no_material_difference: { zh: '无实质差异', en: 'No material difference' },
    insufficient_evidence: { zh: '证据不足', en: 'Insufficient evidence' },
};

function EvaluationScreen({ tenant }: { tenant: string }) {
    const [baseline, setBaseline] = useState('');
    const [candidate, setCandidate] = useState('');
    const [compare, setCompare] = useState<CohortCompare | null>(null);
    const [state, setState] = useState<'idle' | 'loading' | 'ready' | 'missing' | 'error'>('idle');

    const load = useCallback(() => {
        const b = baseline.trim();
        const c = candidate.trim();
        if (!b || !c) return;
        setState('loading');
        fetchCohortCompare(tenant, b, c)
            .then((r) => {
                setCompare(r);
                setState(r ? 'ready' : 'missing');
            })
            .catch((err) => {
                console.warn('[efficiency] cohort compare load failed', err);
                setState('error');
            });
    }, [baseline, candidate, tenant]);

    return (
        <>
            <EffCard title={t('基线对候选', 'Baseline versus candidate')}>
                <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-300">
                    {t(
                        '输入两个 arm 标签做配对 cohort 对比（同租户）。完整 eval_report_v1 报告浏览依赖报告 HTTP 面（fusion-ops#32），上线前此处提供 cohort 对比读数。',
                        'Enter two arm labels for the paired cohort comparison (same tenant). Full eval_report_v1 report browsing depends on the report HTTP surface (fusion-ops#32); this screen serves the cohort compare readout until it lands.'
                    )}
                </p>
                <div className="flex flex-wrap items-end gap-3">
                    <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                        {t('基线 arm', 'Baseline arm')}
                        <input
                            value={baseline}
                            onChange={(e) => setBaseline(e.target.value)}
                            placeholder="baseline"
                            className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                    </label>
                    <label className="grid gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                        {t('候选 arm', 'Candidate arm')}
                        <input
                            value={candidate}
                            onChange={(e) => setCandidate(e.target.value)}
                            placeholder="candidate"
                            className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                        />
                    </label>
                    <EffButton
                        onClick={load}
                        disabled={!baseline.trim() || !candidate.trim() || state === 'loading'}
                    >
                        <Search size={16} aria-hidden />
                        {t('对比', 'Compare')}
                    </EffButton>
                </div>
                {state === 'loading' && (
                    <p className="text-xs text-zinc-500">{t('加载中…', 'Loading…')}</p>
                )}
                {state === 'missing' && (
                    <EffNote>
                        {t(
                            '该 cohort 无记录：确认 arm 标签与租户正确，且事件已结算。',
                            'No record for this cohort: confirm the arm labels and tenant, and that events have settled.'
                        )}
                    </EffNote>
                )}
                {state === 'error' && (
                    <EffNote>
                        {t(
                            '读取失败：确认 fusion-ops 任务投影服务可用后重试。',
                            'Read failed: confirm the fusion-ops task projection service is reachable and retry.'
                        )}
                    </EffNote>
                )}
                {compare && (
                    <>
                        <EffNote>
                            {(() => {
                                const v = VERDICT_LABEL[compare.verdict];
                                return v ? t(v.zh, v.en) : compare.verdict;
                            })()}
                            {' · '}
                            {t('基线样本', 'Baseline samples')} {compare.baseline.sample_count}
                            {' · '}
                            {t('候选样本', 'Candidate samples')} {compare.candidate.sample_count}
                        </EffNote>
                        <EffGrid
                            head={[
                                t('指标', 'Metric'),
                                t('基线', 'Baseline'),
                                t('候选', 'Candidate'),
                            ]}
                            rows={[
                                [
                                    t('已验收任务', 'Accepted tasks'),
                                    compare.baseline.accepted_count,
                                    compare.candidate.accepted_count,
                                ],
                                [
                                    t('已拒绝任务', 'Rejected tasks'),
                                    compare.baseline.rejected_count,
                                    compare.candidate.rejected_count,
                                ],
                                [
                                    t('已确认 tokens', 'Confirmed tokens'),
                                    effNumber(compare.baseline.known_tokens),
                                    effNumber(compare.candidate.known_tokens),
                                ],
                                [
                                    t('估算 tokens', 'Estimated tokens'),
                                    effNumber(compare.baseline.estimated_tokens),
                                    effNumber(compare.candidate.estimated_tokens),
                                ],
                                [
                                    t('未知用量调用', 'Unknown-usage calls'),
                                    effNumber(compare.baseline.unknown_calls),
                                    effNumber(compare.candidate.unknown_calls),
                                ],
                                [
                                    t('tokens / 已验收', 'Tokens per accepted'),
                                    effNumber(compare.baseline.tokens_per_accepted),
                                    effNumber(compare.candidate.tokens_per_accepted),
                                ],
                                [
                                    t('证据完整', 'Evidence complete'),
                                    compare.baseline.complete ? t('是', 'yes') : t('否', 'no'),
                                    compare.candidate.complete ? t('是', 'yes') : t('否', 'no'),
                                ],
                            ]}
                        />
                        <p className="text-sm tabular-nums text-zinc-600 dark:text-zinc-300">
                            {t('每已验收 tokens 相对差', 'Relative tokens-per-accepted delta')}:{' '}
                            <strong>
                                {compare.delta_pct == null
                                    ? '—'
                                    : `${compare.delta_pct > 0 ? '+' : ''}${compare.delta_pct.toFixed(1)}%`}
                            </strong>
                            {' · '}
                            {t('可比较', 'Comparable')}:{' '}
                            {compare.comparable ? t('是', 'yes') : t('否', 'no')}
                        </p>
                    </>
                )}
            </EffCard>
            <EvalReportsCard />
        </>
    );
}

function EvalReportsCard() {
    const [reports, setReports] = useState<EvalReportMeta[] | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [body, setBody] = useState<unknown | null>(null);
    const [loadErr, setLoadErr] = useState(false);

    useEffect(() => {
        let alive = true;
        fetchEvalReports()
            .then((rows) => {
                if (alive) setReports(rows);
            })
            .catch((err) => {
                console.warn('[efficiency] eval reports load failed', err);
                if (alive) setLoadErr(true);
            });
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        if (!selected) {
            setBody(null);
            return;
        }
        let alive = true;
        fetchEvalReport(selected)
            .then((b) => {
                if (alive) setBody(b);
            })
            .catch((err) => {
                console.warn('[efficiency] eval report load failed', err);
                if (alive) setBody(null);
            });
        return () => {
            alive = false;
        };
    }, [selected]);

    const gate = peekGateDecision(body);
    return (
        <EffCard title={t('评测报告', 'Eval reports')}>
            {loadErr ? (
                <EffNote>{t('报告列表读取失败。', 'Failed to load the report list.')}</EffNote>
            ) : reports === null ? (
                <EffNote>
                    {t(
                        '报告读取面不可用：上游未配置报告目录（FUSION_OPS_EVAL_REPORTS_DIR），或 fusion-ops 版本早于 v0.0.25。配置或升级后此处列出 eval_report_v1 报告。',
                        'The report read surface is unavailable: the serving directory is not configured upstream (FUSION_OPS_EVAL_REPORTS_DIR), or fusion-ops predates v0.0.25. Reports appear here once configured or upgraded.'
                    )}
                </EffNote>
            ) : reports.length === 0 ? (
                <EffNote>
                    {t(
                        '报告目录为空：等待 fusion-eval 产出报告。',
                        'The report directory is empty: waiting for fusion-eval to produce reports.'
                    )}
                </EffNote>
            ) : (
                <>
                    <EffGrid
                        head={[t('报告', 'Report'), 'Run', t('生成时间', 'Created'), '']}
                        rows={reports.map((m) => [
                            m.name,
                            m.run_id || '—',
                            m.created_at ? new Date(m.created_at).toLocaleString() : '—',
                            <EffButton
                                key={m.name}
                                active={selected === m.name}
                                onClick={() => setSelected(selected === m.name ? null : m.name)}
                            >
                                {selected === m.name ? t('收起', 'Collapse') : t('查看', 'View')}
                            </EffButton>,
                        ])}
                    />
                    {selected &&
                        (body === null ? (
                            <p className="text-xs text-zinc-500">{t('加载中…', 'Loading…')}</p>
                        ) : (
                            <>
                                {gate && (
                                    <EffNote>
                                        {t('门禁结论', 'Gate decision')}: {gate}
                                    </EffNote>
                                )}
                                <pre className="max-h-80 overflow-auto rounded-xl bg-zinc-950 p-4 text-xs text-zinc-100">
                                    {JSON.stringify(body, null, 4)}
                                </pre>
                            </>
                        ))}
                </>
            )}
        </EffCard>
    );
}

function SamplesScreen() {
    const [manifests, setManifests] = useState<EpisodeManifestMeta[] | null>(null);
    const [selected, setSelected] = useState<string | null>(null);
    const [body, setBody] = useState<unknown | null>(null);
    const [loadErr, setLoadErr] = useState(false);

    useEffect(() => {
        let alive = true;
        fetchEpisodeManifests()
            .then((rows) => {
                if (alive) setManifests(rows);
            })
            .catch((err) => {
                console.warn('[efficiency] episode manifests load failed', err);
                if (alive) setLoadErr(true);
            });
        return () => {
            alive = false;
        };
    }, []);

    useEffect(() => {
        if (!selected) {
            setBody(null);
            return;
        }
        let alive = true;
        fetchEpisodeManifest(selected)
            .then((b) => {
                if (alive) setBody(b);
            })
            .catch((err) => {
                console.warn('[efficiency] episode manifest load failed', err);
                if (alive) setBody(null);
            });
        return () => {
            alive = false;
        };
    }, [selected]);

    return (
        <>
            <EffCard title={t('样本审查队列', 'Episode review queue')}>
                {loadErr ? (
                    <EffNote>
                        {t('manifest 列表读取失败。', 'Failed to load the manifest list.')}
                    </EffNote>
                ) : manifests === null ? (
                    <EffNote>
                        {t(
                            'manifest 目录未在上游配置（fusion-ops#32 的 FUSION_OPS_EPISODE_MANIFESTS_DIR）。配置后此处列出阶段 3b 产出的 manifest。',
                            'The manifest directory is not configured upstream (FUSION_OPS_EPISODE_MANIFESTS_DIR from fusion-ops#32). Manifests appear here once configured.'
                        )}
                    </EffNote>
                ) : manifests.length === 0 ? (
                    <EffNote>
                        {t(
                            'manifest 目录为空：等待 fusion-eval / fusion-trainer（阶段 3b）产出。',
                            'The manifest directory is empty: waiting for fusion-eval / fusion-trainer output (stage 3b).'
                        )}
                    </EffNote>
                ) : (
                    <>
                        <EffGrid
                            head={[
                                t('Manifest', 'Manifest'),
                                t('来源', 'Source'),
                                t('记录', 'Records'),
                                t('通过', 'Passed'),
                                '',
                            ]}
                            rows={manifests.map((m) => [
                                m.name,
                                m.source || '—',
                                m.records_total == null ? '—' : m.records_total,
                                m.records_passed == null ? '—' : m.records_passed,
                                <EffButton
                                    key={m.name}
                                    active={selected === m.name}
                                    onClick={() => setSelected(selected === m.name ? null : m.name)}
                                >
                                    {selected === m.name
                                        ? t('收起', 'Collapse')
                                        : t('查看', 'View')}
                                </EffButton>,
                            ])}
                        />
                        {selected &&
                            (body === null ? (
                                <p className="text-xs text-zinc-500">{t('加载中…', 'Loading…')}</p>
                            ) : (
                                <pre className="max-h-80 overflow-auto rounded-xl bg-zinc-950 p-4 text-xs text-zinc-100">
                                    {JSON.stringify(body, null, 4)}
                                </pre>
                            ))}
                    </>
                )}
            </EffCard>
            <EffCard title={t('批次门禁', 'Batch gates')}>
                <EffGrid
                    head={[t('门禁', 'Gate'), t('计划', 'Plan')]}
                    rows={[
                        [
                            t('数量', 'Volume'),
                            t('保持 · 1/200 SFT，1/100 DPO', 'Hold · 1/200 SFT, 1/100 DPO'),
                        ],
                        [t('配比', 'Mix'), t('75% 挖掘 / 25% 锚点', '75% mined / 25% anchors')],
                        [
                            t('检查', 'Checks'),
                            t(
                                '去重 · 配对长度 ≤ 3× · 校验 tokenizer 长度',
                                'Deduplicate · pair length ≤ 3× · validate tokenizer length'
                            ),
                        ],
                        [
                            t('导出', 'Export'),
                            t(
                                '全部质量与数量门禁通过前保持封锁',
                                'Blocked until all quality and volume gates pass'
                            ),
                        ],
                    ]}
                />
            </EffCard>
        </>
    );
}

// --- page shell ---

function readScreenParam(): ScreenName {
    const raw = new URLSearchParams(window.location.search).get('screen');
    const hit = SCREENS.find(([id]) => id === raw);
    return hit ? hit[0] : 'overview';
}

export function EfficiencyPage() {
    useLang((l) => l.lang);
    const me = useAuth((s) => s.user);
    const isAdmin = Boolean(me && (me.roles.includes('admin') || me.permissions.includes('*')));
    const [screen, setScreen] = useState<ScreenName>(readScreenParam);
    const tenant = me?.tenant_id || 'default';

    // Keep /efficiency?screen=<id> shareable without polluting history.
    useEffect(() => {
        const url = screen === 'overview' ? '/efficiency' : `/efficiency?screen=${screen}`;
        window.history.replaceState(null, '', url);
    }, [screen]);

    const jump = useCallback((next: ScreenName) => setScreen(next), []);

    if (!isAdmin) {
        // Unauthorized: no task-existence leak — a plain gate notice only.
        return (
            <div className="flex flex-1 items-center justify-center p-8">
                <div className="flex flex-col items-center gap-3 text-text-secondary">
                    <Lock size={28} aria-hidden />
                    <p className="text-sm">
                        {t('仅管理员可查看效率工作台', 'The efficiency workspace is admin-only')}
                    </p>
                </div>
            </div>
        );
    }

    const current = SCREENS.find(([id]) => id === screen) ?? SCREENS[0]!;
    return (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 lg:p-6">
            <header className="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <p className="text-xs font-semibold uppercase tracking-widest text-text-secondary">
                        {t(current[3].zh, current[3].en)}
                    </p>
                    <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
                        {t(current[2].zh, current[2].en)}
                    </h1>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-xs text-text-secondary">
                    {t('租户', 'Tenant')}: {tenant} · {t('只读', 'read-only')}
                </span>
            </header>
            <div className="flex min-h-0 flex-1 flex-col gap-4 md:flex-row">
                <nav
                    aria-label={t('效率工作台', 'Efficiency workspace')}
                    className="grid shrink-0 grid-cols-2 gap-1 self-start rounded-2xl border border-border bg-bg-elevated p-2 md:grid-cols-1 md:w-52"
                >
                    {SCREENS.map(([id, Icon, label]) => (
                        <button
                            key={id}
                            type="button"
                            aria-current={screen === id ? 'page' : undefined}
                            onClick={() => setScreen(id)}
                            className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-left text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500 ${screen === id ? 'bg-indigo-100 text-indigo-950 dark:bg-indigo-950 dark:text-indigo-100' : 'text-text-secondary hover:bg-brand/10 dark:hover:bg-zinc-800'}`}
                        >
                            <Icon size={16} aria-hidden />
                            {t(label.zh, label.en)}
                        </button>
                    ))}
                </nav>
                <main className="min-w-0 flex-1 space-y-4">
                    {screen === 'overview' && <OverviewScreen tenant={tenant} jump={jump} />}
                    {screen === 'explorer' && <ExplorerScreen tenant={tenant} />}
                    {screen === 'budgets' && <BudgetsScreen />}
                    {screen === 'routing' && <RoutingScreen />}
                    {screen === 'evaluation' && <EvaluationScreen tenant={tenant} />}
                    {screen === 'samples' && <SamplesScreen />}
                </main>
            </div>
        </div>
    );
}
