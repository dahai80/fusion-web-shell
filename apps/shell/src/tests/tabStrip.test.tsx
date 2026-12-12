import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { TabStrip } from '../components/TabStrip';
import { useTabs } from '../stores/tabs';

afterEach(() => {
    document.body.innerHTML = '';
    useTabs.setState({ tabs: [], activeTabId: null });
});

async function renderLive(el: React.ReactElement): Promise<HTMLElement> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(el);
    for (let i = 0; i < 50 && !host.innerHTML; i++) {
        await new Promise((r) => setTimeout(r, 10));
    }
    return host;
}

describe('TabStrip capsule + glass (Task 9)', () => {
    it('active tab is a glass capsule; inactive tab is not', async () => {
        useTabs.setState({
            tabs: [
                {
                    id: 'tab1',
                    manifestId: 'm1',
                    title: '标签一',
                    status: 'active',
                    seq: 1,
                    src: null,
                    hasActiveTask: false,
                },
                {
                    id: 'tab2',
                    manifestId: 'm2',
                    title: '标签二',
                    status: 'hidden',
                    seq: 2,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab1',
        });
        await renderLive(<TabStrip />);
        const pills = [...document.querySelectorAll('[data-tab-pill]')];
        expect(pills.length).toBe(2);
        const active = pills.find((p) => p.getAttribute('data-tab-pill') === 'tab1');
        const inactive = pills.find((p) => p.getAttribute('data-tab-pill') === 'tab2');
        expect(active?.className).toContain('rounded-full');
        expect(active?.className).toContain('bg-glass');
        expect(inactive?.className).not.toContain('bg-glass');
    });

    it('strip is glass with backdrop blur (theme-agnostic class path)', async () => {
        useTabs.setState({
            tabs: [
                {
                    id: 'tab1',
                    manifestId: 'm1',
                    title: '标签一',
                    status: 'active',
                    seq: 1,
                    src: null,
                    hasActiveTask: false,
                },
            ],
            activeTabId: 'tab1',
        });
        await renderLive(<TabStrip />);
        const strip = document.querySelector('[data-tab-strip]');
        expect(strip).toBeTruthy();
        expect(strip?.className).toContain('bg-glass');
        expect(strip?.className).toContain('backdrop-blur');
    });
});
