import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { Topbar } from '../components/Topbar';
import { useAuth } from '../stores/auth';
import { useManifests } from '../stores/manifests';
import { usePalette } from '../stores/palette';
import { useTabs } from '../stores/tabs';
import { useTasks } from '../stores/tasks';
import type { ModuleManifest } from '../types/manifest';

afterEach(() => {
    document.body.innerHTML = '';
    useAuth.setState({ user: null, token: null, status: 'unknown' });
    useTasks.setState({ items: [] });
    usePalette.setState({ openState: false, query: '', activeIndex: 0 });
    useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    useTabs.setState({ tabs: [], activeTabId: null });
    window.history.replaceState({}, '', '/');
});

const siteManifest: ModuleManifest = {
    id: 'fusion-site',
    title: '软件工厂',
    path: '/shell/fusion-site/',
    entry: '/shell/fusion-site/',
    devices: ['desktop'],
    category: 'core',
};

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

function setup(): void {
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
}

describe('Topbar (Task 7, D3/D8)', () => {
    it('apps dropdown lists the admin/ops entries; clicking one navigates in-shell', async () => {
        setup();
        await renderLive(<Topbar onLogout={() => {}} />);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-apps-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        const entries = [...document.querySelectorAll<HTMLButtonElement>('[data-topbar-app]')];
        // 10 admin/ops pages + the factory intake entry
        expect(entries.length).toBe(11);
        const files = entries.find((b) => b.dataset.topbarApp === 'files');
        expect(files).toBeTruthy();
        files?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        expect(window.location.pathname).toBe('/files');
    });

    it('pending-approval badge renders the count only when > 0', async () => {
        setup();
        await renderLive(<Topbar onLogout={() => {}} />);
        expect(document.querySelector('[data-topbar-approval]')).toBeNull();
        useTasks.setState({
            items: [
                {
                    id: 't1',
                    moduleId: 'm1',
                    sourceId: 's1',
                    itemId: 'i1',
                    title: 'A',
                    status: 'running',
                    pendingApproval: { endpoint: '/x' },
                },
                {
                    id: 't2',
                    moduleId: 'm1',
                    sourceId: 's1',
                    itemId: 'i2',
                    title: 'B',
                    status: 'running',
                    pendingApproval: { endpoint: '/y' },
                },
                {
                    id: 't3',
                    moduleId: 'm1',
                    sourceId: 's1',
                    itemId: 'i3',
                    title: 'C',
                    status: 'running',
                },
            ],
        });
        await new Promise((r) => setTimeout(r, 20));
        const badge = document.querySelector<HTMLElement>('[data-topbar-approval]');
        expect(badge?.textContent).toContain('2');
    });

    it('⌘K button opens the command palette', async () => {
        setup();
        await renderLive(<Topbar onLogout={() => {}} />);
        expect(usePalette.getState().openState).toBe(false);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-palette]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        expect(usePalette.getState().openState).toBe(true);
    });

    it('utility cluster sits on the left: bell, theme, language, direct sign out', async () => {
        setup();
        await renderLive(<Topbar onLogout={() => {}} />);
        expect(document.querySelector('[data-topbar-bell]')).toBeTruthy();
        expect(document.querySelector('[data-topbar-theme]')).toBeTruthy();
        const lang = document.querySelector<HTMLElement>('[data-topbar-lang]');
        expect(lang?.textContent).toBe('EN');
        expect(document.querySelector('[data-topbar-logout]')).toBeTruthy();
        // they sit before the primary actions in the DOM (left side)
        const first = [...document.querySelectorAll('[data-topbar] button')][0];
        expect(first?.getAttribute('aria-label')).toBe('通知中心');
    });

    it('user menu holds Settings/Users/Audit plus the display name', async () => {
        setup();
        const loggedOut: boolean[] = [];
        await renderLive(<Topbar onLogout={() => loggedOut.push(true)} />);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-user-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        const pages = [
            ...document.querySelectorAll<HTMLButtonElement>('[data-topbar-user-page]'),
        ].map((b) => b.dataset.topbarUserPage);
        expect(pages).toEqual(['settings', 'admin-users', 'audit']);
        expect(document.querySelector('[data-topbar-user-name]')?.textContent).toContain('验收员');
        // sign out moved out of the menu to the utility cluster
        document
            .querySelector<HTMLButtonElement>('[data-topbar-logout]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        expect(loggedOut).toEqual([true]);
    });

    it('apps entries are RBAC-gated and the active entry is marked', async () => {
        useAuth.setState({
            user: {
                user_id: 'u2',
                display_name: '普通用户',
                roles: ['user'],
                permissions: ['fusion-cowork', 'fusion-site'],
                must_change_password: false,
            },
            token: 't',
            status: 'authed',
        });
        useManifests.setState({
            manifests: [siteManifest],
            loaded: true,
            unreachableIds: new Set(),
        });
        await renderLive(<Topbar onLogout={() => {}} />);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-apps-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        const ids = [...document.querySelectorAll<HTMLButtonElement>('[data-topbar-app]')].map(
            (b) => b.dataset.topbarApp
        );
        // cowork-granted: agents/office/ops-console visible; site-granted:
        // factory-ops/messages + the factory intake; admin-role surfaces and
        // artifacts-gated files stay hidden.
        expect(ids).toContain('agents');
        expect(ids).toContain('office');
        expect(ids).toContain('ops-console');
        expect(ids).toContain('factory-ops');
        expect(ids).toContain('messages');
        expect(ids).toContain('factory-intake');
        expect(ids).not.toContain('ops-reports');
        expect(ids).not.toContain('business-ops');
        expect(ids).not.toContain('efficiency');
        expect(ids).not.toContain('files');
        // active highlight follows the current admin path
        window.history.replaceState({}, '', '/office');
        window.dispatchEvent(new Event('fusion:route'));
        // React flush after the route event is jittery in happy-dom: poll.
        let current: string | null = null;
        for (let i = 0; i < 50 && !current; i++) {
            await new Promise((r) => setTimeout(r, 10));
            current =
                document
                    .querySelector<HTMLButtonElement>('[data-topbar-app="office"]')
                    ?.getAttribute('aria-current') ?? null;
        }
        expect(current).toBe('page');
    });

    it('factory intake opens the fusion-site module tab at /factory/new', async () => {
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
            manifests: [siteManifest],
            loaded: true,
            unreachableIds: new Set(),
        });
        await renderLive(<Topbar onLogout={() => {}} />);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-apps-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        const intake = document.querySelector<HTMLButtonElement>(
            '[data-topbar-app="factory-intake"]'
        );
        expect(intake).toBeTruthy();
        intake?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        const tabs = useTabs.getState().tabs;
        expect(tabs.length).toBe(1);
        expect(tabs[0]?.manifestId).toBe('fusion-site');
        expect(tabs[0]?.route).toBe('/factory/new');
    });

    it('新对话 button navigates home', async () => {
        setup();
        window.history.pushState({}, '', '/files');
        await renderLive(<Topbar onLogout={() => {}} />);
        document
            .querySelector<HTMLButtonElement>('[data-topbar-newchat]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        expect(window.location.pathname).toBe('/');
    });
});

describe('Topbar final-review fix pass', () => {
    it('header is desktop-only: hidden below md (H5 keeps BottomNav/MobileDrawer)', async () => {
        setup();
        const host = await renderLive(<Topbar onLogout={() => {}} />);
        expect(host.innerHTML).toMatch(/hidden[^\"]*md:flex/);
    });

    it('dropdowns close on outside pointerdown and Escape', async () => {
        setup();
        await renderLive(<Topbar onLogout={() => {}} />);
        const tick = () => new Promise((r) => setTimeout(r, 20));
        document
            .querySelector<HTMLButtonElement>('[data-topbar-apps-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await tick();
        expect(document.querySelector('[data-topbar-app]')).not.toBeNull();
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        await tick();
        expect(document.querySelector('[data-topbar-app]')).toBeNull();
        document
            .querySelector<HTMLButtonElement>('[data-topbar-user-toggle]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await tick();
        expect(document.querySelector('[data-topbar-user-page]')).not.toBeNull();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await tick();
        expect(document.querySelector('[data-topbar-user-page]')).toBeNull();
    });
});
