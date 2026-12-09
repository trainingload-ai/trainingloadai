import React from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiFetch } from "@/lib/api";
import {
  useActivityMetricAvailability,
  type MetricId,
} from "./useActivityMetric";

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
}));

describe("useActivityMetricAvailability", () => {
  afterEach(() => {
    vi.mocked(apiFetch).mockReset();
  });

  it("queries all candidate metrics with a single availability request instead of per-metric fan-out", async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      availableMetrics: ["speed", "heartRate", "cadence"],
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const metrics: MetricId[] = [
      "enhancedAltitude",
      "speed",
      "cadence",
      "stepLength",
      "heartRate",
      "power",
      "stanceTime",
      "verticalOscillation",
      "verticalRatio",
      "flightTime",
      "flightRatio",
      "totalSteps",
    ];

    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () => useActivityMetricAvailability("activity-42", metrics),
      { wrapper },
    );

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(apiFetch).toHaveBeenCalledTimes(1);
    const [calledUrl] = vi.mocked(apiFetch).mock.calls[0];
    expect(String(calledUrl)).toContain(
      "/charts/execute/activity/availability?activityId=activity-42&metrics=",
    );
    expect(Array.from(result.current.availableMetrics)).toEqual([
      "speed",
      "heartRate",
      "cadence",
    ]);
    queryClient.clear();
  });

  it("does not fire a request when candidate metrics list is empty", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(
      () => useActivityMetricAvailability("activity-42", []),
      { wrapper },
    );

    expect(result.current.isLoading).toBe(false);
    expect(result.current.availableMetrics.size).toBe(0);
    expect(apiFetch).not.toHaveBeenCalled();
    queryClient.clear();
  });
});
