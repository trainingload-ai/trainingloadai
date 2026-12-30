import { describe, expect, it, jest } from '@jest/globals';
import { AiService, resolveCoachCompressTimeoutMs } from '../ai.service';

describe('AI_COACH_COMPRESS_TIMEOUT_MS timeout guard', () => {
  it('falls back to 6000ms for invalid, non-positive, or overflowing values and accepts valid positive values', () => {
    expect(resolveCoachCompressTimeoutMs(undefined)).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('   ')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('invalid')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('NaN')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('Infinity')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('0')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('-500')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('999')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('3600001')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('9999999999999')).toBe(6_000);
    expect(resolveCoachCompressTimeoutMs('15000')).toBe(15_000);

    // Local models default to 60_000ms while Cloud remains 6_000ms
    expect(resolveCoachCompressTimeoutMs(undefined, { AI_PROVIDER: 'ollama' })).toBe(
      60_000,
    );
    expect(
      resolveCoachCompressTimeoutMs(undefined, {
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: 'custom-openai-compatible',
        AI_BASE_URL: 'http://192.168.1.50:11434/v1',
      }),
    ).toBe(60_000);
    expect(
      resolveCoachCompressTimeoutMs(undefined, {
        DEPLOYMENT_MODE: 'cloud',
        AI_PROVIDER: 'ollama',
      }),
    ).toBe(6_000);
  });

  it('isolates custom env from global process.env.AI_COACH_COMPRESS_TIMEOUT_MS', () => {
    const previous = process.env.AI_COACH_COMPRESS_TIMEOUT_MS;
    process.env.AI_COACH_COMPRESS_TIMEOUT_MS = '25000';
    try {
      expect(resolveCoachCompressTimeoutMs(undefined, {})).toBe(6_000);
      expect(
        resolveCoachCompressTimeoutMs(undefined, {
          AI_COACH_COMPRESS_TIMEOUT_MS: '45000',
        }),
      ).toBe(45_000);
      expect(
        resolveCoachCompressTimeoutMs(undefined, { AI_PROVIDER: 'ollama' }),
      ).toBe(60_000);
      expect(resolveCoachCompressTimeoutMs()).toBe(25_000);
    } finally {
      if (previous === undefined) {
        delete process.env.AI_COACH_COMPRESS_TIMEOUT_MS;
      } else {
        process.env.AI_COACH_COMPRESS_TIMEOUT_MS = previous;
      }
    }
  });

  it('does not abort compression after 1ms when AI_COACH_COMPRESS_TIMEOUT_MS is invalid', async () => {
    jest.useFakeTimers();
    const previous = process.env.AI_COACH_COMPRESS_TIMEOUT_MS;
    process.env.AI_COACH_COMPRESS_TIMEOUT_MS = 'invalid';

    let capturedSignal: AbortSignal | undefined;
    let releaseCompression: (() => void) | undefined;
    const fakeService = {
      logger: { warn: jest.fn() },
      maybeCompressCoachFromDb: jest.fn(
        async (args: { signal: AbortSignal }) => {
          capturedSignal = args.signal;
          await new Promise<void>((resolve) => {
            releaseCompression = resolve;
          });
        },
      ),
    };

    try {
      const deliveryPromise = AiService.prototype.coachAssistantDelivered.call(
        fakeService,
        {
          userId: 'user-1',
          sid: 'session-1',
          messageId: 'message-1',
          message: { role: 'assistant', content: [] },
        },
      );

      expect(capturedSignal).toBeDefined();
      await jest.advanceTimersByTimeAsync(5_999);
      expect(capturedSignal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(capturedSignal?.aborted).toBe(true);
      expect(capturedSignal?.reason).toBe('compress_timeout');

      releaseCompression?.();
      await deliveryPromise;
    } finally {
      if (previous === undefined) {
        delete process.env.AI_COACH_COMPRESS_TIMEOUT_MS;
      } else {
        process.env.AI_COACH_COMPRESS_TIMEOUT_MS = previous;
      }
      jest.useRealTimers();
    }
  });
});
