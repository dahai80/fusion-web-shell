import { describe, expect, it } from 'bun:test';
import type { ManifestDto } from '../api/endpoints';
import {
    isReadonlyOnMobile,
    menuGroups,
    moduleTitle,
    sectionOf,
    useManifests,
} from '../stores/manifests';
import type { ModuleManifest } from '../types/manifest';

const mk = (
    id: string,
    category: ModuleManifest['category'],
    devices: ModuleManifest['devices']
): ModuleManifest => ({
    id,
    title: id,
    path: `/${id}`,
    entry: `/shell/${id}/`,
    devices,
    category,
});

const canAdmin = () => true;
const canNone = () => false;

describe('sectionOf (issue #99, MT-1 four-section taxonomy)', () => {
    it('pins product lines to core and security to governance regardless of gateway category', () => {
        expect(sectionOf(mk('fusion-cowork', 'platform', ['desktop']))).toBe('core');
        expect(sectionOf(mk('fusion-agent-studio', 'platform', ['desktop']))).toBe('core');
        expect(sectionOf(mk('fusion-artifacts', 'platform', ['desktop']))).toBe('core');
        expect(sectionOf(mk('fusion-design', 'platform', ['desktop']))).toBe('core');
        expect(sectionOf(mk('fusion-code', 'dev', ['desktop']))).toBe('core');
        expect(sectionOf(mk('fusion-security', 'domain', ['desktop']))).toBe('governance');
        expect(sectionOf(mk('fusion-mlx', 'platform', ['desktop']))).toBe('platform');
        expect(sectionOf(mk('fusion-admin', 'infra', ['desktop']))).toBe('platform');
        expect(sectionOf(mk('fusion-doc', 'infra', ['desktop']))).toBe('platform');
    });
    it('passes the extended gateway enum through and maps legacy fallbacks', () => {
        expect(sectionOf(mk('x', 'core', ['desktop']))).toBe('core');
        expect(sectionOf(mk('x', 'governance', ['desktop']))).toBe('governance');
        expect(sectionOf(mk('x', 'platform', ['desktop']))).toBe('platform');
        expect(sectionOf(mk('x', 'domain', ['desktop']))).toBe('domain');
        expect(sectionOf(mk('x', 'infra', ['desktop']))).toBe('platform');
        expect(sectionOf(mk('x', 'dev', ['desktop']))).toBe('platform');
    });
});

describe('menuGroups', () => {
    it('groups by fixed sections core→governance→domain→platform (issue #99)', () => {
        const groups = menuGroups(
            [
                mk('d', 'domain', ['desktop']),
                mk('fusion-security', 'domain', ['desktop']),
                mk('fusion-cowork', 'platform', ['desktop']),
                mk('fusion-mlx', 'platform', ['desktop']),
            ],
            canAdmin,
            false
        );
        expect(groups.map((g) => g.section)).toEqual(['core', 'governance', 'domain', 'platform']);
        expect(groups[0]!.items.map((i) => (i.kind === 'module' ? i.m.id : i.id))).toEqual([
            'fusion-cowork',
        ]);
    });
    it('keeps unreachable modules listed — health degrades to the dot (issue #100)', () => {
        const groups = menuGroups(
            [mk('fusion-cowork', 'platform', ['desktop']), mk('d', 'domain', ['desktop'])],
            canAdmin,
            false
        );
        // No unreachable filter here: visibility = registration + RBAC only.
        expect(groups).toHaveLength(2);
        expect(groups[0]!.items.map((i) => (i.kind === 'module' ? i.m.id : i.id))).toEqual([
            'fusion-cowork',
        ]);
    });
    it('filters by RBAC: nothing granted -> empty menu (A9)', () => {
        const groups = menuGroups([mk('a', 'platform', ['desktop'])], canNone, false);
        expect(groups).toEqual([]);
    });
    it('hides desktop-only modules on mobile, keeps on desktop (A10)', () => {
        const list = [
            mk('sec', 'infra', ['desktop-only']),
            mk('mlx', 'platform', ['desktop', 'mobile-readonly']),
        ];
        expect(
            menuGroups(list, canAdmin, false)
                .flatMap((g) => g.items)
                .map((i) => (i.kind === 'module' ? i.m.id : i.id))
        ).toEqual(['mlx', 'sec']);
        expect(
            menuGroups(list, canAdmin, true)
                .flatMap((g) => g.items)
                .map((i) => (i.kind === 'module' ? i.m.id : i.id))
        ).toEqual(['mlx']);
    });
});

