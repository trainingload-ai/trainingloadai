import { afterEach, describe, expect, it } from '@jest/globals';
import { stateUpdateDelayMs } from '../athlete-state-update-queue.service';

describe('stateUpdateDelayMs', () => {
  const original = process.env.ATHLETE_STATE_UPDATE_DELAY_MS;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ATHLETE_STATE_UPDATE_DELAY_MS;
    } else {
      process.env.ATHLETE_STATE_UPDATE_DELAY_MS = original;
    }
  });

  it('falls back to 20 minutes on unset, blank, invalid, or overflow values while allowing explicit 0', () => {
    delete process.env.ATHLETE_STATE_UPDATE_DELAY_MS;
    expect(stateUpdateDelayMs()).toBe(1_200_000);

    for (const invalid of [
      '',
      '   ',
      'abc',
      '-1',
      '1.5',
      'Infinity',
      '2147483648',
    ]) {
      process.env.ATHLETE_STATE_UPDATE_DELAY_MS = invalid;
      expect(stateUpdateDelayMs()).toBe(1_200_000);
    }

    process.env.ATHLETE_STATE_UPDATE_DELAY_MS = '0';
    expect(stateUpdateDelayMs()).toBe(0);

    process.env.ATHLETE_STATE_UPDATE_DELAY_MS = '5000';
    expect(stateUpdateDelayMs()).toBe(5_000);
  });
});
