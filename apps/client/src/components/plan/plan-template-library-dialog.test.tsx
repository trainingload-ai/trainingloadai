import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlanTemplateCard, PlanTemplateDetail } from "@/api/plan-templates";
import { formatTemplateWeekTitle } from "./plan-template-dialog-model";
import { PlanTemplateLibraryDialog } from "./plan-template-library-dialog";

const listPlanTemplatesMock = vi.fn();
const getPlanTemplateMock = vi.fn();
const createPlanTemplatePreviewMock = vi.fn();
const instantiatePlanTemplateMock = vi.fn();

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({ openWithPrompt: vi.fn() }),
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
            notes: "先轻松热身 5 分钟，以 RPE 3-4 的对话强度完成主体跑走交替，最后放松 5 分钟。",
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

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PlanTemplateLibraryDialog open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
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
  it("opens workout detail in place, deduplicates week title, and styles sticky popover footer", async () => {
    const detail8w = makeTemplateDetail(
      "8w",
      8,
      "第 1 周：基础",
      "对话强度轻松跑 · 30 分钟",
    );
    listPlanTemplatesMock.mockResolvedValue({ templates: [SAMPLE_CARD] });
    getPlanTemplateMock.mockResolvedValue({ template: detail8w });

    renderDialog();

    const templateBtn = await screen.findByText(SAMPLE_CARD.title);
    fireEvent.click(templateBtn);

    // Deduplicated week heading
    expect(await screen.findByText("第 1 周 · 基础")).toBeInTheDocument();
    expect(
      screen.queryByText("第 1 周 · 第 1 周：基础"),
    ).not.toBeInTheDocument();

    // Workspace layout + bg-popover sticky footer + 36px buttons
    const dialogContent = document.querySelector('[data-slot="dialog-content"]');
    expect(dialogContent).toHaveAttribute("data-desktop-layout", "workspace");
    const footer = document.querySelector("[data-template-dialog-footer]");
    expect(footer).toHaveClass("bg-popover", "px-6");
    expect(footer).not.toHaveClass("bg-surface");
    const aiBtn = screen.getByRole("button", {
      name: "交由 Trainingload AI 定制",
    });
    const importBtn = screen.getByRole("button", {
      name: "直接导入到我的计划",
    });
    expect(aiBtn).toHaveClass("h-9");
    expect(importBtn).toHaveClass("h-9");

    // Click workout card -> in-place workout detail view
    const workoutCard = screen.getByRole("button", {
      name: /对话强度轻松跑 · 30 分钟/,
    });
    fireEvent.click(workoutCard);

    expect(
      await screen.findByRole("button", { name: "返回模板" }),
    ).toBeInTheDocument();
    expect(screen.getByText("30m")).toBeInTheDocument();
    expect(screen.getByText("RPE 3-4")).toBeInTheDocument();
    expect(screen.getByText("能完整说出一整句话")).toBeInTheDocument();
    expect(screen.getByText("训练目标与说明")).toBeInTheDocument();
    expect(screen.getByText("课表结构分段")).toBeInTheDocument();
    expect(screen.getByTestId("mock-workout-renderer")).toBeInTheDocument();

    // Back button returns to weekly preview
    fireEvent.click(screen.getByRole("button", { name: "返回模板" }));
    expect(await screen.findByText("第 1 周 · 基础")).toBeInTheDocument();
  });

  it("keeps previous preview mounted without skeleton flash while switching cycle duration", async () => {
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

    // Switch to 10 weeks — while pending, 8w content remains visible (no skeleton replacement)
    fireEvent.click(screen.getByRole("button", { name: "10 周" }));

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
});
