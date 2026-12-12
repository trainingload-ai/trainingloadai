import {
  fireEvent,
  render as testingRender,
  screen,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { TrainingVisualizationV1 } from "@shared/training-visualization";
import zhMessages from "../../../../../../../packages/messages/client-core/zh.json";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TrainingVisualizationCard } from "./training-visualization-card";
import { CoachChartPreviewContext } from "./coach-preview-panel";

vi.mock("@/api/v2-activities", () => ({
  getActivityTimeline: vi.fn(async () => ({
    items: [],
    nextCursor: null,
    totalActivities: 0,
  })),
}));
function render(ui: ReactElement) {
  return testingRender(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {ui}
    </QueryClientProvider>,
  );
}

const fixture = (): TrainingVisualizationV1 => ({
  kind: "training_visualization",
  schemaVersion: 1,
  title: "近 30 天训练",
  intent: "LOOKUP",
  view: "METRIC_STRIP",
  x: { key: "label", type: "TIME" },
  series: [
    { key: "ACTIVITY_COUNT", unit: "count" },
    { key: "DURATION_MIN", unit: "min" },
  ],
  rows: [
    {
      key: "2026-09",
      label: "2026-09",
      values: { ACTIVITY_COUNT: 12, DURATION_MIN: 486.5 },
    },
  ],
  summary: { ACTIVITY_COUNT: 12, DURATION_MIN: 486.5 },
  provenance: {
    source: "ACTIVITIES",
    from: "2026-09-01",
    to: "2026-09-30",
    timezone: "Asia/Shanghai",
    groupBy: "MONTH",
    sportTypes: [],
    complete: true,
    truncated: false,
    coverage: { ACTIVITY_COUNT: 1, DURATION_MIN: 1 },
    fingerprint: "fixture",
  },
});

