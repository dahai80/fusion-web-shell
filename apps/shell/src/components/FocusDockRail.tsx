import { type CatalogEntry, catalogRows, groupedCatalogRows } from '@/lib/catalogTree';
import {
    MODULE_STATUS_DOT,
    loadLastSeen,
    moduleStatus,
    offlineTooltip,
    unreadCountFor,
} from '@/lib/sidebarTree';
import { useAuth } from '@/stores/auth';
import { useCatalog } from '@/stores/catalog';
import { t, useLang } from '@/stores/lang';
import { groupAllUnreachable, groupTitle, menuGroups, sectionOfId } from '@/stores/manifests';
import { useManifests } from '@/stores/manifests';
import { useNotifications } from '@/stores/notifications';
import { useTabs } from '@/stores/tabs';
import { useTheme } from '@/stores/theme';
import {
    Activity,
    Bot,
    Boxes,
    Clapperboard,
    FileText,
    GraduationCap,
    LogOut,
    type LucideIcon,
    MessageSquare,
    Package,
    Palette,
    PenTool,
    Settings,
    ShieldCheck,
    Terminal,
    TrendingUp,
    Waves,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NotificationBell } from './NotificationBell';

/** Gateway configs carry PascalCase lucide icon names (issue #99). */
const NAMED_ICONS: Record<string, LucideIcon> = {
    GraduationCap,
    ShieldCheck,
    Boxes,
    Clapperboard,
    Waves,
    Bot,
    Palette,
    PenTool,
    MessageSquare,
    Terminal,
    TrendingUp,
    Package,
    Settings,
    FileText,
    Activity,
};

/** Curated icon per module id (issue #99, MT-2 visual system). */
const MODULE_ICONS: Record<string, LucideIcon> = {
    'fusion-cowork': MessageSquare,
    'fusion-code': Terminal,
    'fusion-agent-studio': Bot,
    'fusion-artifacts': Package,
    'fusion-design': Palette,
    'fusion-security': ShieldCheck,
    'fusion-mlx': Activity,
    'fusion-admin': Settings,
    'fusion-doc': FileText,
};

function iconFor(m: { id: string; icon?: string }): LucideIcon {
    const named = m.icon ? NAMED_ICONS[m.icon] : undefined;
    if (named) return named;
    return MODULE_ICONS[m.id] ?? Boxes;
}

interface Props {
    onOpen?(manifest: { id: string }, route?: string, pageTitle?: string): void;
    onLogout(): void;
}

/** Section separator inside the dock icon zone. */
function DockSep({ section }: { section: string }) {
    return <div data-dock-sep={section} className="mx-3 my-1.5 border-t border-white/10" />;
}

/**
 * Focus dock rail (macOS pass, spec §2): deep-emerald floating narrow rail,
 * three zones — readout, icon zone (four fixed sections), utility bottom.
 * Static structure here; bracket snap + depth-of-field live in the
 * interaction layer (see lib/focusDock helpers).
 */
