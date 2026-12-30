import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dumbbell01Icon, KettlebellIcon, RunningShoesIcon } from "@hugeicons/core-free-icons";
import {
  ActivitySportIcon,
  getActivitySportIcon,
  getActivitySportTintClassName,
  STRENGTH_SPORT_ICON,
} from "./sport-icon";
import { ActivitySummaryCard, getActivitySummarySportClassName } from "@/components/activities/activity-summary-card";

describe("shared sport-icon registry", () => {
  it("uses the upgraded Kettlebell icon and semantic warning tint for strength training instead of Dumbbell01Icon", () => {
    expect(STRENGTH_SPORT_ICON).toBe(KettlebellIcon);
    expect(STRENGTH_SPORT_ICON).not.toBe(Dumbbell01Icon);

    expect(getActivitySportIcon("STRENGTH", "STRENGTH_TRAINING")).toBe(KettlebellIcon);
    expect(getActivitySportIcon("UNKNOWN", "STRENGTH_TRAINING")).toBe(KettlebellIcon);
    expect(getActivitySportIcon("RUN")).toBe(RunningShoesIcon);

    expect(getActivitySportTintClassName("STRENGTH", "STRENGTH_TRAINING")).toBe(
      "text-warning/80",
    );
    expect(getActivitySummarySportClassName("STRENGTH", "STRENGTH_TRAINING")).toBe(
      "text-warning/80",
    );
    expect(getActivitySportTintClassName("RUN")).toBe("text-success/70");
  });

  it("renders the upgraded strength sport icon with semantic tinting on ActivitySummaryCard", () => {
    const { container } = render(
      <ActivitySummaryCard
        title="夜间力量训练"
        sportType="STRENGTH"
        subSportType="STRENGTH_TRAINING"
        sportLabel="力量训练"
        durationSeconds={3600}
        onOpen={() => {}}
      />,
    );

    const icon = container.querySelector('[data-sport-visual="strength"]');
    expect(icon).not.toBeNull();
    expect(icon?.closest(".text-warning\\/80")).not.toBeNull();
  });

  it("renders ActivitySportIcon with matching data-sport-visual attribute", () => {
    const { container } = render(
      <ActivitySportIcon sportType="STRENGTH" subSportType="STRENGTH_TRAINING" />,
    );
    const svg = container.querySelector('svg[data-sport-visual="strength"]');
    expect(svg).not.toBeNull();
  });
});
