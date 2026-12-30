import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { VdotForecastSummary } from "./vdot-forecast-summary";
import { comparisonGreen, comparisonRed } from "@/lib/overview-comparison";
import messages from "../../../../packages/messages/client-core/en.json";

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/api/vdot-forecast", () => ({ useVdotForecast: mocks.query }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...props }: React.ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function forecast(point = 44.15) {
  mocks.query.mockReturnValue({
    isPending: false,
    data: {
      status: "READY",
      cutoffDate: "2026-11-10",
      estimatedCurrentLevel: 48,
      forecasts: [
        { week: 1, endDate: "2026-11-17", point, lower80: 42.1, upper80: 45.2 },
        { week: 4, endDate: "2026-12-08", point: 50, lower80: 49, upper80: 51 },
      ],
    },
  });
}
function show(compact = false, currentValue = "43", locale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <VdotForecastSummary compact={compact} currentValue={currentValue} />
    </NextIntlClientProvider>,
  );
}

describe("VO2max forecast presentation", () => {
  it("labels the personal model range as a reference without claiming calibrated coverage", () => {
    mocks.query.mockReturnValue({
      isPending: false,
      data: {
        status: "READY",
        cutoffDate: "2026-11-10",
        intervalKind: "REFERENCE",
        forecasts: [{ week: 1, endDate: "2026-11-17", point: 44.1, lower80: 42.1, upper80: 45.2 }],
      },
    });
    show();
    expect(screen.getByText("Reference range 42.1–45.2")).toBeInTheDocument();
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument();
  });
  it("pairs the current value with the same seven-day forecast on the card and detail", () => {
    forecast();
    const compact = show(true);
    expect(
      screen.getByLabelText(
        "In 7 days, estimated VO2max 44.2, Expected above current",
      ),
    ).toHaveClass(comparisonGreen);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    compact.unmount();
    show();
    expect(screen.getByText("Current VO2max")).toBeInTheDocument();
    expect(screen.getByText("43")).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        "In 7 days, estimated VO2max 44.2, Expected above current",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("80% prediction interval 42.1–45.2"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask coach" })).toHaveAttribute(
      "href",
      "/ai-coach?metricQuestion=vo2Max",
    );
  });

  it.each([
    [41.9, "Expected below current", comparisonRed],
    [43.04, "Expected to stay level", "text-muted-foreground"],
  ])(
    "communicates a forecast of %s without relying on color alone",
    (point, direction, color) => {
      forecast(point);
      show(true);
      expect(screen.getByLabelText(new RegExp(direction))).toHaveClass(color);
    },
  );

  it.each([
    ["zh", 44, "43", comparisonRed],
    ["zh-Hant", 42, "43", comparisonGreen],
    ["en", 44, "43", comparisonGreen],
    ["en", 42, "43", comparisonRed],
    ["zh", 43.04, "43", "text-muted-foreground"],
    ["zh", 44, "—", "text-muted-foreground"],
    ["de", 44, "43", "text-success"],
  ])("shows the same directional color on both surfaces in %s (%s vs %s)", (locale, point, current, expected) => {
    forecast(point);
    for (const compact of [true, false]) {
      const view = show(compact, current, locale);
      expect(view.container.querySelector("span[aria-label]")).toHaveClass(expected);
      view.unmount();
    }
  });

  it("does not infer a change when the displayed current value is unavailable", () => {
    forecast();
    show(true, "-");
    expect(
      screen.getByLabelText("In 7 days, estimated VO2max 44.2"),
    ).toHaveClass("text-muted-foreground");
  });

  it("keeps the current value visible while evidence is unavailable", () => {
    mocks.query.mockReturnValue({
      isPending: false,
      data: { status: "INSUFFICIENT_HISTORY", forecasts: [] },
    });
    show();
    expect(screen.getByText("43")).toBeInTheDocument();
    expect(
      screen.getByText(
        "More running records are needed for a 7-day forecast.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Expected in 7 days"),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ask coach" })).toHaveAttribute(
      "href",
      "/ai-coach?metricQuestion=vo2Max",
    );
  });
});
