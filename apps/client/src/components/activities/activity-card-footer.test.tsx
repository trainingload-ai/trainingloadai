import React from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActivityCardFooter } from "./activity-card-footer";
import type { V2ActivityListItem } from "@/api/v2-activities";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) =>
    key === "provider.manual" ? "Manual upload" : key,
}));

describe("ActivityCardFooter", () => {
  it("renders small rounded app icons alongside platform names for inbound and outbound providers", () => {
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

    expect(screen.getByText("Garmin")).toBeVisible();
    expect(screen.getByText("Strava")).toBeVisible();
    expect(screen.getByText("Apple Health")).toBeVisible();

    expect(
      container.querySelector('[data-provider-logo="garmin"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/garmin.png");
    expect(
      container.querySelector('[data-provider-logo="strava"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/strava.png");
    expect(
      container.querySelector('[data-provider-logo="apple_health"] img')?.getAttribute("src"),
    ).toBe("/logo/providers/apple-health.svg");
  });

  it("renders manual upload label when primaryProvider is manual", () => {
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
    expect(screen.getByText("Manual upload")).toBeVisible();
  });
});
