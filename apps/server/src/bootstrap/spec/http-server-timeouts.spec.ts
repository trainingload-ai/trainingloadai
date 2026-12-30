import { describe, expect, it } from '@jest/globals';
import {
  configureHttpServerTimeouts,
  HTTP_SERVER_HEADERS_TIMEOUT_MS,
  HTTP_SERVER_KEEP_ALIVE_TIMEOUT_MS,
  HTTP_SERVER_REQUEST_TIMEOUT_MS,
} from '../bootstrap-application';

describe('configureHttpServerTimeouts', () => {
  it('disables Node default 300s requestTimeout and aligns keepAliveTimeout below headersTimeout', () => {
    const mockHttpServer = {
      requestTimeout: 300_000,
      keepAliveTimeout: 5_000,
      headersTimeout: 60_000,
    };

    configureHttpServerTimeouts(mockHttpServer);

    expect(mockHttpServer.requestTimeout).toBe(HTTP_SERVER_REQUEST_TIMEOUT_MS);
    expect(mockHttpServer.requestTimeout).toBe(0);
    expect(mockHttpServer.keepAliveTimeout).toBe(
      HTTP_SERVER_KEEP_ALIVE_TIMEOUT_MS,
    );
    expect(mockHttpServer.keepAliveTimeout).toBe(65_000);
    expect(mockHttpServer.headersTimeout).toBe(HTTP_SERVER_HEADERS_TIMEOUT_MS);
    expect(mockHttpServer.headersTimeout).toBe(70_000);
    expect(mockHttpServer.headersTimeout).toBeGreaterThan(
      mockHttpServer.keepAliveTimeout,
    );
  });
});
