import { describe, expect, it } from 'bun:test';
import { magneticTargets, springStep } from '../lib/magnetDock';

const centers = (ys: number[]): { id: string; x: number; y: number }[] =>
    ys.map((y, i) => ({ id: `icon-${i}`, x: 28, y }));

describe('magneticTargets', () => {
    it('pulls the nearest icon toward the pointer within the radius', () => {
        const t = magneticTargets(centers([100]), 28, 110, {
            radius: 88,
            cap: 10,
            minGap: 44,
        });
        const v = t.get('icon-0');
        expect(v?.dy).toBeGreaterThan(0);
        expect(v?.dy).toBeLessThanOrEqual(10);
        expect(v?.dx).toBe(0);
    });

    it('emits zero displacement beyond the snap radius', () => {
        const t = magneticTargets(centers([100]), 28, 300, {
            radius: 88,
            cap: 10,
            minGap: 44,
        });
        expect(t.get('icon-0')?.dy).toBe(0);
        expect(t.get('icon-0')?.dx).toBe(0);
    });

    it('caps displacement at cap even at zero distance falloff peak', () => {
        const t = magneticTargets(centers([100]), 28, 100, {
            radius: 88,
            cap: 10,
            minGap: 44,
        });
        expect(Math.abs(t.get('icon-0')?.dy ?? 99)).toBeLessThanOrEqual(10);
    });

    it('never lets adjacent icons overlap: projected centers keep minGap', () => {
        // pointer between two icons pulls them toward each other; pitch 48
        const ys = [100, 148, 196];
        const t = magneticTargets(centers(ys), 28, 124, {
            radius: 88,
            cap: 10,
            minGap: 44,
        });
        const moved = ys.map((y, i) => {
            const v = t.get(`icon-${i}`);
            if (!v) throw new Error('missing target');
            return y + v.dy;
        });
        for (let i = 1; i < moved.length; i++) {
            const prev = moved[i - 1];
            const cur = moved[i];
            if (prev === undefined || cur === undefined) throw new Error('missing moved');
            // 1e-6 slack: FP dust from the falloff trig, sub-pixel either way
            expect(cur - prev).toBeGreaterThanOrEqual(44 - 1e-6);
        }
    });

    it('propagates the safety push-down through the whole stack', () => {
        // tight pitch (40) below minGap: any attraction must keep 44 apart
        const ys = [100, 140, 180];
        const t = magneticTargets(centers(ys), 28, 150, {
            radius: 88,
            cap: 10,
            minGap: 44,
        });
        const moved = ys.map((y, i) => {
            const v = t.get(`icon-${i}`);
            if (!v) throw new Error('missing target');
            return y + v.dy;
        });
        for (let i = 1; i < moved.length; i++) {
            const prev = moved[i - 1];
            const cur = moved[i];
            if (prev === undefined || cur === undefined) throw new Error('missing moved');
            expect(cur - prev).toBeGreaterThanOrEqual(44);
        }
    });
});

describe('springStep', () => {
    it('converges to the target and settles (velocity dies out)', () => {
        let pos = 0;
        let vel = 0;
        for (let i = 0; i < 200; i++) {
            ({ pos, vel } = springStep(pos, vel, 10, 0.16, 0.72));
        }
        expect(Math.abs(pos - 10)).toBeLessThan(0.01);
        expect(Math.abs(vel)).toBeLessThan(0.01);
    });

    it('returns to rest after the target drops back to zero', () => {
        let pos = 0;
        let vel = 0;
        for (let i = 0; i < 100; i++) {
            ({ pos, vel } = springStep(pos, vel, 10, 0.16, 0.72));
        }
        for (let i = 0; i < 200; i++) {
            ({ pos, vel } = springStep(pos, vel, 0, 0.16, 0.72));
        }
        expect(Math.abs(pos)).toBeLessThan(0.01);
    });

    it('damped rebound: may overshoot slightly but never diverges', () => {
        let pos = 0;
        let vel = 0;
        let max = 0;
        for (let i = 0; i < 60; i++) {
            ({ pos, vel } = springStep(pos, vel, 10, 0.16, 0.72));
            max = Math.max(max, pos);
        }
        expect(max).toBeGreaterThanOrEqual(10);
        expect(max).toBeLessThan(13);
    });
});
