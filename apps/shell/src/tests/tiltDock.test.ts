import { describe, expect, it } from 'bun:test';
import { springStep, tiltTargets } from '../lib/tiltDock';

const centers = (pts: [number, number][]): { id: string; x: number; y: number }[] =>
    pts.map(([x, y], i) => ({ id: `icon-${i}`, x, y }));

const P = { radius: 96, maxTilt: 14, maxLift: 8, shadow: 6 };

describe('tiltTargets', () => {
    it('pointer right of icon: face turns right, shadow falls opposite', () => {
        const t = tiltTargets(centers([[28, 100]]), 48, 100, P).get('icon-0');
        if (!t) throw new Error('missing target');
        expect(t.ry).toBeGreaterThan(0);
        expect(t.ry).toBeLessThanOrEqual(14);
        expect(t.rx).toBe(-0);
        expect(t.sx).toBeLessThan(0);
        expect(t.sy).toBe(-0);
        expect(t.z).toBeGreaterThan(0);
        // specular sheen tracks the pointer side
        expect(t.hx).toBeGreaterThan(50);
        expect(t.hy).toBe(50);
    });

    it('pointer below icon: face tips down toward the pointer', () => {
        const t = tiltTargets(centers([[28, 100]]), 28, 140, P).get('icon-0');
        if (!t) throw new Error('missing target');
        expect(t.rx).toBeLessThan(0);
        expect(t.ry).toBe(0);
        expect(t.sy).toBeLessThan(0);
        expect(t.hy).toBeGreaterThan(50);
    });

    it('beyond radius everything rests: zero tilt, zero lift, centered sheen', () => {
        const t = tiltTargets(centers([[28, 100]]), 400, 400, P).get('icon-0');
        if (!t) throw new Error('missing target');
        expect(t.rx).toBe(0);
        expect(t.ry).toBe(0);
        expect(t.z).toBe(0);
        expect(t.sx).toBe(0);
        expect(t.sy).toBe(0);
        expect(t.hx).toBe(50);
        expect(t.hy).toBe(50);
    });

    it('clamps at the caps even at zero distance', () => {
        const t = tiltTargets(centers([[28, 100]]), 48, 100, P).get('icon-0');
        if (!t) throw new Error('missing target');
        expect(Math.abs(t.rx)).toBeLessThanOrEqual(14);
        expect(Math.abs(t.ry)).toBeLessThanOrEqual(14);
        expect(t.z).toBeLessThanOrEqual(8);
        expect(Math.abs(t.sx)).toBeLessThanOrEqual(6);
        expect(Math.abs(t.sy)).toBeLessThanOrEqual(6);
    });

    it('closer icon tilts and lifts more than a farther one (falloff)', () => {
        const t = tiltTargets(
            centers([
                [28, 100],
                [28, 160],
            ]),
            40,
            110,
            P
        );
        const near = t.get('icon-0');
        const far = t.get('icon-1');
        if (!near || !far) throw new Error('missing target');
        expect(Math.abs(near.ry)).toBeGreaterThan(Math.abs(far.ry));
        expect(near.z).toBeGreaterThan(far.z);
    });

    it('shadow moves opposite the tilt direction vector', () => {
        const t = tiltTargets(centers([[28, 100]]), 48, 120, P).get('icon-0');
        if (!t) throw new Error('missing target');
        expect(Math.sign(t.sx)).toBe(-Math.sign(t.ry));
        expect(Math.sign(t.sy)).toBe(Math.sign(t.rx));
    });
});

describe('springStep', () => {
    it('converges to the target and settles', () => {
        let pos = 0;
        let vel = 0;
        for (let i = 0; i < 200; i++) {
            ({ pos, vel } = springStep(pos, vel, 10, 0.18, 0.74));
        }
        expect(Math.abs(pos - 10)).toBeLessThan(0.01);
        expect(Math.abs(vel)).toBeLessThan(0.01);
    });

    it('returns to rest after the target drops back to zero', () => {
        let pos = 0;
        let vel = 0;
        for (let i = 0; i < 100; i++) {
            ({ pos, vel } = springStep(pos, vel, 10, 0.18, 0.74));
        }
        for (let i = 0; i < 200; i++) {
            ({ pos, vel } = springStep(pos, vel, 0, 0.18, 0.74));
        }
        expect(Math.abs(pos)).toBeLessThan(0.01);
    });
});
