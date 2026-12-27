import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ActivityCardFooter } from "./activity-card-footer";
import type { V2ActivityListItem } from "@/api/v2-activities";

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => {
    if (key === "provider.manual") return "手动记录";
    if (key === "provider.upload") return "手动上传";
    return key;
  },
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

afterEach(() => {
  cleanup();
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

  it("renders a Manual log badge (not Upload) for manually logged strength workouts", async () => {
    const activity = {
      hashId: "act-manual-strength",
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

    const { container } = render(<ActivityCardFooter activity={activity} />);
    expect(screen.queryByText("手动记录")).toBeNull();
    expect(container.querySelector('[data-activity-source-badge="upload"]')).toBeNull();

    const manualBadge = container.querySelector('[data-activity-source-badge="manual"]');
    expect(manualBadge).not.toBeNull();

    const manualIcon = screen.getByRole("img", { name: "手动记录" });
    expect(manualIcon).toHaveAttribute("title", "手动记录");
    expect(manualIcon).toHaveAttribute("tabindex", "0");

    fireEvent.focus(manualIcon);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("手动记录");
  });

  it("renders the Upload badge for real FIT/TCX/GPX file uploads", async () => {
    const activity = {
      hashId: "act-file-upload",
      status: "READY",
      primaryProvider: "upload",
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

    const { container } = render(<ActivityCardFooter activity={activity} />);
    expect(container.querySelector('[data-activity-source-badge="manual"]')).toBeNull();

    const uploadBadge = container.querySelector('[data-activity-source-badge="upload"]');
    expect(uploadBadge).not.toBeNull();

    const uploadIcon = screen.getByRole("img", { name: "手动上传" });
    expect(uploadIcon).toHaveAttribute("title", "手动上传");
    expect(uploadIcon).toHaveAttribute("tabindex", "0");

    fireEvent.focus(uploadIcon);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("手动上传");
  });
});
