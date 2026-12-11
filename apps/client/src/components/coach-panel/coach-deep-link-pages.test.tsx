import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../../../../packages/messages/client-core/en.json";
import { parseHomeMetricDeepLink } from "@/app/[locale]/(main)/_home/home-metric-deeplink";
import { DeepAnalyticsWidget } from "@/app/[locale]/(main)/_home/components/DeepAnalyticsWidget";
import { HealthRecordsPage } from "@/components/health/HealthRecordsPage";
import CompetitionsPage from "@/app/[locale]/(main)/competitions/page";
import FitnessMetricPage from "@/app/[locale]/(main)/dashboard/fitness-metric/page";
import { ZoneSettings } from "@/app/[locale]/(main)/account/component/zoneSettings";
import { BenchmarkType } from "@/api/settings";

const navMocks = vi.hoisted(() => ({
  searchParams: new URLSearchParams(),
  replace: vi.fn(),
  back: vi.fn(),
}));

const dataMocks = vi.hoisted(() => ({
  useHealthOverview: vi.fn(),
  useHealthObservations: vi.fn(),
  usePMCData: vi.fn(),
  usePowerDurationCurve: vi.fn(),
  usePaceDistanceCurve: vi.fn(),
  useHeartRateDurationCurve: vi.fn(),
  getCompetitionEvents: vi.fn(),
  metricHistoryPanelProps: vi.fn(),
  useUserZone: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => navMocks.searchParams,
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ replace: navMocks.replace, back: navMocks.back }),
  Link: ({ href, children, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ replace: navMocks.replace, back: navMocks.back }),
  routing: { locales: ["zh", "en"], defaultLocale: "en" },
}));
vi.mock("@/hooks/useSetPageTitle", () => ({ useSetPageTitle: () => {} }));
vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  usePcViewport: () => true,
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));
vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));
vi.mock("@/api/health-data", () => ({
  useHealthOverview: (...args: unknown[]) => dataMocks.useHealthOverview(...args),
  useHealthObservations: (...args: unknown[]) =>
    dataMocks.useHealthObservations(...args),
}));
vi.mock("@/api/usePMC", () => ({
  usePMCData: (...args: unknown[]) => dataMocks.usePMCData(...args),
}));
vi.mock("@/api/use-power", () => ({
  usePowerDurationCurve: (...args: unknown[]) =>
    dataMocks.usePowerDurationCurve(...args),
  usePowerMmpHistory: () => ({ data: [], isLoading: false }),
}));
vi.mock("@/api/use-pace", () => ({
  usePaceDistanceCurve: (...args: unknown[]) =>
    dataMocks.usePaceDistanceCurve(...args),
}));
vi.mock("@/api/use-heart-rate", () => ({
  useHeartRateDurationCurve: (...args: unknown[]) =>
    dataMocks.useHeartRateDurationCurve(...args),
}));
vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: (...args: unknown[]) =>
    dataMocks.getCompetitionEvents(...args),
}));
vi.mock("@/components/competition/competition-event-dialog", () => ({
  CompetitionEventDialog: () => null,
}));
vi.mock("@/hooks/useApiQuery", () => ({
  useSimpleApiQuery: () => ({ data: { ctl: 54.2, vo2Max: 58 } }),
}));
vi.mock("@/app/[locale]/(main)/dashboard/components/FitnessStatus/MetricHistoryDialog", () => ({
  MetricHistoryPanel: (props: Record<string, unknown>) => {
    dataMocks.metricHistoryPanelProps(props);
    return <div data-testid="mock-metric-history-panel">{String(props.metricKey)}</div>;
  },
}));
vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({
    data: {
      ftp: 260,
      maxHeartRate: 190,
      lthr: 172,
      restingHeartRate: 50,
      cs: 3.5,
      tp: 3.4,
    },
    isLoading: false,
  }),
}));
vi.mock("@/hooks/useUserZones", () => ({
  useUserZone: (...args: unknown[]) => dataMocks.useUserZone(...args),
  useUpdateUserZone: () => ({ mutateAsync: vi.fn() }),
  useResetUserZone: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/components/metric-cards/PurePmcDualPanelChart", () => ({
  PurePmcDualPanelChart: () => <div data-testid="pure-pmc" />,
}));
vi.mock("@/components/metric-cards/PureCurveProfileChart", () => ({
  PureCurveProfileChart: () => <div data-testid="pure-curve" />,
}));

