/** 3D tilt dock physics (spec D10): pointer offset drives per-icon X/Y
 *  tilt, Z lift, an opposite-direction dynamic shadow, and a specular
 *  sheen position. Pure helpers so the interaction stays unit-testable;
 *  the rail drives them from a rAF loop that writes styles straight to
 *  the DOM. */

export interface TiltCenter {
    id: string;
    x: number;
    y: number;
}

export interface TiltParams {
    /** Response radius in px; beyond this an icon rests. */
    radius: number;
    /** Max tilt angle in degrees (per axis). */
    maxTilt: number;
    /** Max Z lift in px. */
    maxLift: number;
    /** Max dynamic shadow offset in px (opposite the tilt direction). */
    shadow: number;
}

export interface TiltTarget {
    /** X-axis rotation in degrees (negative tips the face downward). */
    rx: number;
    /** Y-axis rotation in degrees (positive turns the face right). */
    ry: number;
    /** Z lift in px. */
    z: number;
    /** Dynamic shadow X offset in px (opposite the tilt). */
    sx: number;
    /** Dynamic shadow Y offset in px (opposite the tilt). */
    sy: number;
    /** Specular sheen center X, percent (0-100). */
    hx: number;
    /** Specular sheen center Y, percent (0-100). */
    hy: number;
}

const REST: TiltTarget = { rx: 0, ry: 0, z: 0, sx: 0, sy: 0, hx: 50, hy: 50 };

/** Cosine falloff: 1 at zero distance, 0 at the response radius. */
function falloff(dist: number, radius: number): number {
    return (Math.cos((Math.PI * dist) / radius) + 1) / 2;
}

function clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
}

/** Compute per-icon tilt targets. Icons turn to face the pointer; the
 *  shadow offsets opposite the tilt direction; the sheen center tracks the
 *  pointer's side of the icon. Beyond the radius everything rests. */
export function tiltTargets(
    items: TiltCenter[],
    px: number,
    py: number,
    params: TiltParams
): Map<string, TiltTarget> {
    const out = new Map<string, TiltTarget>();
    for (const c of items) {
        const dx = px - c.x;
        const dy = py - c.y;
        const d = Math.hypot(dx, dy);
        if (d === 0) {
            // Dead center: full lift, no tilt, sheen centered.
            out.set(c.id, { rx: 0, ry: 0, z: params.maxLift, sx: 0, sy: 0, hx: 50, hy: 50 });
            continue;
        }
        if (d >= params.radius) {
            out.set(c.id, { ...REST });
            continue;
        }
        const f = falloff(d, params.radius);
        const ux = dx / d;
        const uy = dy / d;
        const ry = ux * params.maxTilt * f;
        const rx = -uy * params.maxTilt * f;
        const z = params.maxLift * f;
        const sx = -ux * params.shadow * f;
        const sy = -uy * params.shadow * f;
        const hx = clamp(50 + ux * 50 * f, 0, 100);
        const hy = clamp(50 + uy * 50 * f, 0, 100);
        out.set(c.id, { rx, ry, z, sx, sy, hx, hy });
    }
    return out;
}

/** One semi-implicit Euler spring step (frame-normalized). k=0.18,
 *  damp=0.74 gives a smooth, lightly damped follow. */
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
