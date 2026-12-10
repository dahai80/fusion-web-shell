import { splitLandmarks, splitPageLayers } from '@/lib/pageTree';
import { t, useLang } from '@/stores/lang';
import { moduleTitle } from '@/stores/manifests';
import type { ModuleManifest, ModulePage } from '@/types/manifest';
import { useEffect, useRef, useState } from 'react';

/** Clamp the flyout's top so the panel bottom stays inside the viewport
 *  (8px margin) and the panel never rises above 8px from the top. When the
 *  panel height is not yet measured (0), fall back to the legacy 360px
 *  estimate so the first frame is already sane. */
export function clampFlyoutTop(anchorTop: number, panelH: number, viewportH: number): number {
    const budget = panelH > 0 ? panelH : 360;
    return Math.max(8, Math.min(anchorTop - 4, viewportH - budget - 8));
}

/** Hover/focus flyout target: a single module or a whole group (D2). */
export type FlyoutTarget =
    | { kind: 'module'; m: ModuleManifest }
    | { kind: 'group'; id: string; title: string; members: ModuleManifest[] };

interface Props {
    anchorRect: { top: number; right: number };
    target: FlyoutTarget;
    onOpenPage(m: ModuleManifest, page: ModulePage): void;
    onOpenModule(m: ModuleManifest): void;
    onOpenNewInstance(m: ModuleManifest): void;
    /** Pointer entered the flyout — cancel the rail's deferred close. */
    onHoverResume(): void;
    onClose(): void;
}

/** Pages a flyout shows: settings-tier pages stay out (command palette
 *  still indexes them, same rule as the sidebar, issue #213). */
function flyoutPages(m: ModuleManifest): ModulePage[] {
    return (m.pages ?? []).filter((p) => p.tier !== 'settings');
}

/** One page entry button. */
function FlyoutItem({
    m,
    page,
    onOpenPage,
    indented,
}: {
    m: ModuleManifest;
    page: ModulePage;
    onOpenPage(m: ModuleManifest, page: ModulePage): void;
    indented?: boolean;
}) {
    const lang = useLang((l) => l.lang);
    const label = lang === 'en' && page.title_en ? page.title_en : page.title;
    return (
        <button
            type="button"
            data-dock-flyout-item
            data-route={page.route}
            onClick={() => onOpenPage(m, page)}
            className={`flex h-7 w-full items-center rounded-md px-2 text-left text-[13px] text-text-secondary hover:bg-bg-muted hover:text-text-primary ${indented ? 'pl-5' : ''}`}
        >
            <span className="truncate">{label}</span>
        </button>
    );
}

/** Layered page list (D7): dev pages, then a separator row before prod. */
function LayeredPages({
    m,
    pages,
    onOpenPage,
    indented,
}: {
    m: ModuleManifest;
    pages: ModulePage[];
    onOpenPage(m: ModuleManifest, page: ModulePage): void;
    indented?: boolean;
}) {
    const { dev, prod } = splitPageLayers(pages);
    return (
        <>
            {dev.map((p) => (
                <FlyoutItem
                    key={`${m.id}:${p.route}`}
                    m={m}
                    page={p}
                    onOpenPage={onOpenPage}
                    indented={indented}
                />
            ))}
            {prod.length > 0 ? (
                <div
                    className="flex h-6 items-center text-[10px] font-medium uppercase tracking-wider text-text-muted"
                    aria-hidden
                >
                    {t('生产层', 'Prod layer')}
                </div>
            ) : null}
            {prod.map((p) => (
                <FlyoutItem
                    key={`${m.id}:${p.route}`}
                    m={m}
                    page={p}
                    onOpenPage={onOpenPage}
                    indented={indented}
                />
            ))}
        </>
    );
}

/** One module's flyout body: landmark groups with titles (D7), or a flat
 *  layered list when the module declares no landmarks. */
