import { describe, expect, it } from 'bun:test';
import { splitLandmarks } from '../components/Sidebar';
import type { ModulePage } from '../types/manifest';

const page = (route: string, extra?: Partial<ModulePage>): ModulePage => ({
    route,
    title: route,
    ...extra,
});

describe('splitLandmarks (issue #213 three-tier entries)', () => {
    it('returns null when no page carries tier/landmark (honest degradation)', () => {
        const flat = [page('/'), page('/runs'), page('/team', { layer: 'prod' })];
        expect(splitLandmarks(flat)).toBeNull();
        expect(splitLandmarks([])).toBeNull();
    });

    it('activates the landmark model on tier alone', () => {
        const res = splitLandmarks([page('/'), page('/apikeys', { tier: 'settings' })]);
        expect(res).not.toBeNull();
        expect(res?.groups).toHaveLength(0);
        expect(res?.loose.map((p) => p.route)).toEqual(['/']);
    });

    it('hides settings-tier pages and groups the rest in first-occurrence order', () => {
        const res = splitLandmarks([
            page('/home', { landmark: 'Home' }),
            page('/apikeys', { tier: 'settings' }),
            page('/workflows', { landmark: 'Build' }),
            page('/canvas', { landmark: 'Build' }),
            page('/runs', { landmark: 'Results' }),
            page('/hooks', { tier: 'settings' }),
            page('/team', { landmark: 'Build' }),
        ]);
        expect(res?.groups.map((g) => g.name)).toEqual(['Home', 'Build', 'Results']);
        expect(res?.groups[1]?.pages.map((p) => p.route)).toEqual([
            '/workflows',
            '/canvas',
            '/team',
        ]);
        expect(res?.loose).toHaveLength(0);
    });

    it('keeps primary pages without a landmark loose (flat above landmarks)', () => {
        const res = splitLandmarks([page('/dashboard'), page('/workflows', { landmark: 'Build' })]);
        expect(res?.loose.map((p) => p.route)).toEqual(['/dashboard']);
    });

    it('first page in a landmark is its default route', () => {
        const res = splitLandmarks([
            page('/delegate', { landmark: 'Run' }),
            page('/voice', { landmark: 'Run' }),
        ]);
        expect(res?.groups[0]?.pages[0]?.route).toBe('/delegate');
    });
});
