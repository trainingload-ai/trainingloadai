import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import zhMessages from "../../../../../packages/messages/client-core/zh.json";
import jaMessages from "../../../../../packages/messages/client-core/ja.json";
import zhHantMessages from "../../../../../packages/messages/client-core/zh-hant.json";
import type { PlanTemplateCard, PlanTemplateDetail } from "@/api/plan-templates";
import { formatTemplateWeekTitle } from "./plan-template-dialog-model";
import { PlanTemplateLibraryDialog } from "./plan-template-library-dialog";
import { clearPendingTemplateImportAttempts } from "@/lib/plan-write-attempt";

const listPlanTemplatesMock = vi.fn();
const getPlanTemplateMock = vi.fn();
const createPlanTemplatePreviewMock = vi.fn();
const instantiatePlanTemplateMock = vi.fn();
const openWithPromptMock = vi.fn();
const viewerSessionState = { userId: "user-a" as string | undefined };

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: viewerSessionState.userId
      ? { user: { id: viewerSessionState.userId } }
      : null,
    isPending: false,
  }),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: openWithPromptMock }),
}));

vi.mock("@/components/workout/WorkoutRenderer", () => ({
  WorkoutRenderer: ({ workout }: { workout: { name?: string | null } }) => (
    <div data-testid="mock-workout-renderer">{workout.name}</div>
  ),
}));

vi.mock("@/api/plan-templates", () => ({
  listPlanTemplates: (...args: unknown[]) => listPlanTemplatesMock(...args),
  getPlanTemplate: (...args: unknown[]) => getPlanTemplateMock(...args),
  createPlanTemplatePreview: (...args: unknown[]) =>
    createPlanTemplatePreviewMock(...args),
  instantiatePlanTemplate: (...args: unknown[]) =>
    instantiatePlanTemplateMock(...args),
}));

afterEach(() => {
  cleanup();
  clearPendingTemplateImportAttempts();
  viewerSessionState.userId = "user-a";
  vi.clearAllMocks();
});

const SAMPLE_CARD: PlanTemplateCard = {
  key: "first-5k",
  version: "1",
  slug: "first-5k",
  goal: "5K",
  outcome: "FINISH",
  methodId: null,
  copyVersion: "1",
  publicExample: null,
  capabilityRequirements: [],
  intensityMode: "RPE_WITH_OPTIONAL_PERSONAL_PACE",
  contentHash: "hash-1",
  title: "第一个 5K：从跑走基础到连续跑",
  description: "零基础也能顺利完成第一个 5 公里。",
  eligibility: "能轻松快走 30 分钟",
  promise: "8-12 周完成 5K",
  periodWeeks: 8,
  trainingDaysPerWeek: 3,
  availableVariants: [
    { id: "8w", periodWeeks: 8 },
    { id: "10w", periodWeeks: 10 },
  ],
};

