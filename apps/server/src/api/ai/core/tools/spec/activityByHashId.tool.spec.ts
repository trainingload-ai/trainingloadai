import { describe, expect, it } from '@jest/globals';
import { activityByHashIdTool } from '../activityByHashId.tool';

describe('activityByHashIdTool.summarizeForModel (D-P1-3)', () => {
  it('instructs the model to quote pace.average_formatted verbatim and never hand-convert pace.average_sec_per_km', () => {
    const summary = activityByHashIdTool.summarizeForModel!({
      ctx: {} as never,
      input: { hashId: 'act-1' },
      output: {
        sportType: 'RUN',
        start_time: '2026-12-20 08:15:00',
        duration_min: 45,
        distance_km: 9.2,
        pace: {
          average_sec_per_km: 293,
          average_formatted: '4:53/km',
          average_basis: 'MOVING',
        },
        hr: { available: true, avg: 152, max: 168 },
      } as never,
      maxChars: 8_000,
    }) as { evidenceScope: { limits: string[] } };

    const joined = summary.evidenceScope.limits.join(' ');
    expect(joined).toContain(
      'Quote pace.average_formatted verbatim for average pace; never hand-convert pace.average_sec_per_km.',
    );
    expect(joined).not.toContain(
      'Use pace.average_sec_per_km for average pace',
    );
  });
});
