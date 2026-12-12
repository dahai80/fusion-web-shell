import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { clampFlyoutTop } from '../components/DockFlyout';
import { FocusDockRail } from '../components/FocusDockRail';
import type { CatalogEntry } from '../lib/catalogTree';
import { useAuth } from '../stores/auth';
import { useCatalog } from '../stores/catalog';
import { useLang } from '../stores/lang';
import { useManifests } from '../stores/manifests';
import { useNotifications } from '../stores/notifications';
import { useTabs } from '../stores/tabs';
import { useTasks } from '../stores/tasks';
import type { ModuleManifest } from '../types/manifest';

const mod = (id: string, over: Partial<ModuleManifest> = {}): ModuleManifest => ({
    id,
    title: id,
    path: `/shell/${id}/`,
    entry: `/shell/${id}/`,
    devices: ['desktop'],
    category: 'core',
    ...over,
});

const flyoutModule = mod('fusion-flyout', {
    title: '飞出模块',
    title_en: 'Flyout Module',
    pages: [
        { route: '/a', title: '概览', title_en: 'Overview', landmark: '控制台', layer: 'dev' },
        { route: '/b', title: '任务', title_en: 'Tasks', landmark: '控制台', layer: 'prod' },
        { route: '/settings', title: '设置', title_en: 'Settings', tier: 'settings' },
    ],
});

const groupA = mod('fusion-da', {
    title: '数据一',
    title_en: 'Data One',
    group: 'data',
    pages: [{ route: '/x', title: '数据页', title_en: 'Data Page', landmark: '数据台' }],
});
const groupB = mod('fusion-db', { title: '数据二', title_en: 'Data Two', group: 'data' });

const catalogEntry: CatalogEntry = {
    id: 'fusion-ghost',
    title: 'Ghost',
    title_cn: '幽灵模块',
    category: 'domain',
    dependencies: [],
};

afterEach(() => {
    document.body.innerHTML = '';
    useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    useAuth.setState({ user: null, token: null, status: 'unknown' });
    useCatalog.setState({ entries: [], loaded: false, gatewayPending: false });
    useTabs.setState({ tabs: [], activeTabId: null });
    useNotifications.setState({ items: [], readIds: new Set() });
    useTasks.setState({ items: [] });
    useLang.setState({ lang: 'zh' });
});

// Live render: keeps the tree mounted for hover interaction. Fake timers are
// unusable here — the poll-flush itself relies on setTimeout — so the 300ms
// dwell is waited out with a generous real-timer poll.
async function renderLive(el: React.ReactElement): Promise<HTMLElement> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(el);
    for (let i = 0; i < 50 && !host.innerHTML; i++) {
        await new Promise((r) => setTimeout(r, 10));
    }
    return host;
}

function setup(extra: ModuleManifest[]): void {
    useAuth.setState({
        user: {
            user_id: 'u1',
            display_name: '验收员',
            roles: ['admin'],
            permissions: ['*'],
            must_change_password: false,
        },
        token: 't',
        status: 'authed',
    });
    useManifests.setState({
        manifests: [flyoutModule, groupA, groupB, ...extra],
        loaded: true,
        unreachableIds: new Set(),
    });
    useCatalog.setState({ entries: [catalogEntry], loaded: true, gatewayPending: false });
}

async function openFlyout(iconId: string): Promise<HTMLElement> {
    const icon = document.querySelector<HTMLElement>(`[data-dock-icon="${iconId}"]`);
    expect(icon).toBeTruthy();
    // React implements onMouseEnter via delegated mouseover in happy-dom.
    icon?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    let flyout: HTMLElement | null = null;
    for (let i = 0; i < 90 && !flyout; i++) {
        await new Promise((r) => setTimeout(r, 20));
        flyout = document.querySelector<HTMLElement>('[data-dock-flyout]');
    }
    expect(flyout).toBeTruthy();
    return flyout as HTMLElement;
}

