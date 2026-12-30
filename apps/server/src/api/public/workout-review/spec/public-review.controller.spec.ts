import { EventEmitter } from 'events';
import { describe, expect, it, jest } from '@jest/globals';
import {
  PublicReviewController,
  readPublicReviewFileMaxBytes,
  readPublicReviewUpstreamTimeoutMs,
} from '../public-review.controller';
import { PublicReviewGenerationError } from '../public-review-result';

jest.mock('@thallesp/nestjs-better-auth', () => ({
  AllowAnonymous: () => () => undefined,
}));

describe('PublicReviewController observability and timeout', () => {
  it('uses a three-minute default and clamps unsafe overrides', () => {
    const previous = process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    delete process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    expect(readPublicReviewUpstreamTimeoutMs()).toBe(180_000);
    process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS = '500';
    expect(readPublicReviewUpstreamTimeoutMs()).toBe(10_000);
    process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS = '999999';
    expect(readPublicReviewUpstreamTimeoutMs()).toBe(300_000);
    for (const invalid of ['', '   ', 'Infinity', 'NaN', '-1', '0', '1000ms']) {
      process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS = invalid;
      expect(readPublicReviewUpstreamTimeoutMs()).toBe(180_000);
    }
    if (previous === undefined)
      delete process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    else process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS = previous;
  });

  it('rejects Infinity, zero, negative, and invalid PUBLIC_AI_REVIEW_FILE_MAX_BYTES values', () => {
    const previous = process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES;
    try {
      delete process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES;
      expect(readPublicReviewFileMaxBytes()).toBe(26_214_400);

      for (const invalid of [
        '',
        '   ',
        'Infinity',
        'NaN',
        '-1',
        '0',
        '10mb',
        '2147483648',
      ]) {
        process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES = invalid;
        expect(readPublicReviewFileMaxBytes()).toBe(26_214_400);
      }

      process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES = '10485760';
      expect(readPublicReviewFileMaxBytes()).toBe(10_485_760);
    } finally {
      if (previous === undefined)
        delete process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES;
      else process.env.PUBLIC_AI_REVIEW_FILE_MAX_BYTES = previous;
    }
  });

  it('streams a retryable timeout code, settles failure and writes a safe log', async () => {
    jest.useFakeTimers();
    const previous = process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    delete process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    const workflow = {
      prepareReview: jest.fn(async () => ({
        reservationId: 'reservation-1',
        evidence: { language: 'zh', sport: 'RUN' },
        visualization: { sport: 'RUN', verticalExaggeration: 1, warnings: [] },
      })),
      generateReview: jest.fn(
        (_evidence: unknown, signal: AbortSignal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () =>
              reject(
                new PublicReviewGenerationError('REQUEST_CANCELLED', 2_500),
              ),
            );
          }),
      ),
      settle: jest.fn(async () => undefined),
    };
    const controller = new PublicReviewController(workflow as never);
    const warning = jest.fn();
    (controller as never as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: warning,
    };
    const request = Object.assign(new EventEmitter(), {
      headers: {},
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    });
    const writes: string[] = [];
    const response = Object.assign(new EventEmitter(), {
      destroyed: false,
      writableEnded: false,
      status: jest.fn(),
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn((value: string) => {
        writes.push(value);
        return true;
      }),
      end: jest.fn(),
    });

    const pending = controller.createReview(
      {} as Express.Multer.File,
      { language: 'zh', consent: 'true' },
      'admission',
      request as never,
      response as never,
    );
    await Promise.resolve();
    await jest.advanceTimersByTimeAsync(180_000);
    await pending;

    const events = writes.map((line) => JSON.parse(line));
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'error',
        code: 'UPSTREAM_TIMEOUT',
        retryable: true,
      }),
    );
    expect(workflow.settle).toHaveBeenCalledWith({
      reservationId: 'reservation-1',
      outcome: 'FAILED',
      actualWt: 2_500,
    });
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('错误码=UPSTREAM_TIMEOUT'),
    );

    jest.useRealTimers();
    if (previous === undefined)
      delete process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS;
    else process.env.PUBLIC_AI_REVIEW_UPSTREAM_TIMEOUT_MS = previous;
  });

  it('cancels the model request when the streaming response is closed', async () => {
    const workflow = {
      prepareReview: jest.fn(async () => ({
        reservationId: 'reservation-close',
        evidence: { language: 'zh', sport: 'RUN' },
        visualization: { sport: 'RUN', verticalExaggeration: 1, warnings: [] },
      })),
      generateReview: jest.fn(
        (_evidence: unknown, signal: AbortSignal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason));
          }),
      ),
      settle: jest.fn(async () => undefined),
    };
    const controller = new PublicReviewController(workflow as never);
    (controller as never as { logger: unknown }).logger = {
      log: jest.fn(),
      warn: jest.fn(),
    };
    const request = Object.assign(new EventEmitter(), {
      headers: {},
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    });
    const response = Object.assign(new EventEmitter(), {
      destroyed: false,
      writableEnded: false,
      status: jest.fn(),
      setHeader: jest.fn(),
      flushHeaders: jest.fn(),
      write: jest.fn(() => true),
      end: jest.fn(),
    });

    const pending = controller.createReview(
      {} as Express.Multer.File,
      { language: 'zh', consent: 'true' },
      'admission',
      request as never,
      response as never,
    );
    await Promise.resolve();
    response.destroyed = true;
    response.emit('close');
    await pending;

    expect(workflow.settle).toHaveBeenCalledWith({
      reservationId: 'reservation-close',
      outcome: 'CANCELLED',
      actualWt: undefined,
    });
  });

  it('resolves the visitor IP from x-trainingload-client-ip when behind a trusted internal proxy', async () => {
    const previousSelfHost = process.env.SELF_HOST_MODE;
    delete process.env.SELF_HOST_MODE;
    try {
      const workflow = {
        createAdmission: jest.fn(async () => ({
          body: { status: 'eligible', admissionToken: 'tok' },
          setCookie: '__Host-tl_anon_v1=v1.abc; Path=/; Secure; HttpOnly',
        })),
        prepareReview: jest.fn(async () => ({
          reservationId: 'reservation-ip',
          evidence: { language: 'en', sport: 'RUN' },
          visualization: {
            sport: 'RUN',
            verticalExaggeration: 1,
            warnings: [],
          },
        })),
        generateReview: jest.fn(async () => ({
          review: { schemaVersion: '1.0' },
          weightedTokens: 100,
        })),
        settle: jest.fn(async () => undefined),
      };
      const controller = new PublicReviewController(workflow as never);
      (controller as never as { logger: unknown }).logger = {
        log: jest.fn(),
        warn: jest.fn(),
      };
      const trustedRequest = Object.assign(new EventEmitter(), {
        headers: {
          cookie: '__Host-tl_anon_v1=v1.abc',
          'x-trainingload-client-ip': '203.0.113.10',
        },
        ip: '172.18.0.5',
        socket: { remoteAddress: '172.18.0.5' },
      });
      const admissionResponse = { setHeader: jest.fn() };

      await controller.createAdmission(
        trustedRequest as never,
        admissionResponse as never,
      );
      expect(workflow.createAdmission).toHaveBeenCalledWith({
        cookieHeader: '__Host-tl_anon_v1=v1.abc',
        ip: '203.0.113.10',
      });

      const reviewResponse = Object.assign(new EventEmitter(), {
        destroyed: false,
        writableEnded: false,
        status: jest.fn(),
        setHeader: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn(() => true),
        end: jest.fn(),
      });
      await controller.createReview(
        {} as Express.Multer.File,
        { language: 'en', consent: 'true' },
        'admission',
        trustedRequest as never,
        reviewResponse as never,
      );
      expect(workflow.prepareReview).toHaveBeenCalledWith(
        expect.objectContaining({
          ip: '203.0.113.10',
        }),
      );
    } finally {
      if (previousSelfHost === undefined) delete process.env.SELF_HOST_MODE;
      else process.env.SELF_HOST_MODE = previousSelfHost;
    }
  });

  it('ignores forged x-trainingload-client-ip from an untrusted external peer', async () => {
    const previousSelfHost = process.env.SELF_HOST_MODE;
    delete process.env.SELF_HOST_MODE;
    try {
      const workflow = {
        createAdmission: jest.fn(async () => ({
          body: { status: 'eligible', admissionToken: 'tok' },
        })),
        prepareReview: jest.fn(async () => ({
          reservationId: 'reservation-untrusted',
          evidence: { language: 'en', sport: 'RUN' },
          visualization: {
            sport: 'RUN',
            verticalExaggeration: 1,
            warnings: [],
          },
        })),
        generateReview: jest.fn(async () => ({
          review: { schemaVersion: '1.0' },
          weightedTokens: 100,
        })),
        settle: jest.fn(async () => undefined),
      };
      const controller = new PublicReviewController(workflow as never);
      (controller as never as { logger: unknown }).logger = {
        log: jest.fn(),
        warn: jest.fn(),
      };
      const untrustedRequest = Object.assign(new EventEmitter(), {
        headers: {
          'x-trainingload-client-ip': '203.0.113.10',
        },
        ip: '203.0.113.10',
        socket: { remoteAddress: '198.51.100.77' },
      });
      const admissionResponse = { setHeader: jest.fn() };

      await controller.createAdmission(
        untrustedRequest as never,
        admissionResponse as never,
      );
      expect(workflow.createAdmission).toHaveBeenCalledWith({
        cookieHeader: undefined,
        ip: '198.51.100.77',
      });

      const reviewResponse = Object.assign(new EventEmitter(), {
        destroyed: false,
        writableEnded: false,
        status: jest.fn(),
        setHeader: jest.fn(),
        flushHeaders: jest.fn(),
        write: jest.fn(() => true),
        end: jest.fn(),
      });
      await controller.createReview(
        {} as Express.Multer.File,
        { language: 'en', consent: 'true' },
        'admission',
        untrustedRequest as never,
        reviewResponse as never,
      );
      expect(workflow.prepareReview).toHaveBeenCalledWith(
        expect.objectContaining({
          ip: '198.51.100.77',
        }),
      );
    } finally {
      if (previousSelfHost === undefined) delete process.env.SELF_HOST_MODE;
      else process.env.SELF_HOST_MODE = previousSelfHost;
    }
  });
});
