import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TodaySuggestionIntent } from "@shared/ai-today-suggestion-contract";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  useCoachPanel,
} from "@/components/coach-panel/CoachPanelProvider";
import { COACH_MOBILE_MEDIA_QUERY } from "@/components/coach-panel/coach-viewport";
import { resetCoachSidStoreForTests } from "@/app/[locale]/(main)/ai-coach/coach-sid-store";
import { ApiFetchError } from "@/lib/api-error";
import { HomeSuggestionCardStack } from "./home-suggestion-card-stack";

const mocks = vi.hoisted(() => ({
  resolveContext: vi.fn(),
  recordSuggestionInteraction: vi.fn(),
  push: vi.fn(),
  openPanel: vi.fn(),
  useRealCoachPanel: false,
  publicDemo: { active: false },
}));

vi.mock("@/api/ai-today-suggestion", () => ({
  resolveTodaySuggestionContext: mocks.resolveContext,
  recordTodaySuggestionInteraction: mocks.recordSuggestionInteraction,
}));
vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "athlete-1" } },
    isPending: false,
  }),
}));
vi.mock("@/components/coach-panel/CoachPanelProvider", async () => {
  const actual = await vi.importActual<
    typeof import("@/components/coach-panel/CoachPanelProvider")
  >("@/components/coach-panel/CoachPanelProvider");
  return {
    ...actual,
    useCoachPanel: () => {
      const realPanel = actual.useCoachPanel();
      return mocks.useRealCoachPanel
        ? realPanel
        : { ...realPanel, openWithPrompt: mocks.openPanel };
    },
  };
});
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mocks.publicDemo,
}));
vi.mock("next-intl", () => ({
  useFormatter: () => ({
    dateTime: () => "08:00",
  }),
  useLocale: () => "zh",
  useTranslations: () => (key: string, args?: Record<string, string>) =>
    [key, ...Object.values(args ?? {})].join(" "),
}));
vi.mock("@/components/ai-consent/AiDataConsentDialog", () => ({
  AiDataConsentDialog: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" data-testid="home-ai-consent-dialog">AI Consent</div> : null,
}));
vi.mock("@deployment/managed-ui", () => ({
  HomeAccessExtension: () => <button>Open access options</button>,
}));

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
  overrides: Partial<
    NonNullable<
      React.ComponentProps<typeof HomeSuggestionCardStack>["suggestion"]["details"]
    >
  > = {},
) =>
  ({
    version: 2,
    suggestionId: "suggestion-1",
    headline: "Today's advice",
    summary: suggestion.summary,
    recommendation: { kind: "RECOVER" },
    confidence: "MEDIUM",
    evidence: [
      {
        code: "TODAY_DAY_MARKER_REST",
        label: "Today is marked as a rest day",
        evidenceRefs: ["constraint:one"],
      },
    ],
    primaryIntent: {
      type: "ASK_COACH",
      label: "Ask Trainingload AI",
      starterCode: "today-suggestion",
    },
    secondaryIntents: [],
    tags: [],
    source: "generated",
    shouldRefresh: false,
    generatedAt: "2026-12-09T08:00:00.000Z",
    validUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
    delivery: {
      state: "GENERATED",
      reasonCode: "GENERATED",
      generatedAt: "2026-12-09T08:00:00.000Z",
    },
    ...overrides,
  }) as NonNullable<
    React.ComponentProps<typeof HomeSuggestionCardStack>["suggestion"]["details"]
  >;

