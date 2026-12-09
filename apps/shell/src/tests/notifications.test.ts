import './domSetup';
import './setup';
import { beforeEach, describe, expect, it } from 'bun:test';
import { useAuth } from '../stores/auth';
import { useManifests } from '../stores/manifests';
import {
    recheckDeadlines,
    resetFactoryMuteForTest,
    setFactoryCardsFetcher,
    setFetcher,
    setKernelCardsFetcher,
    useNotifications,
} from '../stores/notifications';
import { useTabs } from '../stores/tabs';
import type { ModuleManifest } from '../types/manifest';

const mk = (over: Partial<ModuleManifest> & { id: string }): ModuleManifest => ({
    title: over.id,
    path: `/shell/${over.id}/`,
    entry: `/shell/d/${over.id}/`,
    devices: ['desktop'],
    category: 'platform',
    ...over,
});

function setupSources(mods: ModuleManifest[]): void {
    useAuth.setState({
        user: {
            user_id: 'u1',
            display_name: 'U1',
            roles: ['admin'],
            permissions: [],
            must_change_password: false,
        },
        token: 't',
        status: 'authed',
    });
    useManifests.setState({
        manifests: mods,
        loaded: true,
        unreachableIds: new Set(mods.filter((m) => m.unreachable).map((m) => m.id)),
    });
}

