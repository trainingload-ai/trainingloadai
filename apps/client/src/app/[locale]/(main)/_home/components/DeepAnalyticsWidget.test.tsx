import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import jaMessages from "../../../../../../../../packages/messages/client-core/ja.json";
import zhHantMessages from "../../../../../../../../packages/messages/client-core/zh-hant.json";
import { DeepAnalyticsWidget } from "./DeepAnalyticsWidget";

vi.mock("@/lib/store", () => ({
  useStore: () => ({ systemUnit: "metric" }),
}));

vi.mock("@/api/usePMC", () => ({
  usePMCData: () => ({ data: [], isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-power", () => ({
  usePowerDurationCurve: () => ({ data: null, isLoading: false, isFetching: false }),
  usePowerMmpHistory: () => ({ data: [], isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-pace", () => ({
  usePaceDistanceCurve: () => ({ data: null, isLoading: false, isFetching: false }),
}));

vi.mock("@/api/use-heart-rate", () => ({
  useHeartRateDurationCurve: () => ({
    data: null,
    isLoading: false,
    isFetching: false,
  }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { weight: 70 } }),
}));

vi.mock("@/hooks/useChartPalette", () => ({
  useChartPalette: () => ({
    grid: "#ccc",
    axis: "#666",
    series: ["#000", "#111", "#222"],
    foreground: "#000",
    mutedForeground: "#666",
    brand: "#0af",
    positive: "#0a0",
    negative: "#a00",
    warning: "#fa0",
  }),
}));

afterEach(() => {
  cleanup();
});

describe("DeepAnalyticsWidget i18n (Standards:S13)", () => {
  it("renders range tabs, dismiss button, and empty states from message catalogs in ja and zh-hant", () => {
    const { unmount } = render(
      <NextIntlClientProvider locale="ja" messages={jaMessages}>
        <DeepAnalyticsWidget
          metricKey="pmcCombined"
          title="PMC"
          onDismissFocus={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range30d,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.range90d,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.rangeYtd,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2HomePage.deepAnalytics.closeFocusedView,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(jaMessages.V2HomePage.deepAnalytics.noDataInRange),
    ).toBeInTheDocument();

    unmount();

    render(
      <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
        <DeepAnalyticsWidget
          metricKey="paceCurve"
          title="配速曲線"
          onDismissFocus={vi.fn()}
        />
      </NextIntlClientProvider>,
    );

    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.rangeYtd,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2HomePage.deepAnalytics.closeFocusedView,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(zhHantMessages.V2HomePage.deepAnalytics.noDataInRange),
    ).toBeInTheDocument();
  });

  it("renders inset focus ring inside card bounds for all deep-link sections when highlighted", () => {
    const metricKeys = [
      "pmcCombined",
      "powerCurve",
      "paceCurve",
      "heartRateCurve",
    ] as const;

    for (const metricKey of metricKeys) {
      const { container, rerender, unmount } = render(
        <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
          <DeepAnalyticsWidget
            metricKey={metricKey}
            title={metricKey}
            highlighted
          />
        </NextIntlClientProvider>,
      );

      const focusedCard = container.querySelector('[data-deep-link-focused="true"]');
      expect(focusedCard).not.toBeNull();
      expect(focusedCard).toHaveClass("rounded-card", "ring-2", "ring-inset", "ring-ring");
      expect(focusedCard?.className).not.toMatch(/\bring-offset-/);

      rerender(
        <NextIntlClientProvider locale="zh-hant" messages={zhHantMessages}>
          <DeepAnalyticsWidget
            metricKey={metricKey}
            title={metricKey}
            highlighted={false}
          />
        </NextIntlClientProvider>,
      );

      expect(container.querySelector('[data-deep-link-focused="true"]')).toBeNull();
      const card = container.firstElementChild;
      expect(card).not.toHaveClass("ring-2", "ring-inset", "ring-ring");

      unmount();
    }
  });
});
