import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoachPlanDraft } from "@/lib/coach-plan-draft";
import { CoachPlanDraftWorkoutDialog } from "./coach-plan-draft-workout-dialog";

const TRANSLATIONS: Record<string, Record<string, string>> = {
  "AiCoachPage.planDraft": {
    workoutDialogNotes: "训练目标与说明",
    workoutDialogNotesEmpty: "暂无说明",
    workoutDialogIntensity: "课表结构",
    workoutDialogDsl: "原始课表文本",
    workoutDialogClose: "关闭",
    workoutDialogLoading: "加载中…",
    workoutDialogNoChart: "暂无图表",
    workoutDialogBackToCalendar: "返回日历",
    "weekdayShort.3": "周四",
  },
  "AiCoachPage.workspace": {
    openCalendar: "在日历中查看",
  },
  WorkoutEditor: {
    "fields.sportType.options.run": "跑步",
    "title.weekLabel": "第 1 周",
    "title.sessionLabel": "第 1 课",
  },
  CalendarWorkoutSession: {
    overview: "概览",
    workout: "课表",
    duration: "时长",
    load: "负荷",
  },
  SportCatalog: {
    "sports.STRENGTH_TRAINING": "力量训练",
    "families.UNKNOWN": "训练",
  },
};

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string) =>
    (ns && TRANSLATIONS[ns]?.[key]) || key,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

vi.mock("@/hooks/useUserZones", () => ({
  useUserZones: () => ({ data: undefined }),
}));

vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: ({ workout }: { workout: { text?: string } }) => (
    <div data-testid="mock-draft-workout-renderer">{workout.text}</div>
  ),
}));

const SAMPLE_DRAFT: CoachPlanDraft = {
  title: "10K Plan",
  periodWeeks: 4,
  workouts: [
    {
      weekIndex: 1,
      dayIndex: 4,
      sessionIndex: 1,
      name: "节奏阈值跑",
      sportType: "RUN",
      notes: "热身 15 分钟后进入阈值配速，保持呼吸均匀。",
      text: "warmup 15m\nwork 20m pace z4\ncooldown 10m",
      structureKind: "ENDURANCE",
      structure: {
        kind: "ENDURANCE",
        version: 1,
        blocks: [
          {
            type: "work",
            steps: [
              {
                stepKind: "WORK",
                duration: 2700,
                durationMeta: { kind: "TIME" },
                primaryTargetMeta: { kind: "NONE" },
              },
            ],
          },
        ],
      },
      summary: {
        kind: "ENDURANCE",
        durationSeconds: 2700,
        stepCount: 1,
        hardSession: true,
      },
    },
  ],
};

afterEach(cleanup);

describe("CoachPlanDraftWorkoutDialog", () => {
  it("renders Plan A sticky header, overview/workout tabs, metrics surface card, and bg-popover footer with calendar link", async () => {
    render(
      <CoachPlanDraftWorkoutDialog
        draft={SAMPLE_DRAFT}
        open
        onOpenChange={vi.fn()}
        workouts={SAMPLE_DRAFT.workouts}
        weekIndex1={1}
        dayIndex1={4}
        calendarDate="2026-12-10"
        allowRemoteWorkoutDetails={false}
      />,
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveClass("bg-popover", "rounded-overlay");
    expect(screen.getByText("节奏阈值跑")).toBeInTheDocument();

    // Only Overview & Workout tabs
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["概览", "课表"]);

    // Overview shows planned duration, load label, and notes inside bg-surface cards
    expect(screen.getByText("45m")).toBeInTheDocument();
    expect(screen.getByText("负荷")).toBeInTheDocument();
    expect(
      screen.getByText("热身 15 分钟后进入阈值配速，保持呼吸均匀。"),
    ).toBeInTheDocument();

    // Sticky bg-popover footer (not isolated bg-surface) with calendar link & h-9 close button
    const footer = document.querySelector("[data-coach-workout-dialog-footer]");
    expect(footer).toHaveClass("bg-popover");
    expect(footer).not.toHaveClass("bg-surface");
    const calendarLink = screen.getByRole("link", { name: "在日历中查看" });
    expect(calendarLink).toHaveAttribute("href", "/calendar?date=2026-12-10");
    expect(calendarLink).toHaveClass("h-9", "rounded-control");
    expect(screen.getByRole("button", { name: "关闭" })).toHaveClass(
      "h-9",
      "rounded-control",
    );

    // Switch to Workout tab -> shows WorkoutRenderer (no legacy disabled textarea)
    fireEvent.mouseDown(tabs[1]);
    fireEvent.click(tabs[1]);
    expect(
      await screen.findByTestId("mock-draft-workout-renderer"),
    ).toBeInTheDocument();
    expect(dialog.querySelector("textarea")).toBeNull();
  });
});
