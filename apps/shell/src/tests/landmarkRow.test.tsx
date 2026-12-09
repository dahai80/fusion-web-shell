import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { LandmarkRow } from '../components/Sidebar';
import type { ModuleManifest, ModulePage } from '../types/manifest';

const m: ModuleManifest = {
    id: 'fusion-agent-studio',
    title: 'AI Agent',
    path: '/shell/fusion-agent-studio/',
    entry: '/shell/fusion-agent-studio/',
    devices: ['desktop'],
    category: 'core',
};

const pages: ModulePage[] = [
    { route: '/', title: 'Workflows', landmark: 'Build' },
    { route: '/canvas', title: 'Canvas', landmark: 'Build' },
];

describe('LandmarkRow render (issue #213 Tier-1)', () => {
    it('renders the landmark label + fold chevron, folded pages hidden until expanded', () => {
        const html = renderToStaticMarkup(
            <LandmarkRow
                m={m}
                name="Build"
                pages={pages}
                lang="en"
                activeTab={null}
                onOpen={() => {}}
            />
        );
        expect(html).toContain('Build');
        expect(html).toContain('aria-expanded="false"');
        // Default route reachable via the row button title chain; folded page
        // titles stay out of the markup until the chevron opens.
        expect(html).not.toContain('Canvas');
    });

    it('single-page landmark renders no chevron', () => {
        const html = renderToStaticMarkup(
            <LandmarkRow
                m={m}
                name="Results"
                pages={[pages[0]!]}
                lang="en"
                activeTab={null}
                onOpen={() => {}}
            />
        );
        expect(html).toContain('Results');
        expect(html).not.toContain('aria-expanded');
    });
});