describe('notification center (issue #24, G11/C3)', () => {
    beforeEach(() => {
        localStorage.removeItem('fusion.shell.notifications.read');
        useNotifications.setState({ items: [], readIds: new Set(), polling: false });
        useTabs.setState({ tabs: [], activeTabId: null });
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
        useAuth.setState({ user: null, token: null, status: 'unknown' });
        setFetcher(async () => ({}));
    });

    it('skips the poll entirely when the session is not ready (issue #28)', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals?status=pending',
                        kind: 'approvals',
                    },
                ],
            }),
        ]);
        useAuth.setState({ user: null, token: null, status: 'guest' });
        let calls = 0;
        setFetcher(async () => {
            calls += 1;
            return {};
        });
        await useNotifications.getState().pollNow();
        expect(calls).toBe(0);
        expect(useNotifications.getState().items).toHaveLength(0);
    });

    it('skips the poll while a session restore is still in flight (issue #28)', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals?status=pending',
                        kind: 'approvals',
                    },
                ],
            }),
        ]);
        // User object present (canView works) but session not confirmed yet.
        useAuth.setState({ status: 'unknown' });
        let calls = 0;
        setFetcher(async () => {
            calls += 1;
            return {};
        });
        await useNotifications.getState().pollNow();
        expect(calls).toBe(0);
        expect(useNotifications.getState().items).toHaveLength(0);
    });

    it('excludes kind:tasks sources — those feed the Home task cards (issue #33)', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'tasks',
                        label: '任务',
                        endpoint: '/api/cowork/tasks',
                        kind: 'tasks',
                    },
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals',
                        kind: 'approvals',
                    },
                ],
            }),
        ]);
        const calls: string[] = [];
        setFetcher(async (path) => {
            calls.push(path);
            return {};
        });
        await useNotifications.getState().pollNow();
        expect(calls).toEqual(['/api/cowork/approvals']);
    });

    it('polls declared sources, maps items, dedupes across polls', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals?status=pending',
                        kind: 'approvals',
                    },
                    {
                        id: 'runs',
                        label: '运行',
                        endpoint: '/api/cowork/runs?state=terminal',
                        kind: 'runs',
                    },
                ],
            }),
        ]);
        const calls: string[] = [];
        setFetcher(async (path) => {
            calls.push(path);
            if (path.includes('approvals')) {
                return { items: [{ id: 'a1', title: '审批: W7 节点 f_run', route: '/approvals' }] };
            }
            return { items: [{ id: 'r88', title: 'run R-88 完成', route: '/runs' }] };
        });
        await useNotifications.getState().pollNow();
        const items = useNotifications.getState().items;
        expect(items).toHaveLength(2);
        expect(items[0]!.id).toBe('fusion-cowork:approvals:a1');
        expect(items[0]!.kind).toBe('approvals');
        expect(items[0]!.sourceId).toBe('approvals');
        expect(items[0]!.moduleId).toBe('fusion-cowork');
        expect(items[0]!.route).toBe('/approvals');
        expect(items.every((i) => ['info', 'warning', 'error'].includes(i.level))).toBe(true);
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().items).toHaveLength(2);
        expect(useNotifications.getState().unreadCount()).toBe(2);
        expect(calls).toHaveLength(4);
    });

    it('unread → markRead → markAllRead, read set persists', async () => {
        setupSources([
            mk({
                id: 'fusion-as',
                notifications: [
                    { id: 'runs', label: '运行', endpoint: '/api/as/runs', kind: 'runs' },
                ],
            }),
        ]);
        setFetcher(async () => ({
            items: [{ id: 'x1', title: 'run R-201 完成', route: '/runs' }],
        }));
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().unreadCount()).toBe(1);
        useNotifications.getState().markRead('fusion-as:runs:x1');
        expect(useNotifications.getState().unreadCount()).toBe(0);
        const stored = JSON.parse(
            localStorage.getItem('fusion.shell.notifications.read') ?? '[]'
        ) as string[];
        expect(stored).toContain('fusion-as:runs:x1');
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().unreadCount()).toBe(0);
        setFetcher(async () => ({ items: [{ id: 'x2', title: 'run R-202 完成' }] }));
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().unreadCount()).toBe(1);
        useNotifications.getState().markAllRead();
        expect(useNotifications.getState().unreadCount()).toBe(0);
    });

    it('source failure isolated; unreachable skipped', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [{ id: 'n', label: 'N', endpoint: '/api/bad', kind: 'runs' }],
            }),
            mk({
                id: 'fusion-mlx',
                notifications: [{ id: 'm', label: 'M', endpoint: '/api/mlx', kind: 'engine' }],
            }),
            mk({ id: 'fusion-sec' }),
        ]);
        useManifests.setState((s) => ({
            unreachableIds: new Set([...s.unreachableIds, 'fusion-sec']),
        }));
        setFetcher(async (path) => {
            if (path.startsWith('/api/bad')) throw new Error('boom');
            return { items: [{ id: 'e1', title: 'mlx 内存压力 91%' }] };
        });
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().items.map((i) => i.id)).toEqual(['fusion-mlx:m:e1']);
    });

    it('openItem deep-links into a tab and marks read', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals',
                        kind: 'approvals',
                    },
                ],
            }),
        ]);
        setFetcher(async () => ({ items: [{ id: 'p1', title: '审批: W7', route: '/approvals' }] }));
        await useNotifications.getState().pollNow();
        useNotifications.getState().openItem('fusion-cowork:approvals:p1');
        const tab = useTabs.getState().tabs[0];
        expect(tab?.manifestId).toBe('fusion-cowork');
        expect(tab?.src).toContain('#/approvals');
        expect(useNotifications.getState().unreadCount()).toBe(0);
    });

    it('start/stop lifecycle: double start does not double-poll', async () => {
        setupSources([
            mk({
                id: 'fusion-as',
                notifications: [{ id: 'r', label: 'R', endpoint: '/api/as/runs', kind: 'runs' }],
            }),
        ]);
        let calls = 0;
        setFetcher(async () => {
            calls += 1;
            return { items: [] };
        });
        await useNotifications.getState().start(50);
        await useNotifications.getState().start(50);
        await new Promise((r) => setTimeout(r, 130));
        useNotifications.getState().stop();
        const after = calls;
        await new Promise((r) => setTimeout(r, 80));
        expect(useNotifications.getState().polling).toBe(false);
        expect(calls).toBe(after);
        expect(calls).toBeGreaterThanOrEqual(2);
    });
});

