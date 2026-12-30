import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ActivityHeader } from "./ActivityHeader";
import type { Activity } from "@/api/activities";

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (namespace?: string) => (key: string) => {
    if (!namespace && key === "activityDetails.editSportType") {
      return "编辑运动类型";
    }
    if (namespace === "ActivityDetail" && key === "source") return "来源";
    if (namespace === "ActivityDetail" && key === "sourceUpload") {
      return "手动上传";
    }
    if (namespace === "ActivityDetail" && key === "sourceManual") {
      return "手动记录";
    }
    if (namespace === "ActivityDetail" && key === "untitledActivity") {
      return "未命名活动";
    }
    if (!namespace && key === "activities.startTime") return "开始时间";
    return namespace ? `${namespace}.${key}` : key;
  },
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({ timeFormat: "24h" }),
}));

vi.mock("@/api/sports", () => ({
  useSportCatalog: () => ({
    data: [
      {
        code: "ROAD_RUNNING",
        family: "RUN",
        displayName: "跑步",
        isDefaultForFamily: true,
      },
      {
        code: "ROAD_CYCLING",
        family: "CYCLING",
        displayName: "骑行",
        isDefaultForFamily: true,
      },
    ],
  }),
  getSportDisplayName: () => "跑步",
  getLocalizedSportDefinitionName: (sport: { displayName?: string }) =>
    sport.displayName ?? "跑步",
}));

