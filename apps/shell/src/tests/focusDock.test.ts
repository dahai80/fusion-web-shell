import { describe, expect, it } from 'bun:test';
import { type IconRect, applyDof, nearestIcon } from '../lib/focusDock';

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

describe('applyDof', () => {
    const ids = ['a', 'b', 'c'];
    it('pointer mode: focus brightens, siblings blur/shrink/dim', () => {
        const m = applyDof('pointer', 'b', ids);
        expect(m.get('b')).toEqual({ blur: 0, opacity: 1, scale: 1.06, bright: 1.15 });
        expect(m.get('a')).toEqual({ blur: 1.5, opacity: 0.55, scale: 0.94, bright: 1 });
        expect(m.get('c')).toEqual({ blur: 1.5, opacity: 0.55, scale: 0.94, bright: 1 });
    });
    it('keyboard mode: never blurs, only lifts the focused icon', () => {
        const m = applyDof('keyboard', 'a', ids);
        expect(m.get('a')).toEqual({ blur: 0, opacity: 1, scale: 1.06, bright: 1.15 });
        expect(m.get('b')).toEqual({ blur: 0, opacity: 1, scale: 1, bright: 1 });
    });
    it('idle mode: everything neutral', () => {
        const m = applyDof('idle', null, ids);
        for (const id of ids) {
            expect(m.get(id)).toEqual({ blur: 0, opacity: 1, scale: 1, bright: 1 });
        }
    });
});
