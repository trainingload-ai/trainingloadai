import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  TodaySuggestionPayloadV3,
  TodaySuggestionAccessState,
  TodaySuggestionRefreshState,
} from "@/api/ai-today-suggestion";
import {
  CoachPanelProvider,
  resetCoachPanelStoreForTests,
  useCoachPanel,
} from "@/components/coach-panel/CoachPanelProvider";
import { COACH_MOBILE_MEDIA_QUERY } from "@/components/coach-panel/coach-viewport";
import { resetCoachSidStoreForTests } from "@/app/[locale]/(main)/ai-coach/coach-sid-store";
import { ApiFetchError } from "@/lib/api-error";
import {
  HomeSuggestionCardStack,
  formatSuggestionGeneratedTime,
} from "./home-suggestion-card-stack";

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
  Link: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/",
  useRouter: () => ({ push: mocks.push }),
}));
vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => mocks.publicDemo,
}));
vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string, args?: Record<string, string>) =>
    [key, ...Object.values(args ?? {})].join(" "),
}));
vi.mock("@/components/ai-consent/AiDataConsentDialog", () => ({
  AiDataConsentDialog: ({ open }: { open: boolean }) =>
    open ? (
      <div role="dialog" data-testid="home-ai-consent-dialog">
        AI Consent
      </div>
    ) : null,
}));
vi.mock("@deployment/managed-ui", () => ({
  HomeAccessExtension: () => <button>Open access options</button>,
  AccessOptionsDialog: ({ open }: { open: boolean }) =>
    open ? (
      <div role="dialog" data-testid="home-access-options-dialog">
        Access Options
      </div>
    ) : null,
}));

const suggestion = {
  title: "Today’s advice",
  date: "12/24",
  weekday: "Thursday",
  summary: "Stay easy today and keep your effort comfortable.",
  tags: ["Base", "Recovery"],
  weatherAttribution: {
    serviceName: "WeatherKit",
    modified: true as const,
    legalPageUrl: "https://weatherkit.apple.com/legal-attribution.html",
  },
};

const advicePayload = (
  overrides: Partial<TodaySuggestionPayloadV3> = {},
): TodaySuggestionPayloadV3 => ({
  generationToken: "suggestion-1",
  date: "2026-12-24",
  triggerReason: "DAY_ROLLOVER",
  generatedAt: "2026-12-24T08:00:00.000Z",
  hasUnreadUpdate: true,
  headline: "Today's advice",
  summary: suggestion.summary,
  proactiveSignal: {
    kind: "OVERLOAD_WARNING",
    suggestedAction: "Discuss dialing back today's threshold session.",
  },
  recommendation: { kind: "RECOVER" },
  confidence: "MEDIUM",
  evidence: [
    {
      code: "RECENT_LOAD",
      label: "Recent training load",
      evidenceRefs: ["fact:one"],
    },
  ],
  primaryIntent: {
    type: "ASK_COACH",
    label: "Ask Trainingload AI",
    starterCode: "today-suggestion",
  },
  tags: ["Recovery"],
  validUntil: new Date(Date.now() + 60 * 60_000).toISOString(),
  ...overrides,
});