describe('DockFlyout (Task 6)', () => {
    it('opens after the 300ms dwell with landmark titles, layer separator, no settings pages', async () => {
        setup([]);
        await renderLive(<FocusDockRail />);
        const flyout = await openFlyout('fusion-flyout');
        const html = flyout.innerHTML;
        expect(html).toContain('控制台');
        expect(html).toContain('概览');
        expect(html).toContain('任务');
        expect(html).toContain('生产层');
        expect(html).not.toContain('设置');
    });

    it('clicking a page item opens that route via onOpen and closes the flyout', async () => {
        setup([]);
        const opened: { id: string; route?: string; pageTitle?: string }[] = [];
        await renderLive(
            <FocusDockRail
                onOpen={(m, route, pageTitle) => opened.push({ id: m.id, route, pageTitle })}
            />
        );
        await openFlyout('fusion-flyout');
        const item = [
            ...document.querySelectorAll<HTMLButtonElement>('[data-dock-flyout-item]'),
        ].find((b) => b.dataset.route === '/b');
        expect(item).toBeTruthy();
        item?.click();
        await new Promise((r) => setTimeout(r, 30));
        expect(opened).toEqual([{ id: 'fusion-flyout', route: '/b', pageTitle: '任务' }]);
        expect(document.querySelector('[data-dock-flyout]')).toBeNull();
    });

    it('footer 新开实例 opens a second tab for the module (multi semantics)', async () => {
        setup([]);
        await renderLive(<FocusDockRail />);
        useTabs.setState({
            tabs: [
                {
                    id: 'tab1',
                    manifestId: 'fusion-flyout',
                    title: '飞出模块',
                    status: 'active',
                    seq: 1,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab1',
        });
        await openFlyout('fusion-flyout');
        const footer = document.querySelector<HTMLButtonElement>('[data-dock-flyout-multi]');
        expect(footer).toBeTruthy();
        footer?.click();
        await new Promise((r) => setTimeout(r, 30));
        const tabs = useTabs.getState().tabs.filter((tb) => tb.manifestId === 'fusion-flyout');
        expect(tabs.length).toBe(2);
    });

    it('single-page module flyout shows only the default route entry and the footer', async () => {
        setup([mod('fusion-solo', { title: '单页模块', title_en: 'Solo Module' })]);
        await renderLive(<FocusDockRail />);
        const flyout = await openFlyout('fusion-solo');
        expect(flyout.querySelectorAll('[data-dock-flyout-item]').length).toBe(1);
        expect(flyout.querySelector('[data-dock-flyout-multi]')).toBeTruthy();
    });

    it('mouseleave on the flyout collapses it', async () => {
        setup([]);
        await renderLive(<FocusDockRail />);
        const flyout = await openFlyout('fusion-flyout');
        flyout.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
        let gone = false;
        for (let i = 0; i < 30 && !gone; i++) {
            await new Promise((r) => setTimeout(r, 10));
            gone = !document.querySelector('[data-dock-flyout]');
        }
        expect(gone).toBe(true);
    });

    it('group flyout lists members and their landmark subpages', async () => {
        setup([]);
        await renderLive(<FocusDockRail />);
        const groupIcon = document.querySelector<HTMLElement>('[data-dock-icon^="group:"]');
        expect(groupIcon).toBeTruthy();
        const flyout = await openFlyout(groupIcon?.getAttribute('data-dock-icon') ?? '');
        const html = flyout.innerHTML;
        expect(html).toContain('数据一');
        expect(html).toContain('数据二');
        expect(html).toContain('数据页');
    });
});

describe('flyout viewport clamp (final review)', () => {
    it('clampFlyoutTop keeps the panel bottom inside the viewport', () => {
        expect(clampFlyoutTop(600, 640, 800)).toBe(152);
        expect(clampFlyoutTop(10, 640, 800)).toBe(8);
        expect(clampFlyoutTop(100, 200, 800)).toBe(96);
    });
});
