import { type AdminPageName, ROUTE_EVENT, navigateShell, pathForAdminPage } from '@/lib/adminRoute';
import { factoryIntakeUrl } from '@/lib/factoryEntry';
import { useAuth } from '@/stores/auth';
import { t, useLang } from '@/stores/lang';
import { useManifests } from '@/stores/manifests';
import { usePalette } from '@/stores/palette';
import { useTabs } from '@/stores/tabs';
import { useTasks } from '@/stores/tasks';
import { useTheme } from '@/stores/theme';
import {
    ChevronDown,
    CircleUser,
    Factory,
    FileSearch,
    LayoutGrid,
    LogOut,
    Plus,
    Settings,
    Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NotificationBell } from './NotificationBell';

/** Admin/ops entries absorbed into the apps dropdown (D3): everything on
 *  pathForAdminPage except the three user-menu pages below. RBAC gates
 *  mirror the sidebar rows they replace (Task 8 migration table). */
const APP_PAGES: AdminPageName[] = [
    'agents',
    'marketplace',
    'factory-ops',
    'ops-console',
    'ops-reports',
    'business-ops',
    'efficiency',
    'files',
    'messages',
    'office',
];

/** RBAC gate per apps entry; null = always visible. */
const APP_GATES: Partial<
    Record<AdminPageName, (ctx: { canView(id: string): boolean; admin: boolean }) => boolean>
> = {
    agents: ({ canView }) => canView('fusion-cowork') || canView('fusion-agent-studio'),
    office: ({ canView }) => canView('fusion-cowork'),
    'factory-ops': ({ canView }) => canView('fusion-site'),
    'ops-console': ({ canView }) => canView('fusion-cowork'),
    'ops-reports': ({ admin }) => admin,
    'business-ops': ({ admin }) => admin,
    efficiency: ({ admin }) => admin,
    files: ({ canView }) => canView('fusion-artifacts'),
    messages: ({ canView }) => canView('fusion-site'),
};

const APP_LABELS: Record<string, { zh: string; en: string }> = {
    agents: { zh: '智能体', en: 'Agents' },
    marketplace: { zh: '技能市场', en: 'Marketplace' },
    'factory-ops': { zh: '工厂运营', en: 'Factory Ops' },
    'ops-console': { zh: '运维控制台', en: 'Ops Console' },
    'ops-reports': { zh: '运营报告', en: 'Ops Reports' },
    'business-ops': { zh: '业务运营', en: 'Business Ops' },
    efficiency: { zh: '效率工作区', en: 'Efficiency' },
    files: { zh: '文件中心', en: 'Files' },
    messages: { zh: '消息中心', en: 'Messages' },
    office: { zh: '办公指挥中心', en: 'Office' },
};

/** User-menu pages (issue #51 trio), kept out of the apps dropdown. */
const USER_PAGES: { page: AdminPageName; zh: string; en: string }[] = [
    { page: 'settings', zh: '设置', en: 'Settings' },
    { page: 'admin-users', zh: '用户管理', en: 'Users' },
    { page: 'audit', zh: '审计', en: 'Audit' },
];

/**
 * Glass topbar (macOS pass, spec §4 / D3 / D8): left = utility cluster
 * (bell, theme, language, sign out) + 新对话 + ⌘K palette; right =
 * pending-approval badge, apps dropdown (admin/ops entries), user menu
 * (Settings/Users/Audit + display name).
 */
