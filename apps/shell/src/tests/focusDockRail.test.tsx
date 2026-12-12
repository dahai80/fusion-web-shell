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

// Live variant: keeps the tree mounted for pointer/keyboard interaction.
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
        const html = await render(<FocusDockRail />);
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
        const html = await render(<FocusDockRail />);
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
        const html = await render(<FocusDockRail />);
        // sick module renders with offline dot class chain present somewhere on its icon
        expect(html).toContain('data-dock-icon="fusion-sick"');
        // unread bubble count on healthy module
        expect(html).toMatch(/title="未读通知"[^>]*>1<\/span>/);
    });

    it('catalog not_installed entries render as dimmed icons with data-dock-catalog', async () => {
        setup();
        const html = await render(<FocusDockRail />);
        expect(html).toContain('data-dock-catalog');
        expect(html).toContain('data-dock-icon="catalog:fusion-ghost"');
    });

    it('utility bottom zone is gone: bell/theme/language/logout live in the Topbar', async () => {
        setup();
        const html = await render(<FocusDockRail />);
        expect(html).not.toContain('aria-label="通知中心"');
        expect(html).not.toContain('aria-label="切换语言"');
        expect(html).not.toContain('aria-label="退出登录"');
        expect(html).not.toContain('data-dock-theme');
        expect(html).not.toContain('NotificationBell');
    });

    it('readout zone defaults to brand/active tab name, not a focus name', async () => {
        setup();
        const html = await render(<FocusDockRail />);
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
        const html2 = await render(<FocusDockRail />);
        expect(html2).toContain('健康模块');
    });
});

