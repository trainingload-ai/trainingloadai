import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  extractRequestUserId,
  getRequestContext,
  getRequestId,
  normalizeDynamicRouteSegments,
  normalizeInboundRequestId,
  REQUEST_ID_HEADER,
  requestContextMiddleware,
  resolveMatchedRouteTemplate,
  resolveOrGenerateRequestId,
  runWithRequestContext,
  setRequestContextRoute,
} from '../request-context';
import {
  redactLogObject,
  redactLogText,
  sanitizeRoutePath,
  stripUrlQueryAndHash,
} from '../log-redaction';

describe('request-context', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('accepts valid inbound x-request-id and falls back to UUID for invalid values', () => {
    expect(normalizeInboundRequestId('req-trace_01.ok')).toBe('req-trace_01.ok');
    expect(normalizeInboundRequestId(['first-valid-id', 'second-id'])).toBe(
      'first-valid-id',
    );
    expect(normalizeInboundRequestId('short')).toBeUndefined();
    expect(normalizeInboundRequestId('bad id with spaces')).toBeUndefined();
    expect(normalizeInboundRequestId('a'.repeat(129))).toBeUndefined();
    expect(normalizeInboundRequestId('req\r\ninjected:1')).toBeUndefined();

    expect(resolveOrGenerateRequestId('client-req-12345')).toBe(
      'client-req-12345',
    );
    const generated = resolveOrGenerateRequestId('invalid!');
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('propagates requestId across async boundaries and sets the response header', async () => {
    const headers: Record<string, string> = {};
    const finishListeners: Array<() => void> = [];
    const req = {
      headers: { [REQUEST_ID_HEADER]: 'obs-trace-id-001' },
      method: 'POST',
      originalUrl: '/mcp?debug=secret',
      path: '/mcp',
      baseUrl: '',
      route: { path: '/mcp' },
    };
    const res = {
      setHeader: (name: string, value: string) => {
        headers[name.toLowerCase()] = value;
      },
      on: (event: string, cb: () => void) => {
        if (event === 'finish') finishListeners.push(cb);
      },
    };

    let observedId: string | undefined;
    let observedRoute: string | undefined;
    await new Promise<void>((resolve) => {
      requestContextMiddleware(req as never, res as never, () => {
        setTimeout(() => {
          observedId = getRequestId();
          setRequestContextRoute('/mcp');
          observedRoute = getRequestContext()?.route;
          resolve();
        }, 5);
      });
    });

    expect(headers[REQUEST_ID_HEADER]).toBe('obs-trace-id-001');
    expect((req as unknown as { requestId: string }).requestId).toBe(
      'obs-trace-id-001',
    );
    expect(observedId).toBe('obs-trace-id-001');
    expect(observedRoute).toBe('/mcp');

    finishListeners.forEach((fn) => fn());
  });

  it('normalizes dynamic segments on initialRoute before finish fires', async () => {
    const req = {
      headers: { [REQUEST_ID_HEADER]: 'obs-trace-id-002' },
      method: 'GET',
      originalUrl:
        '/api/activities/123456/items/550e8400-e29b-41d4-a716-446655440000?token=secret',
      path: '/',
    };
    const res = {
      setHeader: () => undefined,
      on: () => undefined,
    };

    let initialRoute: string | undefined;
    await new Promise<void>((resolve) => {
      requestContextMiddleware(req as never, res as never, () => {
        initialRoute = getRequestContext()?.route;
        resolve();
      });
    });

    expect(initialRoute).toBe('/api/activities/:id/items/:uuid');
  });

  it('isolates concurrent request contexts with AsyncLocalStorage', async () => {
    const results = await Promise.all([
      new Promise<string | undefined>((resolve) => {
        runWithRequestContext(
          { requestId: 'ctx-alpha-001', startedAt: Date.now() },
          () => setTimeout(() => resolve(getRequestId()), 10),
        );
      }),
      new Promise<string | undefined>((resolve) => {
        runWithRequestContext(
          { requestId: 'ctx-beta-002', startedAt: Date.now() },
          () => setTimeout(() => resolve(getRequestId()), 2),
        );
      }),
    ]);

    expect(results).toEqual(['ctx-alpha-001', 'ctx-beta-002']);
    expect(getRequestId()).toBeUndefined();
  });

  it('normalizes dynamic UUID, numeric, and opaque path segments and extracts non-PII userId', () => {
    expect(
      normalizeDynamicRouteSegments(
        '/api/activities/12345/items/550e8400-e29b-41d4-a716-446655440000/runs/abcdef1234567890abcd?token=secret',
      ),
    ).toBe('/api/activities/:id/items/:uuid/runs/:id');
    expect(
      resolveMatchedRouteTemplate({
        originalUrl: '/api/plans/987654/workouts?filter=active',
        url: '/api/plans/987654/workouts?filter=active',
        path: '/',
      } as never),
    ).toBe('/api/plans/:id/workouts');
    expect(
      resolveMatchedRouteTemplate({
        baseUrl: '/api/activities',
        route: { path: '/:activityId' },
        originalUrl: '/api/activities/42',
      } as never),
    ).toBe('/api/activities/:activityId');

    expect(extractRequestUserId({ user: { id: 'usr_opaque_123' } })).toBe(
      'usr_opaque_123',
    );
    expect(extractRequestUserId({ session: { user: { id: 'u-99' } } })).toBe(
      'u-99',
    );
    expect(extractRequestUserId({ user: { id: 'runner@example.com' } })).toBeUndefined();
    expect(extractRequestUserId({ user: { id: 'bad id with spaces' } })).toBeUndefined();
  });
});

describe('log-redaction', () => {
  it('strips query strings and hashes from URLs and routes', () => {
    expect(
      stripUrlQueryAndHash(
        'https://api.trainingload.ai/activities/42?token=secret#frag',
      ),
    ).toBe('https://api.trainingload.ai/activities/42');
    expect(sanitizeRoutePath('/api/items/123?authorization=Bearer+abc#x')).toBe(
      '/api/items/123',
    );
  });

  it('redacts bearer tokens, MCP PATs, API keys, and query parameters in free text', () => {
    const raw =
      'GET /activities?token=raw-secret#top Authorization: Bearer abc.def.ghi token=tl_mcp_SECRET_123456 key=sk-proj-1234567890abcdef gh=ghp_1234567890abcdefghij ph=phc_1234567890abcdef';
    const cleaned = redactLogText(raw);

    expect(cleaned).not.toContain('raw-secret');
    expect(cleaned).not.toContain('abc.def.ghi');
    expect(cleaned).not.toContain('tl_mcp_SECRET_123456');
    expect(cleaned).not.toContain('sk-proj-1234567890abcdef');
    expect(cleaned).not.toContain('ghp_1234567890abcdefghij');
    expect(cleaned).not.toContain('phc_1234567890abcdef');
    expect(cleaned).toContain('Bearer [REDACTED]');
    expect(cleaned).toContain('tl_mcp_[REDACTED]');
    expect(cleaned).toContain('sk-[REDACTED]');
  });

  it('recursively redacts sensitive keys without mutating the source object', () => {
    const input = {
      route: '/mcp?code=abc',
      authorization: 'Bearer secret',
      nested: {
        cookie: 'sid=123',
        athlete_md: 'private health history',
        password: 'pw',
        ok: 42,
      },
      note: 'using tl_mcp_XYZ987654',
    };

    const redacted = redactLogObject(input) as Record<string, unknown>;
    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.note).toBe('using tl_mcp_[REDACTED]');
    expect(redacted.route).toBe('/mcp');
    expect(redacted.nested).toEqual({
      cookie: '[REDACTED]',
      athlete_md: '[REDACTED]',
      password: '[REDACTED]',
      ok: 42,
    });
    expect(input.authorization).toBe('Bearer secret');
  });

  it('strips query before token redaction, handles circular arrays and BigInt, and avoids ReDoS', () => {
    const mixed = redactLogText(
      'GET /oauth/cb?token=tl_mcp_secret999999&state=xyz Bearer abcdefghij',
    );
    expect(mixed).not.toContain('tl_mcp_secret999999');
    expect(mixed).not.toContain('state=xyz');
    expect(mixed).not.toContain('abcdefghij');
    expect(mixed).toContain('GET /oauth/cb Bearer [REDACTED]');

    const longPath = `/${'a'.repeat(50000)}`;
    const started = Date.now();
    expect(redactLogText(longPath)).toBe(longPath);
    expect(Date.now() - started).toBeLessThan(200);

    const circular: unknown[] = [];
    circular.push(circular, BigInt(42));
    expect(
      redactLogObject({ arr: circular, route: undefined, big: BigInt(99) }),
    ).toEqual({ arr: ['[CIRCULAR]', '42'], big: '99' });
  });
});
