import { describe, expect, it } from 'bun:test';
import { parseDashboardEvent, ttlSecondsLeft } from '../lib/factoryDashboard';

describe('parseDashboardEvent', () => {
    it('parses a valid lease.state envelope', () => {
        const ev = parseDashboardEvent(
            JSON.stringify({
                schema_version: '1.0.0',
                event_type: 'lease.state',
                ts: '2026-12-14T10:00:00Z',
                source: 'supervisor',
                payload: { lease_id: 'ls_abc', state: 'GRANTED' },
            })
        );
        expect(ev?.event_type).toBe('lease.state');
        expect(ev?.source).toBe('supervisor');
    });

    it('parses eval.verdict and quote.calibration envelopes', () => {
        const base = { schema_version: '1.0.0', ts: '2026-12-14T10:00:00Z', source: 'x' };
        expect(
            parseDashboardEvent(
                JSON.stringify({ ...base, event_type: 'eval.verdict', payload: {} })
            )?.event_type
        ).toBe('eval.verdict');
        expect(
            parseDashboardEvent(
                JSON.stringify({ ...base, event_type: 'quote.calibration', payload: {} })
            )?.event_type
        ).toBe('quote.calibration');
    });

    it('rejects unknown event_type, wrong schema_version, bad JSON', () => {
        const base = { schema_version: '1.0.0', ts: '2026-12-14T10:00:00Z', source: 'x' };
        expect(
            parseDashboardEvent(JSON.stringify({ ...base, event_type: 'other', payload: {} }))
        ).toBeNull();
        expect(
            parseDashboardEvent(
                JSON.stringify({
                    ...base,
                    schema_version: '2.0',
                    event_type: 'lease.state',
                    payload: {},
                })
            )
        ).toBeNull();
        expect(parseDashboardEvent('not json')).toBeNull();
        expect(
            parseDashboardEvent(JSON.stringify({ ...base, event_type: 'lease.state' }))
        ).toBeNull();
    });
});

describe('ttlSecondsLeft', () => {
    it('returns remaining seconds and floors negatives to zero', () => {
        const now = Date.parse('2026-12-14T10:00:00Z');
        expect(ttlSecondsLeft(Date.parse('2026-12-14T10:01:30Z'), now)).toBe(90);
        expect(ttlSecondsLeft(Date.parse('2026-12-14T09:00:00Z'), now)).toBe(0);
        expect(ttlSecondsLeft(null, now)).toBeNull();
    });
});
