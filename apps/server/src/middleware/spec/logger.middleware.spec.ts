import { describe, expect, it, jest } from '@jest/globals';
import { LoggerMiddleware, redactHttpLogValue } from '../logger.middleware';

describe('redactHttpLogValue', () => {
  it('redacts signed URLs and credentials recursively without mutating input', () => {
    const input = {
      region: 'china',
      downloadUrl: 'https://example.test/file.zip?signature=secret',
      nested: {
        accessToken: 'token-value',
        otp: '123456',
        verificationCode: '654321',
        count: 3,
      },
      rows: [{ apiKey: 'key-value', name: 'safe' }],
    };

    expect(redactHttpLogValue(input)).toEqual({
      region: 'china',
      downloadUrl: '[REDACTED]',
      nested: {
        accessToken: '[REDACTED]',
        otp: '[REDACTED]',
        verificationCode: '[REDACTED]',
        count: 3,
      },
      rows: [{ apiKey: '[REDACTED]', name: 'safe' }],
    });
    expect(input.downloadUrl).toContain('signature=secret');
  });
});

describe('LoggerMiddleware response logging', () => {
  it('keeps 4xx access logs informational so exception filters own severity', () => {
    const middleware = new LoggerMiddleware();
    const logger = {
      debug: jest.fn(),
      error: jest.fn(),
      log: jest.fn(),
    };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    let finish: (() => void) | undefined;
    const request = {
      body: {},
      connection: {},
      get: () => '',
      ip: '127.0.0.1',
      method: 'POST',
      originalUrl: '/public/convert',
      path: '/public/convert',
      query: {},
    };
    const response = {
      get: () => '152',
      on: (event: string, listener: () => void) => {
        if (event === 'finish') finish = listener;
      },
      statusCode: 400,
    };

    middleware.use(request as never, response as never, jest.fn());
    finish?.();

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining('[请求结束] POST /public/convert 400 152b'),
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('never writes raw IP or User-Agent for public AI workout review routes', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    const request = {
      body: {},
      connection: {},
      get: (name: string) =>
        name === 'user-agent' ? 'Private Browser/123.4' : undefined,
      ip: '203.0.113.42',
      method: 'POST',
      originalUrl: '/public/ai-workout-reviews?secret=value',
      path: '/public/ai-workout-reviews',
      query: { secret: 'value' },
    };
    const response = {
      get: () => undefined,
      on: jest.fn(),
      statusCode: 200,
    };

    middleware.use(request as never, response as never, jest.fn());

    const output = logger.log.mock.calls.flat().join(' ');
    expect(output).toContain('POST /public/ai-workout-reviews');
    expect(output).not.toContain('203.0.113.42');
    expect(output).not.toContain('Private Browser');
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('logs only request size metadata for the Intervals.icu webhook', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    const request = {
      body: {
        secret: 'webhook-secret',
        events: [{ athlete_id: 'private-athlete-id' }],
      },
      connection: {},
      get: (name: string) =>
        name === 'content-length' ? '112640' : 'Java-http-client/21',
      ip: '203.0.113.42',
      method: 'POST',
      originalUrl: '/intervals-icu/webhook/callback',
      path: '/intervals-icu/webhook/callback',
      query: {},
    };
    const response = {
      get: () => undefined,
      on: jest.fn(),
      statusCode: 200,
    };

    middleware.use(request as never, response as never, jest.fn());

    const output = logger.log.mock.calls.flat().join(' ');
    expect(output).toContain('privacy=restricted');
    expect(output).toContain('declaredBodyBytes=112640');
    expect(output).not.toContain('203.0.113.42');
    expect(output).not.toContain('Java-http-client');
    expect(output).not.toContain('private-athlete-id');
    expect(output).not.toContain('webhook-secret');
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('never logs sensitive bearer tokens or operator notes', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    const response = {
      get: () => undefined,
      on: jest.fn(),
      statusCode: 200,
    };

    for (const request of [
      {
        body: { token: 'raw-gift-token' },
        originalUrl: '/access-grants/claim',
        path: '/access-grants/claim',
      },
      {
        body: { accessDays: 30, note: 'private campaign cohort' },
        originalUrl: '/operations/access-grants',
        path: '/operations/access-grants',
      },
    ]) {
      middleware.use(
        {
          ...request,
          connection: {},
          get: () => 'Private Browser/123.4',
          ip: '203.0.113.42',
          method: 'POST',
          query: {},
        } as never,
        response as never,
        jest.fn(),
      );
    }

    const output = logger.log.mock.calls.flat().join(' ');
    expect(output).not.toContain('raw-gift-token');
    expect(output).not.toContain('private campaign cohort');
    expect(output).not.toContain('203.0.113.42');
    expect(output).not.toContain('Private Browser');
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('never logs bootstrap credentials or owner identity', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    const response = {
      get: () => undefined,
      on: jest.fn(),
      statusCode: 200,
    };

    middleware.use(
      {
        body: {
          token: 'raw-bootstrap-token',
          email: 'owner@example.test',
          password: 'owner-password-42',
          name: 'Private Owner',
        },
        connection: {},
        get: () => 'Private Browser/123.4',
        ip: '203.0.113.42',
        method: 'POST',
        originalUrl: '/api/self-host/bootstrap/owner',
        path: '/api/self-host/bootstrap/owner',
        query: {},
      } as never,
      response as never,
      jest.fn(),
    );

    const output = logger.log.mock.calls.flat().join(' ');
    expect(output).toContain('privacy=restricted');
    expect(output).not.toMatch(
      /raw-bootstrap-token|owner@example\.test|owner-password-42|Private Owner|203\.0\.113\.42|Private Browser/,
    );
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('does not log MCP plan inputs or save tokens', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    middleware.use(
      {
        body: {
          params: {
            arguments: { title: 'private plan', saveToken: 'draft token' },
          },
        },
        connection: {},
        get: (name: string) =>
          name.toLowerCase() === 'authorization' ? 'Bearer secret-mcp-jwt' : '',
        method: 'POST',
        originalUrl: '/mcp',
        path: '/mcp',
        query: {},
      } as never,
      { get: () => undefined, on: jest.fn(), statusCode: 200 } as never,
      jest.fn(),
    );
    const output = logger.log.mock.calls.flat().join(' ');
    expect(output).toContain('privacy=restricted');
    expect(output).not.toContain('secret-mcp-jwt');
    expect(output).not.toContain('private plan');
    expect(output).not.toContain('draft token');
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it.each(['pretty', 'json'] as const)(
    'downgrades non-slow unauthenticated /mcp 401 discovery probes to debug (%s format)',
    (format) => {
      const prevFormat = process.env.LOG_FORMAT;
      process.env.LOG_FORMAT = format;
      try {
        for (const scenario of [
          { method: 'POST', url: '/mcp', authorization: undefined },
          { method: 'GET', url: '/mcp', authorization: '' },
          { method: 'POST', url: '/mcp/', authorization: '   ' },
        ]) {
          const middleware = new LoggerMiddleware();
          const logger = {
            debug: jest.fn(),
            error: jest.fn(),
            log: jest.fn(),
            warn: jest.fn(),
          };
          (middleware as unknown as { logger: typeof logger }).logger = logger;
          let finish: (() => void) | undefined;

          middleware.use(
            {
              body: {},
              connection: {},
              get: (name: string) =>
                name.toLowerCase() === 'authorization'
                  ? scenario.authorization
                  : '',
              ip: '127.0.0.1',
              method: scenario.method,
              originalUrl: scenario.url,
              path: scenario.url,
              query: {},
              requestId: 'req-mcp-probe',
            } as never,
            {
              get: () => '580',
              on: (event: string, listener: () => void) => {
                if (event === 'finish') finish = listener;
              },
              statusCode: 401,
            } as never,
            jest.fn(),
          );
          finish?.();

          expect(logger.log).not.toHaveBeenCalled();
          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.error).not.toHaveBeenCalled();
          expect(logger.debug).toHaveBeenCalledTimes(1);
          if (format === 'json') {
            expect(logger.debug).toHaveBeenCalledWith(
              expect.objectContaining({
                message: expect.stringContaining(
                  `[请求结束] ${scenario.method} ${scenario.url} 401 580b`,
                ),
                requestId: 'req-mcp-probe',
                method: scenario.method,
                statusCode: 401,
              }),
            );
          } else {
            expect(logger.debug).toHaveBeenCalledWith(
              expect.stringContaining(
                `[请求结束] ${scenario.method} ${scenario.url} 401 580b`,
              ),
            );
          }
        }
      } finally {
        if (prevFormat === undefined) delete process.env.LOG_FORMAT;
        else process.env.LOG_FORMAT = prevFormat;
      }
    },
  );

  it.each(['pretty', 'json'] as const)(
    'keeps unauthenticated /mcp non-401 responses at informational level (%s format)',
    (format) => {
      const prevFormat = process.env.LOG_FORMAT;
      process.env.LOG_FORMAT = format;
      try {
        for (const statusCode of [415, 429, 403, 500, 503]) {
          const middleware = new LoggerMiddleware();
          const logger = {
            debug: jest.fn(),
            error: jest.fn(),
            log: jest.fn(),
            warn: jest.fn(),
          };
          (middleware as unknown as { logger: typeof logger }).logger = logger;
          let finish: (() => void) | undefined;

          middleware.use(
            {
              body: {},
              connection: {},
              get: () => undefined,
              ip: '127.0.0.1',
              method: 'POST',
              originalUrl: '/mcp',
              path: '/mcp',
              query: {},
              requestId: `req-mcp-${statusCode}`,
            } as never,
            {
              get: () => '128',
              on: (event: string, listener: () => void) => {
                if (event === 'finish') finish = listener;
              },
              statusCode,
            } as never,
            jest.fn(),
          );
          finish?.();

          expect(logger.log).toHaveBeenCalledTimes(1);
          expect(logger.debug).not.toHaveBeenCalled();
          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.error).not.toHaveBeenCalled();
          if (format === 'json') {
            expect(logger.log).toHaveBeenCalledWith(
              expect.objectContaining({
                statusCode,
                method: 'POST',
                requestId: `req-mcp-${statusCode}`,
              }),
            );
          } else {
            expect(logger.log).toHaveBeenCalledWith(
              expect.stringContaining(
                `[请求结束] POST /mcp ${statusCode} 128b`,
              ),
            );
          }
        }
      } finally {
        if (prevFormat === undefined) delete process.env.LOG_FORMAT;
        else process.env.LOG_FORMAT = prevFormat;
      }
    },
  );

  it.each(['pretty', 'json'] as const)(
    'keeps slow unauthenticated /mcp 401 responses as warn (%s format)',
    (format) => {
      const prevFormat = process.env.LOG_FORMAT;
      process.env.LOG_FORMAT = format;
      const nowSpy = jest.spyOn(Date, 'now');
      try {
        nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(3200);
        const middleware = new LoggerMiddleware();
        const logger = {
          debug: jest.fn(),
          error: jest.fn(),
          log: jest.fn(),
          warn: jest.fn(),
        };
        (middleware as unknown as { logger: typeof logger }).logger = logger;
        let finish: (() => void) | undefined;

        middleware.use(
          {
            body: {},
            connection: {},
            get: () => undefined,
            ip: '127.0.0.1',
            method: 'POST',
            originalUrl: '/mcp',
            path: '/mcp',
            query: {},
            requestId: 'req-mcp-slow-401',
          } as never,
          {
            get: () => '580',
            on: (event: string, listener: () => void) => {
              if (event === 'finish') finish = listener;
            },
            statusCode: 401,
          } as never,
          jest.fn(),
        );
        finish?.();

        expect(logger.warn).toHaveBeenCalledTimes(1);
        expect(logger.log).not.toHaveBeenCalled();
        expect(logger.debug).not.toHaveBeenCalled();
        expect(logger.error).not.toHaveBeenCalled();
        if (format === 'json') {
          expect(logger.warn).toHaveBeenCalledWith(
            expect.objectContaining({
              statusCode: 401,
              durationMs: 2200,
              slowRequest: true,
              requestId: 'req-mcp-slow-401',
            }),
          );
        } else {
          expect(logger.warn).toHaveBeenCalledWith(
            expect.stringContaining(
              '[请求结束] POST /mcp 401 580b - 2200ms [SLOW]',
            ),
          );
        }
      } finally {
        nowSpy.mockRestore();
        if (prevFormat === undefined) delete process.env.LOG_FORMAT;
        else process.env.LOG_FORMAT = prevFormat;
      }
    },
  );

  it.each(['pretty', 'json'] as const)(
    'preserves start and finish logs for authenticated /mcp requests (%s format)',
    (format) => {
      const prevFormat = process.env.LOG_FORMAT;
      process.env.LOG_FORMAT = format;
      try {
        for (const scenario of [
          { authorization: 'Bearer expired-token', statusCode: 401 },
          { authorization: '  Bearer expired-token  ', statusCode: 403 },
          { authorization: 'Bearer active-token', statusCode: 200 },
        ]) {
          const middleware = new LoggerMiddleware();
          const logger = {
            debug: jest.fn(),
            error: jest.fn(),
            log: jest.fn(),
            warn: jest.fn(),
          };
          (middleware as unknown as { logger: typeof logger }).logger = logger;
          let finish: (() => void) | undefined;

          middleware.use(
            {
              body: {},
              connection: {},
              get: (name: string) =>
                name.toLowerCase() === 'authorization'
                  ? scenario.authorization
                  : '',
              ip: '127.0.0.1',
              method: 'POST',
              originalUrl: '/mcp',
              path: '/mcp',
              query: {},
              requestId: `req-mcp-auth-${scenario.statusCode}`,
            } as never,
            {
              get: () => '580',
              on: (event: string, listener: () => void) => {
                if (event === 'finish') finish = listener;
              },
              statusCode: scenario.statusCode,
            } as never,
            jest.fn(),
          );
          finish?.();

          expect(logger.log).toHaveBeenCalledTimes(2);
          expect(logger.debug).not.toHaveBeenCalled();
          expect(logger.warn).not.toHaveBeenCalled();
          expect(logger.error).not.toHaveBeenCalled();
          expect(logger.log).toHaveBeenNthCalledWith(
            1,
            '[请求开始] POST /mcp - privacy=restricted',
          );
          if (format === 'json') {
            expect(logger.log).toHaveBeenNthCalledWith(
              2,
              expect.objectContaining({
                message: expect.stringContaining(
                  `[请求结束] POST /mcp ${scenario.statusCode} 580b`,
                ),
                statusCode: scenario.statusCode,
                requestId: `req-mcp-auth-${scenario.statusCode}`,
              }),
            );
          } else {
            expect(logger.log).toHaveBeenNthCalledWith(
              2,
              expect.stringContaining(
                `[请求结束] POST /mcp ${scenario.statusCode} 580b`,
              ),
            );
          }
        }
      } finally {
        if (prevFormat === undefined) delete process.env.LOG_FORMAT;
        else process.env.LOG_FORMAT = prevFormat;
      }
    },
  );

  it('logs GET routes even when Express mount-relative req.path is "/"', () => {
    const middleware = new LoggerMiddleware();
    const logger = { debug: jest.fn(), error: jest.fn(), log: jest.fn() };
    (middleware as unknown as { logger: typeof logger }).logger = logger;
    let finish: (() => void) | undefined;
    const request = {
      body: {},
      connection: {},
      get: () => '',
      ip: '127.0.0.1',
      method: 'GET',
      originalUrl: '/public/plan-templates',
      path: '/',
      query: {},
    };
    const response = {
      get: () => '256',
      on: (event: string, listener: () => void) => {
        if (event === 'finish') finish = listener;
      },
      statusCode: 200,
    };

    middleware.use(request as never, response as never, jest.fn());
    finish?.();

    expect(logger.log).toHaveBeenCalledWith(
      expect.stringContaining('[请求结束] GET /public/plan-templates 200 256b'),
    );
  });

  it('suppresses /health probes and marks slow requests >= 2000ms as warn with normalized route and userId in JSON mode', () => {
    const prevFormat = process.env.LOG_FORMAT;
    process.env.LOG_FORMAT = 'json';
    const nowSpy = jest.spyOn(Date, 'now');
    try {
      const middleware = new LoggerMiddleware();
      const logger = {
        debug: jest.fn(),
        error: jest.fn(),
        log: jest.fn(),
        warn: jest.fn(),
      };
      (middleware as unknown as { logger: typeof logger }).logger = logger;

      let healthFinish: (() => void) | undefined;
      middleware.use(
        {
          body: {},
          connection: {},
          get: () => '',
          ip: '127.0.0.1',
          method: 'GET',
          originalUrl: '/health',
          path: '/',
          query: {},
        } as never,
        {
          get: () => '2',
          on: (event: string, listener: () => void) => {
            if (event === 'finish') healthFinish = listener;
          },
          statusCode: 200,
        } as never,
        jest.fn(),
      );
      healthFinish?.();
      expect(logger.log).not.toHaveBeenCalled();
      expect(logger.warn).not.toHaveBeenCalled();

      nowSpy.mockReturnValueOnce(1000).mockReturnValueOnce(3500);
      let slowFinish: (() => void) | undefined;
      middleware.use(
        {
          body: {},
          connection: {},
          get: () => '',
          ip: '127.0.0.1',
          method: 'GET',
          originalUrl: '/api/activities/998877?include=raw',
          path: '/',
          query: {},
          requestId: 'req-mw-fallback-01',
          user: { id: 'usr_abc_123' },
        } as never,
        {
          get: () => '1024',
          on: (event: string, listener: () => void) => {
            if (event === 'finish') slowFinish = listener;
          },
          statusCode: 200,
        } as never,
        jest.fn(),
      );
      slowFinish?.();

      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: 'req-mw-fallback-01',
          method: 'GET',
          route: '/api/activities/:id',
          statusCode: 200,
          durationMs: 2500,
          userId: 'usr_abc_123',
          slowRequest: true,
        }),
      );
    } finally {
      nowSpy.mockRestore();
      if (prevFormat === undefined) delete process.env.LOG_FORMAT;
      else process.env.LOG_FORMAT = prevFormat;
    }
  });
});
