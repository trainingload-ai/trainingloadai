import { describe, expect, it } from '@jest/globals';
import {
  MAX_METRIC_ORIGIN_PAYLOAD_BYTES,
  sanitizeMetricOriginPayload,
} from '../metric-origin-payload';

describe('sanitizeMetricOriginPayload', () => {
  it('strips a 700+ KB embedded athlete object while preserving lightweight provenance', () => {
    const oversizedAthlete = {
      id: 'i12345',
      sportSettings: Array.from({ length: 120 }, (_, i) => ({
        id: i,
        types: ['Ride', 'Run'],
        ftp: 260,
        notes: 'x'.repeat(6_000),
      })),
    };
    expect(
      Buffer.byteLength(JSON.stringify(oversizedAthlete), 'utf8'),
    ).toBeGreaterThan(700_000);

    const sanitized = sanitizeMetricOriginPayload({
      source: 'intervals_icu_sport_settings_sync',
      provider: 'intervals_icu',
      reason: 'manual',
      athleteId: 'i12345',
      athlete: oversizedAthlete,
      rawPayload: { huge: 'y'.repeat(100_000) },
      activities: [{ id: 1 }, { id: 2 }],
    }) as Record<string, unknown>;

    expect(sanitized).toEqual({
      source: 'intervals_icu_sport_settings_sync',
      provider: 'intervals_icu',
      reason: 'manual',
      athleteId: 'i12345',
    });
    expect(Buffer.byteLength(JSON.stringify(sanitized), 'utf8')).toBeLessThan(
      1024,
    );
  });

  it('enforces the 4096-byte UTF-8 ceiling via deterministic compact summary while preserving causal and baseline keys', () => {
    const hugeCustomKeys: Record<string, unknown> = {
      source: 'replay_projection',
      provider: 'intervals_icu',
      activityId: 9001,
      sourceActivityIds: [101, 102, 103],
      manualUpdatedAt: '2026-12-20T08:00:00.000Z',
      pendingDownstream: { fitnessInvalidate: true, planRevision: true },
      method: 'CP_MODEL',
      action: 'delete',
    };
    for (let i = 0; i < 40; i += 1) {
      hugeCustomKeys[`extra_${i}`] = '中'.repeat(120);
    }

    const sanitized = sanitizeMetricOriginPayload(hugeCustomKeys) as Record<
      string,
      unknown
    >;
    const bytes = Buffer.byteLength(JSON.stringify(sanitized), 'utf8');

    expect(bytes).toBeLessThanOrEqual(MAX_METRIC_ORIGIN_PAYLOAD_BYTES);
    expect(sanitized._truncated).toBe(true);
    expect(sanitized.activityId).toBe(9001);
    expect(sanitized.sourceActivityIds).toEqual([101, 102, 103]);
    expect(sanitized.manualUpdatedAt).toBe('2026-12-20T08:00:00.000Z');
    expect(sanitized.pendingDownstream).toEqual({
      fitnessInvalidate: true,
      planRevision: true,
    });
    expect(sanitized.method).toBe('CP_MODEL');
    expect(sanitized.action).toBe('delete');
    expect(sanitized.source).toBe('replay_projection');
  });

  it('preserves powerModelOriginPayload peaks evidence intact', () => {
    const payload = {
      method: 'CP_MODEL',
      peaks: [
        { seconds: 30, watts: 520, activityId: 10 },
        { seconds: 180, watts: 360, activityId: 11 },
        { seconds: 1200, watts: 280, activityId: 12 },
      ],
    };

    expect(sanitizeMetricOriginPayload(payload)).toEqual(payload);
  });

  it('returns undefined for undefined and null for null', () => {
    expect(sanitizeMetricOriginPayload(undefined)).toBeUndefined();
    expect(sanitizeMetricOriginPayload(null)).toBeNull();
  });
});
