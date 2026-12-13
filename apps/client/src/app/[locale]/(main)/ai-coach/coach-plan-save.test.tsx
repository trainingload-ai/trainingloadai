import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import messages from "../../../../../../../packages/messages/client-core/zh.json";
import { CoachV2AssistantCards } from "./coach-assistant-cards";

const runtime = vi.hoisted(() => ({ append: vi.fn(), push: vi.fn() }));
vi.mock("./coach-chat-provider", () => ({
  useCoachMessage: (select: (value: unknown) => unknown) =>
    select({ id: "message-1", role: "assistant", content: [] }),
  useCoachThread: (select: (value: unknown) => unknown) =>
    select({ isRunning: false }),
  useCoachActions: () => runtime,
}));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => runtime }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("./coach-thread-receipts", () => ({
  useCoachThreadReceipts: () => ({
    questionReplies: new Map(),
    savedPlanDrafts: new Set(),
    appliedDecisions: new Set(),
    appliedWorkoutAdjustments: new Set(),
  }),
}));
vi.mock("./coach-plan-draft-calendar-preview", () => ({
  CoachPlanDraftCalendarPreview: ({ draft }: { draft: { title: string } }) => (
    <div>{draft.title}</div>
  ),
}));
vi.mock("./coach-read-tool-cards", () => ({ CoachReadToolCard: () => null }));
vi.mock("./coach-decision-cards", () => ({
  CoachVolatileDecisionCards: () => null,
}));
vi.mock("./plan-workout-adjustment-draft-card", () => ({
  PlanWorkoutAdjustmentDraftCard: () => null,
}));
vi.mock("./cards/MutationAppliedCard", () => ({
  MutationAppliedCard: () => null,
}));
const draft = {
  title: "测试训练计划",
  periodWeeks: 1,
  workouts: [
    {
      weekIndex: 1,
      dayIndex: 1,
      sportType: "RUN",
      text: "work 30m",
      notes: "An easy run.",
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});


it("keeps historical plan drafts readable without offering a retired write", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <NextIntlClientProvider locale="zh" messages={messages}>
        <CoachV2AssistantCards toolsOverride={[
          { toolCallId: "draft-1", name: "PresentCoachPlanDraft", input: draft },
        ]} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(draft.title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: messages.AiCoachPage.planDraft.createPlan })).toBeNull();
  expect(request).not.toHaveBeenCalled();
  expect(runtime.append).not.toHaveBeenCalled();
});
