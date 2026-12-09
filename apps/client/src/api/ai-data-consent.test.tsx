import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { apiFetch } from "@/lib/api";
import { notifyAiDataConsentRequired } from "@/lib/ai-data-consent-events";
import { queryKeys } from "@/lib/query-keys";
import {
  useAiDataConsent,
  useUpdateAiDataConsent,
  type AiDataConsentStatus,
} from "./ai-data-consent";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
const granted: AiDataConsentStatus = {
  state: "GRANTED",
  granted: true,
  promptRequired: false,
  required: true,
  version: "test-v1",
  provider: "deepseek",
  recipient: "Test provider",
  decidedAt: null,
};
const declined: AiDataConsentStatus = {
  ...granted,
  state: "DECLINED",
  granted: false,
};
const clients: QueryClient[] = [];
function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: true, retryDelay: 0 } },
  });
  clients.push(client);
  return {
    client,
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  };
}
beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

describe("shared AI consent status", () => {
  it("reuses a fresh result when activity previews unmount and mount", async () => {
    vi.mocked(apiFetch).mockResolvedValue(granted);
    const { wrapper } = setup();
    const first = renderHook(() => useAiDataConsent(), { wrapper });
    await waitFor(() => expect(first.result.current.data?.granted).toBe(true));
    first.unmount();
    const second = renderHook(() => useAiDataConsent(), { wrapper });
    await waitFor(() => expect(second.result.current.data?.granted).toBe(true));
    expect(second.result.current.isFetching).toBe(false);
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
  it("immediately removes cached permission and refetches when the server requires reconsent", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(granted);
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useAiDataConsent(), { wrapper });
    await waitFor(() => expect(result.current.data?.granted).toBe(true));
    let resolve!: (status: AiDataConsentStatus) => void;
    vi.mocked(apiFetch).mockImplementationOnce(
      () =>
        new Promise<AiDataConsentStatus>((done) => {
          resolve = done;
        }) as never,
    );
    act(() => {
      notifyAiDataConsentRequired("AI_DATA_CONSENT_REQUIRED");
    });
    expect(
      client.getQueryData<AiDataConsentStatus>(queryKeys.ai.dataConsent())
        ?.granted,
    ).toBe(false);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    await act(async () => resolve(declined));
    await waitFor(() => expect(result.current.data?.state).toBe("DECLINED"));
  });
  it("uses a submitted decision immediately rather than retaining the fresh cached grant", async () => {
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(granted)
      .mockResolvedValueOnce(declined);
    const { wrapper } = setup();
    const { result } = renderHook(
      () => ({ status: useAiDataConsent(), update: useUpdateAiDataConsent() }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.status.data?.granted).toBe(true));
    await act(async () => {
      await result.current.update.mutateAsync({
        granted: false,
        source: "ACCOUNT_SETTINGS",
      });
    });
    await waitFor(() =>
      expect(result.current.status.data?.granted).toBe(false),
    );
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
  it("does not automatically retry a rate-limited status request", async () => {
    vi.mocked(apiFetch).mockRejectedValue({ status: 429 });
    const { wrapper } = setup();
    const { result } = renderHook(() => useAiDataConsent(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });
});
