import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import zh from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachHealthCard } from "./coach-health-card";
import { previewHealth } from "./preview/preview-fixtures";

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
        <CoachHealthCard payload={previewHealth} />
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
    const payload = structuredClone(previewHealth);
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
});