function ModuleBody({
    m,
    onOpenPage,
    onOpenModule,
}: {
    m: ModuleManifest;
    onOpenPage(m: ModuleManifest, page: ModulePage): void;
    onOpenModule(m: ModuleManifest): void;
}) {
    const pages = flyoutPages(m);
    // Single-page (or pageless) module: just the default-route entry (D5).
    if (pages.length <= 1) {
        const single = pages[0];
        if (single) {
            return <FlyoutItem m={m} page={single} onOpenPage={onOpenPage} />;
        }
        return (
            <button
                type="button"
                data-dock-flyout-item
                onClick={() => onOpenModule(m)}
                className="flex h-7 w-full items-center rounded-md px-2 text-left text-[13px] text-text-secondary hover:bg-bg-muted hover:text-text-primary"
            >
                <span className="truncate">{moduleTitle(m)}</span>
            </button>
        );
    }
    const landmarks = splitLandmarks(pages);
    if (landmarks) {
        return (
            <>
                {landmarks.loose.map((p) => (
                    <FlyoutItem key={`${m.id}:${p.route}`} m={m} page={p} onOpenPage={onOpenPage} />
                ))}
                {landmarks.groups.map((g) => (
                    <div key={`${m.id}:${g.name}`}>
                        <div className="flex h-6 items-center px-2 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                            {g.name}
                        </div>
                        <LayeredPages m={m} pages={g.pages} onOpenPage={onOpenPage} indented />
                    </div>
                ))}
            </>
        );
    }
    return <LayeredPages m={m} pages={pages} onOpenPage={onOpenPage} />;
}

/**
 * Dock flyout (macOS pass, spec §2 / D2 / D5 / D7): glass menu panel that
 * pops right of the hovered dock icon after the rail's 300ms dwell, lists
 * landmark/layer page structure (single-page modules get just the default
 * route entry) and carries the 新开实例 multi-instance footer.
 */
export function DockFlyout({
    anchorRect,
    target,
    onOpenPage,
    onOpenModule,
    onOpenNewInstance,
    onHoverResume,
    onClose,
}: Props) {
    // Measure the rendered panel so the clamp uses its real height (the old
    // innerHeight - 360 guess let tall panels spill off-screen); re-measure
    // on window resize while open. The rail keys this component by target,
    // so a new target remounts and re-measures.
    const panelRef = useRef<HTMLDivElement | null>(null);
    const [panelH, setPanelH] = useState(0);
    useEffect(() => {
        const measure = (): void => {
            const h = panelRef.current?.offsetHeight ?? 0;
            if (h > 0) setPanelH(h);
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, []);
    const top = clampFlyoutTop(anchorRect.top, panelH, window.innerHeight);
    return (
        <div
            ref={panelRef}
            data-dock-flyout
            className="fs-elev-2 fixed z-dropdown max-h-[80vh] w-56 overflow-y-auto rounded-xl border border-border bg-glass p-1 backdrop-blur-xl"
            style={{ left: anchorRect.right + 8, top }}
            onMouseEnter={onHoverResume}
            onMouseLeave={onClose}
        >
            {target.kind === 'module' ? (
                <>
                    <ModuleBody m={target.m} onOpenPage={onOpenPage} onOpenModule={onOpenModule} />
                    <div className="mt-1 border-t border-border pt-1">
                        <button
                            type="button"
                            data-dock-flyout-multi
                            onClick={() => onOpenNewInstance(target.m)}
                            className="flex h-7 w-full items-center rounded-md px-2 text-left text-xs text-text-muted hover:bg-bg-muted hover:text-text-primary"
                        >
                            {t('新开实例', 'Open new instance')}
                        </button>
                    </div>
                </>
            ) : (
                target.members.map((m) => (
                    <div key={m.id}>
                        <button
                            type="button"
                            data-dock-flyout-item
                            onClick={() => onOpenModule(m)}
                            className="flex h-7 w-full items-center rounded-md px-2 text-left text-[13px] font-medium text-text-primary hover:bg-bg-muted"
                        >
                            <span className="truncate">{moduleTitle(m)}</span>
                        </button>
                        {flyoutPages(m).length > 0 ? (
                            <LayeredPages
                                m={m}
                                pages={flyoutPages(m)}
                                onOpenPage={onOpenPage}
                                indented
                            />
                        ) : null}
                    </div>
                ))
            )}
        </div>
    );
}
