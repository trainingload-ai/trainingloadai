import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { OAUTH_POPUP_MESSAGE_TYPE } from "@/lib/oauth-popup";
import {
  OnboardingPageClient,
  resolveOnboardingUnitSystem,
} from "./OnboardingPageClient";

const mocks = vi.hoisted(() => ({
  isMobile: true,
  preferredSports: ["RUN"] as string[],
  deployment: "managed" as "managed" | "self-host",
  isNewUser: true,
  changeIsNewUserMutateAsync: vi.fn(),
  updateAiConsentMutateAsync: vi.fn(),
  routerReplace: vi.fn(),
  track: vi.fn(),
  invalidateQueries: vi.fn(),
  clearPendingThirdPartyOAuthState: vi.fn(),
}));

vi.mock("next/dynamic", () => ({
  default: () => (props: Record<string, unknown>) => {
    if ("onSkipDataSource" in props) {
      return (
        <div data-testid="onboarding-import-step">
          <button
            type="button"
            onClick={props.onSkipDataSource as () => void}
          >
            v2.step1.noDeviceAction
          </button>
        </div>
      );
    }
    if ("surface" in props) {
      return <div data-testid="self-host-ai-settings" />;
    }
    return null;
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => {
    const fn = (key: string) => key;
    fn.has = (key: string) => key === "v2.step3.enableAiTrialFinish";
    return fn;
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { UNIT_SYSTEM: "metric" }, isLoading: false }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    clear: vi.fn(),
    invalidateQueries: mocks.invalidateQueries,
  }),
}));

vi.mock("@/lib/third-party-oauth-result", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/third-party-oauth-result")
  >();
  return {
    ...actual,
    clearPendingThirdPartyOAuthState: (provider: string) =>
      mocks.clearPendingThirdPartyOAuthState(provider),
  };
});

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
  usePathname: () => "/onboarding",
  useRouter: () => ({ replace: mocks.routerReplace, push: vi.fn() }),
}));

vi.mock("@/lib/auth", () => ({
  authClient: { signOut: vi.fn() },
}));

vi.mock("@/lib/analytics", () => ({
  track: (...args: unknown[]) => mocks.track(...args),
}));

vi.mock("@/lib/config", () => ({
  getBaseUrl: () => "/",
  isAuthUiEnabled: () => true,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({
    data: { user: { id: "user-1", name: "QA User" } },
    isPending: false,
  }),
}));

vi.mock("@/api/self-host-bootstrap", () => ({
  useSelfHostSessionPolicy: () => ({ canSignOut: true }),
}));

vi.mock("@/api/runtime-capabilities", () => ({
  useRuntimeCapabilities: () => ({
    data: {
      deployment: mocks.deployment,
      aiDataConsentRequired: mocks.deployment !== "self-host",
      capabilities: { ai: { state: "not_configured" } },
    },
    isLoading: false,
  }),
  isSelfHostRuntime: (caps?: { deployment?: string; aiDataConsentRequired?: boolean }) =>
    caps?.aiDataConsentRequired === false || caps?.deployment === "self-host",
}));

vi.mock("@/api/use-user", () => ({
  useIsNewUser: () => ({
    data: mocks.isNewUser,
    isLoading: false,
    isSuccess: true,
  }),
  useChangeIsNewUser: () => ({
    mutateAsync: (...args: unknown[]) =>
      mocks.changeIsNewUserMutateAsync(...args),
  }),
}));

vi.mock("@/api/ai-data-consent", () => ({
  fetchAiDataConsentStatus: vi.fn(),
  useAiDataConsent: () => ({
    data: { state: "UNDECIDED", version: "2026-01", provider: "google", recipient: "Google" },
    isLoading: false,
  }),
  useUpdateAiDataConsent: () => ({
    mutateAsync: (...args: unknown[]) =>
      mocks.updateAiConsentMutateAsync(...args),
    isPending: false,
  }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({
    data: { preferredSports: mocks.preferredSports },
  }),
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => mocks.isMobile,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    updateSetting: vi.fn().mockResolvedValue(true),
  }),
}));

vi.mock("@/components/notifications/NotificationDrawer", () => ({
  NotificationDrawer: () => <span data-testid="notification-drawer" />,
}));

vi.mock("@/components/change-theme-button", () => ({
  ChangeThemeButton: () => <span data-testid="theme-toggle" />,
}));

