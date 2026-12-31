import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HomeOnboardingHandoff } from "./HomeOnboardingHandoff";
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

describe("HomeOnboardingHandoff", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.publicDemoActive = false;
  });

  it("renders zero-activity starter card echoing seeded goals with AI Coach CTA and dismissible connect strip", () => {
    writeOnboardingHomeHandoff(mocks.userId, {
      completedAt: new Date().toISOString(),
      sourceMode: "none",
      connectedProviders: [],
      uploadedFileCount: 0,
      primaryGoals: ["endurance_pace"],
      weeklyTrainingDays: 4,
    });

    render(
      <HomeOnboardingHandoff
        recentActivity={null}
        hasActivePlan={false}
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

  it("shows 30-day sync progress banner when provider connected and switches to first-activity AI review CTA when activity arrives", () => {
    writeOnboardingHomeHandoff(mocks.userId, {
      completedAt: new Date().toISOString(),
      sourceMode: "provider",
      connectedProviders: ["strava"],
      uploadedFileCount: 0,
    });

    const { rerender } = render(
      <HomeOnboardingHandoff
        recentActivity={null}
        hasActivePlan={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.getByTestId("home-onboarding-sync-banner"),
    ).toBeInTheDocument();

    rerender(
      <HomeOnboardingHandoff
        recentActivity={{ hashId: "act-999" } as never}
        hasActivePlan={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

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
      <HomeOnboardingHandoff
        recentActivity={null}
        hasActivePlan={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );
    expect(
      screen.queryByTestId("home-zero-activity-starter-card"),
    ).not.toBeInTheDocument();
  });
});