const originalMatchMedia = window.matchMedia;
function mockViewport(mobile: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: mobile && query === COACH_MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  window.sessionStorage.clear();
  mocks.useRealCoachPanel = false;
  mocks.publicDemo.active = false;
  mockViewport(false);
  mocks.resolveContext.mockResolvedValue({
    status: "CURRENT",
    sessionId: "server-owned-session",
    context: {
      kind: "today_suggestion_context",
      version: 2,
      suggestionId: "suggestion-1",
    },
    resumeExisting: false,
  });
  mocks.recordSuggestionInteraction.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
  resetCoachPanelStoreForTests();
  resetCoachSidStoreForTests();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe("HomeSuggestionCardStack", () => {
  it("renders only a single Ask Trainingload AI action button and preserves header controls", async () => {
    mount({
      ...suggestion,
      details: adviceDetails({
        // Even if a legacy payload includes extra intents, none may be rendered.
        primaryIntent: {
          type: "OPEN_IMPORT",
          label: "Import activity",
        } as TodaySuggestionIntent,
        secondaryIntents: [
          {
            type: "OPEN_PLAN",
            label: "View plan",
            planId: "plan-1",
          },
          {
            type: "SCHEDULE_REMINDER",
            label: "Remind me later",
            earliestAt: "2026-12-09T10:00:00Z",
            latestAt: "2026-12-09T20:00:00Z",
          },
        ],
      }),
    });

    expect(screen.getByRole("button", { name: "Create plan" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open access options" }),
    ).toBeVisible();
    expect(
      screen.getByText("Today is marked as a rest day"),
    ).toBeVisible();
    expect(
      screen.getByRole("link", {
        name: "aiTodaySuggestion.weatherAttribution WeatherKit",
      }),
    ).toBeVisible();

    const askButton = screen.getByRole("button", {
      name: "todaySuggestionActions.askTrainingloadAi",
    });
    expect(askButton).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Import activity" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "View plan" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remind me later" }),
    ).not.toBeInTheDocument();
  });

  it("opens the right-hand Coach side panel with resolved today suggestion context without navigating away", async () => {
    mount({ ...suggestion, details: adviceDetails() });

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith(
        expect.objectContaining({
          intent: "today-suggestion",
          sessionId: "server-owned-session",
          resumeExisting: false,
          todaySuggestionId: "suggestion-1",
          openReason: "today_suggestion",
          prompt: expect.stringContaining(suggestion.summary),
        }),
      ),
    );
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledWith(
      "suggestion-1",
      { kind: "INTENT_SELECTED", intentType: "ASK_COACH" },
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("resumes an existing today suggestion session in the side panel when server signals resumeExisting", async () => {
    mocks.resolveContext.mockResolvedValueOnce({
      status: "CURRENT",
      sessionId: "existing-session",
      context: { version: 2 },
      resumeExisting: true,
    });
    mount({ ...suggestion, details: adviceDetails() });

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: "existing-session",
          resumeExisting: true,
          todaySuggestionId: "suggestion-1",
        }),
      ),
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("falls back to opening the side panel with summary prompt when context resolution fails or details are absent", async () => {
    mocks.resolveContext.mockRejectedValueOnce(new Error("network"));
    mount({ ...suggestion, details: adviceDetails() });

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith(
        expect.objectContaining({
          intent: "today-suggestion",
          openReason: "today_suggestion",
          prompt: expect.stringContaining(suggestion.summary),
        }),
      ),
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("hides the Ask Trainingload AI button when AI is unavailable and no primaryIntent is offered", () => {
    mount({
      ...suggestion,
      details: adviceDetails({
        delivery: {
          state: "AI_UNAVAILABLE",
          reasonCode: "AI_DISABLED",
          generatedAt: null,
        },
        primaryIntent: null,
      }),
    });

    expect(
      screen.queryByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    ).not.toBeInTheDocument();
  });

  it("opens a full-content dialog when clicking or pressing Enter/Space on the card, without opening it when clicking Ask AI", async () => {
    const longSummary =
      "Tonight do 15 minutes of plantar recovery only. No extra running. Keep load controlled across the whole week and review leg feel tomorrow morning.";
    mount({
      ...suggestion,
      summary: longSummary,
      details: adviceDetails({ summary: longSummary }),
    });

    // Clicking top-right Ask AI must NOT open the full-content modal
    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.openPanel).toHaveBeenCalledTimes(1));

    // Clicking the card opens the full-content dialog with untruncated summary
    const card = screen.getByTestId("today-advice");
    fireEvent.click(card);
    expect(await screen.findByRole("dialog")).toBeVisible();
    expect(screen.getByTestId("today-advice-full-summary")).toHaveTextContent(
      longSummary,
    );

    // Close dialog via Close button
    const closeButtons = screen.getAllByRole("button", { name: "close" });
    fireEvent.click(closeButtons[closeButtons.length - 1]);
    await waitFor(() => {
      const dialog = screen.queryByRole("dialog");
      expect(
        dialog === null || dialog.getAttribute("data-state") === "closed",
      ).toBe(true);
    });

    // Keyboard Enter opens dialog
    fireEvent.keyDown(card, { key: "Enter" });
    expect(await screen.findByRole("dialog")).toBeVisible();

    // Ask AI inside dialog closes dialog and opens Coach panel
    const dialogButtons = screen.getAllByRole("button", {
      name: "todaySuggestionActions.askTrainingloadAi",
    });
    fireEvent.click(dialogButtons[dialogButtons.length - 1]);
    await waitFor(() => {
      const dialog = screen.queryByRole("dialog");
      expect(
        dialog === null || dialog.getAttribute("data-state") === "closed",
      ).toBe(true);
    });
    await waitFor(() => expect(mocks.openPanel).toHaveBeenCalledTimes(2));

    // Keyboard Space opens on keyUp
    fireEvent.keyDown(card, { key: " " });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.keyUp(card, { key: " " });
    expect(await screen.findByRole("dialog")).toBeVisible();
  });

  it("does not record presented interactions or open coach in public demo mode", async () => {
    mocks.publicDemo.active = true;
    mount({ ...suggestion, details: adviceDetails() });

    const askButton = screen.getByRole("button", {
      name: "todaySuggestionActions.askTrainingloadAi",
    });
    expect(askButton).toBeDisabled();
    fireEvent.click(askButton);
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();
    expect(mocks.openPanel).not.toHaveBeenCalled();
  });

  it("renders a geometry-matched skeleton card with status role when loading and exits immediately when resolved", () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack suggestion={suggestion} isLoading />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("today-advice-skeleton")).toHaveAttribute(
      "role",
      "status",
    );
    expect(screen.queryByTestId("today-advice")).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{ ...suggestion, details: adviceDetails() }}
          isLoading={false}
        />
      </QueryClientProvider>,
    );

    expect(
      screen.queryByTestId("today-advice-skeleton"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("today-advice")).toBeVisible();
    expect(screen.getByText(suggestion.summary)).toBeVisible();
  });

  it("keeps desktop header aligned with right-column section headers without conflicting sm:min-h-8", () => {
    mount();

    const header = screen.getByTestId("today-advice-header");
    const tokens = header.className.split(/\s+/);
    expect(tokens).not.toContain("sm:min-h-8");
    expect(tokens).not.toContain("min-h-7");
    expect(tokens).not.toContain("pc:min-h-0");
    expect(tokens).toContain("max-md:min-h-7");
    expect(tokens).toContain("md:px-1");

    const sectionHeading = header.querySelector("h2");
    expect(sectionHeading).not.toBeNull();
    const headingTokens = sectionHeading!.className.split(/\s+/);
    expect(headingTokens).toContain("md:text-sm");
    expect(headingTokens).toContain("md:font-semibold");
    expect(headingTokens).toContain("md:leading-5");
    expect(headingTokens).toContain("md:text-foreground");

    const actions = screen.getByTestId("today-advice-header-actions");
    expect(actions.className.split(/\s+/)).toContain("empty:hidden");
  });

  it("closes the mobile detail drawer, queues pending handoff, and navigates to /ai-coach without opening side panel on mobile viewports", async () => {
    mocks.useRealCoachPanel = true;
    mockViewport(true);
    const observed: { panel: ReturnType<typeof useCoachPanel> | null } = {
      panel: null,
    };
    function PanelObserver() {
      observed.panel = useCoachPanel();
      return null;
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <CoachPanelProvider>
          <PanelObserver />
          <HomeSuggestionCardStack
            suggestion={{ ...suggestion, details: adviceDetails() }}
          />
        </CoachPanelProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("today-advice"));
    expect(await screen.findByRole("dialog")).toBeVisible();

    const askButtons = screen.getAllByRole("button", {
      name: "todaySuggestionActions.askTrainingloadAi",
    });
    fireEvent.click(askButtons[askButtons.length - 1]);

    await waitFor(() => {
      const dialog = screen.queryByRole("dialog");
      expect(
        dialog === null || dialog.getAttribute("data-state") === "closed",
      ).toBe(true);
    });
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith("/ai-coach"));
    expect(observed.panel?.open).toBe(false);
    expect(observed.panel?.visible).toBe(false);
    expect(observed.panel?.pendingRouteHandoff).toMatchObject({
      sid: "server-owned-session",
      entry: {
        intent: "today-suggestion",
        resumeExisting: false,
        branchContext: { openReason: "today_suggestion" },
        firstMessage: {
          parts: [
            expect.objectContaining({
              type: "text",
              text: expect.stringContaining(suggestion.summary),
            }),
            expect.objectContaining({
              type: "data-coach-user-tool-result",
              data: expect.objectContaining({
                toolUseId: "client:today_suggestion_context",
                content: expect.objectContaining({
                  suggestionId: "suggestion-1",
                }),
              }),
            }),
          ],
        },
      },
    });
  });

  it("opens the desktop side panel directly without navigating to /ai-coach on desktop viewports", async () => {
    mocks.useRealCoachPanel = true;
    mockViewport(false);
    const observed: { panel: ReturnType<typeof useCoachPanel> | null } = {
      panel: null,
    };
    function PanelObserver() {
      observed.panel = useCoachPanel();
      return null;
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <CoachPanelProvider>
          <PanelObserver />
          <HomeSuggestionCardStack
            suggestion={{ ...suggestion, details: adviceDetails() }}
          />
        </CoachPanelProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    await waitFor(() => expect(observed.panel?.open).toBe(true));
    expect(observed.panel?.visible).toBe(true);
    expect(observed.panel?.sid).toBe("server-owned-session");
    expect(observed.panel?.pendingRouteHandoff).toBeUndefined();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("uses @container/today-advice responsive stacking so narrow containers never crush the headline into vertical characters", () => {
    mount({ ...suggestion, details: adviceDetails() });

    const article = screen.getByTestId("today-advice");
    expect(article.className.split(/\s+/)).toContain("@container/today-advice");

    const heading = article.querySelector("h3");
    expect(heading).not.toBeNull();
    const headerRow = heading!.parentElement!;
    const rowTokens = headerRow.className.split(/\s+/);
    expect(rowTokens).toContain("flex-col");
    expect(rowTokens).toContain("@min-[420px]/today-advice:flex-row");
  });

  it("skips recording interactions for unverified SSR prefetch, ephemeral fallback tokens, and expired suggestions", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{ ...suggestion, details: adviceDetails({ suggestionId: "ssr-stale" }) }}
          canRecordInteractions={false}
        />
      </QueryClientProvider>,
    );
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() => expect(mocks.openPanel).toHaveBeenCalledTimes(1));
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();

    // Ephemeral fallback contextToken (GENERATION_IN_PROGRESS) must never POST /interactions
    rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            details: adviceDetails({
              suggestionId: "ctx-token-1",
              delivery: {
                state: "FACT_FALLBACK",
                reasonCode: "GENERATION_IN_PROGRESS",
                generatedAt: null,
              },
            }),
          }}
          canRecordInteractions
        />
      </QueryClientProvider>,
    );
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();

    // Expired suggestion must not POST /interactions
    rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            details: adviceDetails({
              suggestionId: "expired-1",
              validUntil: new Date(Date.now() - 60_000).toISOString(),
            }),
          }}
          canRecordInteractions
        />
      </QueryClientProvider>,
    );
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();
  });

  it("does not retry a 404 interaction token and invalidates the today-advice cache", async () => {
    mocks.recordSuggestionInteraction.mockRejectedValueOnce(
      new ApiFetchError("TODAY_SUGGESTION_NOT_FOUND", 404, "TODAY_SUGGESTION_SUPERSEDED"),
    );
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{ ...suggestion, details: adviceDetails({ suggestionId: "superseded-1" }) }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({
        queryKey: ["v2-home-today-advice"],
      }),
    );
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);

    // Re-rendering with a fresh object reference for the same superseded token must not retry 404
    rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{ ...suggestion, details: adviceDetails({ suggestionId: "superseded-1" }) }}
        />
      </QueryClientProvider>,
    );
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);
  });

  it("keeps the outer section heading as Today's Advice while rendering consent copy inside the card and opening AiDataConsentDialog on Ask AI", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          isConsentRequired
          suggestion={{
            ...suggestion,
            title: "智能教练 今日建议",
            headline: "让 AI 教练使用你的训练数据",
            summary: "AI 功能是可选的。请先了解会共享什么，再决定是否启用。",
            details: null,
          }}
        />
      </QueryClientProvider>,
    );

    const header = screen.getByTestId("today-advice-header");
    expect(header).toHaveTextContent("智能教练 今日建议");
    expect(header).not.toHaveTextContent("让 AI 教练使用你的训练数据");

    const cardHeading = screen.getByTestId("today-advice").querySelector("h3");
    expect(cardHeading).toHaveTextContent("让 AI 教练使用你的训练数据");

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    expect(await screen.findByTestId("home-ai-consent-dialog")).toBeVisible();
    expect(mocks.openPanel).not.toHaveBeenCalled();
  });

  it("deduplicates PRESENTED across remounts in sessionStorage while still recording active interactions and new generationTokens", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    const first = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            details: adviceDetails({
              suggestionId: "suggestion-dedup-1",
              generationToken: "gen-token-a",
            }),
          }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);
    });
    expect(mocks.recordSuggestionInteraction).toHaveBeenLastCalledWith(
      "suggestion-dedup-1",
      { kind: "PRESENTED" },
    );

    // Unmount and remount (simulating navigating away and back to Home in the same session)
    first.unmount();
    const second = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            details: adviceDetails({
              suggestionId: "suggestion-dedup-1",
              generationToken: "gen-token-a",
            }),
          }}
        />
      </QueryClientProvider>,
    );

    // Must not re-send PRESENTED for the same user + suggestion + generationToken
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);

    // Active click interactions must never be suppressed by PRESENTED deduplication
    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );
    await waitFor(() => {
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledWith(
        "suggestion-dedup-1",
        { kind: "INTENT_SELECTED", intentType: "ASK_COACH" },
      );
    });

    // A new generationToken for the same suggestionId must record PRESENTED again
    second.rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            details: adviceDetails({
              suggestionId: "suggestion-dedup-1",
              generationToken: "gen-token-b",
            }),
          }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(3);
    });
    expect(mocks.recordSuggestionInteraction).toHaveBeenLastCalledWith(
      "suggestion-dedup-1",
      { kind: "PRESENTED" },
    );
  });

  it("falls back gracefully when sessionStorage throws in privacy mode", async () => {
    const getItemSpy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("SecurityError: sessionStorage unavailable");
      });
    const setItemSpy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("SecurityError: sessionStorage unavailable");
      });

    try {
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      });

      const { rerender } = render(
        <QueryClientProvider client={queryClient}>
          <HomeSuggestionCardStack
            suggestion={{
              ...suggestion,
              details: adviceDetails({ suggestionId: "privacy-mode-1" }),
            }}
          />
        </QueryClientProvider>,
      );

      await waitFor(() => {
        expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);
      });

      rerender(
        <QueryClientProvider client={queryClient}>
          <HomeSuggestionCardStack
            suggestion={{
              ...suggestion,
              details: adviceDetails({ suggestionId: "privacy-mode-1" }),
            }}
          />
        </QueryClientProvider>,
      );
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);
    } finally {
      getItemSpy.mockRestore();
      setItemSpy.mockRestore();
    }
  });

  it("HOME-11: strips stale headline/summary on UPDATED, UNAVAILABLE, 404, stops on 403, and avoids writing first message when resumeExisting=true", async () => {
    // 1. UPDATED -> generic prompt only (no stale headline/summary)
    mocks.resolveContext.mockResolvedValueOnce({
      status: "UPDATED",
      sessionId: "updated-session",
      context: { version: 2 },
      resumeExisting: false,
    });
    const first = mount({ ...suggestion, details: adviceDetails() });
    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sessionId: "updated-session",
          prompt: "todaySuggestionActions.coachPrompt",
        }),
      ),
    );
    expect(
      (mocks.openPanel.mock.calls.at(-1)?.[0] as { prompt: string }).prompt,
    ).not.toContain(suggestion.summary);
    first.unmount();

    // 2. UNAVAILABLE -> generic prompt only, no stale todaySuggestionId
    mocks.openPanel.mockClear();
    mocks.resolveContext.mockResolvedValueOnce({
      status: "UNAVAILABLE",
      sessionId: null,
      context: null,
    });
    const second = mount({ ...suggestion, details: adviceDetails() });
    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith({
        prompt: "todaySuggestionActions.coachPrompt",
        intent: "today-suggestion",
        openReason: "today_suggestion",
      }),
    );
    second.unmount();

    // 3. 404 -> generic prompt only
    mocks.openPanel.mockClear();
    mocks.resolveContext.mockRejectedValueOnce(new ApiFetchError("Not found", 404));
    const third = mount({ ...suggestion, details: adviceDetails() });
    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith({
        prompt: "todaySuggestionActions.coachPrompt",
        intent: "today-suggestion",
        openReason: "today_suggestion",
      }),
    );
    third.unmount();

    // 4. 403 -> do NOT open Coach panel
    mocks.openPanel.mockClear();
    mocks.resolveContext.mockRejectedValueOnce(new ApiFetchError("Consent required", 403));
    const fourth = mount({ ...suggestion, details: adviceDetails() });
    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() => expect(mocks.resolveContext).toHaveBeenCalledTimes(4));
    expect(mocks.openPanel).not.toHaveBeenCalled();
    fourth.unmount();

    // 5. resumeExisting=true -> prompt must be empty (do not write stale first message)
    mocks.openPanel.mockClear();
    mocks.resolveContext.mockResolvedValueOnce({
      status: "CURRENT",
      sessionId: "resume-session",
      context: { version: 2 },
      resumeExisting: true,
    });
    const fifth = mount({ ...suggestion, details: adviceDetails() });
    fireEvent.click(
      screen.getByRole("button", { name: "todaySuggestionActions.askTrainingloadAi" }),
    );
    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenCalledWith(
        expect.objectContaining({
          sessionId: "resume-session",
          resumeExisting: true,
          prompt: "",
        }),
      ),
    );
    fifth.unmount();
  });
});