describe('FocusDockRail 3D tilt dock (spec D10)', () => {
    const origMatchMedia = window.matchMedia;

    afterEach(() => {
        window.matchMedia = origMatchMedia;
        document.body.innerHTML = '';
    });

    function stubIconRects(yById: Record<string, number>): void {
        let fallback = 100;
        document.querySelectorAll<HTMLElement>('[data-dock-icon]').forEach((el) => {
            const id = el.getAttribute('data-dock-icon') ?? '';
            const y = yById[id] ?? fallback;
            fallback += 60;
            el.getBoundingClientRect = () =>
                ({
                    left: 8,
                    top: y,
                    right: 48,
                    bottom: y + 40,
                    width: 40,
                    height: 40,
                    x: 8,
                    y,
                    toJSON: () => ({}),
                }) as DOMRect;
        });
    }

    async function movePointer(x: number, y: number): Promise<string> {
        const rail = document.querySelector<HTMLElement>('[data-dock-rail]');
        if (!rail) throw new Error('rail missing');
        rail.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
        let id = '';
        for (let i = 0; i < 30; i++) {
            await new Promise((r) => setTimeout(r, 10));
            const next =
                document
                    .querySelector<HTMLElement>('[data-dock-glow]')
                    ?.getAttribute('data-dock-icon') ?? '';
            if (next === id && i > 2) break;
            id = next;
        }
        return id;
    }

    it('icon zone carries perspective for true 3D depth', async () => {
        setup();
        const html = await render(<FocusDockRail />);
        expect(html).toMatch(/perspective:\s*600px/);
    });

    it('pointer proximity tilts the near icon toward the pointer (capped)', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        await movePointer(40, 170);
        const near = document.querySelector<HTMLElement>('[data-dock-icon="fusion-sick"]');
        const far = document.querySelector<HTMLElement>('[data-dock-icon="fusion-healthy"]');
        const ryOf = (el: HTMLElement | null): number => {
            const m = /rotateY\([-\d.]+deg\)/.exec(el?.style.transform ?? '');
            return m ? Math.abs(Number(m[0].replace(/[^\d.-]/g, ''))) : 0;
        };
        expect(near?.style.transform ?? '').toContain('rotateX');
        expect(near?.style.transform ?? '').toContain('translateZ');
        expect(ryOf(near)).toBeGreaterThan(0);
        expect(ryOf(near)).toBeLessThanOrEqual(14.5);
        expect(ryOf(far)).toBeLessThan(ryOf(near));
    });

    it('icons spring back to rest after the pointer leaves', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        await movePointer(28, 170);
        const rail = document.querySelector<HTMLElement>('[data-dock-rail]');
        rail?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
        let settled = false;
        for (let i = 0; i < 60 && !settled; i++) {
            await new Promise((r) => setTimeout(r, 10));
            settled = [...document.querySelectorAll<HTMLElement>('[data-dock-icon]')].every(
                (el) => el.style.transform === '' && el.style.boxShadow === ''
            );
        }
        expect(settled).toBe(true);
    });

    it('pointer beyond the response radius: no tilt, no glow', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100 });
        await movePointer(500, 500);
        expect(document.querySelector('[data-dock-glow]')).toBeNull();
        const icon = document.querySelector<HTMLElement>('[data-dock-icon="fusion-healthy"]');
        expect(icon?.style.transform ?? '').not.toContain('rotate');
    });

    it('exactly one icon carries the specular ring: the nearest in radius', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        const glowId = await movePointer(28, 170);
        expect(glowId).toBe('fusion-sick');
        const glow = document.querySelector<HTMLElement>('[data-dock-glow]');
        expect(glow?.style.boxShadow).toContain('var(--fs-spec-glow)');
    });

    it('keyboard focus lights the ring without tilt (a11y)', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        const icon = document.querySelector<HTMLElement>('[data-dock-icon="fusion-healthy"]');
        icon?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        for (let i = 0; i < 30 && !document.querySelector('[data-dock-glow]'); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        expect(icon?.hasAttribute('data-dock-glow')).toBe(true);
        expect(icon?.style.transform ?? '').not.toContain('rotate');
    });

    it('reduced motion: ring stays, tilt never starts', async () => {
        window.matchMedia = ((q: string) => ({
            matches: q.includes('prefers-reduced-motion'),
            media: q,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
        })) as unknown as typeof window.matchMedia;
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        await movePointer(28, 170);
        const icon = document.querySelector<HTMLElement>('[data-dock-icon="fusion-sick"]');
        expect(icon?.hasAttribute('data-dock-glow')).toBe(true);
        expect(icon?.style.transform ?? '').not.toContain('rotate');
    });

    it('active tab icon carries the indigo gradient and it follows activation', async () => {
        setup();
        useTabs.setState({
            tabs: [
                {
                    id: 'tab1',
                    manifestId: 'fusion-gov',
                    title: '治理模块',
                    status: 'active',
                    seq: 1,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab1',
        });
        const html = await render(<FocusDockRail />);
        expect(html).toMatch(
            /data-dock-active="true"[^>]*data-dock-icon="fusion-gov"|data-dock-icon="fusion-gov"[^>]*data-dock-active="true"/
        );
        expect(html).toContain('linear-gradient(135deg');
        useTabs.setState({
            tabs: [
                {
                    id: 'tab2',
                    manifestId: 'fusion-healthy',
                    title: '健康模块',
                    status: 'active',
                    seq: 2,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab2',
        });
        const html2 = await render(<FocusDockRail />);
        expect(html2).not.toContain('data-dock-active="true" data-dock-icon="fusion-gov"');
        expect(html2).toMatch(/data-dock-icon="fusion-healthy"[^>]*data-dock-active="true"/);
    });

    it('icon-zone scroll re-measures rects so the tilt follows new positions', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100, 'fusion-sick': 160 });
        stubIconRects({ 'fusion-healthy': 300, 'fusion-sick': 360 });
        const nav = document.querySelector<HTMLElement>('[data-dock-scroll]');
        nav?.dispatchEvent(new Event('scroll', { bubbles: true }));
        const glowId = await movePointer(28, 370);
        expect(glowId).toBe('fusion-sick');
    });

    it('rail renders as a dark capsule (rounded pill, in-flow)', async () => {
        setup();
        const html = await render(<FocusDockRail />);
        expect(html).toContain('rounded-full');
        expect(html).not.toContain('fixed left-0');
        expect(html).toContain('shrink-0');
    });

    it('keyboard-opened flyout closes on focus-out and Escape', async () => {
        setup();
        await renderLive(<FocusDockRail />);
        stubIconRects({ 'fusion-healthy': 100 });
        const icon = document.querySelector<HTMLElement>('[data-dock-icon="fusion-healthy"]');
        icon?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        let opened = false;
        for (let i = 0; i < 50 && !opened; i++) {
            await new Promise((r) => setTimeout(r, 10));
            opened = document.querySelector('[data-dock-flyout]') !== null;
        }
        expect(opened).toBe(true);
        const outside = document.createElement('button');
        document.body.appendChild(outside);
        const rail = document.querySelector<HTMLElement>('[data-dock-rail]');
        rail?.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
        for (let i = 0; i < 30 && document.querySelector('[data-dock-flyout]'); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        expect(document.querySelector('[data-dock-flyout]')).toBeNull();
        icon?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
        opened = false;
        for (let i = 0; i < 50 && !opened; i++) {
            await new Promise((r) => setTimeout(r, 10));
            opened = document.querySelector('[data-dock-flyout]') !== null;
        }
        expect(opened).toBe(true);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        for (let i = 0; i < 30 && document.querySelector('[data-dock-flyout]'); i++) {
            await new Promise((r) => setTimeout(r, 10));
        }
        expect(document.querySelector('[data-dock-flyout]')).toBeNull();
    });
});