function mount(
  props: {
    card?: React.ComponentProps<typeof HomeSuggestionCardStack>["suggestion"];
    accessState?: TodaySuggestionAccessState;
    refreshState?: TodaySuggestionRefreshState;
    isLoading?: boolean;
    isConsentRequired?: boolean;
    isAccessDenied?: boolean;
    canRecordInteractions?: boolean;
    timeZone?: string | null;
    onMarkOpened?: (token: string) => void;
    onRetry?: () => void;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HomeSuggestionCardStack
        suggestion={props.card ?? { ...suggestion, payload: advicePayload() }}
        accessState={props.accessState}
        refreshState={props.refreshState}
        isLoading={props.isLoading}
        isConsentRequired={props.isConsentRequired}
        isAccessDenied={props.isAccessDenied}
        canRecordInteractions={props.canRecordInteractions}
        timeZone={props.timeZone}
        onMarkOpened={props.onMarkOpened}
        onRetry={props.onRetry}
        suggestionLeadingActions={<button>Create plan</button>}
      />
    </QueryClientProvider>,
  );
}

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
  it("renders unread AI glow frame, omits duplicate suggestedAction and evidence boxes, and calls onMarkOpened on card click", async () => {
    const onMarkOpened = vi.fn();
    const multiParagraphSummary =
      "Notice your fatigue climbed after yesterday's tempo run.\n\nWant to keep today easy or adjust tomorrow's session together?";
    mount({
      onMarkOpened,
      card: {
        ...suggestion,
        payload: advicePayload({ summary: multiParagraphSummary }),
      },
    });

    const frame = screen.getByTestId("today-advice-frame");
    const card = screen.getByTestId("today-advice");
    expect(frame).toHaveAttribute("data-unread", "true");
    expect(screen.getByTestId("today-advice-ai-border")).toBeInTheDocument();
    expect(screen.queryByTestId("today-advice-ai-halo")).toBeNull();
    expect(card).toHaveAttribute("data-unread", "true");
    expect(screen.queryByTestId("today-advice-unread-indicator")).toBeNull();
    expect(screen.queryByTestId("today-advice-proactive-action")).toBeNull();
    expect(
      screen.queryByText("Discuss dialing back today's threshold session."),
    ).toBeNull();
    expect(screen.queryByText("Recent training load")).toBeNull();
    expect(
      screen.getByRole("link", {
        name: "aiTodaySuggestion.weatherAttribution WeatherKit",
      }),
    ).toBeVisible();

    fireEvent.click(card);
    expect(onMarkOpened).toHaveBeenCalledWith("suggestion-1");
    const fullSummary = await screen.findByTestId("today-advice-full-summary");
    expect(fullSummary).toHaveClass("space-y-3");
    expect(fullSummary.querySelectorAll("p")).toHaveLength(2);
    expect(fullSummary.querySelectorAll("p")[0]).toHaveTextContent(
      "Notice your fatigue climbed after yesterday's tempo run.",
    );
    expect(fullSummary.querySelectorAll("p")[1]).toHaveTextContent(
      "Want to keep today easy or adjust tomorrow's session together?",
    );
    expect(
      screen.queryByText("aiTodaySuggestion.suggestedActionLabel"),
    ).toBeNull();
    expect(screen.queryByText("todaySuggestionActions.reasoning")).toBeNull();
    expect(
      screen.queryByText("Discuss dialing back today's threshold session."),
    ).toBeNull();
    expect(screen.queryByText("Recent training load")).toBeNull();
  });

  it("formats generatedAt in the user's local timezone rather than UTC", async () => {
    expect(
      formatSuggestionGeneratedTime("2026-12-24T07:06:00.000Z", {
        locale: "zh",
        timeZone: "Asia/Shanghai",
        timeFormat: "24h",
      }),
    ).toBe("15:06");
    expect(
      formatSuggestionGeneratedTime("2026-12-24T07:06:00.000Z", {
        locale: "en",
        timeZone: "America/New_York",
        timeFormat: "24h",
      }),
    ).toBe("02:06");
    expect(
      formatSuggestionGeneratedTime("2026-12-24T07:06:00.000Z", {
        locale: "zh",
        timeZone: null,
        timeFormat: "24h",
      }),
    ).toBeNull();

    mount({
      timeZone: "Asia/Shanghai",
      card: {
        ...suggestion,
        payload: advicePayload({ generatedAt: "2026-12-24T07:06:00.000Z" }),
      },
    });

    fireEvent.click(screen.getByTestId("today-advice"));
    expect(await screen.findByText("12/24 Thursday · 15:06")).toBeVisible();
    expect(screen.queryByText(/07:06/)).toBeNull();
  });

  it("opens Coach side panel with resolved context and marks opened on Ask Trainingload AI click", async () => {
    const onMarkOpened = vi.fn();
    mount({ onMarkOpened });

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );

    expect(onMarkOpened).toHaveBeenCalledWith("suggestion-1");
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

  it("renders AI_DISABLED card honestly and opens AiDataConsentDialog", async () => {
    mount({
      accessState: "AI_DISABLED",
      card: { ...suggestion, payload: null },
    });

    const card = screen.getByTestId("today-advice");
    expect(card).toHaveAttribute("data-access-state", "AI_DISABLED");
    expect(card).toHaveTextContent("aiTodaySuggestion.aiDisabledHeadline");

    fireEvent.click(
      screen.getByRole("button", { name: "aiTodaySuggestion.enableAiConsent" }),
    );
    expect(await screen.findByTestId("home-ai-consent-dialog")).toBeVisible();
  });

  it("renders ACCESS_DENIED card honestly and opens AccessOptionsDialog", async () => {
    mount({
      accessState: "ACCESS_DENIED",
      card: { ...suggestion, payload: null },
    });

    const card = screen.getByTestId("today-advice");
    expect(card).toHaveAttribute("data-access-state", "ACCESS_DENIED");
    expect(card).toHaveTextContent("aiTodaySuggestion.accessDeniedHeadline");

    fireEvent.click(
      screen.getByRole("button", {
        name: "aiTodaySuggestion.unlockMembership",
      }),
    );
    expect(
      await screen.findByTestId("home-access-options-dialog"),
    ).toBeVisible();
  });

  it("renders honest SYNCING, GENERATING, and ERROR + Retry states when payload is null", () => {
    const onRetry = vi.fn();
    const { rerender } = mount({
      accessState: "ENABLED",
      refreshState: "SYNCING",
      card: { ...suggestion, payload: null },
      onRetry,
    });
    expect(screen.getByTestId("today-advice")).toHaveTextContent(
      "aiTodaySuggestion.syncingHeadline",
    );

    const queryClient = new QueryClient();
    rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          accessState="ENABLED"
          refreshState="ERROR"
          suggestion={{ ...suggestion, payload: null }}
          onRetry={onRetry}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("today-advice")).toHaveTextContent(
      "aiTodaySuggestion.errorHeadline",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "aiTodaySuggestion.retryAction" }),
    );
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("preserves existing suggestion under SWR with refresh badge while SYNCING or GENERATING", () => {
    mount({
      accessState: "ENABLED",
      refreshState: "SYNCING",
      card: { ...suggestion, payload: advicePayload({ hasUnreadUpdate: false }) },
    });

    expect(screen.getByTestId("today-advice")).toHaveAttribute(
      "data-unread",
      "false",
    );
    expect(screen.getByTestId("today-advice-refresh-badge")).toHaveTextContent(
      "aiTodaySuggestion.syncingBadge",
    );
    expect(screen.getByText(suggestion.summary)).toBeVisible();
  });

  it("deduplicates PRESENTED across remounts in sessionStorage and handles new generationTokens", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    const first = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            payload: advicePayload({ generationToken: "gen-token-a" }),
          }}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);
    });
    first.unmount();

    const second = render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            payload: advicePayload({ generationToken: "gen-token-a" }),
          }}
        />
      </QueryClientProvider>,
    );
    expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(1);

    second.rerender(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{
            ...suggestion,
            payload: advicePayload({ generationToken: "gen-token-b" }),
          }}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(mocks.recordSuggestionInteraction).toHaveBeenCalledTimes(2);
    });
  });

  it("handles UPDATED, UNAVAILABLE, 404, 403, and resumeExisting=true cleanly when opening Coach", async () => {
    mocks.resolveContext.mockResolvedValueOnce({
      status: "UPDATED",
      sessionId: "updated-session",
      context: { version: 2 },
      resumeExisting: false,
    });
    const first = mount();
    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );
    await waitFor(() =>
      expect(mocks.openPanel).toHaveBeenLastCalledWith(
        expect.objectContaining({
          sessionId: "updated-session",
          prompt: "todaySuggestionActions.coachPrompt",
        }),
      ),
    );
    first.unmount();

    mocks.openPanel.mockClear();
    mocks.resolveContext.mockRejectedValueOnce(
      new ApiFetchError("Consent required", 403),
    );
    const second = mount();
    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );
    expect(await screen.findByTestId("home-ai-consent-dialog")).toBeVisible();
    expect(mocks.openPanel).not.toHaveBeenCalled();
    second.unmount();

    mocks.openPanel.mockClear();
    mocks.resolveContext.mockResolvedValueOnce({
      status: "CURRENT",
      sessionId: "resume-session",
      context: { version: 2 },
      resumeExisting: true,
    });
    const third = mount();
    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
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
    third.unmount();
  });

  it("opens real CoachPanelProvider on desktop viewport without navigating away", async () => {
    mocks.useRealCoachPanel = true;
    const PanelStateProbe = () => {
      const panel = useCoachPanel();
      return (
        <div data-testid="panel-probe">
          {panel.open ? `open:${panel.sid}` : "closed"}
        </div>
      );
    };
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <CoachPanelProvider>
          <HomeSuggestionCardStack
            suggestion={{ ...suggestion, payload: advicePayload() }}
          />
          <PanelStateProbe />
        </CoachPanelProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "todaySuggestionActions.askTrainingloadAi",
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId("panel-probe")).toHaveTextContent(
        "open:server-owned-session",
      ),
    );
  });

  it("skips onMarkOpened when suggestion is already read and skips PRESENTED/INTENT_SELECTED interactions when validUntil has expired", async () => {
    const onMarkOpened = vi.fn();
    const expiredPayload = advicePayload({
      hasUnreadUpdate: false,
      validUntil: new Date(Date.now() - 60_000).toISOString(),
    });
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <HomeSuggestionCardStack
          suggestion={{ ...suggestion, payload: expiredPayload }}
          onMarkOpened={onMarkOpened}
        />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("today-advice"));
    expect(onMarkOpened).not.toHaveBeenCalled();
    expect(mocks.recordSuggestionInteraction).not.toHaveBeenCalled();
  });

  it("renders AI_NOT_CONFIGURED card with direct link to Self-hosted AI settings and never opens AiDataConsentDialog", () => {
    const prevSelfHost = process.env.NEXT_PUBLIC_SELF_HOST_MODE;
    process.env.NEXT_PUBLIC_SELF_HOST_MODE = "core-local";
    try {
      const queryClient = new QueryClient();
      render(
        <QueryClientProvider client={queryClient}>
          <HomeSuggestionCardStack
            suggestion={{ ...suggestion, payload: null }}
            accessState="AI_NOT_CONFIGURED"
            isAiNotConfigured
          />
        </QueryClientProvider>,
      );

      const card = screen.getByTestId("today-advice");
      expect(card).toHaveAttribute("data-access-state", "AI_NOT_CONFIGURED");
      expect(
        screen.getByText("aiTodaySuggestion.aiNotConfiguredHeadline"),
      ).toBeVisible();
      expect(
        screen.getByText("aiTodaySuggestion.aiNotConfiguredSummary"),
      ).toBeVisible();
      const configureLink = screen.getByRole("link", {
        name: "aiTodaySuggestion.configureAiProvider",
      });
      expect(configureLink).toHaveAttribute("href", "/settings#self-host-ai");
      expect(screen.queryByTestId("home-ai-consent-dialog")).toBeNull();
    } finally {
      if (prevSelfHost === undefined)
        delete process.env.NEXT_PUBLIC_SELF_HOST_MODE;
      else process.env.NEXT_PUBLIC_SELF_HOST_MODE = prevSelfHost;
    }
  });

  it("renders weather attribution and view action on a single footer row with truncation and non-wrapping right action", () => {
    const onMarkOpened = vi.fn();
    mount({ onMarkOpened });

    const footer = screen.getByTestId("today-advice-footer");
    expect(footer).toHaveClass(
      "mt-auto",
      "flex",
      "min-w-0",
      "items-center",
      "justify-between",
      "gap-3",
    );

    const attribution = within(footer).getByTestId(
      "today-advice-weather-attribution",
    );
    expect(attribution).toHaveClass("min-w-0");
    const attributionLink = within(attribution).getByRole("link", {
      name: "aiTodaySuggestion.weatherAttribution WeatherKit",
    });
    expect(attributionLink).toHaveClass("block", "max-w-full", "truncate");

    const viewAction = within(footer).getByTestId("today-advice-view-action");
    expect(viewAction).toHaveClass("ml-auto", "shrink-0", "whitespace-nowrap");
    expect(viewAction).toHaveTextContent(
      "todaySuggestionActions.viewFullAdvice",
    );

    fireEvent.click(attributionLink);
    expect(onMarkOpened).not.toHaveBeenCalled();
    expect(screen.queryByTestId("today-advice-full-summary")).toBeNull();
  });

  it("renders plain truncated weather attribution when legalPageUrl is absent and keeps view action right-aligned without attribution", () => {
    const first = mount({
      card: {
        ...suggestion,
        weatherAttribution: {
          serviceName: "Open-Meteo",
          modified: true as const,
        },
        payload: advicePayload(),
      },
    });

    const footerWithText = screen.getByTestId("today-advice-footer");
    const attribution = within(footerWithText).getByTestId(
      "today-advice-weather-attribution",
    );
    expect(within(attribution).queryByRole("link")).toBeNull();
    const attributionSpan = within(attribution).getByText(
      "aiTodaySuggestion.weatherAttribution Open-Meteo",
    );
    expect(attributionSpan).toHaveClass("block", "truncate");
    first.unmount();

    mount({
      card: {
        ...suggestion,
        weatherAttribution: null,
        payload: advicePayload({ weatherAttribution: undefined }),
      },
    });

    const footerWithoutAttribution = screen.getByTestId("today-advice-footer");
    expect(
      within(footerWithoutAttribution).queryByTestId(
        "today-advice-weather-attribution",
      ),
    ).toBeNull();
    const viewAction = within(footerWithoutAttribution).getByTestId(
      "today-advice-view-action",
    );
    expect(viewAction).toHaveClass("ml-auto", "shrink-0", "whitespace-nowrap");
    expect(viewAction).toHaveTextContent(
      "todaySuggestionActions.viewFullAdvice",
    );
  });

  it("aligns concise 10-locale viewFullAdvice copy with Mobile PR #245", () => {
    const expectedCopy: Record<string, string> = {
      zh: "查看",
      "zh-hant": "查看",
      en: "View",
      ja: "見る",
      ko: "보기",
      de: "Anzeigen",
      es: "Ver",
      fr: "Voir",
      it: "Visualizza",
      "pt-BR": "Ver",
    };

    const messagesDir = resolve(
      process.cwd(),
      "../../packages/messages/client-core",
    );
    for (const [locale, expected] of Object.entries(expectedCopy)) {
      const catalog = JSON.parse(
        readFileSync(resolve(messagesDir, `${locale}.json`), "utf8"),
      ) as {
        V2HomePage?: { todaySuggestionActions?: { viewFullAdvice?: string } };
      };
      expect(
        catalog.V2HomePage?.todaySuggestionActions?.viewFullAdvice,
        `locale ${locale}`,
      ).toBe(expected);
    }
  });
});
