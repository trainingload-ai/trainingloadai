import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TodaySuggestionIntent } from "@shared/ai-today-suggestion-contract";
import type { PendingCoachDecision } from "@/api/ai-coach";
import { HomeSuggestionCardStack } from "./home-suggestion-card-stack";

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  resolveContext: vi.fn(),
  apply: vi.fn(),
  reject: vi.fn(),
  openAssessment: vi.fn(),
  dismissAssessment: vi.fn(),
  recordSuggestionInteraction: vi.fn(),
  createSuggestionWorkout: vi.fn(),
  scheduleSuggestionReminder: vi.fn(),
  push: vi.fn(),
  openPanel: vi.fn(),
  invalidate: vi.fn(),
  publicDemo: { active: false },
}));
vi.mock("@/api/ai-coach", () => ({
  fetchCoachHomeReviewState: mocks.fetch,
  confirmAndApplyCoachDecision: mocks.apply,
  rejectCoachDecision: mocks.reject,
  openCoachAssessmentCase: mocks.openAssessment,
  dismissCoachAssessmentCase: mocks.dismissAssessment,
}));
vi.mock("@/api/ai-today-suggestion", () => ({
  resolveTodaySuggestionContext: mocks.resolveContext,
  recordTodaySuggestionInteraction: mocks.recordSuggestionInteraction,
  createTodaySuggestionWorkout: mocks.createSuggestionWorkout,
  scheduleTodaySuggestionReminder: mocks.scheduleSuggestionReminder,
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({ useCoachPanel: () => ({ openWithPrompt: mocks.openPanel }) }));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/plan",
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/lib/query-invalidation", () => ({
  invalidateAfterPlanMutation: mocks.invalidate,
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mocks.publicDemo,
}));
vi.mock("next-intl", () => ({
  useTranslations: () => (key: string, args?: Record<string, string>) =>
    [key, ...Object.values(args ?? {})].join(" "),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@deployment/managed-ui", () => ({
  HomeAccessExtension: () => <button>Open access options</button>,
  AccessGuardedLink: ({
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

const decision = {
  id: "decision-1",
  branchId: "branch-1",
  contextId: "context-1",
  planId: "plan-1",
  openReason: "runtime_day_review",
  planTitle: "5K base plan",
  decisionType: "PLAN_WORKOUT_UPDATE",
  rationale: "Replace intervals with a short recovery run.",
  payload: {},
  workout: { name: "Intervals" },
  adjustment: { kind: "reduce_intensity", after: { summary: "Recovery run" } },
} as PendingCoachDecision;
const suggestion = {
  title: "Today’s advice",
  date: "9/6",
  weekday: "Sunday",
  summary: "Stay easy today and keep your effort comfortable.",
  tags: ["Base", "Recovery", "Easy", "Fourth tag"],
  weatherAttribution: {
    serviceName: "WeatherKit",
    modified: true as const,
    legalPageUrl: "https://weatherkit.apple.com/legal-attribution.html",
  },
};

function mount(
  card: React.ComponentProps<
    typeof HomeSuggestionCardStack
  >["suggestion"] = suggestion,
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HomeSuggestionCardStack
        suggestion={card}
        suggestionLeadingActions={<button>Create plan</button>}
      />
    </QueryClientProvider>,
  );
}
const adviceDetails = (
  intent: TodaySuggestionIntent = {
    type: "OPEN_DECISION",
    label: "Review change",
    decisionId: decision.id,
  },
) =>
  ({
    version: 2,
    suggestionId: "suggestion-1",
    headline: "Today's advice",
    summary: suggestion.summary,
    recommendation: { kind: "CHECK_IN" },
    confidence: "LOW",
    evidence: [],
    primaryIntent: intent,
    secondaryIntents: [],
    tags: [],
    source: "fallback",
    shouldRefresh: false,
    generatedAt: null,
    validUntil: "2026-11-18T23:59:59Z",
    delivery: {
      state: "FACT_FALLBACK",
      reasonCode: "AI_NOT_CONFIGURED",
      generatedAt: null,
    },
  }) as NonNullable<
    React.ComponentProps<
      typeof HomeSuggestionCardStack
    >["suggestion"]["details"]
  >;
function mountDecision() {
  return mount({ ...suggestion, details: adviceDetails() });
}
async function openDecision() {
  fireEvent.click(await screen.findByRole("button", { name: "Review change" }));
  return screen.findByRole("dialog");
}
async function openCard(_label?: string) {
  fireEvent.click(
    screen.getByRole("button", {
      name: "todaySuggestionActions.viewSuggestion",
    }),
  );
  await waitFor(() => expect(mocks.openPanel).toHaveBeenCalled());
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.publicDemo.active = false;
  mocks.resolveContext.mockResolvedValue({
    sessionId: "server-owned-session",
    context: { version: 2 },
    resumeExisting: false,
  });
  mocks.fetch.mockResolvedValue({ decisions: [decision], guidance: null });
  mocks.apply.mockResolvedValue(undefined);
  mocks.reject.mockResolvedValue(undefined);
  mocks.openAssessment.mockResolvedValue({
    sessionId: "assessment:case-1",
    branchId: null,
    contextId: null,
    planId: null,
    questionMessageId: "question-message-1",
  });
  mocks.dismissAssessment.mockResolvedValue(undefined);
  mocks.recordSuggestionInteraction.mockResolvedValue(undefined);
  mocks.createSuggestionWorkout.mockResolvedValue(undefined);
  mocks.scheduleSuggestionReminder.mockResolvedValue(undefined);
  mocks.invalidate.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe("home suggestion cards and decision details", () => {
  it("does not request pending AI actions in public Demo mode", async () => {
    mocks.publicDemo.active = true;
    mount();

    await waitFor(() => expect(mocks.fetch).not.toHaveBeenCalled());
  });

  it("shows summary-only cards and applies a decision only from its detail sheet", async () => {
    mountDecision();
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "decisionStack.confirm" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "decisionStack.dismiss" }),
    ).not.toBeInTheDocument();
    const sheet = await openDecision();
    expect(
      within(sheet).getByText(
        /decisionStack.reduceIntensityImpact Intervals Recovery run/,
      ),
    ).toBeVisible();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    fireEvent.click(
      within(sheet).getByRole("button", { name: "decisionStack.confirm" }),
    );
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(1));
    expect(mocks.apply.mock.calls[0][0]).toBe(decision.id);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(mocks.invalidate).toHaveBeenCalledTimes(1);
  });

  it("closing details does not reject; ignoring does, and removes the card", async () => {
    mountDecision();
    let sheet = await openDecision();
    fireEvent.click(within(sheet).getByRole("button", { name: "close" }));
    expect(mocks.reject).not.toHaveBeenCalled();
    sheet = await openDecision();
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    fireEvent.click(
      within(sheet).getByRole("button", { name: "decisionStack.dismiss" }),
    );
    await waitFor(() =>
      expect(mocks.reject.mock.calls[0][0]).toBe(decision.id),
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("opens ordinary advice in the coach panel and preserves create-plan controls", async () => {
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    mount();
    expect(screen.getByRole("button", { name: "Create plan" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open access options" })).toBeVisible();

    await openCard();
    expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({ intent: "today-suggestion", prompt: expect.stringContaining(suggestion.summary) }));
    expect(mocks.createSuggestionWorkout).not.toHaveBeenCalled();
  });

  it("shows a complete V2 suggestion and exposes its resolved actions on the card", async () => {
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    const completeSuggestion = {
      ...suggestion,
      summary:
        "Import an activity or tell the coach about your available time and how you feel today.",
      details: {
        version: 2 as const,
        suggestionId: "suggestion-1",
        delivery: {
          state: "FACT_FALLBACK" as const,
          reasonCode: "AI_NOT_CONFIGURED" as const,
          generatedAt: null,
        },
        headline: "Complete the facts needed for today",
        summary:
          "Import an activity or tell the coach about your available time and how you feel today.",
        recommendation: { kind: "SYNC_DATA" as const },
        confidence: "LOW" as const,
        evidence: [
          {
            code: "NEVER_RECORDED_ACTIVITY",
            label: "No recorded activity yet",
            evidenceRefs: ["constraint:one"],
          },
          {
            code: "NO_ACTIVE_PLAN",
            label: "No active plan",
            evidenceRefs: ["constraint:one"],
          },
        ],
        primaryIntent: {
          type: "OPEN_IMPORT" as const,
          label: "Import activity",
        },
        secondaryIntents: [
          {
            type: "ASK_COACH" as const,
            label: "Ask coach",
            starterCode: "today-context",
          },
        ],
        validUntil: "2026-10-28T15:59:59.999Z",
        tags: ["More context needed"],
        source: "fallback" as const,
        shouldRefresh: false,
        generatedAt: null,
      },
    };

    mount(completeSuggestion);

    expect(
      await screen.findByText("Complete the facts needed for today"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "Import an activity or tell the coach about your available time and how you feel today.",
      ),
    ).toBeVisible();
    expect(
      screen.getByText("No recorded activity yet"),
    ).toBeVisible();
    expect(screen.getByText("No active plan")).toBeVisible();
    expect(
      screen.queryByRole("button", {
        name: "todaySuggestionActions.viewSuggestion",
      }),
    ).toBeVisible();

    await openCard();
    expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({ intent: "today-suggestion", prompt: expect.any(String) }));
    expect(mocks.createSuggestionWorkout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Import activity" }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/activities#import"));
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledWith("suggestion-1", { kind: "INTENT_SELECTED", intentType: "OPEN_IMPORT" });
  });

  it("opens workout advice in the coach panel without automatically adding a workout", async () => {
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    mocks.createSuggestionWorkout.mockResolvedValue({
      workoutId: "workout-1",
      actionId: "action-1",
      undoUntil: null,
      intent: {
        type: "OPEN_TODAY_WORKOUT",
        label: "Open today's workout",
        workoutId: "workout-1",
        scheduledDate: "2026-10-28",
        planId: null,
      },
    });
    mount({
      ...suggestion,
      details: {
        version: 2,
        suggestionId: "suggestion-workout",
        delivery: {
          state: "GENERATED",
          reasonCode: "GENERATED",
          generatedAt: "2026-10-28T08:00:00.000Z",
        },
        headline: "Easy run today",
        summary: "Keep the session relaxed.",
        recommendation: { kind: "TRAIN", durationMinutes: 20 },
        confidence: "MEDIUM",
        evidence: [],
        primaryIntent: {
          type: "CREATE_TODAY_WORKOUT",
          label: "Add as today's workout",
          proposalToken: "signed-token",
          preview: {
            sportType: "RUN",
            sportDefinitionCode: "ROAD_RUNNING",
            name: "Gentle aerobic restart",
            notes:
              "Warm up for 3 minutes, run conversationally for 12 minutes, then walk for 5 minutes.",
            structureKind: "ENDURANCE",
            dslVersion: 1,
            text: "warmup 3m\nwork 12m\ncooldown 5m",
            structure: { kind: "ENDURANCE", version: 1, blocks: [] },
            summary: {
              kind: "ENDURANCE",
              durationSeconds: 1200,
              stepCount: 3,
              hardSession: false,
            },
          },
        },
        secondaryIntents: [],
        validUntil: "2026-10-28T16:00:00.000Z",
        tags: ["Easy"],
        source: "generated",
        shouldRefresh: true,
        generatedAt: "2026-10-28T08:00:00.000Z",
      },
    });


    await openCard();
    expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({ intent: "today-suggestion", prompt: expect.any(String) }));
    expect(mocks.createSuggestionWorkout).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("does not crash when a cached suggestion contains a legacy workout proposal", async () => {
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    const legacySuggestion = {
      ...suggestion,
      details: {
        version: 2,
        suggestionId: "legacy-suggestion",
        delivery: {
          state: "CACHED",
          reasonCode: "CACHE_HIT",
          generatedAt: "2026-10-28T08:00:00.000Z",
        },
        headline: "Easy run today",
        summary: "Keep the session relaxed.",
        recommendation: { kind: "TRAIN", durationMinutes: 20 },
        confidence: "MEDIUM",
        evidence: [],
        primaryIntent: {
          type: "CREATE_TODAY_WORKOUT",
          label: "Add as today's workout",
          proposalToken: "legacy-token",
          preview: {
            sportType: "RUN",
            name: "Easy run",
            durationMinutes: 20,
            intensity: "VERY_EASY",
            rationale: "Restart with a short easy session.",
          },
        },
        secondaryIntents: [
          {
            type: "ASK_COACH",
            label: "Ask coach",
            starterCode: "today-context",
          },
        ],
        validUntil: "2026-10-28T16:00:00.000Z",
        tags: ["Easy"],
        source: "cache",
        shouldRefresh: false,
        generatedAt: "2026-10-28T08:00:00.000Z",
      },
    } as unknown as React.ComponentProps<
      typeof HomeSuggestionCardStack
    >["suggestion"];

    expect(() => mount(legacySuggestion)).not.toThrow();
    expect(await screen.findByText("Easy run today")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Add as today's workout" }),
    ).not.toBeInTheDocument();


    await openCard();
    expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({ intent: "today-suggestion", prompt: expect.any(String) }));
    expect(mocks.createSuggestionWorkout).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("locks pending actions, keeps failed details open, and permits a retry", async () => {
    let fail!: (error: Error) => void;
    mocks.apply.mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = reject;
      }),
    );
    mountDecision();
    const sheet = await openDecision();
    const confirm = within(sheet).getByRole("button", {
      name: "decisionStack.confirm",
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(
      within(sheet).getByRole("button", { name: "decisionStack.dismiss" }),
    ).toBeDisabled();
    fireEvent.click(within(sheet).getByRole("button", { name: "close" }));
    expect(sheet).toBeVisible();
    await act(async () => {
      fail(new Error("Please retry"));
    });
    expect(await within(sheet).findByRole("alert")).toHaveTextContent(
      "Please retry",
    );
    expect(confirm).toBeEnabled();
    mocks.fetch.mockResolvedValue({ decisions: [], guidance: null });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.apply).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("preserves decision context on the coach link", async () => {
    mountDecision();
    const sheet = await openDecision();
    const href = within(sheet)
      .getByRole("link", { name: "header.askCoach" })
      .getAttribute("href");
    expect(href).toContain("branchId=branch-1");
    expect(href).toContain("contextId=context-1");
    expect(href).toContain("planId=plan-1");
  });

  it("shows only the advice description and does not independently load or render pending facts", () => {
    mocks.fetch.mockResolvedValue({
      decisions: [decision],
      guidance: { rationale: "old guidance" },
      inquiry: { title: "old inquiry" },
    });
    mount();
    expect(screen.getAllByTestId("today-advice")).toHaveLength(1);
    expect(screen.getByText(suggestion.summary)).toBeVisible();
    expect(screen.queryByText("old guidance")).not.toBeInTheDocument();
    expect(screen.queryByText("old inquiry")).not.toBeInTheDocument();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("does not open an expired or unrelated proposal from an old suggestion", async () => {
    mocks.fetch.mockResolvedValue({
      decisions: [{ ...decision, id: "other" }],
      guidance: null,
    });
    mountDecision();
    fireEvent.click(screen.getByRole("button", { name: "Review change" }));
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mocks.apply).not.toHaveBeenCalled();
  });
  it("opens advice in the coach panel without automatically submitting a conversation", async () => {
    mocks.resolveContext.mockResolvedValue({
      sessionId: "same-discussion",
      context: { version: 2 },
      resumeExisting: true,
    });
    mount({
      ...suggestion,
      details: adviceDetails({
        type: "ASK_COACH",
        label: "Ask coach",
        starterCode: "today-context",
      }),
    });

    await openCard();
    expect(mocks.openPanel).toHaveBeenCalledWith(expect.objectContaining({ intent: "today-suggestion", prompt: expect.any(String) }));
    expect(mocks.createSuggestionWorkout).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });
});
