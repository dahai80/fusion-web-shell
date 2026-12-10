/** Focus dock rail geometry (spec D9): icon measurement + nearest lookup.
 *  Pure helpers so the magnetic dock stays unit-testable. */

export interface IconRect {
    id: string;
    center: { x: number; y: number };
    half: number;
}

/** Measure every dock icon inside the icon zone. Rects are cached by the
 *  caller and invalidated on scroll/resize; happy-dom stubs the rects. */
export function measureIcons(container: HTMLElement): IconRect[] {
    const out: IconRect[] = [];
    for (const el of container.querySelectorAll<HTMLElement>('[data-dock-icon]')) {
        const id = el.getAttribute('data-dock-icon');
        if (!id) continue;
        const r = el.getBoundingClientRect();
        out.push({
            id,
            center: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
            half: r.width / 2,
        });
    }
    console.log('[focusDock] measured icons', out.length);
    return out;
}

/** Euclidean-nearest icon center within `threshold` px, else null. */
export function nearestIcon(
    rects: IconRect[],
    x: number,
    y: number,
    threshold = 24
): string | null {
    let best: string | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const r of rects) {
        const dx = r.center.x - x;
        const dy = r.center.y - y;
        const d = Math.hypot(dx, dy);
        if (d < bestDist) {
            bestDist = d;
            best = r.id;
        }
    }
    if (best === null || bestDist > threshold) return null;
    return best;
}
