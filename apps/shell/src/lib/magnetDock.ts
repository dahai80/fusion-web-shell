/** Magnetic dock physics (spec D9): pointer-attracted icon displacement
 *  with a snap radius, per-icon displacement cap, a minimum safe gap so
 *  icons never overlap, and a damped spring for rebound. Pure helpers so
 *  the interaction stays unit-testable; the rail drives them from a rAF
 *  loop that writes transforms straight to the DOM. */

export interface MagnetCenter {
    id: string;
    x: number;
    y: number;
}

export interface MagnetParams {
    /** Snap radius in px; beyond this an icon feels no pull. */
    radius: number;
    /** Displacement cap in px per icon. */
    cap: number;
    /** Minimum projected-center spacing in px (icons never overlap). */
    minGap: number;
}

export interface MagnetOffset {
    dx: number;
    dy: number;
}

/** Cosine falloff: 1 at zero distance, 0 at the snap radius. */
function falloff(dist: number, radius: number): number {
    return (Math.cos((Math.PI * dist) / radius) + 1) / 2;
}

/** Compute per-icon displacement targets toward the pointer. Icons farther
 *  than `radius` stay put; displacement magnitude is capped at `cap`; the
 *  vertical stack is then clamped top-down so adjacent projected centers
 *  keep `minGap` (the safety constraint overrides the cap). */
export function magneticTargets(
    items: MagnetCenter[],
    px: number,
    py: number,
    params: MagnetParams
): Map<string, MagnetOffset> {
    const out = new Map<string, MagnetOffset>();
    for (const c of items) {
        const dx = px - c.x;
        const dy = py - c.y;
        const d = Math.hypot(dx, dy);
        if (d === 0 || d >= params.radius) {
            out.set(c.id, { dx: 0, dy: 0 });
            continue;
        }
        const pull = params.cap * falloff(d, params.radius);
        out.set(c.id, { dx: (dx / d) * pull, dy: (dy / d) * pull });
    }
    // Safety pass, top-down: the projected center of each icon must sit at
    // least minGap below the previous one.
    const sorted = [...items].sort((a, b) => a.y - b.y);
    let floor = Number.NEGATIVE_INFINITY;
    for (const c of sorted) {
        const v = out.get(c.id);
        if (!v) continue;
        const y = c.y + v.dy;
        // 1e-9 guard: float dust from the trig falloff must not read as a
        // sub-pixel overlap.
        if (y < floor - 1e-9) {
            v.dy = floor - c.y;
        }
        floor = Math.max(floor, c.y + v.dy + params.minGap);
    }
    return out;
}

/** One semi-implicit Euler spring step (frame-normalized): returns the new
 *  position/velocity. k=0.16, damp=0.72 gives a lightly damped rebound. */
export function springStep(
    pos: number,
    vel: number,
    target: number,
    k: number,
    damp: number
): { pos: number; vel: number } {
    const nextVel = (vel + (target - pos) * k) * damp;
    return { pos: pos + nextVel, vel: nextVel };
}
