import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../../../../packages/messages/client-core/zh.json";
import { useHealthOverviewCopy } from "@/components/health/HealthOverviewSection";
import { HomeHealthTrend } from "./HomeHealthTrend";

function Trend({ metricKey = "hrv", ...props }: {
  metricKey?: "hrv" | "restingHeartRate" | "spo2" | "bodyBattery" | "stress" | "steps" | "sleep";
  onRetry?: () => void;
  loading?: boolean;
  offline?: boolean;
  retrying?: boolean;
}) {
  const copy = useHealthOverviewCopy();
  return <HomeHealthTrend copy={copy} metricKey={metricKey} {...props} />;
}

function show(onRetry?: () => void) {
  return render(
    <NextIntlClientProvider locale="zh" messages={zhMessages}>
      <Trend onRetry={onRetry} />
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("overview health states", () => {
  it("keeps the title and period control available without readings", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "HRV" }));
    const dialog = screen.getByRole("dialog", { name: "HRV" });
    expect(dialog).toHaveTextContent("暂无数据");
    fireEvent.click(within(dialog).getByRole("button", { name: "3天" }));
    expect(within(dialog).getByRole("button", { name: "3天" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("identifies the failed metric and allows retry from its detail", () => {
    const retry = vi.fn();
    show(retry);
    fireEvent.click(screen.getByRole("button", { name: "HRV" }));
    const dialog = screen.getByRole("dialog", { name: "HRV" });
    expect(dialog).toHaveTextContent("加载失败");
    fireEvent.click(within(dialog).getByRole("button", { name: "重试" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("switches from sleep stages to daily bars and back during loading", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <Trend metricKey="sleep" loading />
      </NextIntlClientProvider>,
    );
    const card = screen.getByRole("article");
    expect(card.querySelectorAll("[data-skeleton-stage]")).toHaveLength(5);
    fireEvent.click(within(card).getByRole("button", { name: "7天" }));
    expect(card.querySelectorAll("[data-skeleton-bar]")).toHaveLength(7);
    fireEvent.click(within(card).getByRole("button", { name: "睡眠" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "3天" }));
    expect(dialog.querySelectorAll("[data-skeleton-bar]")).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole("button", { name: "最近" }));
    expect(dialog.querySelectorAll("[data-skeleton-stage]")).toHaveLength(5);
  });

  it.each([
    ["hrv", "HRV", "dot"],
    ["restingHeartRate", "静息心率", "dot"],
    ["spo2", "血氧", "interval"],
    ["steps", "步数", "bar"],
    ["stress", "压力", "interval"],
    ["bodyBattery", "身体电量", "interval"],
  ] as const)(
    "matches the %s skeleton to the active range in both panels",
    (metricKey, title, shape) => {
      render(
        <NextIntlClientProvider locale="zh" messages={zhMessages}>
          <Trend metricKey={metricKey} loading />
        </NextIntlClientProvider>,
      );
      const marks = (root: HTMLElement) =>
        root.querySelectorAll(`[aria-busy="true"] [data-skeleton-${shape}]`);
      const card = screen.getByRole("article");
      expect(marks(card)).toHaveLength(7);
      fireEvent.click(screen.getByRole("button", { name: "3天" }));
      expect(marks(card)).toHaveLength(3);
      fireEvent.click(screen.getByRole("button", { name: title }));
      const dialog = screen.getByRole("dialog");
      expect(marks(dialog)).toHaveLength(3);
      fireEvent.click(within(dialog).getByRole("button", { name: "最近" }));
      expect(marks(dialog)).toHaveLength(metricKey === "spo2" ? 1 : 0);
      expect(dialog).not.toHaveTextContent("暂无数据");
      fireEvent.click(within(dialog).getByRole("button", { name: "7天" }));
      expect(marks(dialog)).toHaveLength(7);
      expect(marks(card)).toHaveLength(3);
    },
  );

  it("prevents overlapping retries and waits for connectivity when paused", () => {
    const retry = vi.fn();
    const view = (offline: boolean) => (
      <NextIntlClientProvider locale="zh" messages={zhMessages}>
        <Trend metricKey="restingHeartRate" onRetry={retry} retrying offline={offline} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(view(false));
    expect(screen.getByRole("button", { name: "重试" })).toBeDisabled();
    rerender(view(true));
    expect(screen.queryByRole("button", { name: "重试" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(zhMessages.ErrorBoundary.offline);
  });
});
