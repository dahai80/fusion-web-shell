import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { Topbar } from '../components/Topbar';
import { useAuth } from '../stores/auth';
import { usePalette } from '../stores/palette';
import { useTasks } from '../stores/tasks';

afterEach(() => {
    document.body.innerHTML = '';
    useAuth.setState({ user: null, token: null, status: 'unknown' });
    useTasks.setState({ items: [] });
    usePalette.setState({ openState: false, query: '', activeIndex: 0 });
});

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
        expect(entries.length).toBe(10);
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

    it('user menu holds Settings/Users/Audit plus the display name and sign out', async () => {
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
        document
            .querySelector<HTMLButtonElement>('[data-topbar-logout]')
            ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 20));
        expect(loggedOut).toEqual([true]);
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