export function Topbar({ onLogout }: { onLogout: () => void }) {
    const lang = useLang((l) => l.lang);
    const setLang = useLang((l) => l.setLang);
    const mode = useTheme((s) => s.mode);
    const toggleTheme = useTheme((s) => s.toggle);
    const user = useAuth((s) => s.user);
    const pendingApprovals = useTasks((s) => s.items.filter((x) => x.pendingApproval).length);
    const openPalette = usePalette((s) => s.open);
    const [appsOpen, setAppsOpen] = useState(false);
    const [userOpen, setUserOpen] = useState(false);
    const canView = useAuth((s) => s.canView);
    const manifests = useManifests((s) => s.manifests);
    // Admin-route active highlight (Task 8 migration): follows pushState via
    // the shell route event + popstate.
    const [adminPath, setAdminPath] = useState(() => window.location.pathname);
    useEffect(() => {
        const sync = () => setAdminPath(window.location.pathname);
        window.addEventListener(ROUTE_EVENT, sync);
        window.addEventListener('popstate', sync);
        return () => {
            window.removeEventListener(ROUTE_EVENT, sync);
            window.removeEventListener('popstate', sync);
        };
    }, []);
    const adminRole = Boolean(
        user && (user.roles.includes('admin') || user.permissions.includes('*'))
    );
    // Dropdowns close on any outside pointerdown or Escape (final review):
    // they must not linger over content while the user works in tabs.
    useEffect(() => {
        const close = (): void => {
            setAppsOpen(false);
            setUserOpen(false);
        };
        const onDown = (e: Event): void => {
            const target = e.target as HTMLElement | null;
            if (target?.closest('[data-topbar]')) return;
            close();
        };
        const onKey = (e: KeyboardEvent): void => {
            if (e.key === 'Escape') close();
        };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, []);
    const visibleApps = APP_PAGES.filter((page) => {
        const gate = APP_GATES[page];
        return !gate || gate({ canView, admin: adminRole });
    });
    // Software factory intake (issues #161/#167, migrated from Sidebar): open
    // the fusion-site module tab when its manifest exists, else external link.
    const openFactoryIntake = (): void => {
        setAppsOpen(false);
        const site = manifests.find((m) => m.id === 'fusion-site');
        if (site) {
            console.log('[topbar] open factory intake (module tab)');
            useTabs
                .getState()
                .openTab(site, { route: '/factory/new', pageTitle: 'Factory Intake' });
            return;
        }
        const url = factoryIntakeUrl();
        console.log('[topbar] open factory intake (external)', url);
        window.open(url, '_blank', 'noopener');
    };
    const startNewChat = (): void => {
        useTabs.getState().goHome();
        navigateShell('/');
        window.setTimeout(() => window.dispatchEvent(new Event('fusion:new-chat')), 80);
    };
    const go = (page: AdminPageName): void => {
        setAppsOpen(false);
        setUserOpen(false);
        navigateShell(pathForAdminPage(page));
    };
    const label = (x: { zh: string; en: string } | undefined): string =>
        x ? (lang === 'en' ? x.en : x.zh) : '';
    return (
        <header
            data-topbar
            className="sticky top-0 z-dropdown hidden h-12 shrink-0 items-center gap-2 rounded-2xl border border-border bg-glass px-3 shadow-sm backdrop-blur-xl md:flex"
        >
            {/* Utility cluster (moved from the dock rail bottom zone): bell,
                theme, language, sign out — leftmost in the header. */}
            <div className="flex items-center gap-0.5">
                <span data-topbar-bell>
                    <NotificationBell />
                </span>
                <button
                    type="button"
                    data-topbar-theme
                    onClick={toggleTheme}
                    aria-label={
                        mode === 'dark'
                            ? t('切换到浅色模式', 'Switch to light mode')
                            : t('切换到深色模式', 'Switch to dark mode')
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                >
                    {mode === 'dark' ? '☾' : '☀'}
                </button>
                <button
                    type="button"
                    data-topbar-lang
                    onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
                    aria-label={t('切换语言', 'Toggle language')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                >
                    {lang === 'zh' ? 'EN' : '中'}
                </button>
                <button
                    type="button"
                    data-topbar-logout
                    onClick={onLogout}
                    aria-label={t('退出登录', 'Sign out')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                >
                    <LogOut size={14} aria-hidden />
                </button>
            </div>
            <div className="mx-1 h-5 w-px bg-border" />
            <button
                type="button"
                data-topbar-newchat
                onClick={startNewChat}
                className="fs-btn fs-btn-primary flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs"
            >
                <Plus size={14} aria-hidden />
                {t('新对话', 'New chat')}
            </button>
            <button
                type="button"
                data-topbar-palette
                aria-label={t('打开命令面板', 'Open command palette')}
                onClick={openPalette}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-bg-elevated px-2.5 text-xs text-text-secondary hover:bg-bg-muted hover:text-text-primary"
            >
                <FileSearch size={14} aria-hidden />
                {t('搜索… ⌘K', 'Search… ⌘K')}
            </button>
            <div className="min-w-0 flex-1" />
            {pendingApprovals > 0 ? (
                <span
                    data-topbar-approval
                    title={t('待审批任务', 'Pending approvals')}
                    className="flex h-6 min-w-6 items-center justify-center rounded-full bg-warning/15 px-1.5 text-xs font-medium text-warning"
                >
                    {pendingApprovals}
                </span>
            ) : null}
            <div className="relative">
                <button
                    type="button"
                    data-topbar-apps-toggle
                    aria-expanded={appsOpen}
                    aria-label={t('应用菜单', 'Apps menu')}
                    onClick={() => {
                        setAppsOpen((v) => !v);
                        setUserOpen(false);
                    }}
                    className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                >
                    <LayoutGrid size={14} aria-hidden />
                    {t('应用', 'Apps')}
                    <ChevronDown size={12} aria-hidden />
                </button>
                {appsOpen ? (
                    <div className="fs-elev-2 absolute right-0 top-9 z-dropdown w-44 rounded-xl border border-border bg-bg-elevated p-1">
                        {visibleApps.map((page) => (
                            <button
                                key={page}
                                type="button"
                                data-topbar-app={page}
                                aria-current={
                                    adminPath === pathForAdminPage(page) ? 'page' : undefined
                                }
                                onClick={() => go(page)}
                                className={`flex h-8 w-full items-center rounded-md px-2 text-left text-[13px] hover:bg-bg-muted ${
                                    adminPath === pathForAdminPage(page)
                                        ? 'bg-brand/10 text-brand'
                                        : 'text-text-secondary hover:text-text-primary'
                                }`}
                            >
                                {label(APP_LABELS[page])}
                            </button>
                        ))}
                        <div className="my-1 border-t border-border" />
                        <button
                            type="button"
                            data-topbar-app="factory-intake"
                            onClick={openFactoryIntake}
                            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                        >
                            <Factory size={13} aria-hidden />
                            {t('软件工厂', 'Software Factory')}
                        </button>
                    </div>
                ) : null}
            </div>
            <div className="relative">
                <button
                    type="button"
                    data-topbar-user-toggle
                    aria-expanded={userOpen}
                    aria-label={t('用户菜单', 'User menu')}
                    onClick={() => {
                        setUserOpen((v) => !v);
                        setAppsOpen(false);
                    }}
                    className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                >
                    <CircleUser size={14} aria-hidden />
                    <span data-topbar-user-name className="max-w-24 truncate">
                        {user?.display_name ?? t('未登录', 'Signed out')}
                    </span>
                    <ChevronDown size={12} aria-hidden />
                </button>
                {userOpen ? (
                    <div className="fs-elev-2 absolute right-0 top-9 z-dropdown w-40 rounded-xl border border-border bg-bg-elevated p-1">
                        {USER_PAGES.map((x) => (
                            <button
                                key={x.page}
                                type="button"
                                data-topbar-user-page={x.page}
                                onClick={() => go(x.page)}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] text-text-secondary hover:bg-bg-muted hover:text-text-primary"
                            >
                                {x.page === 'settings' ? (
                                    <Settings size={13} aria-hidden />
                                ) : x.page === 'admin-users' ? (
                                    <Users size={13} aria-hidden />
                                ) : (
                                    <FileSearch size={13} aria-hidden />
                                )}
                                {label(x)}
                            </button>
                        ))}
                    </div>
                ) : null}
            </div>
        </header>
    );
}