describe('i18n (gaps #5/#6)', () => {
    it('moduleTitle uses title_en in en, zh title otherwise', () => {
        const m: ModuleManifest = { ...mk('mlx', 'platform', ['desktop']), title_en: 'MLX Engine' };
        expect(moduleTitle(m, 'en')).toBe('MLX Engine');
        expect(moduleTitle(m, 'zh')).toBe('mlx');
        expect(moduleTitle({ ...m, title_en: undefined }, 'en')).toBe('mlx');
    });
    it('menuGroups uses English labels in en', () => {
        const en = mk('mlx', 'platform', ['desktop']);
        const groups = menuGroups([en], () => true, false, 'en');
        expect(groups[0]!.label).toBe('Platform');
        const first = groups[0]!.items[0]!;
        expect(first.kind === 'module' && first.m.id).toBe('mlx');
    });
});

describe('isReadonlyOnMobile (issue #21, spec §8.2)', () => {
    it('forces view-only on mobile for mobile-readonly modules', () => {
        expect(isReadonlyOnMobile(['desktop', 'mobile-readonly'], 'mobile')).toBe(true);
    });
    it('leaves mobile-readonly modules interactive on desktop', () => {
        expect(isReadonlyOnMobile(['desktop', 'mobile-readonly'], 'desktop')).toBe(false);
    });
    it('never gates mobile-ready / desktop-only manifests', () => {
        expect(isReadonlyOnMobile(['desktop', 'mobile-ready'], 'mobile')).toBe(false);
        expect(isReadonlyOnMobile(['desktop-only'], 'mobile')).toBe(false);
        expect(isReadonlyOnMobile([], 'mobile')).toBe(false);
    });
});

describe('manifest ext fields (issue #24: searchProviders/pages/notifications)', () => {
    const reset = () => {
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    };

    it('parses valid searchProviders/pages/notifications', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-cowork',
                title: ' cowork',
                path: '/shell/fusion-cowork/',
                entry: '/shell/fusion-cowork/',
                devices: ['desktop'],
                category: 'platform',
                searchProviders: [
                    {
                        id: 'workflows',
                        label: '工作流',
                        label_en: 'Workflows',
                        endpoint: '/api/cowork/search',
                    },
                ],
                pages: [{ route: '/runs', title: '运行', title_en: 'Runs' }],
                notifications: [
                    {
                        id: 'approvals',
                        label: '审批',
                        endpoint: '/api/cowork/approvals',
                        kind: 'approvals',
                    },
                ],
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.searchProviders).toEqual([
            {
                id: 'workflows',
                label: '工作流',
                label_en: 'Workflows',
                endpoint: '/api/cowork/search',
            },
        ]);
        expect(m.pages).toEqual([{ route: '/runs', title: '运行', title_en: 'Runs' }]);
        expect(m.notifications).toEqual([
            {
                id: 'approvals',
                label: '审批',
                endpoint: '/api/cowork/approvals',
                kind: 'approvals',
            },
        ]);
    });

    it('sanitizes page tier/landmark (issue #213); garbage drops to undefined', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-as',
                title: 'as',
                path: '/shell/fusion-as/',
                entry: '/shell/fusion-as/',
                devices: ['desktop'],
                category: 'platform',
                pages: [
                    { route: '/a', title: 'A', tier: 'settings', landmark: 'Run' },
                    { route: '/b', title: 'B', tier: 'bogus', landmark: 'x'.repeat(65) },
                    { route: '/c', title: 'C', landmark: 'Build' },
                ],
            } as unknown as ManifestDto,
        ]);
        const pages = useManifests.getState().manifests[0]!.pages ?? [];
        expect(pages[0]).toEqual({ route: '/a', title: 'A', tier: 'settings', landmark: 'Run' });
        expect(pages[1]).toEqual({ route: '/b', title: 'B' });
        expect(pages[2]).toEqual({ route: '/c', title: 'C', landmark: 'Build' });
    });

    it('drops invalid ext entries and absent fields stay undefined', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-as',
                title: 'as',
                path: '/shell/fusion-as/',
                entry: '/shell/fusion-as/',
                devices: ['desktop'],
                category: 'platform',
                searchProviders: [
                    null,
                    { id: '', endpoint: '/x' },
                    { id: 'ok', label: 'OK', endpoint: 'not-absolute' },
                    { id: 'good', label: 'Good', endpoint: '/api/as/search' },
                ],
                pages: [
                    { route: 'no-slash', title: 'Bad' },
                    { route: '/ok', title: 'Ok' },
                ],
                notifications: [{ id: 'n1', label: 'x', endpoint: '/api/x', kind: 'bogus' }],
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.searchProviders).toEqual([
            { id: 'good', label: 'Good', endpoint: '/api/as/search' },
        ]);
        expect(m.pages).toEqual([{ route: '/ok', title: 'Ok' }]);
        expect(m.notifications).toBeUndefined();
    });

    it('dedupes ext ids and menuGroups is unchanged without ext fields', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-mlx',
                title: 'mlx',
                path: '/shell/fusion-mlx/',
                entry: '/shell/fusion-mlx/',
                devices: ['desktop'],
                category: 'platform',
                searchProviders: [
                    { id: 'a', label: 'A', endpoint: '/1' },
                    { id: 'a', label: 'B', endpoint: '/2' },
                ],
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.searchProviders).toHaveLength(1);
        expect(m.searchProviders![0]!.label).toBe('A');
        const groups = menuGroups(useManifests.getState().manifests, () => true, false);
        expect(groups).toHaveLength(1);
    });
});

