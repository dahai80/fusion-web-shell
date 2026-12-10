import { describe, expect, it } from 'bun:test';
import { type IconRect, nearestIcon } from '../lib/focusDock';

const rect = (id: string, x: number, y: number): IconRect => ({
    id,
    center: { x, y },
    half: 20,
});

describe('nearestIcon', () => {
    const rects = [rect('a', 32, 100), rect('b', 32, 160), rect('c', 32, 220)];
    it('picks the icon whose center is closest to the pointer', () => {
        expect(nearestIcon(rects, 32, 150)).toBe('b');
        expect(nearestIcon(rects, 34, 210)).toBe('c');
    });
    it('returns null beyond the snap threshold', () => {
        expect(nearestIcon(rects, 200, 150)).toBeNull();
    });
    it('returns null for an empty rail', () => {
        expect(nearestIcon([], 32, 100)).toBeNull();
    });
});