vi.mock("@tanstack/react-query", () => ({
  useMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock("./ActivitySessionRpeControl", () => ({
  ActivitySessionRpeControl: () => <div>RPE</div>,
}));

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const runActivity = {
  hashId: "activity-1",
  activityName: "晚间跑步",
  sportType: "RUN",
  subSportType: "ROAD_RUNNING",
  startTime: "2026-08-25T13:34:00.000Z",
  timezone: "Asia/Shanghai",
  thirdPartyProvider: "upload",
} as Activity;

describe("ActivityHeader sport type chip", () => {
  it("renders a quiet editable chip and compact activity metadata", () => {
    render(<ActivityHeader activity={runActivity} />);

    const chip = screen.getByRole("button", { name: "编辑运动类型: 跑步" });
    expect(chip).toBeVisible();
    expect(chip).toHaveTextContent("跑步");
    expect(chip.className).not.toContain("border-border");
    expect(chip.className).toContain("bg-muted");
    expect(chip.className).not.toMatch(/emerald|cyan|orange|violet|ring-2/);
    const icons = chip.querySelectorAll("svg");
    expect(icons).toHaveLength(2);
    for (const icon of icons) {
      expect(icon.getAttribute("class") ?? "").not.toContain("lucide");
    }
    expect(screen.getByText("手动上传")).toBeVisible();
    expect(screen.getByText(/2026年8月25日/)).toBeVisible();
  });

  it("opens the sport type select when the chip is activated", () => {
    render(<ActivityHeader activity={runActivity} />);

    fireEvent.click(screen.getByRole("button", { name: "编辑运动类型: 跑步" }));

    expect(
      screen.getByRole("combobox", { name: "编辑运动类型" }),
    ).toBeVisible();
  });

  it("renders the official rounded app icon beside the provider name for third-party activities", () => {
    const { container } = render(
      <ActivityHeader
        activity={{ ...runActivity, thirdPartyProvider: "apple_health" }}
      />,
    );

    expect(screen.getByText("Apple Health")).toBeVisible();
    const logo = container.querySelector(
      '[data-provider-logo="apple_health"] img',
    );
    expect(logo?.getAttribute("src")).toBe("/logo/providers/apple-health.svg");
  });

  it("renders native app deviceName instead of manual upload when recordingSource is set", () => {
    render(
      <ActivityHeader
        activity={{
          ...runActivity,
          thirdPartyProvider: "upload",
          recordingSource: "mobile_app",
          deviceName: "TrainingLoad",
        }}
      />,
    );

    expect(screen.getByText("TrainingLoad")).toBeVisible();
    expect(screen.queryByText("手动上传")).not.toBeInTheDocument();
  });

  it("falls back to Trainingload.ai when recordingSource is set without deviceName", () => {
    render(
      <ActivityHeader
        activity={{
          ...runActivity,
          thirdPartyProvider: "upload",
          recordingSource: "watch_app",
          deviceName: null,
        }}
      />,
    );

    expect(screen.getByText("Trainingload.ai")).toBeVisible();
    expect(screen.queryByText("手动上传")).not.toBeInTheDocument();
  });

  it("promotes linked workout title for AUTO activities and opens inline rename targeting the activity title", () => {
    render(
      <ActivityHeader
        activity={{
          ...runActivity,
          activityName: "Evening Run",
          titleSource: "AUTO",
          linkedPlanWorkout: {
            planId: "plan-1",
            workoutId: "workout-1",
            name: "轻松跑 · 20 分钟",
            sportType: "RUN",
            source: "AUTO",
          },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "轻松跑 · 20 分钟" }),
    ).toBeVisible();
    const renameTrigger = screen.getByRole("button", {
      name: "ActivityTitle.rename.editButton",
    });
    expect(renameTrigger).toBeVisible();

    fireEvent.click(renameTrigger);

    const input = screen.getByLabelText(
      "ActivityTitle.rename.inputLabel",
    ) as HTMLInputElement;
    expect(input).toBeVisible();
    expect(input.value).not.toBe("轻松跑 · 20 分钟");
    expect(
      screen.getByText("ActivityTitle.rename.linkedWorkoutHint"),
    ).toBeVisible();
  });

  it("keeps USER_CUSTOM title primary when linked to a workout", () => {
    render(
      <ActivityHeader
        activity={{
          ...runActivity,
          activityName: "奥森 10km 节奏跑",
          titleSource: "USER_CUSTOM",
          linkedPlanWorkout: {
            planId: "plan-1",
            workoutId: "workout-1",
            name: "轻松跑 · 20 分钟",
            sportType: "RUN",
            source: "MANUAL",
          },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "奥森 10km 节奏跑" }),
    ).toBeVisible();
    expect(screen.queryByText("轻松跑 · 20 分钟")).not.toBeInTheDocument();
  });

  it("renders dual-source fusion badge in header when strengthFusion is present", () => {
    const { container } = render(
      <ActivityHeader
        activity={{
          ...runActivity,
          sportType: "STRENGTH",
          subSportType: "STRENGTH_TRAINING",
          thirdPartyProvider: "garmin",
          strengthFusion: {
            fusionId: "fusion-hdr-1",
            physiologyProvider: "garmin",
            strengthProvider: "lyfta",
            canUnmerge: true,
          },
        }}
      />,
    );

    expect(container.querySelector('[data-provider-logo="garmin"]')).not.toBeNull();
    expect(container.querySelector('[data-provider-logo="lyfta"]')).not.toBeNull();
  });

  it("renders manual log icon and sourceManual label (not upload) for manually logged strength workouts", () => {
    const { container } = render(
      <ActivityHeader
        activity={{
          ...runActivity,
          activityName: "夜间力量训练",
          sportType: "STRENGTH",
          subSportType: "STRENGTH_TRAINING",
          thirdPartyProvider: undefined,
          recordingSource: null,
          activitySources: [],
        }}
      />,
    );

    expect(screen.getByText("手动记录")).toBeVisible();
    expect(screen.queryByText("手动上传")).not.toBeInTheDocument();
    expect(container.querySelector('[data-activity-source-icon="manual"]')).not.toBeNull();
    expect(container.querySelector('[data-activity-source-icon="upload"]')).toBeNull();
    expect(container.querySelector('[data-sport-visual="strength"]')).not.toBeNull();
  });

  it("renders upload icon and sourceUpload label for real file uploads", () => {
    const { container } = render(
      <ActivityHeader
        activity={{
          ...runActivity,
          thirdPartyProvider: "upload",
          activitySources: [{ isPrimary: true, sourceKind: "FILE", provider: "upload" }],
        }}
      />,
    );

    expect(screen.getByText("手动上传")).toBeVisible();
    expect(container.querySelector('[data-activity-source-icon="upload"]')).not.toBeNull();
    expect(container.querySelector('[data-activity-source-icon="manual"]')).toBeNull();
  });

  it("prioritizes primary third-party provider over secondary FILE sources (P2-5)", () => {
    const { container } = render(
      <ActivityHeader
        activity={{
          ...runActivity,
          thirdPartyProvider: "garmin",
          activitySources: [
            { isPrimary: true, sourceKind: "GARMIN_PERSONAL_API", provider: "garmin" },
            { isPrimary: false, sourceKind: "FILE", provider: "upload" },
          ],
        }}
      />,
    );

    expect(screen.getByText("Garmin")).toBeVisible();
    expect(screen.queryByText("手动上传")).not.toBeInTheDocument();
    expect(container.querySelector('[data-provider-logo="garmin"]')).not.toBeNull();
    expect(container.querySelector('[data-activity-source-icon="upload"]')).toBeNull();
  });

  it("falls back to known thirdPartyProvider even when only a secondary FILE activitySource exists (P2-5)", () => {
    const { container } = render(
      <ActivityHeader
        activity={{
          ...runActivity,
          thirdPartyProvider: "garmin",
          activitySources: [
            { isPrimary: false, sourceKind: "FILE", provider: "upload" },
          ],
        }}
      />,
    );

    expect(screen.getByText("Garmin")).toBeVisible();
    expect(screen.queryByText("手动上传")).not.toBeInTheDocument();
    expect(container.querySelector('[data-provider-logo="garmin"]')).not.toBeNull();
  });
});