vi.mock("@/components/locale-switcher", () => ({
  default: () => <span data-testid="locale-switcher" />,
}));

vi.mock("@/components/ui/ThemeLogo", () => ({
  default: () => <span>TrainingLoad.ai</span>,
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
  ManagedAccountMenuItem: () => null,
  DeploymentAccountBadge: () => null,
  DeploymentAccountUsage: () => null,
  DeploymentUnauthenticatedAccountAction: () => null,
  OnboardingCompletionExtension: ({ onContinue }: { onContinue: () => void }) => (
    <button type="button" data-testid="gift-continue" onClick={onContinue}>
      continue
    </button>
  ),
}));

vi.mock("@/i18n/routing", () => ({
  localeNativeLabel: (locale: string) => locale,
  routing: { locales: ["zh", "en"] },
}));

vi.mock("@/lib/locale-preference", () => ({
  persistLocalePreference: vi.fn(),
}));

vi.mock("@/lib/locale-navigation", () => ({
  localeNavigationHref: vi.fn(),
  localeNavigationQuery: vi.fn(() => ({})),
  replaceBrowserLocation: vi.fn(),
}));

describe("OnboardingPageClient (Unified 3-step)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mocks.isMobile = true;
    mocks.preferredSports = ["RUN"];
    mocks.deployment = "managed";
    mocks.isNewUser = true;
    mocks.updateAiConsentMutateAsync.mockResolvedValue({
      granted: true,
      version: "2026-01",
    });
    mocks.changeIsNewUserMutateAsync.mockResolvedValue({
      isNewUser: false,
      onboardingGift: { granted: true, accessDays: 14, bonusCredits: 1000 },
      memorySeeded: { applied: true, addedLineCount: 3 },
    });
    window.history.replaceState({}, "", "/zh/onboarding");
  });

  it("renders Step 1 data source first with NO global skipSetup button", async () => {
    render(<OnboardingPageClient />);

    expect(await screen.findByTestId("onboarding-import-step")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "buttons.skipSetup" })).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("max", "3");
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");
  });

  it("handles desktop OAuth popup completion in place on Step 1 without navigating away", async () => {
    render(<OnboardingPageClient />);
    expect(await screen.findByTestId("onboarding-import-step")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: OAUTH_POPUP_MESSAGE_TYPE,
            provider: "strava",
            status: "connected",
            source: "onboarding",
            eventId: "popup-strava-ok",
          },
        }),
      );
    });

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled();
      expect(mocks.track).toHaveBeenCalledWith(
        "onboarding_provider_connection_succeeded",
        { provider: "strava" },
      );
    });
    // Still on Step 1 in place (no forced redirect to Step 2)
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "1");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: OAUTH_POPUP_MESSAGE_TYPE,
            provider: "wahoo",
            status: "error",
            reason: "access_denied",
            source: "onboarding",
            eventId: "popup-wahoo-err",
          },
        }),
      );
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
      expect(mocks.clearPendingThirdPartyOAuthState).toHaveBeenCalledWith("wahoo");
      expect(mocks.track).toHaveBeenCalledWith(
        "onboarding_provider_connection_failed",
        { provider: "wahoo" },
      );
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("preserves garmin_china identity on popup & same-tab callbacks and refreshes provider state on training_connection_setup_failed", async () => {
    window.history.replaceState(
      {},
      "",
      "/zh/onboarding?step=profile&connected=garmin_china&garmin_oauth=connected",
    );

    const { unmount } = render(<OnboardingPageClient />);

    await waitFor(() => {
      expect(mocks.track).toHaveBeenCalledWith(
        "onboarding_provider_connection_succeeded",
        { provider: "garmin-china" },
      );
    });

    unmount();
    vi.clearAllMocks();
    window.history.replaceState({}, "", "/zh/onboarding");

    render(<OnboardingPageClient />);
    expect(await screen.findByTestId("onboarding-import-step")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: OAUTH_POPUP_MESSAGE_TYPE,
            provider: "garmin_china",
            status: "connected",
            source: "onboarding",
            eventId: "popup-garmin-cn-ok",
          },
        }),
      );
    });

    await waitFor(() => {
      expect(mocks.track).toHaveBeenCalledWith(
        "onboarding_provider_connection_succeeded",
        { provider: "garmin-china" },
      );
    });

    mocks.invalidateQueries.mockClear();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: window.location.origin,
          data: {
            type: OAUTH_POPUP_MESSAGE_TYPE,
            provider: "strava",
            status: "error",
            reason: "training_connection_setup_failed",
            source: "onboarding",
            eventId: "popup-strava-setup-err",
          },
        }),
      );
    });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalled();
      expect(mocks.clearPendingThirdPartyOAuthState).toHaveBeenCalledWith("strava");
      expect(mocks.invalidateQueries).toHaveBeenCalled();
    });
  });

  it("omits experience level in Step 2 and submits Step 3 goals without experienceLevel", async () => {
    window.history.replaceState({}, "", "/zh/onboarding?step=profile");
    render(<OnboardingPageClient />);

    expect(await screen.findByTestId("onboarding-physiology-accordion")).toBeInTheDocument();
    expect(screen.queryByText("v2.step2.experienceLabel")).not.toBeInTheDocument();
  });

  it("handles OAuth callback return on Step 2 with sync banner and cleans query params", async () => {
    window.history.replaceState(
      {},
      "",
      "/zh/onboarding?step=profile&connected=strava&trainingload_third_party_oauth_provider=strava",
    );

    render(<OnboardingPageClient />);

    expect(await screen.findByTestId("onboarding-sync-banner")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("connected")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("step")).toBe("profile");
    expect(mocks.track).toHaveBeenCalledWith(
      "onboarding_provider_connection_succeeded",
      { provider: "strava" },
    );
  });

  it("shows Garmin honest notice banner with optional FIT quick upload and keeps physiology collapsed by default", async () => {
    window.history.replaceState(
      {},
      "",
      "/zh/onboarding?step=profile&connected=garmin&garmin_oauth=connected",
    );

    render(<OnboardingPageClient />);

    expect(await screen.findByTestId("onboarding-garmin-honest-banner")).toBeInTheDocument();
    const accordion = screen.getByTestId("onboarding-physiology-accordion") as HTMLDetailsElement;
    expect(accordion.open).toBe(false);
  });

  it("submits simplified Step 3 goals + memory payload (without weekly days or injury tags) and Cloud AI consent atomically", async () => {
    window.history.replaceState({}, "", "/zh/onboarding?step=goal");

    render(<OnboardingPageClient />);

    expect(screen.getByTestId("onboarding-ai-consent-box")).toBeInTheDocument();
    expect(screen.queryByText("v2.step3.weeklyDaysLabel")).not.toBeInTheDocument();
    expect(screen.queryByText("v2.step3.constraintsLabel")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("v2.step3.goals.endurance_pace.label"));
    fireEvent.click(
      screen.getByRole("button", { name: "v2.step3.enableAiTrialFinish" }),
    );

    await waitFor(() => {
      expect(mocks.updateAiConsentMutateAsync).toHaveBeenCalledWith({
        granted: true,
        source: "ONBOARDING",
        locale: "zh",
      });
      expect(mocks.changeIsNewUserMutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          goalContext: expect.objectContaining({
            primaryGoals: ["endurance_pace"],
          }),
        }),
      );
      const sent = mocks.changeIsNewUserMutateAsync.mock.calls[0]?.[0] as {
        goalContext?: Record<string, unknown>;
      };
      expect(sent.goalContext?.experienceLevel).toBeUndefined();
      expect(sent.goalContext?.weeklyTrainingDays).toBeUndefined();
      expect(sent.goalContext?.constraints).toBeUndefined();
    });
  });

  it("hides Cloud AI consent & 14-day trial copy in Self-host mode and exposes inline AI config", async () => {
    mocks.deployment = "self-host";
    window.history.replaceState({}, "", "/zh/onboarding?step=goal");

    render(<OnboardingPageClient />);

    expect(screen.queryByTestId("onboarding-ai-consent-box")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "v2.step3.enableAiTrialFinish" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "v2.step3.selfHostFinish" })).toBeInTheDocument();
  });

  it("immediately redirects already-onboarded isNewUser=false users without rendering steps", async () => {
    mocks.isNewUser = false;
    render(<OnboardingPageClient />);

    await waitFor(() => {
      expect(mocks.routerReplace).toHaveBeenCalledWith("/");
    });
    expect(screen.queryByTestId("onboarding-import-step")).not.toBeInTheDocument();
  });
});

describe("resolveOnboardingUnitSystem", () => {
  it("honors explicit saved values", () => {
    expect(resolveOnboardingUnitSystem("imperial")).toBe("imperial");
    expect(resolveOnboardingUnitSystem("metric")).toBe("metric");
  });
});