export function FocusDockRail({ onOpen, onLogout }: Props) {
    const manifests = useManifests((s) => s.manifests);
    const unreachableIds = useManifests((s) => s.unreachableIds);
    const canView = useAuth((s) => s.canView);
    const tabs = useTabs((s) => s.tabs);
    const activeTabId = useTabs((s) => s.activeTabId);
    const openTab = useTabs((s) => s.openTab);
    const notifItems = useNotifications((s) => s.items);
    const readIds = useNotifications((s) => s.readIds);
    const mode = useTheme((s) => s.mode);
    const toggleTheme = useTheme((s) => s.toggle);
    const lang = useLang((l) => l.lang);
    const setLang = useLang((l) => l.setLang);
    const catalogEntries = useCatalog((s) => s.entries);
    const catalogLoaded = useCatalog((s) => s.loaded);
    const catalogPending = useCatalog((s) => s.gatewayPending);
    const loadCatalog = useCatalog((s) => s.load);
    const [catalogItem, setCatalogItem] = useState<CatalogEntry | null>(null);
    const activeTab = tabs.find((tb) => tb.id === activeTabId) ?? null;

    useEffect(() => {
        void loadCatalog();
    }, [loadCatalog]);

    const notInstalledBySection = new Map(
        catalogLoaded && !catalogPending && catalogEntries.length > 0
            ? groupedCatalogRows(
                  catalogRows(catalogEntries, manifests, unreachableIds).filter(
                      (r) => r.state === 'not_installed'
                  ),
                  sectionOfId,
                  lang
              ).map((g) => [g.section, g.notInstalled])
            : []
    );

    const sections = menuGroups(manifests, canView, false, lang);

    const openModule = (m: Parameters<NonNullable<Props['onOpen']>>[0]): void => {
        if (onOpen) {
            onOpen(m);
            return;
        }
        const full = manifests.find((x) => x.id === m.id);
        if (full) openTab(full);
        else console.warn('[focusDock] open refused, no manifest', m.id);
    };

    const readout = activeTab ? activeTab.title : 'Fusion';

    return (
        <aside
            data-dock-rail
            className="fixed left-0 top-0 z-dropdown flex h-screen w-16 flex-col rounded-r-2xl border border-white/5 bg-rail-bg shadow-overlay"
        >
            {/* Zone 1: readout — brand idle, focused/active tab name otherwise. */}
            <div data-dock-readout className="flex h-12 shrink-0 items-center justify-center px-1">
                <span
                    className="w-full truncate text-center text-[11px] font-medium text-rail-text"
                    title={readout}
                >
                    {readout}
                </span>
            </div>
            {/* Zone 2: icon zone — four sections, internal scroll (D4). */}
            <nav
                className="dock-scroll min-h-0 flex-1 overflow-y-auto py-1"
                aria-label={t('模块导航', 'Module navigation')}
            >
                {sections.map((sec) => (
                    <div key={sec.section}>
                        <DockSep section={sec.section} />
                        {sec.items.map((entry) => {
                            if (entry.kind === 'group') {
                                const first = entry.members[0];
                                if (!first) return null;
                                const GroupIcon = iconFor(first);
                                const label = groupTitle(entry, lang);
                                const groupOffline = groupAllUnreachable(
                                    entry.members,
                                    unreachableIds
                                );
                                return (
                                    <button
                                        key={`group:${entry.id}`}
                                        type="button"
                                        data-dock-icon={`group:${entry.id}`}
                                        aria-label={label}
                                        title={label}
                                        onClick={() => openModule(first)}
                                        className="group relative mx-2 my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon hover:bg-white/10"
                                    >
                                        <GroupIcon size={20} strokeWidth={1.75} aria-hidden />
                                        {groupOffline ? (
                                            <span className="absolute -bottom-0.5 right-1 h-2 w-2 rounded-full bg-offline" />
                                        ) : null}
                                    </button>
                                );
                            }
                            return (
                                <DockIcon
                                    key={entry.m.id}
                                    m={entry.m}
                                    lang={lang}
                                    unreachableIds={unreachableIds}
                                    notifItems={notifItems}
                                    readIds={readIds}
                                    onOpen={openModule}
                                />
                            );
                        })}
                        {(notInstalledBySection.get(sec.section as never) ?? []).map((row) => (
                            <button
                                key={`catalog:${row.entry.id}`}
                                type="button"
                                data-dock-icon={`catalog:${row.entry.id}`}
                                data-dock-catalog
                                aria-label={`${t('未安装', 'Not installed')}: ${row.entry.title}`}
                                title={t(
                                    '未安装 — 查看详情与安装方式',
                                    'Not installed — view details and install'
                                )}
                                onClick={() => setCatalogItem(row.entry)}
                                className="mx-2 my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon opacity-40 hover:opacity-80"
                            >
                                <Boxes size={20} strokeWidth={1.5} aria-hidden />
                            </button>
                        ))}
                    </div>
                ))}
                {sections.length === 0 ? (
                    <div className="px-1 py-2 text-center text-[10px] text-rail-icon">
                        {t('暂无模块', 'No modules')}
                    </div>
                ) : null}
            </nav>
            {/* Zone 3: utility bottom — bell, theme, language, logout. */}
            <div className="flex shrink-0 flex-col items-center gap-1 border-t border-white/10 py-2">
                <NotificationBell />
                <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label={
                        mode === 'dark'
                            ? t('切换到浅色模式', 'Switch to light mode')
                            : t('切换到深色模式', 'Switch to dark mode')
                    }
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs text-rail-icon hover:bg-white/10"
                >
                    {mode === 'dark' ? '☾' : '☀'}
                </button>
                <button
                    type="button"
                    onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
                    aria-label={t('切换语言', 'Toggle language')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-xs text-rail-icon hover:bg-white/10"
                >
                    {lang === 'zh' ? 'EN' : '中'}
                </button>
                <button
                    type="button"
                    onClick={onLogout}
                    aria-label={t('退出登录', 'Sign out')}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-rail-icon hover:bg-white/10"
                >
                    <LogOut size={16} aria-hidden />
                </button>
            </div>
            {catalogItem ? (
                <DockCatalogDialog entry={catalogItem} onClose={() => setCatalogItem(null)} />
            ) : null}
        </aside>
    );
}

/** One dock icon: 40px button, module icon, unread bubble, status dot. */
function DockIcon({
    m,
    lang,
    unreachableIds,
    notifItems,
    readIds,
    onOpen,
}: {
    m: { id: string; icon?: string };
    lang: 'zh' | 'en';
    unreachableIds: Set<string>;
    notifItems: { id: string; moduleId: string; kind: string }[];
    readIds: Set<string>;
    onOpen(m: { id: string }): void;
}) {
    const full = useManifests((s) => s.manifests.find((x) => x.id === m.id));
    const Icon = iconFor(m);
    const unread = unreadCountFor(notifItems, readIds, m.id);
    const status = moduleStatus(m.id, unreachableIds, notifItems, readIds);
    const dot = MODULE_STATUS_DOT[status];
    const label = lang === 'en' ? (full?.title_en ?? m.id) : (full?.title ?? m.id);
    const tooltip =
        status === 'offline'
            ? t(
                  offlineTooltip(loadLastSeen()[m.id], Date.now()).zh,
                  offlineTooltip(loadLastSeen()[m.id], Date.now()).en
              )
            : label;
    return (
        <button
            type="button"
            data-dock-icon={m.id}
            aria-label={label}
            title={tooltip}
            onClick={() => onOpen(m)}
            className="group relative mx-2 my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon hover:bg-white/10 hover:text-rail-icon-active"
        >
            <Icon size={20} strokeWidth={1.75} aria-hidden />
            {unread > 0 ? (
                <span
                    title={t('未读通知', 'Unread notifications')}
                    className="absolute -top-0.5 right-0 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-medium leading-4 text-white"
                >
                    {unread > 99 ? '99+' : unread}
                </span>
            ) : null}
            <span
                aria-label={t(dot.zh, dot.en)}
                className={`absolute -bottom-0.5 right-1 h-2 w-2 rounded-full ${dot.cls}`}
            />
        </button>
    );
}

/**
 * Install/details panel (issue #116), dock variant: bilingual description,
 * install command with copy. Opens from a not-installed catalog icon.
 */
function DockCatalogDialog({ entry, onClose }: { entry: CatalogEntry; onClose(): void }) {
    const lang = useLang((l) => l.lang);
    const [copied, setCopied] = useState(false);
    const cmd = `fusion install ${entry.id}`;
    return (
        <div
            className="fixed inset-0 z-overlay flex items-center justify-center bg-black/50 p-4"
            onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
            <div className="fs-elev-2 w-full max-w-md rounded-2xl border border-border bg-bg-elevated p-4">
                <div className="flex items-center justify-between">
                    <div className="text-base text-text-primary">
                        {lang === 'en'
                            ? (entry.title_en ?? entry.title)
                            : (entry.title_cn ?? entry.title)}
                    </div>
                    <span className="rounded-full bg-bg-muted px-2 py-0.5 text-xs text-text-muted">
                        {entry.category || t('产品线', 'product')}
                    </span>
                </div>
                {entry.description || entry.description_en ? (
                    <div className="mt-1 text-xs text-text-secondary">
                        {lang === 'en'
                            ? (entry.description_en ?? entry.description)
                            : (entry.description_cn ?? entry.description)}
                    </div>
                ) : null}
                <div className="mt-3">
                    <div className="text-xs text-text-muted">
                        {t('安装命令', 'Install command')}
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                        <code className="min-w-0 flex-1 overflow-x-auto rounded-md border border-border bg-bg px-2 py-1.5 font-mono text-xs text-text-primary">
                            {cmd}
                        </code>
                        <button
                            type="button"
                            onClick={() => {
                                void navigator.clipboard
                                    .writeText(cmd)
                                    .then(() => setCopied(true))
                                    .catch((err) => {
                                        console.warn('[focusDock] copy install cmd failed', err);
                                    });
                            }}
                            className="fs-btn fs-btn-secondary shrink-0 text-xs"
                        >
                            {copied ? t('已复制', 'Copied') : t('复制', 'Copy')}
                        </button>
                    </div>
                </div>
                <div className="mt-4 flex justify-end">
                    <button type="button" onClick={onClose} className="fs-btn fs-btn-primary">
                        {t('关闭', 'Close')}
                    </button>
                </div>
            </div>
        </div>
    );
}
