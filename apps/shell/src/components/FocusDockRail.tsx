import { type CatalogEntry, catalogRows, groupedCatalogRows } from '@/lib/catalogTree';
import { type IconRect, measureIcons, nearestIcon } from '@/lib/focusDock';
import { type TiltTarget, springStep, tiltTargets } from '@/lib/tiltDock';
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
import { createPortal } from 'react-dom';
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
    return <div data-dock-sep={section} className="mx-auto my-1.5 w-10 border-t border-white/10" />;
}

/** 3D tilt dock parameters (spec D10): response radius, tilt/lift/shadow
 *  caps, spring constants. */
const TILT = { radius: 96, maxTilt: 14, maxLift: 8, shadow: 6 };
const SPRING = { k: 0.18, damp: 0.74 };
const REST_TILT: TiltTarget = { rx: 0, ry: 0, z: 0, sx: 0, sy: 0, hx: 50, hy: 50 };

/**
 * 3D tilt dock rail (spec D10): deep indigo glass capsule under perspective;
 * icons rotate on X/Y and lift on Z toward the pointer with a damped spring,
 * a dynamic shadow falls opposite the tilt, a specular sheen tracks the
 * pointer across each icon surface, the nearest icon lights the specular
 * ring, and the active tab's icon carries the indigo gradient fill.
 * prefers-reduced-motion skips all tilt, keeping ring/gradient static.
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
    const asideRef = useRef<HTMLElement | null>(null);
    const rectsRef = useRef<IconRect[] | null>(null);
    const elsRef = useRef<Map<string, HTMLElement>>(new Map());
    const tiltRef = useRef<
        Map<string, { rx: number; vrx: number; ry: number; vry: number; z: number; vz: number }>
    >(new Map());
    const sheenRef = useRef<Map<string, HTMLElement>>(new Map());
    const pointerRef = useRef({ cx: 0, cy: 0, localY: 0, active: false });
    const loopRef = useRef<number | null>(null);
    // Stable portal host for the flyout (kept outside the rail so the panel
    // paints above the content column and is unaffected by the base-follow
    // transform, which would make the aside a containing block).
    const portalHostRef = useRef<HTMLDivElement | null>(null);
    if (!portalHostRef.current && typeof document !== 'undefined') {
        portalHostRef.current = document.createElement('div');
        document.body.appendChild(portalHostRef.current);
    }
    const [glowId, setGlowId] = useState<string | null>(null);
    const [reduced, setReduced] = useState(
        () =>
            typeof window !== 'undefined' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );

    useEffect(() => {
        void loadCatalog();
    }, [loadCatalog]);

    // Remove the portal host (and any panel React's commit left behind) on
    // unmount; also clear it whenever the flyout closes.
    useEffect(() => {
        return () => {
            portalHostRef.current?.remove();
            portalHostRef.current = null;
        };
    }, []);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
        const sync = () => {
            setReduced(mq.matches);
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

    // Modules hidden from the dock rail entirely: business-tenant (ai-*)
    // deliverables registered in ~/fusion/business/registry.yaml stay off
    // the union dock surface; gateway manifest deregistration is the
    // upstream fix. Ids as the gateway registered them.
    const HIDDEN_MODULE_IDS = new Set([
        'fusion-ai-speech-exam',
        'fusion-fit-ai',
        'fusion-ai-doc-automation',
        'fusion-ai-information-search',
    ]);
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
                    // Hidden modules drop out of groups too; a group whose
                    // members are all hidden disappears entirely.
                    const members = entry.members.filter(
                        (mm) => !HIDDEN_MODULE_IDS.has(mm.id)
                    );
                    const first = members[0];
                    if (!first) return [];
                    return [
                        {
                            kind: 'group' as const,
                            id: `group:${entry.id}`,
                            label: groupTitle(entry, lang),
                            first,
                            members,
                            offline: groupAllUnreachable(members, unreachableIds),
                        },
                    ];
                }
                if (HIDDEN_MODULE_IDS.has(entry.m.id)) return [];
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
    // Amber fill follows the active tab's module (spec D9): the direct icon
    // or the group whose member is active.
    const filledId = activeTab?.manifestId ?? null;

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
        elsRef.current = new Map();
        sheenRef.current = new Map();
        nav.querySelectorAll<HTMLElement>('[data-dock-icon]').forEach((el) => {
            const id = el.getAttribute('data-dock-icon');
            if (!id) return;
            elsRef.current.set(id, el);
            const sheen = el.querySelector<HTMLElement>('[data-dock-sheen]');
            if (sheen) sheenRef.current.set(id, sheen);
        });
        return rectsRef.current;
    };

    // Tilt engine (spec D10): a rAF loop springs per-icon rx/ry/z toward the
    // pointer-derived targets (or back to rest) and writes transforms,
    // dynamic shadows and sheen styles straight to the DOM — setState never
    // runs per frame. The loop self-stops once settled and restarts on the
    // next pointer/scroll event, so a leave-then-frame race cannot stick a
    // tilt (the loop re-reads pointer state every frame).
    const settled = (): boolean => {
        for (const o of tiltRef.current.values()) {
            if (Math.abs(o.vrx) > 0.02 || Math.abs(o.vry) > 0.02 || Math.abs(o.vz) > 0.02) {
                return false;
            }
        }
        return true;
    };

    const tick = (): void => {
        loopRef.current = null;
        if (reduced) return;
        const rects = rectsRef.current ?? measure();
        const targets = pointerRef.current.active
            ? tiltTargets(
                  rects.map((r) => ({ id: r.id, x: r.center.x, y: r.center.y })),
                  pointerRef.current.cx,
                  pointerRef.current.cy,
                  TILT
              )
            : new Map<string, TiltTarget>(rects.map((r) => [r.id, REST_TILT]));
        for (const r of rects) {
            const cur =
                tiltRef.current.get(r.id) ?? { rx: 0, vrx: 0, ry: 0, vry: 0, z: 0, vz: 0 };
            const tg = targets.get(r.id) ?? REST_TILT;
            const ax = springStep(cur.rx, cur.vrx, tg.rx, SPRING.k, SPRING.damp);
            const ay = springStep(cur.ry, cur.vry, tg.ry, SPRING.k, SPRING.damp);
            const az = springStep(cur.z, cur.vz, tg.z, SPRING.k, SPRING.damp);
            tiltRef.current.set(r.id, {
                rx: ax.pos,
                vrx: ax.vel,
                ry: ay.pos,
                vry: ay.vel,
                z: az.pos,
                vz: az.vel,
            });
            const el = elsRef.current.get(r.id);
            if (el) {
                const moving =
                    Math.abs(ax.pos) > 0.05 || Math.abs(ay.pos) > 0.05 || Math.abs(az.pos) > 0.05;
                el.style.transform = moving
                    ? `rotateX(${ax.pos.toFixed(2)}deg) rotateY(${ay.pos.toFixed(2)}deg) translateZ(${az.pos.toFixed(2)}px)`
                    : '';
                // Shadow falls opposite the tilt direction; blur grows with
                // lift. The nearest icon's specular ring rides on top (the
                // ring attr is owned by React, the shadow by this loop).
                const ring = el.hasAttribute('data-dock-glow')
                    ? ', 0 0 0 2px var(--fs-spec-glow)'
                    : '';
                el.style.boxShadow = moving
                    ? `${((-ay.pos / TILT.maxTilt) * TILT.shadow).toFixed(2)}px ${((ax.pos / TILT.maxTilt) * TILT.shadow).toFixed(2)}px ${(10 + az.pos * 2).toFixed(1)}px rgb(0 0 0 / 0.35)${ring}`
                    : ring
                      ? '0 0 0 2px var(--fs-spec-glow)'
                      : '';
                const sheen = sheenRef.current.get(r.id);
                if (sheen) {
                    if (moving) {
                        sheen.style.background = `radial-gradient(circle at ${tg.hx.toFixed(0)}% ${tg.hy.toFixed(0)}%, var(--fs-specular) 0%, transparent 65%)`;
                        sheen.style.opacity = (az.pos / TILT.maxLift).toFixed(2);
                    } else {
                        sheen.style.background = '';
                        sheen.style.opacity = '0';
                    }
                }
            }
        }
        if (!settled()) {
            startLoop();
        } else if (!pointerRef.current.active) {
            // At rest with no pointer: snap the sub-pixel residual to exact
            // zero so transforms clear instead of lingering.
            for (const r of rects) {
                tiltRef.current.set(r.id, { rx: 0, vrx: 0, ry: 0, vry: 0, z: 0, vz: 0 });
                const el = elsRef.current.get(r.id);
                if (el) {
                    el.style.transform = '';
                    el.style.boxShadow = '';
                }
                const sheen = sheenRef.current.get(r.id);
                if (sheen) {
                    sheen.style.background = '';
                    sheen.style.opacity = '0';
                }
            }
        }
    };

    function startLoop(): void {
        if (loopRef.current === null) loopRef.current = requestAnimationFrame(tick);
    }

    const onPointerMove = (e: React.MouseEvent): void => {
        const rect = asideRef.current?.getBoundingClientRect();
        pointerRef.current = {
            cx: e.clientX,
            cy: e.clientY,
            localY: e.clientY - (rect?.top ?? 0),
            active: true,
        };
        const rects = rectsRef.current ?? measure();
        setGlowId(nearestIcon(rects, e.clientX, e.clientY, TILT.radius));
        startLoop();
    };

    const onPointerLeave = (): void => {
        pointerRef.current.active = false;
        setGlowId(null);
        startLoop();
    };

    // Flyout (D2): 300ms dwell on a module/group icon opens the glass menu
    // panel; leaving icon before that cancels, leaving rail/flyout closes.
    const [flyout, setFlyout] = useState<{
        anchorRect: { top: number; right: number };
        target: FlyoutTarget;
    } | null>(null);
    const hoverTimer = useRef<number | null>(null);
    const leaveTimer = useRef<number | null>(null);
    // Unmount cleanup: pending spring frames/dwell timers must not fire after
    // the rail is torn down (logout / Main unmount).
    useEffect(
        () => () => {
            if (loopRef.current !== null) cancelAnimationFrame(loopRef.current);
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
            // Keyboard parity (a11y): the halo lights without displacement.
            setGlowId(id);
            const entry = flatEntries.find((en) => en.id === id);
            const target = entry ? flyoutTargetOf(entry) : null;
            if (target && el) onIconHover(target, el);
        }
    };

    const onFocusOut = (e: React.FocusEvent): void => {
        const next = e.relatedTarget as HTMLElement | null;
        // The flyout portals to body: focus moving into it must not close it.
        if (next?.closest('[data-dock-rail], [data-dock-flyout]')) return;
        setGlowId(null);
        clearHover();
        // A keyboard-opened flyout must not linger once focus leaves the rail.
        closeFlyout();
    };

    // When the flyout closes, clear the portal host: React's commit may
    // leave the portaled node behind in some environments (happy-dom).
    useEffect(() => {
        if (!flyout && portalHostRef.current && portalHostRef.current.childElementCount > 0) {
            portalHostRef.current.innerHTML = '';
        }
    }, [flyout]);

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
    const readout = glowId
        ? (labelOf.get(glowId) ?? 'Fusion')
        : activeTab
          ? activeTab.title
          : 'Fusion';

    // Ring/gradient visual per icon (spec D10): one specular ring on the
    // nearest icon, gradient fill on the active tab's icon. Tilt, shadow and
    // sheen are owned by the spring loop, never by these styles.
    const ACTIVE_GRADIENT =
        'linear-gradient(135deg, var(--fs-rail-accent-from), var(--fs-rail-accent-to))';
    const visualOf = (
        id: string
    ): { style: React.CSSProperties; glow: boolean; active: boolean } => {
        const glow = glowId === id;
        const active = filledId !== null && id === filledId;
        const style: React.CSSProperties = {};
        if (glow) style.boxShadow = '0 0 0 2px var(--fs-spec-glow)';
        if (active) {
            style.background = ACTIVE_GRADIENT;
            style.color = 'var(--fs-rail-icon-active)';
        }
        return { style, glow, active };
    };

    return (
        <aside
            ref={asideRef}
            data-dock-rail
            className="hidden h-[calc(100%-1rem)] w-32 shrink-0 flex-col rounded-full border border-white/5 bg-rail-bg shadow-overlay my-2 ml-2 md:flex"
            onMouseMove={onPointerMove}
            onMouseLeave={() => {
                onPointerLeave();
                deferredClose();
            }}
            onFocus={onFocusIn}
            onBlur={onFocusOut}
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
            {/* Zone 2: icon zone — four sections, internal scroll (D4).
                Scroll invalidates the rect cache and the stale halo. */}
            <nav
                ref={navRef}
                data-dock-scroll
                style={{ perspective: '600px' }}
                className="dock-scroll min-h-0 flex-1 overflow-y-auto py-1"
                aria-label={t('模块导航', 'Module navigation')}
                onScroll={() => {
                    rectsRef.current = null;
                    closeFlyout();
                    setGlowId(null);
                    startLoop();
                }}
            >
                {sectionBlocks.map((block) => (
                    <div key={block.section}>
                        <DockSep section={block.section} />
                        {block.entries.map((entry) => {
                            if (entry.kind === 'group') {
                                const GroupIcon = iconFor(entry.first);
                                const v = visualOf(entry.id);
                                const active =
                                    v.active ||
                                    (filledId !== null &&
                                        entry.members.some((mm) => mm.id === filledId));
                                const style: React.CSSProperties = active
                                    ? {
                                          ...v.style,
                                          background: ACTIVE_GRADIENT,
                                          color: 'var(--fs-rail-icon-active)',
                                      }
                                    : v.style;
                                return (
                                    <button
                                        key={entry.id}
                                        type="button"
                                        data-dock-icon={entry.id}
                                        data-dock-glow={v.glow ? 'true' : undefined}
                                        data-dock-active={active ? 'true' : undefined}
                                        aria-label={entry.label}
                                        title={entry.label}
                                        onClick={() => openModule(entry.first)}
                                        onMouseEnter={(e) =>
                                            onIconHover(flyoutTargetOf(entry)!, e.currentTarget)
                                        }
                                        style={style}
                                        className="group relative mx-auto my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon transition-colors duration-150 hover:bg-white/10"
                                    >
                                        <span
                                            data-dock-sheen
                                            aria-hidden
                                            className="pointer-events-none absolute inset-0 rounded-xl opacity-0"
                                        />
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
                                        style={visualOf(entry.id).style}
                                        className="relative mx-auto my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon opacity-40 hover:opacity-80"
                                    >
                                        <span
                                            data-dock-sheen
                                            aria-hidden
                                            className="pointer-events-none absolute inset-0 rounded-xl opacity-0"
                                        />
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
                                    glow={glowId === entry.id}
                                    active={filledId === entry.id}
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
            {flyout
                ? createPortal(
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
                      />,
                      portalHostRef.current ?? document.body
                  )
                : null}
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
    glow,
    active,
    onHoverEnter,
    onHoverLeave,
}: {
    m: { id: string; icon?: string };
    label: string;
    unreachableIds: Set<string>;
    notifItems: { id: string; moduleId: string; kind: string }[];
    readIds: Set<string>;
    onOpen(m: { id: string }): void;
    glow: boolean;
    active: boolean;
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
    const style: React.CSSProperties = {};
    if (glow) style.boxShadow = '0 0 0 2px var(--fs-spec-glow)';
    if (active) {
        style.background =
            'linear-gradient(135deg, var(--fs-rail-accent-from), var(--fs-rail-accent-to))';
        style.color = 'var(--fs-rail-icon-active)';
    }
    return (
        <button
            type="button"
            data-dock-icon={m.id}
            data-dock-glow={glow ? 'true' : undefined}
            data-dock-active={active ? 'true' : undefined}
            aria-label={label}
            title={tooltip}
            style={style}
            onClick={() => onOpen(m)}
            onMouseEnter={onHoverEnter}
            onMouseLeave={onHoverLeave}
            className="group relative mx-auto my-1 flex h-10 w-10 items-center justify-center rounded-xl text-rail-icon transition-colors duration-150 hover:bg-white/10 hover:text-rail-icon-active"
        >
            <span
                data-dock-sheen
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-xl opacity-0"
            />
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
