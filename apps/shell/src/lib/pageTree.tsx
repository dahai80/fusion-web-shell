import { isPageActive } from '@/lib/sidebarTree';
import { t } from '@/stores/lang';
import type { ModuleManifest, ModulePage } from '@/types/manifest';
import { useState } from 'react';

/** Sidebar type scale (issue #53, retooled by #99/MT-2): 32px rows with a
 *  16px lucide icon, rounded-lg hover surface, active = brand left bar +
 *  brand/10 fill; section headers are 11px uppercase (12px zh) muted labels.
 *  Lives here so page-level rows and the host chrome share one source. */
export const TYPE_SCALE = {
    brand: 'font-serif text-lg font-normal text-text-primary',
    iconBtn: 'rounded p-1 text-xs text-text-muted hover:bg-bg-muted',
    sectionZh: 'px-2 pb-1 text-xs text-text-muted',
    sectionEn: 'px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-text-muted',
    l1: 'text-sm',
    l1Idle: 'text-text-primary',
    l1Active: 'text-brand',
    l2: 'text-[13px] hover:bg-bg-muted hover:text-text-primary',
    l2Idle: 'text-text-secondary',
    l2Active: 'text-brand hover:text-brand',
    affix: 'text-xs text-text-muted hover:bg-bg-muted hover:text-brand',
} as const;

/** Issue #153: partition a module's pages into dev and prod layers. Pages
 *  without a layer tag count as dev — when the serving chain strips `layer`
 *  the module renders one flat list (honest degradation, upstream gw#660). */
export function splitPageLayers(pages: ModulePage[]): {
    dev: ModulePage[];
    prod: ModulePage[];
} {
    return {
        dev: pages.filter((p) => p.layer !== 'prod'),
        prod: pages.filter((p) => p.layer === 'prod'),
    };
}

/** Issue #213: three-tier entry model. When any page carries `tier` or
 *  `landmark`, the module switches from the flat page list to Tier-1
 *  landmarks: `tier: 'settings'` pages leave the sidebar (command palette
 *  still indexes them) and the rest fold under their landmark in
 *  first-occurrence order. Absent fields on every page -> null, the caller
 *  keeps today's flat rendering (honest degradation, same pattern as
 *  splitPageLayers). */
export function splitLandmarks(
    pages: ModulePage[]
): { loose: ModulePage[]; groups: { name: string; pages: ModulePage[] }[] } | null {
    if (!pages.some((p) => p.tier === 'settings' || p.landmark)) return null;
    const loose: ModulePage[] = [];
    const groups: { name: string; pages: ModulePage[] }[] = [];
    const byName = new Map<string, { name: string; pages: ModulePage[] }>();
    for (const p of pages) {
        if (p.tier === 'settings') continue;
        const name = p.landmark ?? '';
        if (!name) {
            loose.push(p);
            continue;
        }
        let g = byName.get(name);
        if (!g) {
            g = { name, pages: [] };
            byName.set(name, g);
            groups.push(g);
        }
        g.pages.push(p);
    }
    return { loose, groups };
}

/** Issue #213 Tier-1 landmark row: click opens the landmark's default route
 *  (first primary page) and folds out the remaining pages as tabs; chevron
 *  toggles the folded list without navigating. Label is the manifest
 *  `landmark` string, rendered verbatim. */
export function LandmarkRow({
    m,
    name,
    pages,
    lang,
    activeTab,
    onOpen,
}: {
    m: ModuleManifest;
    name: string;
    pages: ModulePage[];
    lang: 'zh' | 'en';
    activeTab: { id: string; manifestId: string; route?: string } | null;
    onOpen(manifest: ModuleManifest, route?: string, pageTitle?: string): void;
}) {
    const [foldedOpen, setFoldedOpen] = useState(false);
    const first = pages[0];
    const active = pages.some((p) => isPageActive(activeTab, m.id, p.route));
    if (!first) return null;
    const pageTitle = lang === 'en' && first.title_en ? first.title_en : first.title;
    return (
        <div>
            <div
                className={`flex h-8 items-center rounded-lg pr-0.5 ${active ? 'bg-brand/10' : 'hover:bg-bg-muted'}`}
            >
                <button
                    type="button"
                    onClick={() => {
                        onOpen(m, first.route, pageTitle);
                        setFoldedOpen(true);
                    }}
                    className={`flex min-w-0 flex-1 items-center rounded-lg pl-4 pr-2 text-left ${TYPE_SCALE.l2} ${active ? TYPE_SCALE.l2Active : TYPE_SCALE.l2Idle}`}
                >
                    <span className="truncate">{name}</span>
                </button>
                {pages.length > 1 ? (
                    <button
                        type="button"
                        aria-expanded={foldedOpen}
                        aria-label={`${t('展开折叠页', 'Expand folded pages')}: ${name}`}
                        onClick={() => setFoldedOpen((v) => !v)}
                        className={`ml-0.5 shrink-0 rounded p-1 ${TYPE_SCALE.affix} ${foldedOpen ? 'rotate-90' : ''}`}
                    >
                        ▸
                    </button>
                ) : null}
            </div>
            {foldedOpen
                ? pages.map((page) => (
                      <PageRow
                          key={`${m.id}:${page.route}`}
                          m={m}
                          page={page}
                          lang={lang}
                          activeTab={activeTab}
                          onOpen={onOpen}
                      />
                  ))
                : null}
        </div>
    );
}

/** L2 page row inside a module menu: deep-links `${entry}#${route}` (#24). */
export function PageRow({
    m,
    page,
    lang,
    activeTab,
    onOpen,
}: {
    m: ModuleManifest;
    page: { route: string; title: string; title_en?: string };
    lang: 'zh' | 'en';
    activeTab: { id: string; manifestId: string; route?: string } | null;
    onOpen(manifest: ModuleManifest, route?: string, pageTitle?: string): void;
}) {
    const pageTitle = lang === 'en' && page.title_en ? page.title_en : page.title;
    const pageActive = isPageActive(activeTab, m.id, page.route);
    return (
        <button
            type="button"
            onClick={() => onOpen(m, page.route, pageTitle)}
            className={`flex h-8 min-w-0 items-center rounded-lg pl-8 pr-2 text-left ${TYPE_SCALE.l2} ${pageActive ? TYPE_SCALE.l2Active : TYPE_SCALE.l2Idle}`}
        >
            <span className="truncate">{pageTitle}</span>
        </button>
    );
}
