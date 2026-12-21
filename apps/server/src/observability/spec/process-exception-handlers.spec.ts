import { describe, expect, it, jest } from '@jest/globals';
import type { Logger } from '@nestjs/common';
import { installProcessExceptionHandlers } from '@/bootstrap/bootstrap-application';
import type { ServerErrorReporterPort } from '../server-error-reporter.port';

describe('installProcessExceptionHandlers', () => {
  it('logs and reports unhandledRejection and uncaughtException (with bounded flush) and uninstalls cleanly', async () => {
    const logger = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };
    const flush = jest.fn(async () => undefined);
    const reporter: ServerErrorReporterPort = {
      captureException: jest.fn(),
      flush,
    };

    const uninstall = installProcessExceptionHandlers(
      reporter,
      logger as unknown as Logger,
      { exitOnUncaught: false },
    );

    try {
      const rejectionError = new Error('async boom');
      process.emit('unhandledRejection', rejectionError, Promise.resolve());
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('UNHANDLED_REJECTION'),
        rejectionError.stack,
        'Bootstrap',
      );
      expect(reporter.captureException).toHaveBeenCalledWith(rejectionError, {
        source: 'unhandled_exception',
        errorCode: 'UNHANDLED_REJECTION',
      });

      const uncaughtError = new Error('sync boom');
      process.emit('uncaughtException', uncaughtError);
      await new Promise((r) => setTimeout(r, 20));
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('UNCAUGHT_EXCEPTION'),
        uncaughtError.stack,
        'Bootstrap',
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
});
