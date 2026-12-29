import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  DEFAULT_DOCS_FETCH_TIMEOUT_MS,
  DocsServiceUnavailableError,
  getCoachDocByRef,
  MAX_DOCS_FETCH_TIMEOUT_MS,
  MIN_DOCS_FETCH_TIMEOUT_MS,
  resolveDocsFetchTimeoutMs,
  searchCoachDocs,
} from '../docs-index';

describe('docs-index', () => {
  const originalFetch = global.fetch;

  function mockFetchOnce(body: unknown, ok = true, status = 200) {
    const text =
      typeof body === 'string' ? body : JSON.stringify(body ?? undefined);
    const fetchMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    fetchMock.mockResolvedValueOnce({
      ok,
      status,
      statusText: ok ? 'OK' : 'Broken',
      json: async () => body,
      text: async () => text,
    });
    global.fetch = fetchMock as never;
    return fetchMock;
  }

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('searches docs, groups duplicate page hits, filters by section, and ranks by score', async () => {
    const fetchMock = mockFetchOnce([
      {
        type: 'heading',
        url: '/zh/docs/plan/build#steps',
        content: 'Build plan steps',
        contentWithHighlights: [
          { content: 'Build ', styles: {} },
          { content: 'plan' },
        ],
      },
      {
        type: 'page',
        url: '/zh/docs/plan/build',
        content: 'Plan Builder',
        contentWithHighlights: [{ content: 'Structured &amp; safe plan' }],
      },
      {
        type: 'page',
        url: '/zh/docs/account/billing',
        content: 'Billing',
      },
      {
        type: 'heading',
        url: 'http://127.0.0.1:3000/zh/docs/plan/build',
        content: 'Ignored lower score duplicate',
      },
    ]);

    await expect(
      searchCoachDocs({
        query: 'plan',
        locale: 'zh',
        topK: 5,
        section: 'plan',
      }),
    ).resolves.toEqual([
      expect.objectContaining({
        id: '/zh/docs/plan/build',
        title: 'Plan Builder',
        description: 'Structured &amp; safe plan',
        url: 'http://127.0.0.1:3000/zh/docs/plan/build',
        slug: 'plan/build',
        score: 70,
        snippet: 'Ignored lower score duplicate',
        sourcePath: 'http://127.0.0.1:3000/zh/docs/plan/build',
      }),
      expect.objectContaining({
        id: '/zh/docs/plan/build#steps',
        score: 20,
        snippet: 'Build plan',
      }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/api/search?query=plan&locale=zh',
      {
        headers: {
          accept: 'application/json',
          'user-agent': 'trainingload-ai-coach/1.0',
        },
        signal: expect.any(AbortSignal),
      },
    );
  });

  it('loads a doc by ref, strips unsafe markup, decodes body entities, and truncates content', async () => {
    const longBody = `Intro &amp; guide ${'x'.repeat(700)}`;
    const fetchMock = mockFetchOnce(`
      <html>
        <head>
          <title>Plan Docs</title>
          <meta name="description" content="How to build a plan">
          <style>.hidden{display:none}</style>
          <script>window.bad = true</script>
        </head>
        <body>
          <main>
            <h1>Plan</h1>
            <svg><text>icon</text></svg>
            <p>${longBody}</p>
          </main>
        </body>
      </html>
    `);

    const result = await getCoachDocByRef({
      ref: 'zh:plan/build',
      maxChars: 500,
    });

    expect(result).toMatchObject({
      id: '/zh/docs/plan/build',
      locale: 'zh',
      title: 'Plan Docs',
      description: 'How to build a plan',
      url: 'http://127.0.0.1:3000/zh/docs/plan/build',
      slug: 'plan/build',
      truncated: true,
      sourcePath: 'http://127.0.0.1:3000/zh/docs/plan/build',
    });
    expect(result.content).toHaveLength(500);
    expect(result.content).toContain('Intro & guide');
    expect(result.content).not.toContain('window.bad');
    expect(result.content).not.toContain('icon');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/zh/docs/plan/build',
      {
        headers: {
          accept: 'text/html,application/xhtml+xml',
          'user-agent': 'trainingload-ai-coach/1.0',
        },
        signal: expect.any(AbortSignal),
      },
    );
  });

  it('throws useful errors for missing refs and failed fetches', async () => {
    await expect(getCoachDocByRef({ ref: '' })).rejects.toThrow(
      'Missing docs ref',
    );

    mockFetchOnce({ error: 'nope' }, false, 500);
    await expect(
      searchCoachDocs({ query: 'x', locale: 'en', topK: 1 }),
    ).rejects.toThrow('Docs search request failed: 500 Broken');
  });

  it('fetches from the configured service and returns public references', async () => {
    const env = process.env;
    process.env = {
      ...env,
      AI_DOCS_BASE_URL: 'http://docs:3000',
      NEXT_PUBLIC_DOCS_URL: 'https://docs.example.test',
      NEXT_PUBLIC_APP_URL: 'https://app.example.test',
    };
    try {
      jest.resetModules();
      const { searchCoachDocs, getCoachDocByRef } = await import('../docs-index');
      const fetchSearch = mockFetchOnce([
        { type: 'page', url: '/docs/guide/plan', content: 'Plan' },
      ]);
      const [result] = await searchCoachDocs({ query: 'plan', locale: 'en', topK: 1, section: 'guide' });
      expect(result.url).toBe('https://docs.example.test/docs/guide/plan');
      expect(fetchSearch.mock.calls[0][0]).toBe('http://docs:3000/api/search?query=plan&locale=en');

      const fetchPage = mockFetchOnce('<article>Plan guide</article>');
      await expect(getCoachDocByRef({ ref: result.url })).resolves.toMatchObject({
        url: result.url,
        content: 'Plan guide',
      });
      expect(fetchPage.mock.calls[0][0]).toBe('http://docs:3000/docs/guide/plan');
    } finally {
      process.env = env;
      jest.resetModules();
    }
  });

  it('throws DocsServiceUnavailableError on HTTP 502/503, network TypeError, and timeouts while preserving 404 semantics', async () => {
    mockFetchOnce({ error: 'bad gateway' }, false, 502);
    await expect(
      searchCoachDocs({ query: 'ctl', locale: 'en', topK: 3 }),
    ).rejects.toBeInstanceOf(DocsServiceUnavailableError);

    mockFetchOnce('service unavailable', false, 503);
    await expect(
      getCoachDocByRef({ ref: 'en:metrics/pmc/chronic-training-load' }),
    ).rejects.toMatchObject({
      name: 'DocsServiceUnavailableError',
      code: 'DOCS_SERVICE_UNAVAILABLE',
      reason: 'http_5xx',
      status: 503,
    });

    global.fetch = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockRejectedValueOnce(new TypeError('fetch failed')) as never;
    await expect(
      searchCoachDocs({ query: 'ctl', locale: 'en', topK: 3 }),
    ).rejects.toMatchObject({
      name: 'DocsServiceUnavailableError',
      reason: 'network',
    });

    const timeoutErr = new DOMException(
      'The operation timed out',
      'TimeoutError',
    );
    global.fetch = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockRejectedValueOnce(timeoutErr) as never;
    await expect(
      getCoachDocByRef({ ref: 'en:guide/ai-coach' }),
    ).rejects.toMatchObject({
      name: 'DocsServiceUnavailableError',
      reason: 'timeout',
    });

    // HTTP 404 must NOT be classified as service unavailability.
    mockFetchOnce('Not Found', false, 404);
    try {
      await getCoachDocByRef({ ref: 'en:guide/does-not-exist' });
      throw new Error('Expected 404 rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(DocsServiceUnavailableError);
      expect((error as Error).message).toContain('404');
    }
  });

  it('respects AI_DOCS_FETCH_TIMEOUT_MS with safe positive bounds and aborts hung fetches', async () => {
    const prev = process.env.AI_DOCS_FETCH_TIMEOUT_MS;
    try {
      delete process.env.AI_DOCS_FETCH_TIMEOUT_MS;
      expect(resolveDocsFetchTimeoutMs()).toBe(DEFAULT_DOCS_FETCH_TIMEOUT_MS);

      process.env.AI_DOCS_FETCH_TIMEOUT_MS = '8500';
      expect(resolveDocsFetchTimeoutMs()).toBe(8500);

      process.env.AI_DOCS_FETCH_TIMEOUT_MS = '100';
      expect(resolveDocsFetchTimeoutMs()).toBe(MIN_DOCS_FETCH_TIMEOUT_MS);

      process.env.AI_DOCS_FETCH_TIMEOUT_MS = '999999';
      expect(resolveDocsFetchTimeoutMs()).toBe(MAX_DOCS_FETCH_TIMEOUT_MS);

      process.env.AI_DOCS_FETCH_TIMEOUT_MS = 'not-a-number';
      expect(resolveDocsFetchTimeoutMs()).toBe(DEFAULT_DOCS_FETCH_TIMEOUT_MS);

      // Verify real AbortSignal.timeout fires on a hung fetch at minimum bound (1s).
      process.env.AI_DOCS_FETCH_TIMEOUT_MS = '1000';
      global.fetch = jest.fn(
        (_url: unknown, init?: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(
                init.signal?.reason ??
                  new DOMException('Timed out', 'TimeoutError'),
              );
            });
          }),
      ) as never;

      const startedAt = Date.now();
      await expect(
        searchCoachDocs({ query: 'hung', locale: 'en', topK: 1 }),
      ).rejects.toMatchObject({
        name: 'DocsServiceUnavailableError',
        reason: 'timeout',
      });
      expect(Date.now() - startedAt).toBeLessThan(2500);
    } finally {
      if (prev === undefined) {
        delete process.env.AI_DOCS_FETCH_TIMEOUT_MS;
      } else {
        process.env.AI_DOCS_FETCH_TIMEOUT_MS = prev;
      }
    }
  });
});
