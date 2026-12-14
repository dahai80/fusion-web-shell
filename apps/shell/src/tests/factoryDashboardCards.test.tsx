import './domSetup';
import { afterEach, describe, expect, it } from 'bun:test';
import { createRoot } from 'react-dom/client';
import {
    AdapterEvalCard,
    MemoryLeaseMonitor,
    QuoteCalibrationCard,
} from '../components/FactoryDashboard';

async function render(el: React.ReactElement): Promise<string> {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(el);
    let html = '';
    for (let i = 0; i < 50 && !html; i++) {
        await new Promise((r) => setTimeout(r, 10));
        html = host.innerHTML;
    }
    root.unmount();
    host.remove();
    return html;
}

afterEach(() => {
    document.body.innerHTML = '';
});

const lease = {
    lease_id: 'ls_abc',
    holder_id: 'fusion-trainer',
    role: 'trainer' as const,
    state: 'GRANTED' as const,
    budget_mb: 24576,
    watermark_tier: 'high',
    expires_at_ms: Date.now() + 90_000,
};

describe('MemoryLeaseMonitor', () => {
    it('renders lease state, holder, budget, watermark tier and live TTL', async () => {
        const html = await render(<MemoryLeaseMonitor leases={[lease]} degraded={false} />);
        expect(html).toContain('ls_abc');
        expect(html).toContain('fusion-trainer');
        expect(html).toContain('GRANTED');
        expect(html).toContain('high');
        expect(html).toMatch(/\d+s/);
    });

    it('degraded stream shows the gateway-pending notice, not an empty list', async () => {
        const html = await render(<MemoryLeaseMonitor leases={[]} degraded={true} />);
        expect(html).toContain('数据面未就绪');
        expect(html).toContain('MemoryLeaseMonitor');
    });
});

describe('AdapterEvalCard', () => {
    it('renders pass rate, waste and P95 per adapter', async () => {
        const html = await render(
            <AdapterEvalCard
                degraded={false}
                verdicts={[{ adapter_id: 'qwen3-14b', pass_rate: 0.92, waste: 0.03, p95_ms: 1420 }]}
            />
        );
        expect(html).toContain('qwen3-14b');
        expect(html).toContain('92%');
        expect(html).toContain('1420');
    });

    it('degraded shows the pending notice', async () => {
        const html = await render(<AdapterEvalCard degraded={true} verdicts={[]} />);
        expect(html).toContain('数据面未就绪');
    });
});

describe('QuoteCalibrationCard', () => {
    it('renders P80 anchor, complexity coefficients and KV discount', async () => {
        const html = await render(
            <QuoteCalibrationCard
                degraded={false}
                quote={{
                    p80_anchor: 12.5,
                    complexity: { low: 1.0, mid: 1.4, high: 2.1 },
                    kv_discount: 0.15,
                }}
            />
        );
        expect(html).toContain('12.5');
        expect(html).toContain('1.4');
        expect(html).toContain('15%');
    });

    it('degraded shows the pending notice', async () => {
        const html = await render(<QuoteCalibrationCard degraded={true} />);
        expect(html).toContain('数据面未就绪');
    });
});
