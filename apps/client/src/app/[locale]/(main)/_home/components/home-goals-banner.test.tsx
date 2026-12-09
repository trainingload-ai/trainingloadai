import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompetitionEvent } from "@/api/competition-events";
import { HomeGoalsBanner } from "./home-goals-banner";

const mocks = vi.hoisted(() => ({
  competitions: [] as CompetitionEvent[],
  impactSummary: null as string | null,
  memoryMarkdown: "",
  openWithPrompt: vi.fn(),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: (ns?: string) => (key: string, values?: Record<string, unknown>) =>
    values ? `${ns ? `${ns}.` : ""}${key}:${JSON.stringify(values)}` : `${ns ? `${ns}.` : ""}${key}`,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.ComponentProps<"a">) => (
    <a href={String(href)} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: { timezone: "Asia/Shanghai" } }),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  useCoachPanel: () => ({
    openWithPrompt: mocks.openWithPrompt,
  }),
}));

vi.mock("@/api/competition-events", () => ({
  getCompetitionEvents: vi.fn(async () => mocks.competitions),
  getCurrentCompetitionImpact: vi.fn(async () =>
    mocks.impactSummary
      ? {
          status: "READY",
          result: {
            combinedImpact: { strategySummary: mocks.impactSummary },
            eventAssessments: [],
          },
        }
      : null,
  ),
}));

vi.mock("@/api/athlete-memory", () => ({
  fetchAthleteMemoryDocument: vi.fn(async () => ({
    markdown: mocks.memoryMarkdown,
    updatedAt: null,
  })),
}));

vi.mock("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  TooltipContent: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));

function renderBanner() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <HomeGoalsBanner />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-11T04:00:00.000Z"));
  mocks.competitions = [];
  mocks.impactSummary = null;
  mocks.memoryMarkdown = "";
  mocks.openWithPrompt.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("HomeGoalsBanner", () => {
  it("shows compact coach prompt when neither competition nor goals exist", async () => {
    renderBanner();
    expect(
      await screen.findByTestId("home-goals-banner-empty"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "V2HomePage.goalsBanner.tellCoachCta",
      }),
    );
    expect(mocks.openWithPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        intent: "plan-goals",
        openReason: "home_goals_banner",
      }),
    );
  });

  it("renders target race, countdown, impact, and collapsible goal bullets", async () => {
    mocks.competitions = [
      {
        id: "comp-1",
        title: "2027 Wuxi Marathon",
        sportType: "RUN",
        sportDefinitionCode: null,
        sportDefinition: null,
        distanceMeters: 42195,
        startDate: "2027-03-21",
        endDate: null,
        startTimeMinute: null,
        timezone: null,
        importance: "CRITICAL",
        goalType: "TARGET_TIME",
        targetTimeSeconds: 11700,
        location: null,
        notes: null,
        status: "PLANNED",
        source: "MANUAL",
        version: 1,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-01T00:00:00Z",
      },
    ];
    mocks.impactSummary = "100 days out, build steady aerobic volume.";
    mocks.memoryMarkdown = `# Athlete memory
## Current goals
- Wuxi Marathon 3:15 (reported 2026-12-09T03:16:51Z)
- Short trip (valid until 2026-12-19T03:16:51Z)
## Preferences and regular constraints
- Saturday fixed family rest day`;

    renderBanner();

    const banner = await screen.findByTestId("home-goals-banner");
    expect(banner).toHaveTextContent("2027 Wuxi Marathon");
    expect(banner).toHaveTextContent("Wuxi Marathon 3:15");
    expect(banner).not.toHaveTextContent("Short trip");

    fireEvent.click(
      screen.getByRole("button", {
        name: "V2HomePage.goalsBanner.expand",
      }),
    );
    const details = screen.getByTestId("home-goals-banner-details");
    expect(details).toHaveTextContent("Saturday fixed family rest day");
    expect(details).toHaveTextContent("100 days out, build steady aerobic volume.");
  });
});
