import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../packages/messages/client-core/en.json";

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => () => "",
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, ...props }: React.ComponentProps<"a">) => (
    <a href={href} {...props} />
  ),
}));
vi.mock("@/api/health-data", () => ({
  useHealthOverview: () => ({
    data: { days: [], endDate: "2026-12-03" },
    isPending: false,
  }),
}));
vi.mock("@/components/health/HealthOverviewSection", () => ({
  useHealthOverviewCopy: () => ({
    sleep: "Sleep",
    hrv: "HRV",
    restingHeartRate: "Resting heart rate",
  }),
  HealthMetricCard: () => <div>Health preview</div>,
  HealthMetricCardEmpty: () => <div>No health data</div>,
  HealthMetricCardLoading: () => <div>Loading health data</div>,
}));
vi.mock(
  "@/app/[locale]/(main)/dashboard/components/Overview/overview-model",
  () => ({
    buildOverviewMetricOptionGroups: () => [
      {
        group: "training",
        title: "Training metrics",
        options: [
          { key: "vo2Max", title: "VO2 max" },
          { key: "atl", title: "Fatigue" },
          { key: "ctl", title: "Fitness" },
        ],
      },
      {
        group: "activity",
        title: "Activity metrics",
        options: [{ key: "count", title: "Count" }],
      },
    ],
    getDashboardMetricTitle: ({ metricKey }: { metricKey: string }) =>
      metricKey,
    getDashboardMetricChartStyle: () => ({}),
  }),
);
vi.mock("next/dynamic", () => ({
  default:
    () =>
    ({ metricKey }: { metricKey: string }) => <div>Preview: {metricKey}</div>,
}));
vi.mock("@/hooks/useHomeMetricOverviewConfig", () => ({
  HOME_HEALTH_METRIC_KEYS: ["sleep", "hrv", "restingHeartRate"],
  isHomeHealthMetricKey: (key: string) =>
    ["sleep", "hrv", "restingHeartRate"].includes(key),
  useHomeMetricOverviewConfig: () => {
    const [draftLayout, setDraftLayout] = useState([
      { key: "sleep", span: 2 },
      { key: "hrv", span: 1 },
      { key: "restingHeartRate", span: 1 },
    ]);
    return {
      layout: draftLayout,
      draftLayout,
      setDraftLayout,
      isEditing: true,
      startEditing: vi.fn(),
      cancelEditing: vi.fn(),
      commitDraft: vi.fn(),
    };
  },
}));
import { HomeMetricsOverviewSection } from "./HomeMetricsOverviewSection";

afterEach(cleanup);
describe("home metric picker", () => {
  it("keeps the selected preview across rerenders and adds that metric", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <HomeMetricsOverviewSection />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add metric" }));
    const dialog = screen.getByRole("dialog");
    const fatigue = within(dialog).getByRole("tab", { name: "Fatigue" });
    fireEvent.mouseDown(fatigue, { button: 0, ctrlKey: false });
    expect(fatigue).toHaveAttribute("aria-selected", "true");
    expect(within(dialog).getByText("Preview: atl")).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(fatigue).toBeDisabled();
    expect(within(dialog).getByText("4/7")).toBeVisible();
    expect(
      within(dialog).getByRole("tab", { name: "VO2 max" }),
    ).toHaveAttribute("aria-selected", "true");
    expect(within(dialog).getByRole("tab", { name: "Sleep" })).toBeDisabled();
  });
});