describe('stale registration degradation (issue #46)', () => {
    beforeEach(() => {
        localStorage.removeItem('fusion.shell.notifications.read');
        recheckDeadlines().clear();
        useNotifications.setState({ items: [], readIds: new Set(), polling: false });
        useTabs.setState({ tabs: [], activeTabId: null });
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
        useAuth.setState({ user: null, token: null, status: 'unknown' });
        setFetcher(async () => ({}));
    });

    it('503 marks the module unreachable and later polls skip its sources', async () => {
        setupSources([
            mk({
                id: 'fusion-mlx',
                notifications: [
                    { id: 'n', label: 'N', endpoint: '/api/mlx/notifications', kind: 'engine' },
                ],
            }),
            mk({
                id: 'fusion-cowork',
                notifications: [
                    { id: 'c', label: 'C', endpoint: '/api/cowork/runs', kind: 'runs' },
                ],
            }),
        ]);
        let mlxCalls = 0;
        setFetcher(async (path) => {
            if (path.startsWith('/api/mlx')) {
                mlxCalls += 1;
                throw Object.assign(new Error('upstream refused'), { status: 503 });
            }
            return { items: [{ id: 'r1', title: 'run R-1 done' }] };
        });
        await useNotifications.getState().pollNow();
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(true);
        expect(mlxCalls).toBe(1);
        await useNotifications.getState().pollNow();
        expect(mlxCalls).toBe(1);
        expect(useNotifications.getState().items.map((i) => i.moduleId)).toEqual(['fusion-cowork']);
    });

    it('502 also marks unreachable; other errors do not', async () => {
        setupSources([
            mk({
                id: 'fusion-a',
                notifications: [{ id: 'n', label: 'N', endpoint: '/api/a', kind: 'runs' }],
            }),
            mk({
                id: 'fusion-b',
                notifications: [{ id: 'n', label: 'N', endpoint: '/api/b', kind: 'runs' }],
            }),
        ]);
        setFetcher(async (path) => {
            if (path.startsWith('/api/a'))
                throw Object.assign(new Error('bad gateway'), { status: 502 });
            throw new Error('plain boom');
        });
        await useNotifications.getState().pollNow();
        expect(useManifests.getState().unreachableIds.has('fusion-a')).toBe(true);
        expect(useManifests.getState().unreachableIds.has('fusion-b')).toBe(false);
    });

    it('marked module self-heals: skipped inside the recheck window, re-probed and cleared after it (issue #93)', async () => {
        setupSources([
            mk({
                id: 'fusion-mlx',
                notifications: [
                    { id: 'n', label: 'N', endpoint: '/api/mlx/notifications', kind: 'engine' },
                ],
            }),
            mk({
                id: 'fusion-cowork',
                notifications: [
                    { id: 'c', label: 'C', endpoint: '/api/cowork/runs', kind: 'runs' },
                ],
            }),
        ]);
        let mlxUp = false;
        let mlxCalls = 0;
        setFetcher(async (path) => {
            if (path.startsWith('/api/mlx')) {
                mlxCalls += 1;
                if (!mlxUp) throw Object.assign(new Error('refused'), { status: 503 });
                return { items: [{ id: 'e1', title: 'engine recovered' }] };
            }
            return { items: [{ id: 'r1', title: 'run R-1 done' }] };
        });
        await useNotifications.getState().pollNow();
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(true);
        expect(recheckDeadlines().has('fusion-mlx')).toBe(true);

        // Upstream recovered, but the recheck window has not elapsed: the
        // module stays muted and is not probed.
        mlxUp = true;
        await useNotifications.getState().pollNow();
        expect(mlxCalls).toBe(1);
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(true);

        // Past the deadline: probed again, success clears the client-side mark.
        recheckDeadlines().set('fusion-mlx', Date.now() - 1);
        await useNotifications.getState().pollNow();
        expect(mlxCalls).toBe(2);
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(false);
        expect(recheckDeadlines().has('fusion-mlx')).toBe(false);
        expect(useNotifications.getState().items.map((i) => i.moduleId)).toEqual([
            'fusion-mlx',
            'fusion-cowork',
        ]);
    });

    it('failed re-probe keeps the mark and pushes the deadline forward (issue #93)', async () => {
        setupSources([
            mk({
                id: 'fusion-mlx',
                notifications: [
                    { id: 'n', label: 'N', endpoint: '/api/mlx/notifications', kind: 'engine' },
                ],
            }),
        ]);
        setFetcher(async () => {
            throw Object.assign(new Error('still refused'), { status: 503 });
        });
        await useNotifications.getState().pollNow();
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(true);
        recheckDeadlines().set('fusion-mlx', Date.now() - 1);
        await useNotifications.getState().pollNow();
        expect(useManifests.getState().unreachableIds.has('fusion-mlx')).toBe(true);
        // The fresh deadline must sit in the future again, past the
        // artificially-expired value the test injected.
        expect(recheckDeadlines().get('fusion-mlx')!).toBeGreaterThan(Date.now());
    });
});

