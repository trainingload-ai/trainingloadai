import {
  ProviderWebEvidenceAdapter,
  resolveProviderWebToolTimeoutMs,
} from './provider-web-evidence.adapter';
import {
  resolveDeepSeekWebToolTimeoutMs,
  type DeepSeekWebEvidenceAdapter,
} from './deepseek-web-evidence.adapter';

describe('ProviderWebEvidenceAdapter capabilities', () => {
  const original = process.env;
  const deepseek = {} as DeepSeekWebEvidenceAdapter;

  afterEach(() => {
    process.env = original;
  });

  function adapter(env: NodeJS.ProcessEnv) {
    process.env = { ...original, DEPLOYMENT_MODE: undefined, ...env };
    return new ProviderWebEvidenceAdapter(deepseek);
  }

  it('keeps self-host web access disabled until the owner enables it', () => {
    const gateway = adapter({
      SELF_HOST_MODE: 'core-local',
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: 'secret',
      AI_WEB_SEARCH_ENABLED: 'false',
    });

    expect(gateway.capabilities()).toEqual({ search: false, fetch: false });
  });

  it.each(['openai', 'openrouter', 'dashscope', 'gemini', 'xai'])(
    'exposes native search without arbitrary page fetch for %s',
    (provider) => {
      const prefix =
        provider === 'dashscope' ? 'DASHSCOPE' : provider.toUpperCase();
      const gateway = adapter({
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: provider,
        [`${prefix}_API_KEY`]: 'secret',
        AI_WEB_SEARCH_ENABLED: 'true',
      });

      expect(gateway.capabilities()).toEqual({ search: true, fetch: false });
    },
  );

  it('keeps DeepSeek search and fetch together', () => {
    const gateway = adapter({
      SELF_HOST_MODE: 'core-local',
      AI_PROVIDER: 'deepseek',
      DEEPSEEK_API_KEY: 'secret',
      AI_WEB_SEARCH_ENABLED: 'true',
    });

    expect(gateway.capabilities()).toEqual({ search: true, fetch: true });
  });

  it.each(['ollama', 'custom-openai-compatible'])(
    'does not claim controlled web search for %s',
    (provider) => {
      const gateway = adapter({
        SELF_HOST_MODE: 'core-local',
        AI_PROVIDER: provider,
        AI_API_KEY: 'secret',
        AI_WEB_SEARCH_ENABLED: 'true',
      });

      expect(gateway.capabilities()).toEqual({ search: false, fetch: false });
    },
  );

  it('resolves AI_WEB_TOOL_TIMEOUT_MS with fallback to DEEPSEEK_WEB_TOOL_TIMEOUT_MS within [1_000, 120_000]', () => {
    expect(resolveProviderWebToolTimeoutMs({})).toBe(15_000);
    expect(
      resolveProviderWebToolTimeoutMs({ AI_WEB_TOOL_TIMEOUT_MS: '45000' }),
    ).toBe(45_000);
    expect(
      resolveProviderWebToolTimeoutMs({
        AI_WEB_TOOL_TIMEOUT_MS: '45000',
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '30000',
      }),
    ).toBe(45_000);
    expect(
      resolveProviderWebToolTimeoutMs({
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '30000',
      }),
    ).toBe(30_000);
    expect(
      resolveProviderWebToolTimeoutMs({
        AI_WEB_TOOL_TIMEOUT_MS: '999',
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '25000',
      }),
    ).toBe(25_000);
    expect(
      resolveProviderWebToolTimeoutMs({
        AI_WEB_TOOL_TIMEOUT_MS: '120001',
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '120001',
      }),
    ).toBe(15_000);

    expect(resolveDeepSeekWebToolTimeoutMs({})).toBe(15_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({ DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '1000' }),
    ).toBe(1_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '120000',
      }),
    ).toBe(120_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '60000',
        AI_WEB_TOOL_TIMEOUT_MS: '45000',
      }),
    ).toBe(60_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({ AI_WEB_TOOL_TIMEOUT_MS: '45000' }),
    ).toBe(45_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '999',
        AI_WEB_TOOL_TIMEOUT_MS: '30000',
      }),
    ).toBe(30_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({ DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '999' }),
    ).toBe(15_000);
    expect(
      resolveDeepSeekWebToolTimeoutMs({
        DEEPSEEK_WEB_TOOL_TIMEOUT_MS: '120001',
        AI_WEB_TOOL_TIMEOUT_MS: '120001',
      }),
    ).toBe(15_000);
  });
});
