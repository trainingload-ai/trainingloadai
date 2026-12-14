import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ActivityCardFooter } from "./activity-card-footer";
import type { V2ActivityListItem } from "@/api/v2-activities";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) =>
    key === "provider.manual" ? "Manual upload" : key,
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("ActivityCardFooter", () => {
  it("renders icon-only rounded app icons by default and reveals platform names on focus/hover tooltip", async () => {
    const activity = {
      hashId: "act-1",
      status: "READY",
      primaryProvider: "garmin",
      thirdPartyMappings: [
        {
          id: 1,
          provider: "strava",
          externalId: "s-1",
          syncDirection: "IMPORT",
          isPrimary: false,
          lastSyncedAt: null,
        },
        {
          id: 2,
          provider: "intervals_icu",
          externalId: "ic-1",
          syncDirection: "IMPORT",
          isPrimary: false,
          lastSyncedAt: null,
        },
        {
          id: 3,
          provider: "apple_health",
          externalId: "ah-1",
          syncDirection: "EXPORT",
          isPrimary: false,
          lastSyncedAt: null,
        },
      ],
      planLinkUiVisible: false,
      linkedPlanWorkout: null,
    } satisfies Pick<
      V2ActivityListItem,
      | "hashId"
      | "status"
      | "primaryProvider"
      | "thirdPartyMappings"
      | "planLinkUiVisible"
      | "linkedPlanWorkout"
    >;

    const { container } = render(<ActivityCardFooter activity={activity} />);

    // Platform names are not rendered inline next to icons
    expect(screen.queryByText("Garmin")).toBeNull();
    expect(screen.queryByText("Strava")).toBeNull();
    expect(screen.queryByText("Intervals.icu")).toBeNull();
    expect(screen.queryByText("Apple Health")).toBeNull();

    // Accessible icon triggers with aria-label, title, and keyboard focusability
    const garminIcon = screen.getByRole("img", { name: "Garmin" });
    const stravaIcon = screen.getByRole("img", { name: "Strava" });
    const intervalsIcon = screen.getByRole("img", { name: "Intervals.icu" });
    const appleHealthIcon = screen.getByRole("img", { name: "Apple Health" });

    expect(garminIcon).toHaveAttribute("title", "Garmin");
    expect(garminIcon).toHaveAttribute("tabindex", "0");
    expect(stravaIcon).toHaveAttribute("title", "Strava");
    expect(intervalsIcon).toHaveAttribute("title", "Intervals.icu");
    expect(appleHealthIcon).toHaveAttribute("title", "Apple Health");

    expect(
      container.querySelector('[data-provider-logo="garmin"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/garmin.png");
    expect(
      container.querySelector('[data-provider-logo="strava"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/strava.png");
    expect(
      container.querySelector('[data-provider-logo="intervals_icu"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/intervals-icu.png");
    expect(
      container.querySelector('[data-provider-logo="apple_health"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/apple-health.svg");

    // Focusing an icon reveals its Radix Tooltip with the platform name
    fireEvent.focus(intervalsIcon);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Intervals.icu");
  });

  it("renders manual upload icon with aria-label and hover/focus tooltip", async () => {
    const activity = {
      hashId: "act-2",
      status: "READY",
      primaryProvider: "manual",
      thirdPartyMappings: [],
      planLinkUiVisible: false,
      linkedPlanWorkout: null,
    } satisfies Pick<
      V2ActivityListItem,
      | "hashId"
      | "status"
      | "primaryProvider"
      | "thirdPartyMappings"
      | "planLinkUiVisible"
      | "linkedPlanWorkout"
    >;

    render(<ActivityCardFooter activity={activity} />);
    expect(screen.queryByText("Manual upload")).toBeNull();

    const manualIcon = screen.getByRole("img", { name: "Manual upload" });
    expect(manualIcon).toHaveAttribute("title", "Manual upload");
    expect(manualIcon).toHaveAttribute("tabindex", "0");

    fireEvent.focus(manualIcon);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Manual upload");
  });
});
