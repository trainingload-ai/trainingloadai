import { describe, expect, it, jest } from '@jest/globals';
import {
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import {
  AllExceptionsFilter,
  HttpExceptionFilter,
} from '@/filters/http-exception/http-exception.filter';
import { BusinessExceptionFilter } from '@/filters/business-exception/business-exception.filter';
import { BusinessException } from '@/filters/business-exception/business.exception';
import { BUSINESS_ERROR_CODE } from '@/filters/business-exception/business-exception.error.codes';
import { runWithRequestContext } from '../request-context';
import {
  NOOP_SERVER_ERROR_REPORTER,
  reportServerErrorSafely,
  type ServerErrorReporterPort,
} from '../server-error-reporter.port';

function createHost(method: string, url: string) {
  const response = {
    statusCode: 200,
    status: jest.fn().mockReturnThis(),
    header: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  const request = { method, url, path: url.split('?', 1)[0] };
  return {
    host: {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    },
    response,
  };
}

describe('SERVER_ERROR_REPORTER integration', () => {
  it('swallows reporter failures so error handling never breaks responses', () => {
    const throwing: ServerErrorReporterPort = {
      captureException: () => {
        throw new Error('reporter exploded');
      },
    };
    expect(() =>
      reportServerErrorSafely(throwing, new Error('origin'), {
        source: 'http_exception',
        statusCode: 500,
      }),
    ).not.toThrow();
    expect(() =>
      NOOP_SERVER_ERROR_REPORTER.captureException(new Error('noop'), {
        source: 'worker_dead',
      }),
    ).not.toThrow();
  });

  it('reports 5xx HttpExceptions with sanitized route and requestId while filtering 4xx', () => {
    const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
    const reporter: ServerErrorReporterPort = {
      captureException: jest.fn(),
    };
    const filter = new HttpExceptionFilter(logger as unknown as Logger, reporter);

    runWithRequestContext(
      { requestId: 'req-http-500-01', startedAt: Date.now() },
      () => {
        const bad = createHost('GET', '/activities/42?token=secret');
        filter.catch(
          new HttpException('bad input', HttpStatus.BAD_REQUEST),
          bad.host as never,
        );
        expect(reporter.captureException).not.toHaveBeenCalled();

        const serverErr = createHost('POST', '/api/plan?code=private');
        filter.catch(
          new InternalServerErrorException({
            code: 'PLAN_DB_FAILED',
            message: 'db down',
          }),
          serverErr.host as never,
        );
      },
    );

    expect(reporter.captureException).toHaveBeenCalledTimes(1);
    expect(reporter.captureException).toHaveBeenCalledWith(
      expect.any(InternalServerErrorException),
      expect.objectContaining({
        source: 'http_exception',
        requestId: 'req-http-500-01',
        method: 'POST',
        route: '/api/plan',
        statusCode: 500,
        errorCode: 'PLAN_DB_FAILED',
      }),
    );
  });

  it('reports unhandled 5xx exceptions via AllExceptionsFilter and ignores client aborts', () => {
    const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
    const reporter: ServerErrorReporterPort = { captureException: jest.fn() };
    const filter = new AllExceptionsFilter(logger as unknown as Logger, reporter);

    const aborted = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: 'POST',
          url: '/upload',
          aborted: true,
        }),
        getResponse: () => ({
          status: jest.fn().mockReturnThis(),
          json: jest.fn().mockReturnThis(),
        }),
      }),
    };
    const abortErr = Object.assign(new Error('request aborted'), {
      code: 'ECONNABORTED',
    });
    filter.catch(abortErr, aborted as never);
    expect(reporter.captureException).not.toHaveBeenCalled();

    runWithRequestContext(
      { requestId: 'req-all-500-02', startedAt: Date.now() },
      () => {
        const crash = createHost('GET', '/dashboard?secret=1');
        filter.catch(new Error('boom'), crash.host as never);
      },
    );

    expect(reporter.captureException).toHaveBeenCalledTimes(1);
    expect(reporter.captureException).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        source: 'unhandled_exception',
        requestId: 'req-all-500-02',
        route: '/dashboard',
        statusCode: 500,
      }),
    );
  });

  it('reports only 5xx BusinessExceptions, logs error, sanitizes path, and skips 4xx business codes', () => {
    const reporter: ServerErrorReporterPort = { captureException: jest.fn() };
    const filter = new BusinessExceptionFilter(reporter);
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    try {
      const notFound = createHost('GET', '/activities/9?token=secret');
      filter.catch(
        new BusinessException({
          code: BUSINESS_ERROR_CODE.RESOURCE_NOT_FOUND,
          message: 'missing',
        }),
        notFound.host as never,
      );
      expect(reporter.captureException).not.toHaveBeenCalled();
      expect(notFound.response.json).toHaveBeenCalledWith(
        expect.objectContaining({ path: '/activities/9' }),
      );
      expect(warnSpy).toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();

      runWithRequestContext(
        { requestId: 'req-biz-503-03', startedAt: Date.now() },
        () => {
          const unavailable = createHost('POST', '/storage/write/42?key=raw');
          filter.catch(
            new BusinessException({
              code: BUSINESS_ERROR_CODE.STORAGE_NOT_WRITABLE,
              message: 'disk ro',
            }),
            unavailable.host as never,
          );
          expect(unavailable.response.json).toHaveBeenCalledWith(
            expect.objectContaining({ path: '/storage/write/42' }),
          );
        },
      );

      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(reporter.captureException).toHaveBeenCalledTimes(1);
      expect(reporter.captureException).toHaveBeenCalledWith(
        expect.any(BusinessException),
        expect.objectContaining({
          source: 'business_exception',
          requestId: 'req-biz-503-03',
          route: '/storage/write/:id',
          statusCode: 500,
          errorCode: String(BUSINESS_ERROR_CODE.STORAGE_NOT_WRITABLE),
        }),
      );
    } finally {
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
