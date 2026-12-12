import './domSetup';
import { afterEach, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { FocusDockRail } from '../components/FocusDockRail';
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

afterEach(() => {
    useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    useAuth.setState({ user: null, token: null, status: 'unknown' });
    useCatalog.setState({ entries: [], loaded: false, gatewayPending: false });
    useTabs.setState({ tabs: [], activeTabId: null });
    useNotifications.setState({ items: [], readIds: new Set() });
    useTasks.setState({ items: [] });
    useLang.setState({ lang: 'zh' });
    document.body.innerHTML = '';
});

it('business-tenant modules never render in the dock rail', async () => {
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
        manifests: [
            mod('fusion-healthy'),
            mod('fusion-ai-speech-exam', { category: 'domain' }),
            mod('fusion-fit-ai', { category: 'domain' }),
            mod('fusion-ai-doc-automation', { category: 'domain' }),
            mod('fusion-ai-information-search', { category: 'domain' }),
            mod('fusion-ai-speech-exam2', {
                category: 'domain',
                group: 'ai-speech',
                group_title: 'AI Speech',
            }),
        ],
        loaded: true,
        unreachableIds: new Set(),
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(<FocusDockRail />);
    let html = '';
    for (let i = 0; i < 50 && !html; i++) {
        await new Promise((r) => setTimeout(r, 10));
        html = host.innerHTML;
    }
    root.unmount();
    host.remove();
    expect(html).toContain('data-dock-icon="fusion-healthy"');
    expect(html).not.toContain('fusion-ai-speech-exam');
    expect(html).not.toContain('fusion-fit-ai');
    expect(html).not.toContain('fusion-ai-doc-automation');
    expect(html).not.toContain('fusion-ai-information-search');
});

it('a group whose members are all hidden disappears from the rail', async () => {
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
        manifests: [
            mod('fusion-healthy'),
            mod('fusion-ai-speech-exam', {
                category: 'domain',
                group: 'ai-speech',
                group_title: 'AI Speech',
            }),
        ],
        loaded: true,
        unreachableIds: new Set(),
    });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(<FocusDockRail />);
    let html = '';
    for (let i = 0; i < 50 && !html; i++) {
        await new Promise((r) => setTimeout(r, 10));
        html = host.innerHTML;
    }
    root.unmount();
    host.remove();
    expect(html).toContain('data-dock-icon="fusion-healthy"');
    expect(html).not.toContain('group:ai-speech');
    expect(html).not.toContain('AI Speech');
});
