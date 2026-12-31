import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  HomeOnboardingHandoff,
  HomeOnboardingStarterSlot,
  shouldShowHomeZeroActivityStarter,
} from "./HomeOnboardingHandoff";
import { writeOnboardingHomeHandoff } from "@/app/[locale]/onboarding/onboarding-draft-storage";

const mocks = vi.hoisted(() => ({
  publicDemoActive: false,
  userId: "user-home-1",
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: mocks.publicDemoActive }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: mocks.userId } },
  }),
}));

describe("Home Zero-Activity Starter Slot & Eligibility", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.publicDemoActive = false;
  });

  it("eligibility: 0 historical activities + 0 training plans => replaces Today Suggestion slot", () => {
    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: null,
        hasTrainingPlan: false,
      }),
    ).toBe(true);
  });

  it("eligibility: >= 1 historical activity (even old) => keeps normal Today Suggestion card", () => {
    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: {
          id: 1,
          hashId: "act-old-2024",
          title: "Old 2024 Run",
          startTime: "2024-03-10T08:00:00.000Z",
        } as never,
        hasTrainingPlan: false,
      }),
    ).toBe(false);
  });

  it("eligibility: 0 historical activities + >= 1 training plan => keeps normal Today Suggestion card", () => {
    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: null,
        hasTrainingPlan: true,
      }),
    ).toBe(false);
  });

  it("eligibility: suppresses Starter Card while verifying transient empty SSR initial data (zero flash)", () => {
    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: null,
        hasTrainingPlan: false,
        isVerifyingEmptyInitialData: true,
      }),
    ).toBe(false);
  });

  it("eligibility: fails safe (hides Starter Card) on SSR recentActivity timeout or client verification error", () => {
    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: null,
        hasTrainingPlan: false,
        isRecentActivityError: true,
      }),
    ).toBe(false);

    expect(
      shouldShowHomeZeroActivityStarter({
        publicDemoActive: false,
        recentActivity: null,
        hasTrainingPlan: false,
        isHomeVerificationError: true,
      }),
    ).toBe(false);

    const { rerender } = render(
      <HomeOnboardingStarterSlot
        recentActivity={null}
        hasTrainingPlan={false}
        isRecentActivityError={true}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(
      screen.queryByTestId("home-zero-activity-starter-card"),
    ).not.toBeInTheDocument();

    rerender(
      <HomeOnboardingStarterSlot
        recentActivity={null}
        hasTrainingPlan={false}
        isHomeVerificationError={true}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(
      screen.queryByTestId("home-zero-activity-starter-card"),
    ).not.toBeInTheDocument();
  });

  it("renders zero-activity starter card directly in slot echoing seeded goals with AI Coach CTA and dismissible connect strip", () => {
    writeOnboardingHomeHandoff(mocks.userId, {
      completedAt: new Date().toISOString(),
      sourceMode: "none",
      connectedProviders: [],
      uploadedFileCount: 0,
      primaryGoals: ["endurance_pace"],
    });

    render(
      <HomeOnboardingStarterSlot
        recentActivity={null}
        hasTrainingPlan={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.getByTestId("home-zero-activity-starter-card"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "generateFirstPlanCta" }),
    ).toHaveAttribute("href", expect.stringContaining("/ai-coach?prompt="));
    expect(
      screen.getByRole("link", { name: "editMemoryCta" }),
    ).toHaveAttribute("href", "/account/athlete-memory");
    expect(
      screen.getByTestId("home-lightweight-connect-banner"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "dismiss" }));
    expect(
      screen.queryByTestId("home-lightweight-connect-banner"),
    ).not.toBeInTheDocument();
  });

  it("shows 30-day sync card inside slot while syncing, and switches to first-activity review banner once activity arrives", () => {
    writeOnboardingHomeHandoff(mocks.userId, {
      completedAt: new Date().toISOString(),
      sourceMode: "provider",
      connectedProviders: ["strava"],
      uploadedFileCount: 0,
    });

    const { rerender } = render(
      <>
        <HomeOnboardingHandoff recentActivity={null} />
        <HomeOnboardingStarterSlot
          recentActivity={null}
          hasTrainingPlan={false}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
        />
      </>,
    );

    expect(
      screen.getByTestId("home-onboarding-sync-banner"),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("home-zero-activity-starter-card"),
    ).not.toBeInTheDocument();

    rerender(
      <>
        <HomeOnboardingHandoff
          recentActivity={{ hashId: "act-999" } as never}
        />
        <HomeOnboardingStarterSlot
          recentActivity={{ hashId: "act-999" } as never}
          hasTrainingPlan={false}
          onRefresh={vi.fn().mockResolvedValue(undefined)}
        />
      </>,
    );

    expect(
      screen.queryByTestId("home-onboarding-sync-banner"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("home-onboarding-first-activity-banner"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "viewFirstActivityReview" }),
    ).toHaveAttribute("href", "/activities/act-999");
  });

  it("stays hidden in public demo mode", () => {
    mocks.publicDemoActive = true;
    render(
      <HomeOnboardingStarterSlot
        recentActivity={null}
        hasTrainingPlan={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(
      screen.queryByTestId("home-zero-activity-starter-card"),
    ).not.toBeInTheDocument();
  });
});
