import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  DEFAULT_DOCS_FETCH_TIMEOUT_MS,
  DocsServiceUnavailableError,
  extractMarkdownHeadings,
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

  it('loads a doc by ref from /api/docs-markdown first and falls back to HTML stripping when markdown returns 404', async () => {
    const longBody = `Intro &amp; guide ${'x'.repeat(700)}`;
    const fetchMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    fetchMock
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not Found',
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: { get: () => 'text/html; charset=utf-8' },
        text: async () => `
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
                <h2>Steps</h2>
                <svg><text>icon</text></svg>
                <p>${longBody}</p>
              </main>
            </body>
          </html>
        `,
      });
    global.fetch = fetchMock as never;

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
      headings: ['Steps'],
      truncated: true,
      sourcePath: 'http://127.0.0.1:3000/zh/docs/plan/build',
    });
    expect(result.content).toHaveLength(500);
    expect(result.content).toContain('Intro & guide');
    expect(result.content).not.toContain('window.bad');
    expect(result.content).not.toContain('icon');
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'http://127.0.0.1:3000/api/docs-markdown/zh/plan/build',
      {
        headers: {
          accept: 'text/markdown, text/plain;q=0.9',
          'user-agent': 'trainingload-ai-coach/1.0',
        },
        signal: expect.any(AbortSignal),
      },
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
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

  it('CI-24-3: prefers /api/docs-markdown/{locale}/{slug}, parses headings TOC, attaches heading to search hits, and downranks mcp/tools for general MCP queries', async () => {
    const connectMdxPath = path.resolve(
      __dirname,
      '../../../../../../docs/content/docs/en/mcp/connect.mdx',
    );
    const connectMdx = fs.readFileSync(connectMdxPath, 'utf8');
    expect(connectMdx).toContain('/settings/mcp');
    expect(connectMdx).toContain('Account → Connect External AI');
    expect(connectMdx).toContain('Account → Authorized Applications');

    const markdownBody = [
      '# Connect an AI client',
      '> Choose the connection guide for MCP clients.',
      'Canonical URL: https://www.trainingload.ai/docs/mcp/connect',
      '',
      '## Where to change MCP settings',
      'Open **Account → Connect External AI** (`/settings/mcp`) and **Account → Authorized Applications** (`/account`).',
      '',
      '## Revoke or reconnect',
      'Revoke access anytime from `/account`.',
    ].join('\n');

    const fetchMock = jest.fn<(...args: unknown[]) => Promise<unknown>>();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => 'text/markdown; charset=utf-8' },
      text: async () => markdownBody,
    });
    global.fetch = fetchMock as never;

    const doc = await getCoachDocByRef({ ref: 'en:mcp/connect' });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/api/docs-markdown/en/mcp/connect',
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: 'text/markdown, text/plain;q=0.9',
        }),
      }),
    );
    expect(doc.title).toBe('Connect an AI client');
    expect(doc.headings).toEqual([
      'Where to change MCP settings',
      'Revoke or reconnect',
    ]);
    expect(doc.content).toContain('/settings/mcp');
    expect(extractMarkdownHeadings(markdownBody)).toEqual([
      'Where to change MCP settings',
      'Revoke or reconnect',
    ]);

    // Search downranks 231KB mcp/tools for "change mcp settings" so mcp/connect lands in Top-2.
    mockFetchOnce([
      { type: 'page', url: '/docs/mcp/tools', content: 'MCP Tools Reference' },
      { type: 'heading', url: '/docs/mcp/tools', content: 'MCP settings parameter' },
      { type: 'heading', url: '/docs/mcp/tools', content: 'Extra schema' },
      {
        type: 'page',
        url: '/docs/mcp/connect',
        content: 'Connect an AI client',
      },
      {
        type: 'heading',
        url: '/docs/mcp/connect',
        content: 'Where to change MCP settings',
      },
      {
        type: 'page',
        url: '/docs/mcp/security',
        content: 'MCP security and privacy',
      },
    ]);

    const ranked = await searchCoachDocs({
      query: 'change mcp settings',
      locale: 'en',
      topK: 5,
    });
    expect(ranked.slice(0, 2).map((item) => item.slug)).toContain('mcp/connect');
    expect(ranked[0].slug).toBe('mcp/connect');
    expect(ranked[0].heading).toBe('Where to change MCP settings');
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

      const fetchPage = mockFetchOnce('# Plan\n\nPlan guide');
      await expect(getCoachDocByRef({ ref: result.url })).resolves.toMatchObject({
        url: result.url,
        content: '# Plan\n\nPlan guide',
      });
      expect(fetchPage.mock.calls[0][0]).toBe('http://docs:3000/api/docs-markdown/en/guide/plan');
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

    // HTTP 404 must NOT be classified as service unavailability (even after HTML fallback 404).
    const fetch404 = jest
      .fn<(...args: unknown[]) => Promise<unknown>>()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not Found',
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => 'Not Found',
      });
    global.fetch = fetch404 as never;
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
