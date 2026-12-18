import { describe, expect, it } from '@jest/globals';
import {
  configureHttpServerTimeouts,
  HTTP_SERVER_HEADERS_TIMEOUT_MS,
  HTTP_SERVER_REQUEST_TIMEOUT_MS,
} from '../bootstrap-application';

describe('configureHttpServerTimeouts', () => {
  it('disables Node default 300s requestTimeout while keeping headersTimeout bounded', () => {
    const mockHttpServer = {
      requestTimeout: 300_000,
      headersTimeout: 60_000,
    };

    configureHttpServerTimeouts(mockHttpServer);

    expect(mockHttpServer.requestTimeout).toBe(HTTP_SERVER_REQUEST_TIMEOUT_MS);
    expect(mockHttpServer.requestTimeout).toBe(0);
    expect(mockHttpServer.headersTimeout).toBe(HTTP_SERVER_HEADERS_TIMEOUT_MS);
  });
});
