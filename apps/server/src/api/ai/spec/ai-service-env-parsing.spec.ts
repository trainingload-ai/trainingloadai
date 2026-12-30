import { describe, expect, it } from '@jest/globals';
import { resolveCoachRecentTurns } from '../ai.service';
import { MAX_SAFE_TIMEOUT_MS } from '@/utils/config-number.util';

describe('resolveCoachRecentTurns', () => {
  it('caps AI_COACH_RECENT_TURNS so maxTurnPairs * 2 never overflows 32-bit signed int', () => {
    const maxSafePairs = Math.floor(MAX_SAFE_TIMEOUT_MS / 2);
    expect(resolveCoachRecentTurns(undefined)).toBe(8);
    expect(resolveCoachRecentTurns('')).toBe(8);
    expect(resolveCoachRecentTurns('   ')).toBe(8);
    expect(resolveCoachRecentTurns('0')).toBe(8);
    expect(resolveCoachRecentTurns('-4')).toBe(8);
    expect(resolveCoachRecentTurns('abc')).toBe(8);
    expect(resolveCoachRecentTurns('Infinity')).toBe(8);
    expect(resolveCoachRecentTurns(String(maxSafePairs + 1))).toBe(8);
    expect(resolveCoachRecentTurns(String(MAX_SAFE_TIMEOUT_MS))).toBe(8);

    expect(resolveCoachRecentTurns('12')).toBe(12);
    expect(resolveCoachRecentTurns(String(maxSafePairs))).toBe(maxSafePairs);
    expect(
      resolveCoachRecentTurns(String(maxSafePairs)) * 2,
    ).toBeLessThanOrEqual(MAX_SAFE_TIMEOUT_MS);
  });
});