describe("TrainingVisualizationCard", () => {
  it("renders metric and body history with localized units and source, preserving the requested measure", () => {
    const value: TrainingVisualizationV1 = {
      ...fixture(),
      title: "体能与身体记录",
      intent: "TREND",
      view: "TABLE",
      series: [
        { key: "VO2_MAX", unit: "ml/kg/min" },
        { key: "HEIGHT", unit: "cm" },
        { key: "WEIGHT", unit: "kg" },
      ],
      rows: [
        {
          key: "2026-09-26",
          label: "2026-09-26",
          values: { VO2_MAX: 45.8, HEIGHT: 178, WEIGHT: 73.1 },
        },
      ],
      provenance: {
        ...fixture().provenance,
        source: "METRICS",
        metricSource: "ESTIMATED",
      },
    };
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={value} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("45.8 ml/kg/min")).toBeVisible();
    expect(screen.getByText("178 cm")).toBeVisible();
    expect(screen.getByText("73.1 kg")).toBeVisible();
    expect(screen.getByText(/历史估算/)).toBeVisible();
    expect(screen.queryByText("CTL")).not.toBeInTheDocument();
  });

  it("renders a server-owned metric strip with localized labels", () => {
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={fixture()} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("近 30 天训练")).toBeVisible();
    expect(screen.getByText("运动次数")).toBeVisible();
    expect(screen.getByText("12")).toBeVisible();
    expect(screen.getByText("486.5 min")).toBeVisible();
  });

  it("shows the measured duration and opens the selected measure from a historical card", () => {
    const openChart = vi.fn();
    const card: TrainingVisualizationV1 = {
      ...fixture(),
      rows: [],
      observedAt: "2026-09-30T12:00:00Z",
      detail: {},
      series: [
        { key: "AVG_HEART_RATE", unit: "bpm" },
        { key: "AVG_POWER", unit: "W" },
      ],
      summary: { AVG_HEART_RATE: 142.5, AVG_POWER: null },
      provenance: {
        ...fixture().provenance,
        coverage: { AVG_HEART_RATE: 0.667, AVG_POWER: 0 },
        coverageDetails: {
          AVG_HEART_RATE: { known: 40, total: 60, unit: "min" },
        },
      },
    };
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <CoachChartPreviewContext.Provider value={openChart}>
          <TrainingVisualizationCard
            payload={card}
            chartRef={{ messageId: "message", deliveryId: "delivery" }}
          />
        </CoachChartPreviewContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText(/40\/60.*覆盖率 67%/)).toBeVisible();
    const heartRate = screen.getByRole("button", {
      name: /查看图表 · 平均心率/,
    });
    expect(heartRate).toHaveTextContent("142.5 bpm");
    expect(screen.queryByRole("button", { name: /平均功率/ })).toBeNull();
    fireEvent.click(heartRate);
    expect(openChart).toHaveBeenCalledWith(
      expect.objectContaining({
        deliveryId: "delivery",
        messageId: "message",
        measure: "AVG_HEART_RATE",
      }),
      card.title,
    );
  });

  it("rejects an unversioned arbitrary chart payload", () => {
    const { container } = render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard
          payload={{ kind: "training_visualization", rows: [{ value: 999 }] }}
        />
      </NextIntlClientProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders axes, grid, series lines, and hover tooltip for trend charts", () => {
    const value: TrainingVisualizationV1 = {
      ...fixture(),
      intent: "TREND",
      view: "LINE",
      x: { key: "label", type: "TIME", label: "周" },
      series: [
        { key: "ATL", label: "ATL", unit: "load" },
        { key: "CTL", label: "CTL", unit: "load" },
      ],
      rows: [
        { key: "w1", label: "9/7", values: { ATL: 40, CTL: 43 } },
        { key: "w2", label: "9/14", values: { ATL: 48, CTL: 44 } },
      ],
      summary: { ATL: 48, CTL: 44 },
    };
    const { container } = render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={value} />
      </NextIntlClientProvider>,
    );

    expect(container.querySelector('[data-chart-axis="x"]')).toBeInTheDocument();
    expect(container.querySelector('[data-chart-axis="y"]')).toBeInTheDocument();
    expect(container.querySelector("[data-chart-grid]")).toBeInTheDocument();
    expect(
      container.querySelectorAll("[data-chart-series-line]").length,
    ).toBe(2);

    const svg = container.querySelector("[data-chart] svg");
    expect(svg).not.toBeNull();
    vi.spyOn(svg!, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 620,
      bottom: 220,
      width: 620,
      height: 220,
      toJSON: () => ({}),
    });
    fireEvent.mouseMove(svg!, { clientX: 600, clientY: 100 });
    const tooltip = container.querySelector("[data-chart-tooltip]");
    expect(tooltip).toBeInTheDocument();
    expect(tooltip?.textContent).toContain("9/14");
    expect(tooltip?.textContent).toContain("48");
  });

  it("paginates large data tables instead of mounting every row", () => {
    const value: TrainingVisualizationV1 = {
      ...fixture(),
      view: "TABLE",
      x: { key: "label", type: "TIME", label: "日期" },
      series: [{ key: "ACTIVITY_COUNT", unit: "count" }],
      rows: Array.from({ length: 25 }, (_, index) => ({
        key: `row-${index + 1}`,
        label: `第 ${index + 1} 条`,
        values: { ACTIVITY_COUNT: index + 1 },
      })),
      summary: { ACTIVITY_COUNT: 25 },
    };
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={value} />
      </NextIntlClientProvider>,
    );

    expect(screen.getByText("第 20 条")).toBeVisible();
    expect(screen.queryByText("第 21 条")).not.toBeInTheDocument();
    expect(screen.getByText("1–20 / 共 25 条")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "下一页" }));

    expect(screen.queryByText("第 1 条")).not.toBeInTheDocument();
    expect(screen.getByText("第 21 条")).toBeVisible();
    expect(screen.getByText("21–25 / 共 25 条")).toBeVisible();
    expect(screen.getByRole("button", { name: "下一页" })).toBeDisabled();
  });

  it("labels truncated results as partial data", () => {
    const value: TrainingVisualizationV1 = {
      ...fixture(),
      provenance: {
        ...fixture().provenance,
        complete: false,
        truncated: true,
      },
    };
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={value} />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText(
        "当前结果达到数据读取上限，仅展示已读取部分。请缩小时间范围后重新查看完整结果。",
      ),
    ).toBeVisible();
  });

  it("samples dense chart geometry while retaining metric history rows", () => {
    const rows = Array.from({ length: 200 }, (_, index) => ({
      key: `day-${index + 1}`,
      label: `D${index + 1}`,
      values: { DAILY_LOAD: index + 1 },
    }));
    const value: TrainingVisualizationV1 = {
      ...fixture(),
      intent: "TREND",
      view: "LINE",
      series: [{ key: "DAILY_LOAD", unit: "load" }],
      rows,
      summary: { DAILY_LOAD: 200 },
      provenance: { ...fixture().provenance, source: "METRICS" },
    };
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zhMessages}
        timeZone="Asia/Shanghai"
      >
        <TrainingVisualizationCard payload={value} />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByText(
        "图表抽样显示 160/200 个数据点。",
      ),
    ).toBeVisible();
    expect(screen.getByText("1–20 / 共 200 条")).toBeInTheDocument();
  });
});
