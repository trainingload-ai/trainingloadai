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

  it('never splits UTF-16 surrogate pairs when truncating strings at the boundary', () => {
    const hasLoneSurrogate = (value: string): boolean => {
      for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = value.charCodeAt(i + 1);
          if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
          i += 1;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
          return true;
        }
      }
      return false;
    };

    // Normal path: MAX_STRING_CHARS = 256, cut = 253, emoji straddles indices 252-253.
    const normalInput = {
      note: `${'a'.repeat(252)}🏃${'b'.repeat(16)}`,
    };
    const sanitizedNormal = sanitizeMetricOriginPayload(normalInput) as {
      note: string;
    };
    expect(hasLoneSurrogate(sanitizedNormal.note)).toBe(false);
    expect(JSON.stringify(sanitizedNormal)).not.toMatch(
      /\\ud[89a-f][0-9a-f]{2}/i,
    );
    expect(sanitizedNormal.note).toBe(`${'a'.repeat(252)}...`);

    // Compact summary path: 128-char truncation, cut = 125, emoji straddles indices 124-125.
    const oversizedInput: Record<string, unknown> = {
      reason: `${'a'.repeat(124)}🏃${'b'.repeat(16)}`,
    };
    for (let i = 0; i < 40; i += 1) {
      oversizedInput[`pad_${i}`] = '中'.repeat(120);
    }
    const sanitizedCompact = sanitizeMetricOriginPayload(oversizedInput) as {
      _truncated: boolean;
      reason: string;
    };
    expect(sanitizedCompact._truncated).toBe(true);
    expect(hasLoneSurrogate(sanitizedCompact.reason)).toBe(false);
    expect(JSON.stringify(sanitizedCompact)).not.toMatch(
      /\\ud[89a-f][0-9a-f]{2}/i,
    );
    expect(sanitizedCompact.reason).toBe(`${'a'.repeat(124)}...`);
  });

  it('prioritizes PRIORITY_SUMMARY_KEYS beyond the 48-key cap on both normal and degraded paths and handles bigint safely', () => {
    // 55 ordinary prefix keys followed by priority keys (fits <= 4096 bytes).
    const normalWide: Record<string, unknown> = {};
    for (let i = 0; i < 55; i += 1) {
      normalWide[`ordinary_${i}`] = i;
    }
    normalWide.manualUpdatedAt = '2026-12-20T08:00:00.000Z';
    normalWide.pendingDownstream = {
      fitnessInvalidate: true,
      planRevision: true,
    };
    normalWide.sourceActivityIds = [201, 202];
    normalWide.athleteId = BigInt('9007199254740993123');

    const sanitizedNormal = sanitizeMetricOriginPayload(normalWide) as Record<
      string,
      unknown
    >;
    expect(sanitizedNormal.manualUpdatedAt).toBe('2026-12-20T08:00:00.000Z');
    expect(sanitizedNormal.pendingDownstream).toEqual({
      fitnessInvalidate: true,
      planRevision: true,
    });
    expect(sanitizedNormal.sourceActivityIds).toEqual([201, 202]);
    expect(sanitizedNormal.athleteId).toBe('9007199254740993123');
    expect(
      Buffer.byteLength(JSON.stringify(sanitizedNormal), 'utf8'),
    ).toBeLessThanOrEqual(MAX_METRIC_ORIGIN_PAYLOAD_BYTES);

    // 55 large prefix keys (> 4096 bytes) triggering buildCompactSummary(payload, limit).
    const oversizedWide: Record<string, unknown> = {};
    for (let i = 0; i < 55; i += 1) {
      oversizedWide[`ordinary_${i}`] = '中'.repeat(120);
    }
    oversizedWide.manualUpdatedAt = '2026-12-21T09:00:00.000Z';
    oversizedWide.pendingDownstream = {
      fitnessInvalidate: true,
      bodyContextChange: true,
    };
    oversizedWide.sourceActivityIds = [301, 302, 303];
    oversizedWide.athleteId = BigInt('9007199254740993999');

    const sanitizedOversized = sanitizeMetricOriginPayload(
      oversizedWide,
    ) as Record<string, unknown>;
    expect(sanitizedOversized._truncated).toBe(true);
    expect(sanitizedOversized.manualUpdatedAt).toBe('2026-12-21T09:00:00.000Z');
    expect(sanitizedOversized.pendingDownstream).toEqual({
      fitnessInvalidate: true,
      bodyContextChange: true,
    });
    expect(sanitizedOversized.sourceActivityIds).toEqual([301, 302, 303]);
    expect(sanitizedOversized.athleteId).toBe('9007199254740993999');
    expect(
      Buffer.byteLength(JSON.stringify(sanitizedOversized), 'utf8'),
    ).toBeLessThanOrEqual(MAX_METRIC_ORIGIN_PAYLOAD_BYTES);
  });
});