beforeEach(() => {
  navMocks.searchParams = new URLSearchParams();
  dataMocks.useHealthOverview.mockReturnValue({
    isPending: false,
    isError: false,
    data: {
      endDate: "2026-11-01",
      days: [
        {
          date: "2026-10-31",
          metrics: [
            { type: "HYDRATION_ML", value: 1500, unit: "mL", provider: "MANUAL" },
          ],
        },
        {
          date: "2026-11-01",
          metrics: [
            { type: "HYDRATION_ML", value: 2100, unit: "mL", provider: "MANUAL" },
          ],
        },
      ],
    },
  });
  dataMocks.useHealthObservations.mockReturnValue({
    isPending: false,
    isError: false,
    data: { items: [], reports: [], truncated: false },
  });
  dataMocks.usePMCData.mockReturnValue({ data: [], isLoading: false });
  dataMocks.usePowerDurationCurve.mockReturnValue({ data: [], isLoading: false });
  dataMocks.usePaceDistanceCurve.mockReturnValue({ data: [], isLoading: false });
  dataMocks.useHeartRateDurationCurve.mockReturnValue({
    data: [],
    isLoading: false,
  });
  dataMocks.getCompetitionEvents.mockResolvedValue([]);
  dataMocks.useUserZone.mockReturnValue({
    data: {
      benchmark: BenchmarkType.CS,
      changeSource: "USER_MANUAL",
      zones: [{ name: "Z1 Easy", min: 0, max: 75 }],
    },
    isLoading: false,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Item 140: target business pages read URL query deep-link parameters", () => {
  it("/health reads ?date= and ?metric= to scope queries, filter rows, and highlight the focused metric", () => {
    navMocks.searchParams = new URLSearchParams(
      "date=2026-11-01&metric=hydration_ml",
    );
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <HealthRecordsPage />
      </NextIntlClientProvider>,
    );

    expect(dataMocks.useHealthOverview).toHaveBeenCalledWith(30, "2026-11-01");
    expect(dataMocks.useHealthObservations).toHaveBeenCalledWith(
      1,
      "2026-11-01",
      true,
    );
    expect(screen.getByText("2,100 mL")).toBeVisible();
    expect(screen.queryByText("1,500 mL")).toBeNull();
    expect(
      container.querySelector('[data-highlighted-metric="true"]'),
    ).toBeInTheDocument();
  });

  it("parses /metrics/* redirect query params (section, from, to, sport) and applies custom bounds & sport to DeepAnalyticsWidget", () => {
    expect(
      parseHomeMetricDeepLink(
        new URLSearchParams(
          "section=pmc&from=2026-10-01&to=2026-11-15&sport=RUN",
        ),
      ),
    ).toEqual({
      section: "pmc",
      widgetKey: "pmcCombined",
      from: "2026-10-01",
      to: "2026-11-15",
      sport: "RUN",
    });

    const { rerender, container } = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="pmcCombined"
          title="PMC"
          initialFrom="2026-10-01"
          initialTo="2026-11-15"
          highlighted
        />
      </NextIntlClientProvider>,
    );

    const expectedStart = dayjs("2026-10-01").startOf("day").toISOString();
    const expectedEnd = dayjs("2026-11-15").endOf("day").toISOString();
    expect(
      container.querySelector('[data-deep-link-focused="true"]'),
    ).toHaveAttribute("data-deep-link-range", "2026-10-01 – 2026-11-15");
    expect(dataMocks.usePMCData).toHaveBeenCalledWith({
      startDate: expectedStart,
      endDate: expectedEnd,
    });

    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          title="Pace Curve"
          initialFrom="2026-10-01"
          initialTo="2026-11-15"
          sportOverride="SWIM"
          highlighted
        />
      </NextIntlClientProvider>,
    );
    expect(dataMocks.usePaceDistanceCurve).toHaveBeenCalledWith(
      [
        {
          mode: "range",
          startDate: expectedStart,
          endDate: expectedEnd,
        },
      ],
      "SWIM",
    );

    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="powerCurve"
          title="Power Curve"
          initialFrom="2026-10-01"
          initialTo="2026-11-15"
          sportOverride="CYCLING"
        />
      </NextIntlClientProvider>,
    );
    expect(dataMocks.usePowerDurationCurve).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" })],
      "CYCLING",
    );

    rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DeepAnalyticsWidget
          metricKey="heartRateCurve"
          title="HR Curve"
          initialFrom="2026-10-01"
          initialTo="2026-11-15"
          sportOverride="RUN"
        />
      </NextIntlClientProvider>,
    );
    expect(dataMocks.useHeartRateDurationCurve).toHaveBeenCalledWith(
      [expect.objectContaining({ mode: "range" })],
      "RUN",
    );
  });

  it("/competitions reads ?eventId= and ?year= to load that year and highlight the matching event", async () => {
    navMocks.searchParams = new URLSearchParams("year=2027&eventId=ev-2");
    dataMocks.getCompetitionEvents.mockImplementation(
      async (_start: string, _end: string, status?: string) =>
        status === "CANCELLED"
          ? []
          : [
              {
                id: "ev-1",
                title: "Winter 10K",
                startDate: "2027-01-15",
                sportType: "RUN",
                importance: "MEDIUM",
                status: "PLANNED",
              },
              {
                id: "ev-2",
                title: "Spring Marathon",
                startDate: "2027-04-18",
                sportType: "RUN",
                importance: "HIGH",
                status: "PLANNED",
              },
            ],
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <CompetitionsPage />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );

    const targetBtn = await screen.findByRole("button", {
      name: /Spring Marathon/,
    });
    await waitFor(() => {
      expect(targetBtn).toHaveAttribute("data-highlighted-event", "true");
      expect(targetBtn).toHaveAttribute("aria-current", "true");
    });
  });

  it("/dashboard/fitness-metric reads ?metric=, ?from=, ?to=, and ?sport=", () => {
    navMocks.searchParams = new URLSearchParams(
      "metric=ctl&from=2026-11-01&to=2026-11-30&sport=RUN",
    );
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <FitnessMetricPage />
      </NextIntlClientProvider>,
    );

    expect(dataMocks.metricHistoryPanelProps).toHaveBeenCalledWith(
      expect.objectContaining({
        metricKey: "ctl",
        defaultRangeDays: "30",
        sportTypeOverride: "RUN",
      }),
    );
  });

  it("/account#zones ZoneSettings reads ?zoneTab= and ?sport= to focus the matching zone tab", () => {
    navMocks.searchParams = new URLSearchParams("zoneTab=pace&sport=RUN");
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ZoneSettings />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("tab", { name: "Pace" })).toHaveAttribute(
      "data-state",
      "active",
    );
    expect(dataMocks.useUserZone).toHaveBeenCalledWith("RUN", "PACE");
  });
});