it('stop cancels polling; no orphan interval after stop→start→stop', async () => {
    setupSources([
        mk({
            id: 'fusion-as',
            notifications: [{ id: 'r', label: 'R', endpoint: '/api/as/runs', kind: 'runs' }],
        }),
    ]);
    let calls = 0;
    setFetcher(async () => {
        calls += 1;
        return { items: [] };
    });
    const p1 = useNotifications.getState().start(20);
    useNotifications.getState().stop();
    const p2 = useNotifications.getState().start(20);
    await Promise.all([p1, p2]);
    useNotifications.getState().stop();
    const after = calls;
    await new Promise((r) => setTimeout(r, 80));
    expect(useNotifications.getState().polling).toBe(false);
    expect(calls).toBe(after);
});

describe('kernel typed approval unification (issue #180)', () => {
    beforeEach(() => {
        localStorage.removeItem('fusion.shell.notifications.read');
        useNotifications.setState({ items: [], readIds: new Set(), polling: false });
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
        setKernelCardsFetcher(async () => []);
    });

    it('merges unanswered kernel cards as synthetic approvals items', async () => {
        setupSources([]);
        setKernelCardsFetcher(async () => [
            {
                kind: 'plan_approval',
                msgId: 'msg_a1',
                sender: 'kernel-agent',
                recipient: 'u1',
                body: 'Plan: ship.',
                answered: false,
                team: 'e2e-inbox',
            },
            {
                kind: 'shutdown_request',
                msgId: 'msg_s1',
                sender: 'kernel-agent',
                recipient: 'u1',
                body: 'Idle.',
                answered: false,
                team: 'e2e-inbox',
            },
        ]);
        await useNotifications.getState().pollNow();
        const items = useNotifications.getState().items;
        expect(items).toHaveLength(2);
        expect(items[0]!.id).toBe('fusion-agent-studio:kernel:msg_a1');
        expect(items[0]!.moduleId).toBe('fusion-agent-studio');
        expect(items[0]!.kind).toBe('approvals');
        expect(items[1]!.level).toBe('warning');
    });

    it('kernel fetcher failure degrades to manifest-only items', async () => {
        setupSources([
            mk({
                id: 'fusion-cowork',
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals',
                        kind: 'approvals',
                    },
                ],
            }),
        ]);
        setFetcher(async () => ({
            items: [{ id: 'ap1', title: 'Review pending', level: 'warning' }],
        }));
        setKernelCardsFetcher(async () => {
            throw new Error('daemon down');
        });
        await useNotifications.getState().pollNow();
        const items = useNotifications.getState().items;
        expect(items).toHaveLength(1);
        expect(items[0]!.id).toContain('fusion-cowork');
    });
});

describe('factory card unification (issue #183)', () => {
    beforeEach(() => {
        resetFactoryMuteForTest();
        localStorage.removeItem('fusion.shell.notifications.read');
        useNotifications.setState({ items: [], readIds: new Set(), polling: false });
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
        setKernelCardsFetcher(async () => []);
        setFactoryCardsFetcher(async () => ({ demand: 0, gates: 0 }));
    });

    it('merges demand + gate counts as synthetic cowork approvals items', async () => {
        setupSources([]);
        setFactoryCardsFetcher(async () => ({ demand: 2, gates: 1 }));
        await useNotifications.getState().pollNow();
        const items = useNotifications.getState().items;
        expect(items).toHaveLength(3);
        expect(items.filter((i) => i.id.startsWith('fusion-cowork:factory:demand-'))).toHaveLength(
            2
        );
        expect(items[2]!.id).toBe('fusion-cowork:factory:gate-0');
        expect(items[2]!.level).toBe('warning');
        expect(items.every((i) => i.kind === 'approvals')).toBe(true);
    });

    it('factory fetcher failure degrades silently to zero items', async () => {
        setupSources([]);
        setFactoryCardsFetcher(async () => {
            throw new Error('cowork down');
        });
        await useNotifications.getState().pollNow();
        expect(useNotifications.getState().items).toHaveLength(0);
    });
});