describe('manifest home cards (issue #32)', () => {
    const reset = () => {
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    };

    it('parses valid home cards with bilingual fields and chip flag', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-cowork',
                title: 'cowork',
                path: '/shell/fusion-cowork/',
                entry: '/shell/fusion-cowork/',
                devices: ['desktop'],
                category: 'platform',
                home: {
                    cards: [
                        {
                            id: 'monthly-close',
                            title: '月度对账',
                            title_en: 'Monthly close',
                            description: '对账并生成报告',
                            description_en: 'Reconcile and report',
                            route: '/workflows/monthly-close',
                            chip: true,
                        },
                    ],
                },
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.home).toEqual([
            {
                id: 'monthly-close',
                title: '月度对账',
                title_en: 'Monthly close',
                description: '对账并生成报告',
                description_en: 'Reconcile and report',
                route: '/workflows/monthly-close',
                chip: true,
            },
        ]);
    });

    it('drops invalid home cards, dedupes by id, keeps absent home undefined', () => {
        reset();
        const cards = [
            { id: 'no-title', route: '/x' },
            { id: 'bad-route', title: 'Bad', route: 'no-slash' },
            { id: 'fragment', title: 'Bad', route: '/x#top' },
            { id: 'dup', title: 'One', route: '/one' },
            { id: 'dup', title: 'Two', route: '/two' },
            { id: 'ok', title: 'Ok', route: '/ok' },
        ];
        useManifests.getState().setUpstream([
            {
                id: 'fusion-as',
                title: 'as',
                path: '/shell/fusion-as/',
                entry: '/shell/fusion-as/',
                devices: ['desktop'],
                category: 'platform',
                home: { cards },
            } as unknown as ManifestDto,
            {
                id: 'fusion-mlx',
                title: 'mlx',
                path: '/shell/fusion-mlx/',
                entry: '/shell/fusion-mlx/',
                devices: ['desktop'],
                category: 'platform',
            } as unknown as ManifestDto,
        ]);
        const [as, mlx] = useManifests.getState().manifests;
        expect(as!.home).toEqual([
            { id: 'dup', title: 'One', route: '/one' },
            { id: 'ok', title: 'Ok', route: '/ok' },
        ]);
        expect(mlx!.home).toBeUndefined();
    });

    it('caps home cards at 32 entries', () => {
        reset();
        const cards = Array.from({ length: 40 }, (_, i) => ({
            id: `c${i}`,
            title: `C${i}`,
            route: `/c${i}`,
        }));
        useManifests.getState().setUpstream([
            {
                id: 'fusion-hub',
                title: 'hub',
                path: '/shell/fusion-hub/',
                entry: '/shell/fusion-hub/',
                devices: ['desktop'],
                category: 'platform',
                home: { cards },
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.home).toHaveLength(32);
        expect(m.home![0]!.id).toBe('c0');
    });
});

