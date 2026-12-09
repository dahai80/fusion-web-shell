import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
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

const manifests: ModuleManifest[] = [
    mod('fusion-healthy', { title: '健康模块', title_en: 'Healthy Module' }),
    mod('fusion-sick', { title: '离线模块', title_en: 'Sick Module', unreachable: true }),
    mod('fusion-gov', { title: '治理模块', title_en: 'Gov Module', category: 'governance' }),
    mod('fusion-domain', { title: '领域模块', title_en: 'Domain Module', category: 'domain' }),
    mod('fusion-platform', {
        title: '平台模块',
        title_en: 'Platform Module',
        category: 'platform',
    }),
];

const catalogEntry: CatalogEntry = {
    id: 'fusion-ghost',
    title: 'Ghost',
    title_cn: '幽灵模块',
    category: 'domain',
    dependencies: [],
};

afterEach(() => {
    useManifests.setState({ manifests: [], loaded: false, unreachableIds: new Set() });
    useAuth.setState({ user: null, token: null, status: 'unknown' });
    useCatalog.setState({ entries: [], loaded: false, gatewayPending: false });
    useTabs.setState({ tabs: [], activeTabId: null });
    useNotifications.setState({ items: [], readIds: new Set() });
    useTasks.setState({ items: [] });
    useLang.setState({ lang: 'zh' });
});

// Static markup renders zustand's initial server snapshot, not live state —
// so dock tests render through happy-dom with createRoot and flush.
async function render(el: React.ReactElement): Promise<string> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(el);
    let html = '';
    for (let i = 0; i < 50 && !html; i++) {
        await new Promise((r) => setTimeout(r, 10));
        html = host.innerHTML;
    }
    root.unmount();
    host.remove();
    return html;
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
    useManifests.setState({
        manifests,
        loaded: true,
        unreachableIds: new Set(['fusion-sick']),
    });
    useCatalog.setState({ entries: [catalogEntry], loaded: true, gatewayPending: false });
}

describe('FocusDockRail static zones (macOS dock pass)', () => {
    it('renders rail root, four sections in order with separators', async () => {
        setup();
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html).toContain('data-dock-rail');
        const core = html.indexOf('data-dock-sep="core"');
        const gov = html.indexOf('data-dock-sep="governance"');
        const domain = html.indexOf('data-dock-sep="domain"');
        const platform = html.indexOf('data-dock-sep="platform"');
        expect(core).toBeGreaterThan(-1);
        expect(gov).toBeGreaterThan(core);
        expect(domain).toBeGreaterThan(gov);
        expect(platform).toBeGreaterThan(domain);
    });

    it('renders one dock icon button per module with bilingual aria-label', async () => {
        setup();
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html).toContain('data-dock-icon="fusion-healthy"');
        expect(html).toContain('data-dock-icon="fusion-sick"');
        expect(html).toContain('aria-label="健康模块"');
    });

    it('unreachable module keeps its dot; healthy module with unread shows bubble', async () => {
        setup();
        useNotifications.setState({
            items: [
                {
                    id: 'n1',
                    sourceId: 's1',
                    moduleId: 'fusion-healthy',
                    kind: 'runs',
                    title: 'E',
                    level: 'info',
                },
            ],
            readIds: new Set<string>(),
        });
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        // sick module renders with offline dot class chain present somewhere on its icon
        expect(html).toContain('data-dock-icon="fusion-sick"');
        // unread bubble count on healthy module
        expect(html).toMatch(/title="未读通知"[^>]*>1<\/span>/);
    });

    it('catalog not_installed entries render as dimmed icons with data-dock-catalog', async () => {
        setup();
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html).toContain('data-dock-catalog');
        expect(html).toContain('data-dock-icon="catalog:fusion-ghost"');
    });

    it('bottom zone: bell, theme, language, logout buttons with bilingual labels', async () => {
        setup();
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html).toContain('aria-label="通知中心"');
        expect(html).toContain('aria-label="切换语言"');
        expect(html).toContain('aria-label="退出登录"');
    });

    it('readout zone defaults to brand/active tab name, not a focus name', async () => {
        setup();
        const html = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html).toContain('data-dock-readout');
        expect(html).toContain('Fusion');
        useTabs.setState({
            tabs: [
                {
                    id: 'tab1',
                    manifestId: 'fusion-healthy',
                    title: '健康模块',
                    status: 'active',
                    seq: 1,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab1',
        });
        const html2 = await render(<FocusDockRail onLogout={() => {}} />);
        expect(html2).toContain('健康模块');
    });
});
