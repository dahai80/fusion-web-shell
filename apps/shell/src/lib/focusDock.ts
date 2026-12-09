/** Focus dock rail geometry + depth-of-field state (macOS pass, spec §2).
 *  Pure helpers so the bracket snap and DOF classes stay unit-testable. */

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

export interface DofStyle {
    blur: number;
    opacity: number;
    scale: number;
    bright: number;
}

const FOCUS: DofStyle = { blur: 0, opacity: 1, scale: 1.06, bright: 1.15 };
const DEFUSED: DofStyle = { blur: 1.5, opacity: 0.55, scale: 0.94, bright: 1 };
const NEUTRAL: DofStyle = { blur: 0, opacity: 1, scale: 1, bright: 1 };

/** Depth-of-field table per interaction mode (spec §2):
 *  pointer = full DOF, keyboard = no blur (a11y), idle = all neutral. */
export function applyDof(
    mode: 'pointer' | 'keyboard' | 'idle',
    focusId: string | null,
    ids: string[]
): Map<string, DofStyle> {
    const out = new Map<string, DofStyle>();
    for (const id of ids) {
        if (mode === 'idle' || focusId === null) out.set(id, NEUTRAL);
        else if (id === focusId) out.set(id, FOCUS);
        else out.set(id, mode === 'keyboard' ? NEUTRAL : DEFUSED);
    }
    return out;
}