describe('manifest home projects sources (issue #41)', () => {
    const reset = () => {
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    };

    it('parses valid home.projects poll sources with bilingual labels', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-cowork',
                title: 'cowork',
                path: '/shell/fusion-cowork/',
                entry: '/shell/fusion-cowork/',
                devices: ['desktop'],
                category: 'platform',
                home: {
                    projects: [
                        {
                            id: 'spaces',
                            label: '空间',
                            label_en: 'Spaces',
                            endpoint: '/api/v1/shell/spaces',
                        },
                    ],
                },
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.homeProjects).toEqual([
            {
                id: 'spaces',
                label: '空间',
                label_en: 'Spaces',
                endpoint: '/api/v1/shell/spaces',
            },
        ]);
        expect(m.home).toBeUndefined();
    });

    it('drops invalid sources (missing label, non-absolute endpoint) and dedupes by id', () => {
        reset();
        useManifests.getState().setUpstream([
            {
                id: 'fusion-as',
                title: 'as',
                path: '/shell/fusion-as/',
                entry: '/shell/fusion-as/',
                devices: ['desktop'],
                category: 'platform',
                home: {
                    projects: [
                        { id: 'no-label', endpoint: '/x' },
                        { id: 'bad-ep', label: 'B', endpoint: 'api/x' },
                        { id: 'dup', label: 'One', endpoint: '/one' },
                        { id: 'dup', label: 'Two', endpoint: '/two' },
                        { id: 'good', label: 'Good', endpoint: '/api/as/spaces' },
                    ],
                },
            } as unknown as ManifestDto,
        ]);
        const m = useManifests.getState().manifests[0]!;
        expect(m.homeProjects).toEqual([
            { id: 'dup', label: 'One', endpoint: '/one' },
            { id: 'good', label: 'Good', endpoint: '/api/as/spaces' },
        ]);
    });

    it('caps home.projects at 32 entries and keeps absent home undefined', () => {
        reset();
        const projects = Array.from({ length: 40 }, (_, i) => ({
            id: `p${i}`,
            label: `P${i}`,
            endpoint: `/api/p${i}`,
        }));
        useManifests.getState().setUpstream([
            {
                id: 'fusion-hub',
                title: 'hub',
                path: '/shell/fusion-hub/',
                entry: '/shell/fusion-hub/',
                devices: ['desktop'],
                category: 'platform',
                home: { projects },
            } as unknown as ManifestDto,
            {
                id: 'fusion-mlx',
                title: 'mlx',
                path: '/shell/fusion-mlx/',
                entry: '/shell/fusion-mlx/',
                devices: ['desktop'],
                category: 'platform',
            } as unknown as ManifestDto,
        ]);
        const [hub, mlx] = useManifests.getState().manifests;
        expect(hub!.homeProjects).toHaveLength(32);
        expect(hub!.homeProjects![0]!.id).toBe('p0');
        expect(mlx!.homeProjects).toBeUndefined();
    });
});

describe('manifest router field (issue #169 deep-link mode)', () => {
    const reset = () => {
        useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    };
    const dto = (router: unknown) =>
        ({
            id: 'fusion-x',
            title: 'x',
            path: '/shell/fusion-x/',
            entry: '/shell/fusion-x/',
            devices: ['desktop'],
            category: 'platform',
            router,
        }) as unknown as ManifestDto;

    it('keeps path and hash values, absent stays undefined (default hash)', () => {
        reset();
        useManifests.getState().setUpstream([dto('path'), dto('hash')]);
        const [x, y] = useManifests.getState().manifests;
        expect(x!.router).toBe('path');
        expect(y!.router).toBe('hash');
    });

    it('drops unknown values', () => {
        reset();
        useManifests.getState().setUpstream([dto('QUERY'), dto(42), dto(null)]);
        for (const m of useManifests.getState().manifests) expect(m.router).toBeUndefined();
    });
});
