import { StrictMode, type ReactNode } from "react";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import type { AiDataConsentStatus } from "@/api/ai-data-consent";
import type { AiTodaySuggestionResponse } from "@/api/ai-today-suggestion";
import { useHomeTodayAdvice } from "./use-home-today-advice";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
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
  version: 2,
  suggestionId: "advice-1",
  headline: "Keep today easy",
  summary: "Do 30 minutes of easy aerobic spinning and monitor fatigue.",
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
  secondaryIntents: [],
  validUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
  delivery: {
    state: "CACHED",
    reasonCode: "CACHE_HIT",
    generatedAt: "2026-12-11T05:20:20.000Z",
    cached: true,
  },
  tags: ["Recovery"],
  source: "cache",
  shouldRefresh: false,
  generatedAt: "2026-12-11T05:20:20.000Z",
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
  it("exits loading immediately once consent and today suggestion resolve", async () => {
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
    expect(result.current.isLoading).toBe(false);
    expect(result.current.resolvedAdvice?.summary).toBe(advicePayload.summary);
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

    // Simulate navigating back to Home 14 seconds later (within 60s consent staleTime and 5m advice staleTime).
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
    expect(secondMount.result.current.resolvedAdvice?.summary).toBe(
      advicePayload.summary,
    );
    expect(vi.mocked(apiFetch).mock.calls.length).toBe(callsAfterFirstMount);
  });

  it("renders SSR prefetched cached advice immediately with zero loading skeleton while verifying in background", async () => {
    const updatedAdvice: AiTodaySuggestionResponse = {
      ...advicePayload,
      suggestionId: "advice-2",
      summary: "Updated guidance after background verification.",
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

    // Immediately ready on render 1 without showing skeleton, but not yet verified.
    expect(result.current.isLoading).toBe(false);
    expect(result.current.status).toBe("ready");
    expect(result.current.isVerified).toBe(false);
    expect(result.current.resolvedAdvice?.summary).toBe(advicePayload.summary);

    await waitFor(() => expect(resolveBackground).toBeTypeOf("function"));
    resolveBackground(updatedAdvice);

    await waitFor(() =>
      expect(result.current.resolvedAdvice?.summary).toBe(
        updatedAdvice.summary,
      ),
    );
    expect(result.current.isVerified).toBe(true);
    expect(result.current.isLoading).toBe(false);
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
    expect(result.current.isLoading).toBe(false);
    expect(result.current.resolvedAdvice).toBeNull();
    expect(vi.mocked(apiFetch)).toHaveBeenCalledTimes(1);
  });

  it("exits loading into error state when today-suggestion fails or returns empty payload", async () => {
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
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isError).toBe(true);
  });

  it("exits loading into error state when today-suggestion returns an empty summary", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        return { ...advicePayload, summary: "   " };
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

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.isLoading).toBe(false);
  });

  it("exits loading into error state instead of skeleton or false consent prompt when consent fails", async () => {
    vi.mocked(apiFetch).mockRejectedValue({ status: 429 });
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
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isConsentRequired).toBe(false);
  });

  it("AS01: surfaces error instead of keeping stale unverified SSR TRAIN advice when live refresh fails", async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") throw new Error("network failure");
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

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.resolvedAdvice).toBeNull();
    expect(result.current.isVerified).toBe(false);
  });

  it("AS01: surfaces error instead of keeping expired advice when subsequent refresh fails", async () => {
    const expiredAdvice: AiTodaySuggestionResponse = {
      ...advicePayload,
      validUntil: new Date(Date.now() - 60_000).toISOString(),
    };
    let attempt = 0;
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/ai/data-consent") return grantedConsent;
      if (path === "/ai/today-suggestion") {
        attempt += 1;
        if (attempt === 1) return expiredAdvice;
        throw new Error("503 upstream failure");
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

    await waitFor(() => expect(result.current.status).toBe("error"));
    await result.current.refetch();
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.resolvedAdvice).toBeNull();
    expect(result.current.isVerified).toBe(false);
  });

  it("seeds Public Demo query cache directly from SSR advice without triggering a redundant mount-time POST", async () => {
    vi.mocked(apiFetch).mockRejectedValue(
      new Error("POST /ai/today-suggestion should not be called on fresh demo SSR"),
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
    expect(result.current.resolvedAdvice?.summary).toBe(advicePayload.summary);
    // Give microtasks a tick to confirm no client POST was dispatched.
    await Promise.resolve();
    expect(vi.mocked(apiFetch)).not.toHaveBeenCalled();
  });
});
