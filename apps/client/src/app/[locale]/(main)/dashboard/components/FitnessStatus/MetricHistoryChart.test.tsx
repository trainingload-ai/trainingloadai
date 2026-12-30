import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getUserFitnessMetricAutoHistory } from "@/api/settings";
import { MetricHistoryChartByKey } from "./MetricHistoryChart";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/api/vdot-forecast", () => ({ useVdotForecast: () => ({}) }));
vi.mock("@/lib/store", () => ({ useStore: () => ({ systemUnit: "metric" }) }));
vi.mock("@/api/settings", () => ({
  getUserFitnessMetricAutoHistory: vi.fn(),
  getUserFitnessMetricEffectiveHistory: async () => [],
}));
vi.mock("./MetricHistoryChartView", () => ({
  MetricHistoryChartView: ({ isLoading, isSynthesizedBaseline }: {
    isLoading: boolean;
    isSynthesizedBaseline: boolean;
  }) => <div>{isLoading ? "loading" : isSynthesizedBaseline ? "baseline" : "history"}</div>,
}));

afterEach(cleanup);

it("retries the selected sport and range even when a current value can seed an empty chart", async () => {
  const history = vi.mocked(getUserFitnessMetricAutoHistory);
  history.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce([]);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (days: "30" | "90") => (
    <QueryClientProvider client={client}>
      <MetricHistoryChartByKey
        overview metricKey="lthr" rangeDays={days}
        fallbackCurrentValue={169} sportTypeOverride="RUN"
      />
    </QueryClientProvider>
  );
  const { rerender } = render(view("90"));
  await screen.findByText("baseline");
  rerender(view("30"));
  fireEvent.click(await screen.findByRole("button", { name: "retry" }));
  await screen.findByText("baseline");
  expect(history.mock.calls).toHaveLength(3);
  expect(history.mock.calls[2]).toEqual(history.mock.calls[1]);
  expect(history.mock.calls[2]).not.toEqual(history.mock.calls[0]);
});