function makeTemplateDetail(
  variantId: string,
  periodWeeks: number,
  week1Title: string,
  workoutName: string,
): PlanTemplateDetail {
  return {
    ...SAMPLE_CARD,
    variantId,
    periodWeeks,
    coachFlow: {
      runtimeAiCalled: false,
      aiTokensConsumed: false,
      title: "",
      summary: "",
      stages: [],
    },
    weeks: [
      {
        weekIndex: 1,
        phase: "BASE",
        title: week1Title,
        description: "建立习惯",
        workouts: [
          {
            semanticId: `w1-s1-${variantId}`,
            slotIndex: 0,
            quality: false,
            intensityKind: "EASY",
            plannedRpe: 3,
            plannedRpeRange: { min: 3, max: 4 },
            intensityGuidance: {
              basis: "RPE",
              rpe: { min: 3, max: 4, display: "RPE 3-4" },
              talkTest: "能完整说出一整句话",
              summary: "保持轻松对话强度",
            },
            name: workoutName,
            notes:
              "先轻松热身 5 分钟，以 RPE 3-4 的对话强度完成主体跑走交替，最后放松 5 分钟。",
            definition: {
              kind: "ENDURANCE",
              version: 1,
              source: "STRUCTURE",
              structure: {
                kind: "ENDURANCE",
                version: 1,
                blocks: [
                  {
                    type: "work",
                    steps: [
                      {
                        stepKind: "WARMUP",
                        duration: 300,
                        durationMeta: { kind: "TIME" },
                        primaryTargetMeta: { kind: "NONE" },
                      },
                      {
                        stepKind: "WORK",
                        duration: 1500,
                        durationMeta: { kind: "TIME" },
                        primaryTargetMeta: { kind: "NONE" },
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    ],
  };
}

function renderDialog(
  locale: "zh" | "ja" | "zh-hant" = "zh",
  messages: Record<string, unknown> = zhMessages,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <QueryClientProvider client={queryClient}>
        <PlanTemplateLibraryDialog open onOpenChange={vi.fn()} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

describe("formatTemplateWeekTitle", () => {
  it("deduplicates leading Chinese and English week prefixes", () => {
    expect(formatTemplateWeekTitle(1, "第 1 周：基础", true)).toBe(
      "第 1 周 · 基础",
    );
    expect(formatTemplateWeekTitle(1, "第1周: 基础", true)).toBe(
      "第 1 周 · 基础",
    );
    expect(formatTemplateWeekTitle(2, "第 2 周 · 巩固耐力", true)).toBe(
      "第 2 周 · 巩固耐力",
    );
    expect(formatTemplateWeekTitle(3, "基础", true)).toBe("第 3 周 · 基础");
    expect(formatTemplateWeekTitle(1, "第 1 周", true)).toBe("第 1 周");
    expect(formatTemplateWeekTitle(1, "Week 1: Base", false)).toBe(
      "Week 1 · Base",
    );
    expect(formatTemplateWeekTitle(2, "", true)).toBe("第 2 周");
  });
});

describe("PlanTemplateLibraryDialog", () => {
  it("renders a single compact 3-column config row with multi-select weekday popover and duration select", async () => {
    const detail8w = makeTemplateDetail(
      "8w",
      8,
      "第 1 周：基础",
      "对话强度轻松跑 · 30 分钟",
    );
    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockResolvedValue({ template: detail8w });

    renderDialog();

    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    expect(await screen.findByText("第 1 周 · 基础")).toBeInTheDocument();

    // Compact 3-column row
    const configBar = document.querySelector("[data-template-config-bar]");
    expect(configBar).toHaveClass("grid-cols-1", "tablet:grid-cols-3", "gap-3");

    const startDateInput = screen.getByLabelText("开始日期");
    const weekdaysTrigger = document.querySelector(
      "[data-template-weekdays-trigger]",
    ) as HTMLElement;
    const durationTrigger = document.querySelector(
      "[data-template-duration-trigger]",
    ) as HTMLElement;

    for (const control of [startDateInput, weekdaysTrigger, durationTrigger]) {
      expect(control).toHaveClass(
        "h-9",
        "rounded-control",
        "bg-card",
        "hover:bg-muted/60",
      );
      expect(control).not.toHaveClass("bg-input-surface");
    }
    expect(weekdaysTrigger).toHaveTextContent("周二、周四、周日");
    const countBadge = document.querySelector(
      "[data-template-weekdays-count]",
    ) as HTMLElement;
    expect(countBadge).toHaveTextContent("3/3");
    expect(countBadge).toHaveClass("text-muted-foreground");
    expect(durationTrigger).toHaveTextContent("8 周");

    // Open weekdays multi-select popover -> toggling checkbox updates count without closing popover
    fireEvent.click(weekdaysTrigger);
    const weekdaysPopover = (await waitFor(() => {
      const el = document.querySelector("[data-template-weekdays-popover]");
      expect(el).toBeInTheDocument();
      return el;
    })) as HTMLElement;

    const tueCheckbox = within(weekdaysPopover).getByRole("checkbox", {
      name: "周二",
    });
    expect(tueCheckbox).toHaveAttribute("data-state", "checked");
    fireEvent.click(tueCheckbox);

    expect(weekdaysPopover).toBeInTheDocument();
    expect(weekdaysTrigger).toHaveTextContent("周四、周日");
    expect(countBadge).toHaveTextContent("2/3");
    expect(countBadge).toHaveClass("text-destructive");

    const importBtn = screen.getByRole("button", { name: "直接导入到我的计划" });
    expect(importBtn).toBeDisabled();

    // Re-select Monday -> back to 3/3 valid
    const monCheckbox = within(weekdaysPopover).getByRole("checkbox", {
      name: "周一",
    });
    fireEvent.click(monCheckbox);
    expect(weekdaysTrigger).toHaveTextContent("周一、周四、周日");
    expect(countBadge).toHaveTextContent("3/3");
    expect(countBadge).toHaveClass("text-muted-foreground");
    expect(importBtn).toBeEnabled();
  });

  it("opens a calendar-style detail popover on card click without replacing the template schedule", async () => {
    const detail8w = makeTemplateDetail(
      "8w",
      8,
      "第 1 周：基础",
      "对话强度轻松跑 · 30 分钟",
    );
    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockResolvedValue({ template: detail8w });

    renderDialog();

    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    expect(await screen.findByText("第 1 周 · 基础")).toBeInTheDocument();

    // Workspace layout + bg-popover sticky footer + 36px buttons
    const dialogContent = document.querySelector('[data-slot="dialog-content"]');
    expect(dialogContent).toHaveAttribute("data-desktop-layout", "workspace");
    const footer = document.querySelector("[data-template-dialog-footer]");
    expect(footer).toHaveClass("bg-popover", "px-6");
    expect(footer).not.toHaveClass("bg-surface");

    // Click workout card -> opens anchored popover alongside schedule (does NOT switch whole dialog)
    const workoutCard = screen.getByRole("button", {
      name: /对话强度轻松跑 · 30 分钟/,
    });
    fireEvent.click(workoutCard);

    const popover = (await waitFor(() => {
      const el = document.querySelector("[data-template-workout-popover]");
      expect(el).toBeInTheDocument();
      return el;
    })) as HTMLElement;
    expect(popover).toHaveClass(
      "bg-popover",
      "shadow-popover",
      "rounded-overlay",
      "w-[380px]",
      "z-[60]",
    );

    // Weekly schedule stays mounted in the dialog (no full-dialog secondary page)
    expect(screen.getByText("第 1 周 · 基础")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "返回模板" }),
    ).not.toBeInTheDocument();

    // Only Overview & Workout tabs (no Activity / Comments / edit / delete)
    const tabs = within(popover).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["概览", "课表"]);
    expect(within(popover).queryByText("活动")).not.toBeInTheDocument();
    expect(within(popover).queryByText("评论")).not.toBeInTheDocument();

    // Overview tab shows metrics comparison + RPE + description
    expect(within(popover).getByText("30m")).toBeInTheDocument();
    expect(within(popover).getByText("RPE 3-4")).toBeInTheDocument();
    expect(within(popover).getByText("训练目标与说明")).toBeInTheDocument();

    // Switch to Workout tab -> shows WorkoutRenderer
    fireEvent.mouseDown(tabs[1]);
    fireEvent.click(tabs[1]);
    expect(
      await within(popover).findByTestId("mock-workout-renderer"),
    ).toBeInTheDocument();

    // Close button dismisses popover while keeping weekly schedule open
    const closeBtn = within(popover).getByRole("button", { name: "关闭" });
    fireEvent.click(closeBtn);
    await waitFor(() => {
      expect(
        document.querySelector("[data-template-workout-popover]"),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText("第 1 周 · 基础")).toBeInTheDocument();
  });

  it("keeps previous preview mounted without skeleton flash while switching cycle duration via Select", async () => {
    const detail8w = makeTemplateDetail(
      "8w",
      8,
      "第 1 周：基础",
      "对话强度轻松跑 · 30 分钟",
    );
    const detail10w = makeTemplateDetail(
      "10w",
      10,
      "第 1 周：进阶打底",
      "进阶轻松跑 · 35 分钟",
    );

    let resolve10w!: (value: { template: PlanTemplateDetail }) => void;
    const pending10w = new Promise<{ template: PlanTemplateDetail }>(
      (resolve) => {
        resolve10w = resolve;
      },
    );

    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockImplementation(
      (_slug: string, _locale: string, variantId?: string) => {
        if (variantId === "10w") return pending10w;
        return Promise.resolve({ template: detail8w });
      },
    );

    renderDialog();

    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    expect(
      await screen.findByText("对话强度轻松跑 · 30 分钟"),
    ).toBeInTheDocument();

    // Open duration Select and pick 10 周 — while pending, 8w content remains visible (no skeleton replacement)
    const durationTrigger = document.querySelector(
      "[data-template-duration-trigger]",
    ) as HTMLElement;
    fireEvent.click(durationTrigger);
    const option10w = await screen.findByRole("option", { name: "10 周" });
    fireEvent.click(option10w);

    await waitFor(() => {
      expect(
        document.querySelector('[data-template-updating="true"]'),
      ).toBeInTheDocument();
    });
    expect(
      document.querySelector("[data-template-skeleton]"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("对话强度轻松跑 · 30 分钟")).toBeInTheDocument();
    expect(
      document.querySelector("[data-template-weeks-container]"),
    ).toHaveClass("opacity-70");

    // Resolve 10w data -> updates cleanly
    resolve10w({ template: detail10w });
    expect(await screen.findByText("进阶轻松跑 · 35 分钟")).toBeInTheDocument();
    expect(screen.getByText("第 1 周 · 进阶打底")).toBeInTheDocument();
    await waitFor(() => {
      expect(
        document.querySelector('[data-template-updating="false"]'),
      ).toBeInTheDocument();
    });
  });

  it("renders localized template library copy from message catalogs in ja and zh-hant (Standards:S13)", async () => {
    const detailJa = makeTemplateDetail("8w", 8, "第1週: ベース", "イージーラン");
    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockResolvedValue({ template: detailJa });

    const { unmount } = renderDialog("ja", jaMessages);

    expect(
      screen.getByText(jaMessages.V2PlansPage.templateLibraryDialog.title),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2PlansPage.templateLibraryDialog.goalHalfMarathon,
      }),
    ).toBeInTheDocument();

    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    expect(await screen.findByText("第1週 · ベース")).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        jaMessages.V2PlansPage.templateLibraryDialog.startDate,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: jaMessages.V2PlansPage.templateLibraryDialog.importAction,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: jaMessages.V2PlansPage.templateLibraryDialog.customizeWithAi,
      }),
    );
    expect(openWithPromptMock).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: expect.stringContaining("公式テンプレート"),
      }),
    );

    unmount();
    openWithPromptMock.mockReset();

    renderDialog("zh-hant", zhHantMessages);
    expect(
      screen.getByText(zhHantMessages.V2PlansPage.templateLibraryDialog.title),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: zhHantMessages.V2PlansPage.templateLibraryDialog.goalHalfMarathon,
      }),
    ).toBeInTheDocument();
  });

  it("isolates template import preview tokens per signed-in user across same-tab account switches (A-P2-1 / ST-3)", async () => {
    const detail8w = makeTemplateDetail(
      "8w",
      8,
      "第 1 周：基础",
      "对话强度轻松跑 · 30 分钟",
    );
    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockResolvedValue({ template: detail8w });
    createPlanTemplatePreviewMock
      .mockResolvedValueOnce({
        previewToken: "tok_dialog_user_a",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      })
      .mockResolvedValueOnce({
        previewToken: "tok_dialog_user_b",
        startDate: "2026-12-21",
        calendar: [{ date: "2026-12-22" }],
      });
    instantiatePlanTemplateMock
      .mockRejectedValueOnce(new Error("Temporary failure for user A"))
      .mockResolvedValueOnce({
        plan: { id: "plan-user-b", title: "Primary", status: "ACTIVE" },
        reused: false,
      });

    // Account A attempts import and fails after preview creation.
    viewerSessionState.userId = "user-a";
    const firstRender = renderDialog();
    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    await screen.findByText("第 1 周 · 基础");
    fireEvent.click(screen.getByRole("button", { name: "直接导入到我的计划" }));

    await waitFor(() => {
      expect(instantiatePlanTemplateMock).toHaveBeenCalledWith(
        "first-5k",
        "tok_dialog_user_a",
      );
    });
    firstRender.unmount();

    // Same tab switches to Account B and imports the same template -> must NOT reuse user A's token.
    viewerSessionState.userId = "user-b";
    renderDialog();
    fireEvent.click(await screen.findByText(SAMPLE_CARD.title));
    await screen.findByText("第 1 周 · 基础");
    fireEvent.click(screen.getByRole("button", { name: "直接导入到我的计划" }));

    await waitFor(() => {
      expect(createPlanTemplatePreviewMock).toHaveBeenCalledTimes(2);
      expect(instantiatePlanTemplateMock).toHaveBeenNthCalledWith(
        2,
        "first-5k",
        "tok_dialog_user_b",
      );
    });
  });
});
