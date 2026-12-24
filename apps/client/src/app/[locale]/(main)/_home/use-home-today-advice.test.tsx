import { StrictMode, type ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFetchError, apiFetch } from "@/lib/api";
import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import type { AiTodaySuggestionResponse } from "@/api/ai-today-suggestion";
import { useHomeTodayAdvice } from "./use-home-today-advice";

vi.mock("@/lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api")>();
  return {
    ...actual,
    apiFetch: vi.fn(),
  };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

const grantedConsent: AiDataConsentStatus = {
  state: "GRANTED",
  granted: true,
  promptRequired: false,
  required: true,
  version: "test-v1",
  provider: "deepseek",
  recipient: "Test provider",
  decidedAt: "2026-12-10T01:00:00.000Z",
};

const declinedConsent: AiDataConsentStatus = {
  ...grantedConsent,
  state: "DECLINED",
  granted: false,
  promptRequired: true,
};

const advicePayload: AiTodaySuggestionResponse = {
  version: 3,
  accessState: "ENABLED",
  refreshState: "IDLE",
  suggestion: {
    generationToken: "advice-1",
    date: "2026-12-24",
    triggerReason: "DAY_ROLLOVER",
    generatedAt: "2026-12-24T05:20:20.000Z",
    hasUnreadUpdate: true,
    headline: "Keep today easy",
    summary: "Do 30 minutes of easy aerobic spinning and monitor fatigue.",
    proactiveSignal: {
      kind: "OVERLOAD_WARNING",
      suggestedAction: "Want to lower today's intensity with Coach?",
    },
    recommendation: { kind: "TRAIN", durationMinutes: 30, intensity: "EASY" },
    confidence: "HIGH",
    evidence: [
      {
        code: "RECENT_LOAD",
        label: "Elevated fatigue",
        evidenceRefs: ["fact:1"],
      },
    ],
    primaryIntent: {
      type: "ASK_COACH",
      label: "Ask Trainingload AI",
      starterCode: "today-suggestion",
    },
    tags: ["Recovery"],
    validUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
  },
};

const clients: QueryClient[] = [];

function createWrapper(options?: { strict?: boolean }) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
    },
  });
  clients.push(client);
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) => {
      const content = (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      );
      return options?.strict ? <StrictMode>{content}</StrictMode> : content;
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) {
    client.clear();
  }
});

