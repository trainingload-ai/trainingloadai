import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { Agent, EnvHttpProxyAgent } from 'undici';
import {
  COACH_LONG_TIMEOUT_THRESHOLD_MS,
  closeCachedCoachUpstreamDispatchers,
  coachUpstreamTransport,
  createCoachUpstreamFetch,
  getCoachUpstreamDispatcherCacheSize,
  mergeMandatoryLoopbackNoProxy,
  resolveCoachUpstreamDispatcher,
  resolveCoachUpstreamEffectiveTimeoutMs,
  resolveCoachUpstreamTransportConfig,
} from '../coach-upstream-transport';

describe('coach-upstream-transport (undici long-timeout & proxy-aware dispatcher)', () => {
  const originalEnv = process.env;

  afterEach(async () => {
    process.env = originalEnv;
    await closeCachedCoachUpstreamDispatchers();
    jest.restoreAllMocks();
  });

  it('keeps native default fetch when effective timeout is <= 240_000ms on remote providers', () => {
    const baseEnv: NodeJS.ProcessEnv = {
      DEPLOYMENT_MODE: 'cloud',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'sk-test',
    };

    expect(
      resolveCoachUpstreamEffectiveTimeoutMs({
        env: baseEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBe(0);
    expect(
      createCoachUpstreamFetch({
        env: baseEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBeUndefined();

    const boundaryEnv: NodeJS.ProcessEnv = {
      ...baseEnv,
      AI_COACH_STEP_TIMEOUT_MS: String(COACH_LONG_TIMEOUT_THRESHOLD_MS),
      AI_COACH_STREAM_IDLE_TIMEOUT_MS: '180000',
      REVIEW_MODEL_CALL_TIMEOUT_MS: '240000',
    };
    expect(
      resolveCoachUpstreamEffectiveTimeoutMs({
        env: boundaryEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBe(240_000);
    expect(
      createCoachUpstreamFetch({
        env: boundaryEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBeUndefined();
  });

  it('activates custom undici Agent with headersTimeout/bodyTimeout when any AI timeout exceeds 240_000ms', async () => {
    const timeoutKeys = [
      'AI_COACH_STEP_TIMEOUT_MS',
      'DEEPSEEK_STEP_TIMEOUT_MS',
      'ALIYUN_STEP_TIMEOUT_MS',
      'OPENROUTER_STEP_TIMEOUT_MS',
      'AI_COACH_STREAM_IDLE_TIMEOUT_MS',
      'DEEPSEEK_STREAM_IDLE_TIMEOUT_MS',
      'ALIYUN_STREAM_IDLE_TIMEOUT_MS',
      'OPENROUTER_STREAM_IDLE_TIMEOUT_MS',
      'OLLAMA_STREAM_IDLE_TIMEOUT_MS',
      'AI_COACH_TOTAL_TIMEOUT_MS',
      'REVIEW_MODEL_CALL_TIMEOUT_MS',
      'AI_TODAY_SUGGESTION_TIMEOUT_MS',
      'AI_PLAN_EXECUTION_ADVICE_TIMEOUT_MS',
      'AI_COACH_EXPLAINER_TIMEOUT_MS',
      'AI_COMPETITION_IMPACT_TIMEOUT_MS',
      'AI_COACH_COMPRESS_TIMEOUT_MS',
    ] as const;

    for (const key of timeoutKeys) {
      const env: NodeJS.ProcessEnv = {
        DEPLOYMENT_MODE: 'self-host',
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: 'openai',
        [key]: '420000',
      };
      const plan = resolveCoachUpstreamTransportConfig({
        env,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      });
      expect(plan).not.toBeNull();
      expect(plan?.headersTimeout).toBe(450_000);
      expect(plan?.bodyTimeout).toBe(450_000);
      expect(plan?.mode).toBe('direct');
    }

    // Just over 240_000ms uses the 330_000ms floor (> Node default 300_000ms)
    const floorPlan = resolveCoachUpstreamTransportConfig({
      env: {
        DEPLOYMENT_MODE: 'self-host',
        AI_COACH_STEP_TIMEOUT_MS: '240001',
      },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(floorPlan?.headersTimeout).toBe(330_000);
    expect(floorPlan?.bodyTimeout).toBe(330_000);

    // Local Ollama activates automatically with local 300_000ms baseline -> 330_000ms transport
    const localPlan = resolveCoachUpstreamTransportConfig({
      env: {
        DEPLOYMENT_MODE: 'self-host',
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: 'ollama',
      },
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
    });
    expect(localPlan?.headersTimeout).toBe(330_000);
    expect(localPlan?.bodyTimeout).toBe(330_000);
    expect(localPlan?.mode).toBe('direct');

    // Upper cap bounds configured timeout safely
    const cappedPlan = resolveCoachUpstreamTransportConfig({
      env: { AI_COACH_STEP_TIMEOUT_MS: '99999999' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(cappedPlan?.headersTimeout).toBe(3_630_000);
    expect(cappedPlan?.bodyTimeout).toBe(3_630_000);

    const dispatcher = resolveCoachUpstreamDispatcher({
      env: { AI_COACH_STEP_TIMEOUT_MS: '420000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(dispatcher).toBeInstanceOf(Agent);

    const fetchSpy = jest
      .spyOn(coachUpstreamTransport, 'fetch')
      .mockResolvedValue(new Response('ok') as never);
    const customFetch = createCoachUpstreamFetch({
      env: { AI_COACH_STEP_TIMEOUT_MS: '420000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(customFetch).toBeDefined();
    await customFetch!('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, passedInit] = fetchSpy.mock.calls[0];
    expect((passedInit as { dispatcher?: unknown })?.dispatcher).toBe(
      dispatcher,
    );
  });

  it('uses EnvHttpProxyAgent with mandatory loopback NO_PROXY when proxy env vars are configured and isolates from global process.env', () => {
    process.env = {
      ...originalEnv,
      HTTP_PROXY: 'http://global-leaked-proxy:9999',
      HTTPS_PROXY: 'http://global-leaked-proxy:9999',
    };

    // Custom env without proxies must NOT pick up global process.env proxies
    const isolatedDispatcher = resolveCoachUpstreamDispatcher({
      env: { AI_COACH_STEP_TIMEOUT_MS: '420000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(isolatedDispatcher).toBeInstanceOf(Agent);
    expect(isolatedDispatcher).not.toBeInstanceOf(EnvHttpProxyAgent);

    // Custom env WITH lowercase/uppercase proxy uses EnvHttpProxyAgent + loopback NO_PROXY
    const proxyEnv: NodeJS.ProcessEnv = {
      AI_COACH_STEP_TIMEOUT_MS: '420000',
      https_proxy: 'http://corp-proxy.internal:8080',
      no_proxy: 'corp.internal,LOCALHOST',
    };
    const proxyPlan = resolveCoachUpstreamTransportConfig({
      env: proxyEnv,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(proxyPlan?.mode).toBe('env-proxy');
    expect(proxyPlan?.httpsProxy).toBe('http://corp-proxy.internal:8080');
    expect(proxyPlan?.noProxy?.split(',')).toEqual(
      expect.arrayContaining([
        '127.0.0.1',
        'localhost',
        '::1',
        '[::1]',
        'corp.internal',
      ]),
    );

    const proxyDispatcher = resolveCoachUpstreamDispatcher({
      env: proxyEnv,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(proxyDispatcher).toBeInstanceOf(EnvHttpProxyAgent);

    // ALL_PROXY http(s) maps to both httpProxy and httpsProxy when unset
    const allProxyPlan = resolveCoachUpstreamTransportConfig({
      env: {
        AI_COACH_STEP_TIMEOUT_MS: '420000',
        ALL_PROXY: 'http://all-proxy.internal:3128',
      },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(allProxyPlan?.mode).toBe('env-proxy');
    expect(allProxyPlan?.httpProxy).toBe('http://all-proxy.internal:3128');
    expect(allProxyPlan?.httpsProxy).toBe('http://all-proxy.internal:3128');
    expect(allProxyPlan?.noProxy?.split(',')).toEqual(
      expect.arrayContaining(['127.0.0.1', 'localhost', '::1', '[::1]']),
    );
  });

  it('reuses cached dispatchers for identical config and safely closes evicted dispatchers beyond cache bound', async () => {
    const env1: NodeJS.ProcessEnv = { AI_COACH_STEP_TIMEOUT_MS: '420000' };
    const d1 = resolveCoachUpstreamDispatcher({
      env: env1,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      maxCacheSize: 2,
    });
    const d1Again = resolveCoachUpstreamDispatcher({
      env: { AI_COACH_STEP_TIMEOUT_MS: '420000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      maxCacheSize: 2,
    });
    expect(d1).toBeDefined();
    expect(d1Again).toBe(d1);
    expect(getCoachUpstreamDispatcherCacheSize()).toBe(1);

    const d2 = resolveCoachUpstreamDispatcher({
      env: { AI_COACH_STEP_TIMEOUT_MS: '480000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      maxCacheSize: 2,
    });
    expect(d2).not.toBe(d1);
    expect(getCoachUpstreamDispatcherCacheSize()).toBe(2);
    expect(d1!.closed).toBe(false);

    // Third distinct config evicts d1 and closes it cleanly
    const d3 = resolveCoachUpstreamDispatcher({
      env: { AI_COACH_STEP_TIMEOUT_MS: '540000' },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      maxCacheSize: 2,
    });
    expect(d3).not.toBe(d2);
    expect(getCoachUpstreamDispatcherCacheSize()).toBe(2);
    await new Promise((resolve) => setImmediate(resolve));
    expect(d1!.closed).toBe(true);
    expect(d2!.closed).toBe(false);
    expect(d3!.closed).toBe(false);
  });

  it('handles unsupported socks5 proxy schemes and invalid proxy URLs without crashing or leaking credentials to logs', () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    // Unsupported socks5:// for remote endpoint -> does not throw, does not silently bypass with bare Agent, logs sanitized warning
    const socksRemoteEnv: NodeJS.ProcessEnv = {
      AI_COACH_STEP_TIMEOUT_MS: '420000',
      ALL_PROXY: 'socks5://alice:supersecret-pass@socks.internal:1080',
    };
    expect(() =>
      createCoachUpstreamFetch({
        env: socksRemoteEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).not.toThrow();
    expect(
      createCoachUpstreamFetch({
        env: socksRemoteEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBeUndefined();

    // Unsupported socks5:// with loopback Ollama target -> still gets direct Agent because loopback bypasses proxy
    const socksLocalDispatcher = resolveCoachUpstreamDispatcher({
      env: socksRemoteEnv,
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
    });
    expect(socksLocalDispatcher).toBeInstanceOf(Agent);

    // Invalid proxy URL containing credentials must never leak credentials in logs
    const invalidProxyEnv: NodeJS.ProcessEnv = {
      AI_COACH_STEP_TIMEOUT_MS: '420000',
      HTTPS_PROXY: 'http://bob:top-secret-password@bad proxy:8080',
    };
    expect(() =>
      createCoachUpstreamFetch({
        env: invalidProxyEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).not.toThrow();

    // Reject non-root pathname, query string, or fragment in proxy URLs
    for (const badProxy of [
      'http://alice:path-secret@proxy.local:8080/proxy.pac',
      'http://alice:ui-secret@127.0.0.1:7890/ui',
      'http://alice:query-secret@proxy.local:8080?a=1',
      'http://alice:hash-secret@proxy.local:8080#frag',
    ]) {
      const badPlan = resolveCoachUpstreamTransportConfig({
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          HTTP_PROXY: badProxy,
        },
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      });
      expect(badPlan?.mode).toBe('direct');
      expect(badPlan?.warnings).toEqual([
        { key: 'HTTP_PROXY', reason: 'invalid_proxy_url' },
      ]);
    }

    const allWarnOutput = warnSpy.mock.calls
      .map((args) => args.join(' '))
      .join('\n');
    expect(allWarnOutput).not.toContain('alice');
    expect(allWarnOutput).not.toContain('supersecret-pass');
    expect(allWarnOutput).not.toContain('bob');
    expect(allWarnOutput).not.toContain('top-secret-password');
    expect(allWarnOutput).not.toContain('socks.internal');
    expect(allWarnOutput).not.toContain('bad proxy');
  });

  it('deduplicates and merges mandatory loopback entries into NO_PROXY', () => {
    expect(mergeMandatoryLoopbackNoProxy(undefined)).toBe(
      '127.0.0.1,localhost,::1,[::1]',
    );
    expect(
      mergeMandatoryLoopbackNoProxy(
        'corp.local, LOCALHOST, 127.0.0.1, .internal',
      ),
    ).toBe('127.0.0.1,localhost,::1,[::1],corp.local,.internal');
    // Preserve exact wildcard "*" without appending loopback hosts so undici
    // honors wildcard proxy bypass semantics.
    expect(mergeMandatoryLoopbackNoProxy('*')).toBe('*');
    expect(mergeMandatoryLoopbackNoProxy(' * ')).toBe('*');
    expect(mergeMandatoryLoopbackNoProxy('corp.local, *, other.local')).toBe(
      '*',
    );
  });

  it('activates custom long-timeout dispatcher for provider-specific stream idle and step timeout overrides', () => {
    const deepseekIdlePlan = resolveCoachUpstreamTransportConfig({
      env: {
        DEPLOYMENT_MODE: 'self-host',
        DEEPSEEK_STREAM_IDLE_TIMEOUT_MS: '400000',
      },
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
    });
    expect(deepseekIdlePlan?.headersTimeout).toBe(430_000);
    expect(deepseekIdlePlan?.bodyTimeout).toBe(430_000);
    expect(deepseekIdlePlan?.mode).toBe('direct');

    const openrouterStepPlan = resolveCoachUpstreamTransportConfig({
      env: {
        DEPLOYMENT_MODE: 'self-host',
        OPENROUTER_STEP_TIMEOUT_MS: '450000',
      },
      provider: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
    });
    expect(openrouterStepPlan?.headersTimeout).toBe(480_000);
    expect(openrouterStepPlan?.bodyTimeout).toBe(480_000);
    expect(openrouterStepPlan?.mode).toBe('direct');
  });

  it('falls back to native fetch instead of routing HTTPS through HTTP_PROXY when HTTPS_PROXY uses an unsupported scheme', () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    const mixedEnv: NodeJS.ProcessEnv = {
      AI_COACH_STEP_TIMEOUT_MS: '420000',
      HTTPS_PROXY: 'socks5://alice:mixed-secret@127.0.0.1:1080',
      HTTP_PROXY: 'http://bob:http-secret@127.0.0.1:8080',
    };

    const remotePlan = resolveCoachUpstreamTransportConfig({
      env: mixedEnv,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(remotePlan?.mode).toBe('fallback-native');
    expect(
      resolveCoachUpstreamDispatcher({
        env: mixedEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBeUndefined();
    expect(
      createCoachUpstreamFetch({
        env: mixedEnv,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      }),
    ).toBeUndefined();

    // Loopback targets still use direct Agent even when HTTPS_PROXY is socks5://
    const loopbackDispatcher = resolveCoachUpstreamDispatcher({
      env: mixedEnv,
      provider: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
    });
    expect(loopbackDispatcher).toBeInstanceOf(Agent);

    const allWarnOutput = warnSpy.mock.calls
      .map((args) => args.join(' '))
      .join('\n');
    expect(allWarnOutput).toContain('key=HTTPS_PROXY');
    expect(allWarnOutput).toContain('reason=unsupported_proxy_scheme');
    expect(allWarnOutput).not.toContain('alice');
    expect(allWarnOutput).not.toContain('mixed-secret');
    expect(allWarnOutput).not.toContain('bob');
    expect(allWarnOutput).not.toContain('http-secret');
    expect(allWarnOutput).not.toContain('127.0.0.1:1080');
    expect(allWarnOutput).not.toContain('127.0.0.1:8080');
  });

  it('falls back to native fetch across all mixed socks5 and http(s) proxy combinations without letting ALL_PROXY overwrite unsupported slots', () => {
    const mixedCases: Array<{
      label: string;
      env: NodeJS.ProcessEnv;
      expectedWarningKey: string;
    }> = [
      {
        label: 'HTTP_PROXY=socks5 + HTTPS_PROXY=http',
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          HTTP_PROXY: 'socks5://127.0.0.1:1080',
          HTTPS_PROXY: 'http://127.0.0.1:8080',
        },
        expectedWarningKey: 'HTTP_PROXY',
      },
      {
        label: 'HTTPS_PROXY=http + ALL_PROXY=socks5 (HTTP_PROXY unset)',
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          HTTPS_PROXY: 'http://127.0.0.1:8080',
          ALL_PROXY: 'socks5://127.0.0.1:1080',
        },
        expectedWarningKey: 'ALL_PROXY',
      },
      {
        label: 'HTTP_PROXY=http + ALL_PROXY=socks5 (HTTPS_PROXY unset)',
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          HTTP_PROXY: 'http://127.0.0.1:8080',
          ALL_PROXY: 'socks5://127.0.0.1:1080',
        },
        expectedWarningKey: 'ALL_PROXY',
      },
      {
        label:
          'HTTP_PROXY=socks5 + ALL_PROXY=http (must not overwrite HTTP_PROXY)',
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          HTTP_PROXY: 'socks5://127.0.0.1:1080',
          ALL_PROXY: 'http://127.0.0.1:8080',
        },
        expectedWarningKey: 'HTTP_PROXY',
      },
    ];

    for (const testCase of mixedCases) {
      const plan = resolveCoachUpstreamTransportConfig({
        env: testCase.env,
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
      });
      expect(plan?.mode).toBe('fallback-native');
      expect(plan?.warnings).toEqual(
        expect.arrayContaining([
          {
            key: testCase.expectedWarningKey,
            reason: 'unsupported_proxy_scheme',
          },
        ]),
      );
      expect(
        createCoachUpstreamFetch({
          env: testCase.env,
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
        }),
      ).toBeUndefined();

      // Loopback target remains direct Agent
      expect(
        resolveCoachUpstreamDispatcher({
          env: testCase.env,
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
        }),
      ).toBeInstanceOf(Agent);
    }

    // Both HTTP_PROXY and HTTPS_PROXY explicitly valid HTTP(S) alongside ALL_PROXY=socks5 still uses EnvHttpProxyAgent
    const clashPlan = resolveCoachUpstreamTransportConfig({
      env: {
        AI_COACH_STEP_TIMEOUT_MS: '420000',
        HTTP_PROXY: 'http://127.0.0.1:7890',
        HTTPS_PROXY: 'http://127.0.0.1:7890',
        ALL_PROXY: 'socks5://127.0.0.1:7890',
      },
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
    });
    expect(clashPlan?.mode).toBe('env-proxy');
    expect(clashPlan?.httpProxy).toBe('http://127.0.0.1:7890');
    expect(clashPlan?.httpsProxy).toBe('http://127.0.0.1:7890');
  });

  it('bypasses a configured HTTP proxy for loopback LLM endpoints via mandatory NO_PROXY', async () => {
    const server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = server.address() as AddressInfo;

    try {
      const customFetch = createCoachUpstreamFetch({
        env: {
          AI_COACH_STEP_TIMEOUT_MS: '420000',
          // Dead proxy port: any request routed through the proxy fails immediately.
          HTTP_PROXY: 'http://127.0.0.1:1',
          HTTPS_PROXY: 'http://127.0.0.1:1',
        },
        provider: 'ollama',
        baseUrl: `http://127.0.0.1:${port}/v1`,
      });
      expect(customFetch).toBeDefined();

      const res = await customFetch!(`http://127.0.0.1:${port}/v1/models`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
    } finally {
      await closeCachedCoachUpstreamDispatchers();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
