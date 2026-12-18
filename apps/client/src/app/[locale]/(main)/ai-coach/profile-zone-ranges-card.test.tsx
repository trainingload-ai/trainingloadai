import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import enMessages from "../../../../../../../packages/messages/client-core/en.json";
import { useStore } from "@/lib/store";
import { CoachCardDetailsContext } from "./cards/CoachCard";
import { ProfileZoneRangesCard } from "./profile-zone-ranges-card";

afterEach(() => {
  cleanup();
  useStore.setState({ systemUnit: "metric" });
});

const payload = {
  kind: "profile_zone_ranges",
  sportType: "RUN",
  pace: { benchmark: "VO2MAX", zones: [{ order: 1, min: 0.35, max: 0.4 }] },
  heartRate: { benchmark: "LTHR", zones: [{ order: 1, min: 120, max: 140 }] },
};

describe("zone result headings", () => {
  it.each([
    { kind: "profile_zone_ranges", sportType: "RUN" },
    {
      kind: "profile_zone_ranges",
      sportType: "RUN",
      pace: { configured: false, zones: [] },
      heartRate: { configured: false, zones: [] },
      power: { configured: false, zones: [] },
    },
  ])(
    "renders an empty standalone result once without a disclosure",
    (empty) => {
      const { container } = render(
        <NextIntlClientProvider locale="zh" messages={messages}>
          <ProfileZoneRangesCard payload={empty} />
        </NextIntlClientProvider>,
      );
      expect(screen.getByText("跑步训练区间")).toBeVisible();
      expect(screen.getAllByText("当前运动暂无可用区间明细。")).toHaveLength(1);
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(
        container.querySelector('[data-coach-card="result"]'),
      ).toBeVisible();
      expect(
        container.querySelector('[data-coach-card="collapsible"]'),
      ).toBeNull();
    },
  );

  it("keeps one empty result inside the Timeline without an inner heading or toggle", () => {
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard
            payload={{ kind: "profile_zone_ranges", sportType: "RUN" }}
          />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByRole("region", { name: "跑步训练区间" })).toBeVisible();
    expect(screen.getAllByText("当前运动暂无可用区间明细。")).toHaveLength(1);
    expect(container.querySelector("header")).toBeNull();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("restores the usual disclosure and metric tabs when an empty snapshot gains data", () => {
    const view = (value: unknown) => (
      <NextIntlClientProvider locale="zh" messages={messages}>
        <ProfileZoneRangesCard payload={value} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(
      view({ kind: "profile_zone_ranges", sportType: "RUN" }),
    );
    rerender(view(payload));
    expect(
      screen.queryByText("当前运动暂无可用区间明细。"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByText("基准：VO2MAX")).toBeVisible();
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("omits redundant headings inside the Timeline while keeping accessible context and metric switching", () => {
    const { container } = render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard payload={payload} />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(container.querySelector("header")).toBeNull();
    expect(screen.queryByText("跑步训练区间")).toBeNull();
    expect(screen.getByRole("region", { name: "跑步训练区间" })).toBeVisible();
    expect(screen.getByText("基准：VO2MAX")).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "心率" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(screen.getByText("基准：LTHR")).toBeVisible();
    expect(screen.getByRole("table")).toHaveTextContent("120");
  });

  it("keeps a single metric identifiable with an active tab and a separate benchmark", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard payload={{ ...payload, pace: undefined }} />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    const tab = screen.getByRole("tab", { name: "心率" });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "心率" })).toContainElement(
      screen.getByRole("table"),
    );
    const benchmark = screen.getByText("基准：LTHR");
    expect(benchmark.parentElement).toContainElement(
      screen.getByRole("tablist"),
    );
    expect(screen.getByRole("tabpanel")).not.toContainElement(benchmark);
  });

  it("keeps the standalone historical card title and disclosure", () => {
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <ProfileZoneRangesCard payload={payload} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("跑步训练区间")).toBeVisible();
    const toggle = screen.getByRole("button");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getByRole("table")).toBeVisible();
  });

  it("renders Faster/Slower pace headers, rounds seconds consistently, and supports both legacy and additive payloads", () => {
    const legacyPayload = {
      kind: "profile_zone_ranges",
      sportType: "RUN",
      unitHints: { pace: "sec_per_meter", heartRate: "bpm", power: "watt" },
      pace: {
        benchmark: "VO2MAX",
        zones: [{ order: 1, name: "Z1 Easy (E)", min: 0.59963, max: 0.75208 }],
      },
    };
    const additivePayload = {
      ...legacyPayload,
      pace: {
        ...legacyPayload.pace,
        paceSemantics: "LOWER_VALUE_IS_FASTER",
        preferredUnitSystem: "METRIC",
        zones: [
          {
            order: 1,
            name: "Z1 Easy (E)",
            min: 0.59963,
            max: 0.75208,
            fasterBoundFormatted: "10:00/km",
            slowerBoundFormatted: "12:32/km",
            displayRange: "10:00–12:32/km",
          },
        ],
      },
    };

    for (const candidate of [legacyPayload, additivePayload]) {
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <CoachCardDetailsContext.Provider value={true}>
            <ProfileZoneRangesCard payload={candidate} />
          </CoachCardDetailsContext.Provider>
        </NextIntlClientProvider>,
      );
      expect(screen.getByText("Faster (min/km)")).toBeVisible();
      expect(screen.getByText("Slower (min/km)")).toBeVisible();
      // 0.59963 * 1000 = 599.63s -> rounds to 10:00 (not 09:59)
      expect(screen.getByText("10:00")).toBeVisible();
      expect(screen.getByText("12:32")).toBeVisible();
      unmount();
    }
  });

  it("renders imperial RUN (/mi), imperial SWIM (/100yd), and CYCLING speed (km/h & mph)", () => {
    useStore.setState({ systemUnit: "imperial" });
    const runView = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard
            payload={{
              kind: "profile_zone_ranges",
              sportType: "RUN",
              pace: {
                benchmark: "VO2MAX",
                zones: [{ order: 1, name: "Z1", min: 0.5997, max: 0.75217 }],
              },
            }}
          />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Faster (min/mi)")).toBeVisible();
    expect(screen.getByText("16:05")).toBeVisible();
    expect(screen.getByText("20:11")).toBeVisible();
    runView.unmount();

    const swimView = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard
            payload={{
              kind: "profile_zone_ranges",
              sportType: "SWIM",
              pace: {
                benchmark: "CS",
                zones: [{ order: 1, name: "Z1", min: 1.0, max: 1.2 }],
              },
            }}
          />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Faster (min/100yd)")).toBeVisible();
    expect(screen.getByText("01:31")).toBeVisible();
    expect(screen.getByText("01:50")).toBeVisible();
    swimView.unmount();

    useStore.setState({ systemUnit: "metric" });
    render(
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachCardDetailsContext.Provider value={true}>
          <ProfileZoneRangesCard
            payload={{
              kind: "profile_zone_ranges",
              sportType: "CYCLING",
              focusMetric: "pace",
              pace: {
                benchmark: "CUSTOM",
                zones: [{ order: 1, name: "Z1", min: 0.12, max: 0.15 }],
              },
            }}
          />
        </CoachCardDetailsContext.Provider>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("较快 (km/h)")).toBeVisible();
    expect(screen.getByText("较慢 (km/h)")).toBeVisible();
    expect(screen.getByText("30.0")).toBeVisible();
    expect(screen.getByText("24.0")).toBeVisible();
  });
});