describe("useHomeTodayAdvice", () => {
  it("exits loading immediately once consent and today suggestion v3 resolve", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") return advicePayload;
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.accessState).toBe("ENABLED");
    expect(result.current.refreshState).toBe("IDLE");
    expect(result.current.suggestion?.summary).toBe(
      advicePayload.suggestion?.summary,
    );
    expect(result.current.suggestion?.hasUnreadUpdate).toBe(true);
  });

  it("optimistically marks suggestion opened and calls POST /ai/today-suggestion/open", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") return advicePayload;
      if (path === "/ai/today-suggestion/open") {
        return {
          ok: true,
          openedGenerationToken: "advice-1",
          openedAt: "2026-12-24T06:00:00.000Z",
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.suggestion?.hasUnreadUpdate).toBe(true);

    act(() => {
      result.current.markSuggestionOpened("advice-1");
    });

    expect(result.current.suggestion?.hasUnreadUpdate).toBe(false);
    expect(vi.mocked(apiFetch)).toHaveBeenCalledWith(
      "/ai/today-suggestion/open",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ generationToken: "advice-1" }),
      }),
    );
  });

  it("never gets stuck in skeleton when remounted within consent staleTime (StrictMode + cache hit)", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") return advicePayload;
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper({ strict: true });

    const firstMount = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );
    await waitFor(() => expect(firstMount.result.current.status).toBe("ready"));
    const callsAfterFirstMount = vi.mocked(apiFetch).mock.calls.length;
    firstMount.unmount();

    const secondMount = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    expect(secondMount.result.current.isLoading).toBe(false);
    expect(secondMount.result.current.status).toBe("ready");
    expect(secondMount.result.current.suggestion?.summary).toBe(
      advicePayload.suggestion?.summary,
    );
    expect(vi.mocked(apiFetch).mock.calls.length).toBe(callsAfterFirstMount);
  });

  it("renders SSR prefetched cached advice immediately while verifying in background (SWR)", async () => {
    const updatedAdvice: AiTodaySuggestionResponse = {
      ...advicePayload,
      suggestion: {
        ...advicePayload.suggestion!,
        generationToken: "advice-2",
        summary: "Updated guidance after background verification.",
      },
    };
    let resolveBackground!: (value: AiTodaySuggestionResponse) => void;
    vi.mocked(apiFetch).mockImplementation((path: string) => {
      if (path === "/ai/data-consent") return Promise.resolve(grantedConsent);
      if (path === "/ai/today-suggestion") {
        return new Promise<AiTodaySuggestionResponse>((resolve) => {
          resolveBackground = resolve;
        });
      }
      return Promise.reject(new Error(`Unexpected path: ${path}`));
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
          serverTodayAdvice: advicePayload,
          serverConsent: grantedConsent,
        }),
      { wrapper },
    );

    expect(result.current.isLoading).toBe(false);
    expect(result.current.status).toBe("ready");
    expect(result.current.isVerified).toBe(false);
    expect(result.current.suggestion?.summary).toBe(
      advicePayload.suggestion?.summary,
    );

    await waitFor(() => expect(resolveBackground).toBeTypeOf("function"));
    resolveBackground(updatedAdvice);

    await waitFor(() =>
      expect(result.current.suggestion?.summary).toBe(
        updatedAdvice.suggestion?.summary,
      ),
    );
    expect(result.current.isVerified).toBe(true);
  });

  it("maps ACCESS_DENIED from server cleanly to access_denied without fabricating advice", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        return {
          version: 3,
          accessState: "ACCESS_DENIED",
          refreshState: "IDLE",
          suggestion: null,
        } satisfies AiTodaySuggestionResponse;
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.status).toBe("access_denied"));
    expect(result.current.accessState).toBe("ACCESS_DENIED");
    expect(result.current.isAccessDenied).toBe(true);
    expect(result.current.suggestion).toBeNull();
  });

  it("exits loading immediately into consent_required when consent is declined", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return declinedConsent;
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    await waitFor(() =>
      expect(result.current.status).toBe("consent_required"),
    );
    expect(result.current.accessState).toBe("AI_DISABLED");
    expect(result.current.suggestion).toBeNull();
    expect(vi.mocked(apiFetch)).toHaveBeenCalledTimes(1);
  });

  it("surfaces syncing and error states honestly when suggestion is null", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        return {
          version: 3,
          accessState: "ENABLED",
          refreshState: "SYNCING",
          suggestion: null,
        } satisfies AiTodaySuggestionResponse;
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.status).toBe("syncing"));
    expect(result.current.refreshState).toBe("SYNCING");
    expect(result.current.suggestion).toBeNull();
  });

  it("exits loading into error state when today-suggestion fails", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") throw new Error("503 unavailable");
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.isError).toBe(true);
    expect(result.current.suggestion).toBeNull();
  });

  it("seeds Public Demo query cache directly from SSR advice without triggering a redundant mount-time POST", async () => {
    vi.mocked(apiFetch).mockRejectedValue(
      new Error(
        "POST /ai/today-suggestion should not be called on fresh demo SSR",
      ),
    );
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: true,
          serverTodayAdvice: advicePayload,
          serverDataUpdatedAt: Date.now(),
        }),
      { wrapper },
    );

    expect(result.current.status).toBe("ready");
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isVerified).toBe(true);
    expect(result.current.suggestion?.summary).toBe(
      advicePayload.suggestion?.summary,
    );
    await Promise.resolve();
    expect(vi.mocked(apiFetch)).not.toHaveBeenCalled();
  });

  it("renders loading skeleton (never error card) on cold-cache SSR before deviceTimezone hydrates, and transitions to generating on Retry", async () => {
    let resolveRetry!: (value: AiTodaySuggestionResponse) => void;
    let callCount = 0;
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        callCount += 1;
        if (callCount === 1) {
          return {
            version: 3,
            accessState: "ENABLED",
            refreshState: "ERROR",
            suggestion: null,
          } satisfies AiTodaySuggestionResponse;
        }
        return new Promise<AiTodaySuggestionResponse>((resolve) => {
          resolveRetry = resolve;
        });
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();
    const coldSsr: AiTodaySuggestionResponse = {
      version: 3,
      accessState: "ENABLED",
      refreshState: "IDLE",
      suggestion: null,
    };

    const { result, rerender } = renderHook(
      ({ tz }: { tz: string | null }) =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: tz,
          publicDemoActive: false,
          serverTodayAdvice: coldSsr,
          serverConsent: grantedConsent,
        }),
      { initialProps: { tz: null as string | null }, wrapper },
    );

    // Cold-cache SSR waiting for deviceTimezone shows loading skeleton (NOT error!)
    expect(result.current.status).toBe("loading");
    expect(result.current.isLoading).toBe(true);
    expect(result.current.isError).toBe(false);

    // Once timezone hydrates, first call returns ERROR
    rerender({ tz: "Asia/Shanghai" });
    await waitFor(() => expect(result.current.status).toBe("error"));

    // Clicking Retry immediately shows generating loading feedback
    act(() => {
      void result.current.refetch();
    });
    await waitFor(() => {
      expect(result.current.refreshState).toBe("GENERATING");
      expect(result.current.status).toBe("generating");
    });

    act(() => {
      resolveRetry(advicePayload);
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });

  it("preserves SSR SWR suggestion on transient non-401/403 client errors and drops it on 401/403, and deduplicates markSuggestionOpened calls per generationToken", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        throw new ApiFetchError("Bad Gateway", 502);
      }
      if (path === "/ai/today-suggestion/open") {
        return {
          ok: true,
          openedGenerationToken: "advice-1",
          openedAt: "2026-12-24T06:00:00.000Z",
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });
    const { wrapper } = createWrapper();

    const { result } = renderHook(
      () =>
        useHomeTodayAdvice({
          locale: "zh",
          deviceTimezone: "Asia/Shanghai",
          publicDemoActive: false,
          serverTodayAdvice: advicePayload,
          serverConsent: grantedConsent,
        }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.refreshState).toBe("ERROR"));
    // Transient 502 keeps valid SSR SWR suggestion visible
    expect(result.current.status).toBe("ready");
    expect(result.current.isVerified).toBe(false);
    expect(result.current.suggestion?.generationToken).toBe("advice-1");

    // Repeated markSuggestionOpened calls for the same token fire POST /open at most once
    act(() => {
      result.current.markSuggestionOpened("advice-1");
      result.current.markSuggestionOpened("advice-1");
    });
    expect(result.current.suggestion?.hasUnreadUpdate).toBe(false);
    const openCalls = vi
      .mocked(apiFetch)
      .mock.calls.filter(([p]) => p === "/ai/today-suggestion/open");
    expect(openCalls).toHaveLength(1);
  });

  it("Self-host / Desktop: skips /ai/data-consent completely, surfaces AI_NOT_CONFIGURED honestly, and enables once key is configured", async () => {
    const prevSelfHost = process.env.NEXT_PUBLIC_SELF_HOST_MODE;
    process.env.NEXT_PUBLIC_SELF_HOST_MODE = "core-local";
    try {
      let configured = false;
      vi.mocked(apiFetch).mockImplementation(async (path: string) => {
        if (path === "/ai/data-consent") {
          throw new Error("/ai/data-consent should not be fetched in Self-host");
        }
        if (path === "/ai/today-suggestion") {
          return configured
            ? advicePayload
            : ({
                version: 3,
                accessState: "AI_NOT_CONFIGURED",
                refreshState: "IDLE",
                suggestion: null,
              } satisfies AiTodaySuggestionResponse);
        }
        throw new Error(`Unexpected path: ${path}`);
      });
      const { wrapper } = createWrapper();

      const { result } = renderHook(
        () =>
          useHomeTodayAdvice({
            locale: "zh",
            deviceTimezone: "Asia/Shanghai",
            publicDemoActive: false,
          }),
        { wrapper },
      );

      await waitFor(() =>
        expect(result.current.status).toBe("ai_not_configured"),
      );
      expect(result.current.accessState).toBe("AI_NOT_CONFIGURED");
      expect(result.current.isAiNotConfigured).toBe(true);
      expect(result.current.isConsentRequired).toBe(false);
      expect(result.current.suggestion).toBeNull();
      expect(
        vi
          .mocked(apiFetch)
          .mock.calls.some(([path]) => path === "/ai/data-consent"),
      ).toBe(false);

      // Once key is configured, refetch immediately produces ready advice
      configured = true;
      await act(async () => {
        await result.current.refetch();
      });
      await waitFor(() => expect(result.current.status).toBe("ready"));
      expect(result.current.accessState).toBe("ENABLED");
      expect(result.current.suggestion?.summary).toBe(
        advicePayload.suggestion?.summary,
      );
    } finally {
      if (prevSelfHost === undefined) delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
      else process.env.NEXT_PUBLIC_SELF_HOST_MODE = prevSelfHost;
    }
  });
});
