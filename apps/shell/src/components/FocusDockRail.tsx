import { type CatalogEntry, catalogRows, groupedCatalogRows } from '@/lib/catalogTree';
import { type IconRect, applyDof, measureIcons, nearestIcon } from '@/lib/focusDock';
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
import {
    Activity,
    Bot,
    Boxes,
    Clapperboard,
    FileText,
    GraduationCap,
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
import { useEffect, useRef, useState } from 'react';
import { DockFlyout, type FlyoutTarget } from './DockFlyout';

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
}

/** Section separator inside the dock icon zone. */
function DockSep({ section }: { section: string }) {
    return <div data-dock-sep={section} className="mx-3 my-1.5 border-t border-white/10" />;
}

type DockMode = 'idle' | 'pointer' | 'keyboard';

interface DockFocus {
    id: string | null;
    mode: DockMode;
}

/**
 * Focus dock rail (macOS pass, spec §2): deep-emerald floating narrow rail,
 * three zones — readout, icon zone (four fixed sections), utility bottom.
 * Pointer move snaps the focus bracket overlay to the nearest icon and
 * defocuses the rest (blur/dim/shrink); keyboard focus gets the same
 * bracket with zero blur (a11y); prefers-reduced-motion drops blur/scale.
 */
export function FocusDockRail({ onOpen }: Props) {
    const manifests = useManifests((s) => s.manifests);
    const unreachableIds = useManifests((s) => s.unreachableIds);
    const canView = useAuth((s) => s.canView);
    const tabs = useTabs((s) => s.tabs);
    const activeTabId = useTabs((s) => s.activeTabId);
    const openTab = useTabs((s) => s.openTab);
    const notifItems = useNotifications((s) => s.items);
    const readIds = useNotifications((s) => s.readIds);
    const lang = useLang((l) => l.lang);
    const catalogEntries = useCatalog((s) => s.entries);
    const catalogLoaded = useCatalog((s) => s.loaded);
    const catalogPending = useCatalog((s) => s.gatewayPending);
    const loadCatalog = useCatalog((s) => s.load);
    const [catalogItem, setCatalogItem] = useState<CatalogEntry | null>(null);
    const activeTab = tabs.find((tb) => tb.id === activeTabId) ?? null;
    const navRef = useRef<HTMLElement | null>(null);
    const rafRef = useRef<number | null>(null);
    const rectsRef = useRef<IconRect[] | null>(null);
    const [focus, setFocus] = useState<DockFocus>({ id: null, mode: 'idle' });
    const [bracket, setBracket] = useState<IconRect | null>(null);
    const [reduced, setReduced] = useState(
        () =>
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    useEffect(() => {
        void loadCatalog();
    }, [loadCatalog]);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        const sync = () => {
            setReduced(mq.matches);
            console.log('[focusDock] reduced motion', mq.matches);
        };
        mq.addEventListener?.('change', sync);
        return () => mq.removeEventListener?.('change', sync);
    }, []);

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

    // Declarative icon table (built before render): drives the DOF map and
    // the readout label lookup without render-order tricks.
    type DockEntry =
        | { kind: 'module'; id: string; label: string; m: (typeof manifests)[number] }
        | {
              kind: 'group';
              id: string;
              label: string;
              first: (typeof manifests)[number];
              members: (typeof manifests)[number][];
              offline: boolean;
          }
        | { kind: 'catalog'; id: string; label: string; entry: CatalogEntry };
    const sectionBlocks = sections.map((sec) => ({
        section: sec.section as string,
        entries: [
            ...sec.items.flatMap((entry): DockEntry[] => {
                if (entry.kind === 'group') {
                    const first = entry.members[0];
                    if (!first) return [];
                    return [
                        {
                            kind: 'group' as const,
                            id: `group:${entry.id}`,
                            label: groupTitle(entry, lang),
                            first,
                            members: entry.members,
                            offline: groupAllUnreachable(entry.members, unreachableIds),
                        },
                    ];
                }
                const label = lang === 'en' ? (entry.m.title_en ?? entry.m.title) : entry.m.title;
                return [{ kind: 'module' as const, id: entry.m.id, label, m: entry.m }];
            }),
            ...(notInstalledBySection.get(sec.section as never) ?? []).map(
                (row): DockEntry => ({
                    kind: 'catalog' as const,
                    id: `catalog:${row.entry.id}`,
                    label: `${t('未安装', 'Not installed')}: ${row.entry.title}`,
                    entry: row.entry,
                })
            ),
        ],
    }));
    const flatEntries = sectionBlocks.flatMap((b) => b.entries);
    const labelOf = new Map(flatEntries.map((e) => [e.id, e.label]));
    const dof = applyDof(
        focus.mode,
        focus.id,
        flatEntries.map((e) => e.id)
    );
    const iconStyle = (id: string): React.CSSProperties => {
        const s = dof.get(id);
        if (!s) return {};
        // Reduced motion drops blur/scale entirely (spec §2); zero blur
        // emits no filter term so keyboard mode stays blur-free (a11y).
        const blurPx = reduced ? 0 : s.blur;
        const filter = `${blurPx > 0 ? `blur(${blurPx}px) ` : ''}brightness(${reduced ? 1 : s.bright})`;
        const transform = reduced || s.scale === 1 ? undefined : `scale(${s.scale})`;
        return {
            filter,
            transform,
            opacity: s.opacity,
            transition: 'filter 220ms ease, opacity 220ms ease, transform 220ms ease',
        };
    };

    const openModule = (m: Parameters<NonNullable<Props['onOpen']>>[0]): void => {
        if (onOpen) {
            onOpen(m);
            return;
        }
        const full = manifests.find((x) => x.id === m.id);
        if (full) openTab(full);
        else console.warn('[focusDock] open refused, no manifest', m.id);
    };

    const measure = (): IconRect[] => {
        const nav = navRef.current;
        if (!nav) return [];
        rectsRef.current = measureIcons(nav);
        return rectsRef.current;
    };

    const applyFocus = (id: string | null, nextMode: DockMode): void => {
        setFocus({ id, mode: id ? nextMode : 'idle' });
        if (!id) {
            setBracket(null);
            return;
        }
        const rects = rectsRef.current ?? measure();
        const hit = rects.find((r) => r.id === id) ?? null;
        setBracket(hit);
    };

    const onPointerMove = (e: React.MouseEvent): void => {
        if (rafRef.current !== null) return;
        const { clientX, clientY } = e;
        rafRef.current = requestAnimationFrame(() => {
            rafRef.current = null;
            const rects = rectsRef.current ?? measure();
            const id = nearestIcon(rects, clientX, clientY);
            if (id !== focus.id || focus.mode !== 'pointer') applyFocus(id, 'pointer');
        });
    };

    const onPointerLeave = (): void => {
        // Cancel a pending pointer rAF first: a frame scheduled before the
        // pointer exited would otherwise re-apply focus from a stale
        // coordinate and leave the bracket stuck outside the rail.
        if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        applyFocus(null, 'idle');
    };

    // Flyout (D2): 300ms dwell on a module/group icon opens the glass menu
    // panel; leaving icon before that cancels, leaving rail/flyout closes.
    const [flyout, setFlyout] = useState<{
        anchorRect: { top: number; right: number };
        target: FlyoutTarget;
    } | null>(null);
    const hoverTimer = useRef<number | null>(null);
    const leaveTimer = useRef<number | null>(null);
    // Unmount cleanup: pending rAF/dwell timers must not fire after the rail
    // is torn down (logout / Main unmount).
    useEffect(
        () => () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
            if (hoverTimer.current !== null) clearTimeout(hoverTimer.current);
            if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
        },
        []
    );
    const clearHover = (): void => {
        if (hoverTimer.current !== null) {
            clearTimeout(hoverTimer.current);
            hoverTimer.current = null;
        }
    };
    const closeFlyout = (): void => {
        clearHover();
        if (leaveTimer.current !== null) {
            clearTimeout(leaveTimer.current);
            leaveTimer.current = null;
        }
        setFlyout(null);
    };
    const onIconHover = (target: FlyoutTarget, el: HTMLElement): void => {
        clearHover();
        if (leaveTimer.current !== null) {
            clearTimeout(leaveTimer.current);
            leaveTimer.current = null;
        }
        hoverTimer.current = window.setTimeout(() => {
            hoverTimer.current = null;
            const r = el.getBoundingClientRect();
            setFlyout({ anchorRect: { top: r.top, right: r.right }, target });
            console.log('[focusDock] flyout open', target.kind);
        }, 300);
    };
    // Pointer crossing the rail edge on the way to the flyout must not kill
    // it: close is deferred and cancelled by the flyout's own mouseenter.
    const deferredClose = (): void => {
        clearHover();
        if (!flyout) return;
        if (leaveTimer.current !== null) clearTimeout(leaveTimer.current);
        leaveTimer.current = window.setTimeout(() => {
            leaveTimer.current = null;
            setFlyout(null);
        }, 300);
    };
    const flyoutTargetOf = (entry: DockEntry): FlyoutTarget | null => {
        if (entry.kind === 'module') return { kind: 'module', m: entry.m };
        if (entry.kind === 'group')
            return { kind: 'group', id: entry.id, title: entry.label, members: entry.members };
        return null;
    };

    const onFocusIn = (e: React.FocusEvent): void => {
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-dock-icon]');
        const id = el?.getAttribute('data-dock-icon') ?? null;
        if (id) {
            applyFocus(id, 'keyboard');
            const entry = flatEntries.find((en) => en.id === id);
            const target = entry ? flyoutTargetOf(entry) : null;
            if (target && el) onIconHover(target, el);
        }
    };

    const onFocusOut = (e: React.FocusEvent): void => {
        const next = e.relatedTarget as HTMLElement | null;
        if (next?.closest('[data-dock-rail]')) return;
        applyFocus(null, 'idle');
        clearHover();
        // A keyboard-opened flyout must not linger once focus leaves the rail.
        closeFlyout();
    };

    // Escape closes the flyout from anywhere; resize invalidates the icon
    // rect cache so the bracket re-measures on the next pointer event (D4).
    // Inlined close logic: only refs + the stable setter, so [] deps are sound.
    useEffect(() => {
        const onKey = (e: KeyboardEvent): void => {
            if (e.key !== 'Escape') return;
            if (hoverTimer.current !== null) {
                clearTimeout(hoverTimer.current);
                hoverTimer.current = null;
            }
            if (leaveTimer.current !== null) {
                clearTimeout(leaveTimer.current);
                leaveTimer.current = null;
            }
            setFlyout(null);
        };
        const onResize = (): void => {
            rectsRef.current = null;
        };
        document.addEventListener('keydown', onKey);
        window.addEventListener('resize', onResize);
        return () => {
            document.removeEventListener('keydown', onKey);
            window.removeEventListener('resize', onResize);
        };
    }, []);

    // Icons registered during render feed the readout label lookup.
    const readout = focus.id
        ? (labelOf.get(focus.id) ?? 'Fusion')
        : activeTab
          ? activeTab.title
          : 'Fusion';

    return (
        <aside
            data-dock-rail
            className="hidden h-screen w-16 shrink-0 flex-col rounded-r-2xl border border-white/5 bg-rail-bg shadow-overlay md:flex"
            onMouseMove={onPointerMove}
            onMouseLeave={() => {
                onPointerLeave();
                deferredClose();
            }}
            onFocus={onFocusIn}
            onBlur={onFocusOut}
        >
            {/* Focus bracket overlay: four corner Ls via clip-path, snapping
                between icons with the motion tokens (spec §2). */}
            {bracket ? (
                <div
                    data-dock-bracket
                    data-focus-id={bracket.id}
                    className="pointer-events-none absolute z-10 transition-all duration-[160ms] ease-[cubic-bezier(0.2,0.8,0.2,1)]"
                    style={{
                        left: Math.max(0, bracket.center.x - bracket.half - 16) - 8 + 0,
                        top: bracket.center.y - bracket.half - 3,
                        width: bracket.half * 2 + 8,
                        height: bracket.half * 2 + 8,
                        transitionDuration: reduced ? '0ms' : undefined,
                        background:
                            'linear-gradient(to right, var(--fs-focus-bracket) 2px, transparent 2px) 0 0 / 8px 8px no-repeat, linear-gradient(to bottom, var(--fs-focus-bracket) 2px, transparent 2px) 0 0 / 8px 8px no-repeat, linear-gradient(to left, var(--fs-focus-bracket) 2px, transparent 2px) 100% 100% / 8px 8px no-repeat, linear-gradient(to top, var(--fs-focus-bracket) 2px, transparent 2px) 100% 100% / 8px 8px no-repeat',
                    }}
                />
            ) : null}
            {/* Zone 1: readout — brand idle, focused/active tab name otherwise. */}
            <div data-dock-readout className="flex h-12 shrink-0 items-center justify-center px-1">
                <span
                    className="w-full truncate text-center text-[11px] font-medium text-rail-text"
                    title={readout}
                >
                    {readout}
                </span>
            </div>
            {/* Zone 2: icon zone — four sections, internal scroll (D4).
                Scroll invalidates the bracket rect cache. */}
            <nav
                ref={navRef}
                data-dock-scroll
                className="dock-scroll min-h-0 flex-1 overflow-y-auto py-1"
                aria-label={t('模块导航', 'Module navigation')}
                onScroll={() => {
                    rectsRef.current = null;
                    closeFlyout();
                    // Pointer bracket would sit at pre-scroll coordinates
                    // until the next mousemove; drop it (keyboard bracket
                    // stays: the focused element is unchanged).
                    if (focus.mode === 'pointer') applyFocus(null, 'idle');
                }}
            >
                {sectionBlocks.map((block) => (
                    <div key={block.section}>
                        <DockSep section={block.section} />
                        {block.entries.map((entry) => {
                            if (entry.kind === 'group') {
                                const GroupIcon = iconFor(entry.first);
                                return (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        data-dock-icon={entry.id}
                                        aria-label={entry.label}
                                        title={entry.label}
                                        onClick={() => openModule(entry.first)}
                                        onMouseEnter={(e) =>
                                            onIconHover(flyoutTargetOf(entry)!, e.currentTarget)
                                        }
                                        style={iconStyle(entry.id)}
                                        className="group relative mx-2 my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon hover:bg-white/10"
                                    >
                                        <GroupIcon size={20} strokeWidth={1.75} aria-hidden />
                                        {entry.offline ? (
                                            <span className="absolute -bottom-0.5 right-1 h-2 w-2 rounded-full bg-offline" />
                                        ) : null}
                                    </button>
                                );
                            }
                            if (entry.kind === 'catalog') {
                                return (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        data-dock-icon={entry.id}
                                        data-dock-catalog
                                        aria-label={entry.label}
                                        title={t(
                                            '未安装 — 查看详情与安装方式',
                                            'Not installed — view details and install'
                                        )}
                                        onClick={() => setCatalogItem(entry.entry)}
                                        style={iconStyle(entry.id)}
                                        className="mx-2 my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon opacity-40 hover:opacity-80"
                                    >
                                        <Boxes size={20} strokeWidth={1.5} aria-hidden />
                                    </button>
                                );
                            }
                            return (
                                <DockIcon
                                    key={entry.id}
                                    m={entry.m}
                                    label={entry.label}
                                    unreachableIds={unreachableIds}
                                    notifItems={notifItems}
                                    readIds={readIds}
                                    onOpen={openModule}
                                    style={iconStyle(entry.id)}
                                    onHoverEnter={(e) =>
                                        onIconHover(flyoutTargetOf(entry)!, e.currentTarget)
                                    }
                                    onHoverLeave={clearHover}
                                />
                            );
                        })}
                    </div>
                ))}
                {sectionBlocks.length === 0 ? (
                    <div className="px-1 py-2 text-center text-[10px] text-rail-icon">
                        {t('暂无模块', 'No modules')}
                    </div>
                ) : null}
            </nav>
            {flyout ? (
                <DockFlyout
                    key={
                        flyout.target.kind === 'module'
                            ? `m:${flyout.target.m.id}`
                            : `g:${flyout.target.id}`
                    }
                    anchorRect={flyout.anchorRect}
                    target={flyout.target}
                    onOpenPage={(m, page) => {
                        closeFlyout();
                        const pageTitle =
                            lang === 'en' && page.title_en ? page.title_en : page.title;
                        if (onOpen) onOpen(m, page.route, pageTitle);
                        else openTab(m, { route: page.route, pageTitle });
                    }}
                    onOpenModule={(m) => {
                        closeFlyout();
                        openModule(m);
                    }}
                    onOpenNewInstance={(m) => {
                        closeFlyout();
                        openTab(m, { multi: true });
                    }}
                    onHoverResume={() => {
                        if (leaveTimer.current !== null) {
                            clearTimeout(leaveTimer.current);
                            leaveTimer.current = null;
                        }
                    }}
                    onClose={closeFlyout}
                />
            ) : null}
            {catalogItem ? (
                <DockCatalogDialog entry={catalogItem} onClose={() => setCatalogItem(null)} />
            ) : null}
        </aside>
    );
}

/** One dock icon: 40px button, module icon, unread bubble, status dot. */
function DockIcon({
    m,
    label,
    unreachableIds,
    notifItems,
    readIds,
    onOpen,
    style,
    onHoverEnter,
    onHoverLeave,
}: {
    m: { id: string; icon?: string };
    label: string;
    unreachableIds: Set<string>;
    notifItems: { id: string; moduleId: string; kind: string }[];
    readIds: Set<string>;
    onOpen(m: { id: string }): void;
    style: React.CSSProperties;
    onHoverEnter?(e: React.MouseEvent<HTMLButtonElement>): void;
    onHoverLeave?(): void;
}) {
    const Icon = iconFor(m);
    const unread = unreadCountFor(notifItems, readIds, m.id);
    const status = moduleStatus(m.id, unreachableIds, notifItems, readIds);
    const dot = MODULE_STATUS_DOT[status];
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
            style={style}
            onClick={() => onOpen(m)}
            onMouseEnter={onHoverEnter}
            onMouseLeave={onHoverLeave}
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
