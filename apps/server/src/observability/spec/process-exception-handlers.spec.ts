import { describe, expect, it, jest } from '@jest/globals';
import type { Logger } from '@nestjs/common';
import { installProcessExceptionHandlers } from '@/bootstrap/bootstrap-application';
import { runWithRequestContext } from '../request-context';
import type { ServerErrorReporterPort } from '../server-error-reporter.port';

describe('installProcessExceptionHandlers', () => {
  it('logs and reports unhandledRejection (with requestId, no duplicate Bootstrap arg) and uncaughtException (with bounded flush) and uninstalls cleanly', async () => {
    const logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    const flush = jest.fn(async () => undefined);
    const reporter: ServerErrorReporterPort = {
      captureException: jest.fn<ServerErrorReporterPort['captureException']>(),
      flush,
    };

    const uninstall = installProcessExceptionHandlers(
      reporter,
      logger as unknown as Logger,
      { exitOnUncaught: false },
    );

    try {
      const rejectionError = new Error('async boom');
      runWithRequestContext(
        { requestId: 'req-proc-001', startedAt: Date.now() },
        () => {
          process.emit('unhandledRejection', rejectionError, Promise.resolve());
        },
      );
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('UNHANDLED_REJECTION'),
        rejectionError.stack,
      );
      expect(reporter.captureException).toHaveBeenCalledWith(rejectionError, {
        source: 'unhandled_exception',
        errorCode: 'UNHANDLED_REJECTION',
        requestId: 'req-proc-001',
      });

      const uncaughtError = new Error('sync boom');
      process.emit('uncaughtException', uncaughtError);
      await new Promise((r) => setTimeout(r, 20));
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('UNCAUGHT_EXCEPTION'),
        uncaughtError.stack,
      );
      expect(reporter.captureException).toHaveBeenCalledWith(uncaughtError, {
        source: 'unhandled_exception',
        errorCode: 'UNCAUGHT_EXCEPTION',
      });
      expect(flush).toHaveBeenCalledWith(2000);
    } finally {
      uninstall();
    }
  });

  it('normalizes non-Error/null uncaughtException, swallows logger failures, clears timeout, and still exits', async () => {
    const logger = {
      error: jest.fn(() => {
        throw new Error('logger failed');
      }),
      warn: jest.fn(),
      log: jest.fn(),
    };
    const reporter: ServerErrorReporterPort = {
      captureException: jest.fn<ServerErrorReporterPort['captureException']>(),
      flush: jest.fn(async () => undefined),
    };
    const exitSpy = jest
      .spyOn(process, 'exit')
      .mockImplementation((() => undefined) as never);
    const clearSpy = jest.spyOn(global, 'clearTimeout');

    const uninstall = installProcessExceptionHandlers(
      reporter,
      logger as unknown as Logger,
      { exitOnUncaught: true },
    );

    try {
      process.emit('uncaughtException', null as never);
      await new Promise((r) => setTimeout(r, 25));
      expect(reporter.captureException).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          source: 'unhandled_exception',
          errorCode: 'UNCAUGHT_EXCEPTION',
        }),
      );
      expect(clearSpy).toHaveBeenCalled();
      expect(exitSpy).toHaveBeenCalledWith(1);
    } finally {
      uninstall();
      exitSpy.mockRestore();
      clearSpy.mockRestore();
    }
  });
});
