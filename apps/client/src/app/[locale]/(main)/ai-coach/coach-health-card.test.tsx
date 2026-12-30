import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachHealthCard, resolveCoachHealthUnit } from "./coach-health-card";
import { healthFixture } from "./__fixtures__/coach-data";

vi.mock("@/api/health-data", () => ({
  useHealthIntraday: () => ({ data: { current: [], previous: [] } }),
}));
vi.mock("@/components/health/HealthMetricMiniChart", () => ({
  HealthMetricMiniChart: ({ currentPoints }: { currentPoints: unknown[] }) => (
    <div data-testid="trend">{currentPoints.length}</div>
  ),
}));
describe("health daily records", () => {
  it("shows latest first, selects a daily summary, and restores the full trend", () => {
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zh}
        timeZone="Asia/Shanghai"
      >
        <CoachHealthCard payload={healthFixture} />
      </NextIntlClientProvider>,
    );
    const records = screen.getByRole("region", { name: "每日记录" });
    const rows = within(records).getAllByRole("button");
    expect(rows[0]).toHaveTextContent("54 bpm");
    expect(rows[0]).toHaveTextContent("-1 bpm");
    fireEvent.click(rows[0]);
    expect(rows[0]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("trend")).toHaveTextContent("1");
    expect(screen.getByText("仅有日汇总")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /返回趋势/ }));
    expect(screen.getByTestId("trend")).toHaveTextContent("7");
    expect(rows[0]).toHaveAttribute("aria-pressed", "false");
  });
  it("does not carry forward missing values when showing previous-day changes", () => {
    const payload = structuredClone(healthFixture);
    payload.chart!.points[payload.chart!.points.length - 2].value = undefined;
    render(
      <NextIntlClientProvider
        locale="zh"
        messages={zh}
        timeZone="Asia/Shanghai"
      >
        <CoachHealthCard payload={payload} />
      </NextIntlClientProvider>,
    );
    const records = screen.getByRole("region", { name: "每日记录" });
    const first = within(records).getAllByRole("button")[0];
    expect(within(first).getByLabelText(/较前一天/)).toHaveTextContent("—");
    expect(records.querySelectorAll("li")).toHaveLength(7);
    expect(within(records).getAllByRole("button")).toHaveLength(6);
  });

  it("maps units accurately for all 8 health metrics instead of hardcoding bpm", () => {
    expect(resolveCoachHealthUnit("hrv")).toBe("ms");
    expect(resolveCoachHealthUnit("sleep")).toBe("min");
    expect(resolveCoachHealthUnit("restingHeartRate")).toBe("bpm");
    expect(resolveCoachHealthUnit("sleepHeartRate")).toBe("bpm");
    expect(resolveCoachHealthUnit("spo2")).toBe("%");
    expect(resolveCoachHealthUnit("steps")).toBe("steps");
    expect(resolveCoachHealthUnit("stress")).toBe("");
    expect(resolveCoachHealthUnit("bodyBattery")).toBe("");

    const spo2Payload = {
      ...structuredClone(healthFixture),
      scope: { ...healthFixture.scope, metric: "spo2" as const },
      value: 98,
      chart: undefined,
      baseline: undefined,
      comparison: undefined,
    };
    const spo2View = render(
      <NextIntlClientProvider locale="zh" messages={zh} timeZone="Asia/Shanghai">
        <CoachHealthCard payload={spo2Payload} />
      </NextIntlClientProvider>,
    );
    expect(spo2View.container.textContent).toContain("血氧");
    expect(spo2View.container.textContent).toContain("98%");
    expect(spo2View.container.textContent).not.toContain("bpm");
    spo2View.unmount();

    const stepsPayload = {
      ...structuredClone(healthFixture),
      scope: { ...healthFixture.scope, metric: "steps" as const },
      value: 10542,
      chart: undefined,
      baseline: undefined,
      comparison: undefined,
    };
    const stepsView = render(
      <NextIntlClientProvider locale="zh" messages={zh} timeZone="Asia/Shanghai">
        <CoachHealthCard payload={stepsPayload} />
      </NextIntlClientProvider>,
    );
    expect(stepsView.container.textContent).toContain("步数");
    expect(stepsView.container.textContent).toContain("10,542 steps");
    expect(stepsView.container.textContent).not.toContain("bpm");
    stepsView.unmount();

    const stressPayload = {
      ...structuredClone(healthFixture),
      scope: { ...healthFixture.scope, metric: "stress" as const },
      value: 32,
      chart: undefined,
      baseline: undefined,
      comparison: undefined,
    };
    const stressView = render(
      <NextIntlClientProvider locale="zh" messages={zh} timeZone="Asia/Shanghai">
        <CoachHealthCard payload={stressPayload} />
      </NextIntlClientProvider>,
    );
    expect(stressView.container.textContent).toContain("压力");
    expect(stressView.container.textContent).toContain("32");
    expect(stressView.container.textContent).not.toContain("bpm");
    stressView.unmount();

    const battery = render(
      <NextIntlClientProvider locale="zh" messages={zh} timeZone="Asia/Shanghai">
        <CoachHealthCard
          payload={{
            ...stressPayload,
            scope: { ...stressPayload.scope, metric: "bodyBattery" },
          }}
        />
      </NextIntlClientProvider>,
    );
    expect(battery.container.textContent).toContain("身体电量");
    battery.unmount();
  });
});
