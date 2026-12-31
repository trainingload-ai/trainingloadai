import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { OnboardingPageClient } from "./OnboardingPageClient";
import { readOnboardingDraft, writeOnboardingDraft } from "./onboarding-draft-storage";

const mocks = vi.hoisted(() => ({
  isNewUser: true,
  profile: {} as Record<string, unknown>,
  routerReplace: vi.fn(),
  replaceUserBodyMetrics: vi.fn(),
  replaceUserFitnessMetricManualHistory: vi.fn(),
  updateUserProfile: vi.fn(),
  updateSetting: vi.fn(),
}));

vi.mock("next/dynamic", () => ({
  default: () => () => <div data-testid="dynamic-mock" />,
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ setTheme: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => {
    const fn = (key: string) => key;
    fn.has = () => false;
    return fn;
  },
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { UNIT_SYSTEM: "metric" }, isLoading: false }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    clear: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
  usePathname: () => "/onboarding",
  useRouter: () => ({ replace: mocks.routerReplace, push: vi.fn() }),
}));

vi.mock("@/lib/auth", () => ({
  authClient: { signOut: vi.fn() },
}));

vi.mock("@/lib/analytics", () => ({
  track: vi.fn(),
}));

vi.mock("@/lib/config", () => ({
  getBaseUrl: () => "/",
  isAuthUiEnabled: () => true,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({ data: { user: { id: "user-42", name: "Test" } }, isPending: false }),
}));

vi.mock("@/api/self-host-bootstrap", () => ({
  useSelfHostSessionPolicy: () => ({ canSignOut: true }),
}));

vi.mock("@/api/runtime-capabilities", () => ({
  isSelfHostRuntime: () => false,
  useRuntimeCapabilities: () => ({
    data: { deployment: "managed", capabilities: {} },
    isLoading: false,
  }),
}));

vi.mock("@/api/use-user", () => ({
  useIsNewUser: () => ({ data: mocks.isNewUser, isLoading: false, isSuccess: true }),
  useChangeIsNewUser: () => ({ mutateAsync: vi.fn().mockResolvedValue({ isNewUser: false }) }),
}));

vi.mock("@/api/settings", () => ({
  BodyMetricTypes: { BIRTHDAY: "BIRTHDAY", WEIGHT: "WEIGHT", HEIGHT: "HEIGHT" },
  getUserSettings: vi.fn(),
  USER_SETTINGS_QUERY_GC_TIME_MS: 60_000,
  USER_SETTINGS_QUERY_STALE_TIME_MS: 60_000,
  replaceUserBodyMetrics: (...args: unknown[]) => mocks.replaceUserBodyMetrics(...args),
  replaceUserFitnessMetricManualHistory: (...args: unknown[]) =>
    mocks.replaceUserFitnessMetricManualHistory(...args),
  updateUserProfile: (...args: unknown[]) => mocks.updateUserProfile(...args),
}));

vi.mock("@/api/ai-data-consent", () => ({
  fetchAiDataConsentStatus: vi.fn(),
  useAiDataConsent: () => ({ data: { state: "UNDECIDED", version: "2026-01" }, isLoading: false }),
  useUpdateAiDataConsent: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: () => ({ data: mocks.profile }),
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    updateSetting: (...args: unknown[]) => mocks.updateSetting(...args),
  }),
}));

vi.mock("@/components/notifications/NotificationDrawer", () => ({
  NotificationDrawer: () => null,
}));
vi.mock("@/components/change-theme-button", () => ({
  ChangeThemeButton: () => null,
}));
vi.mock("@/components/locale-switcher", () => ({
  default: () => null,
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
  OnboardingCompletionExtension: () => null,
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

describe("Onboarding 3-step validation, persistence, and legacy slug compatibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mocks.isNewUser = true;
    mocks.profile = {};
    mocks.replaceUserBodyMetrics.mockResolvedValue(true);
    mocks.replaceUserFitnessMetricManualHistory.mockResolvedValue(true);
    mocks.updateUserProfile.mockResolvedValue({});
    mocks.updateSetting.mockResolvedValue(true);
    window.history.replaceState({}, "", "/en/onboarding?step=profile");
  });

  it("OB02: rejects out-of-range optional weight via toast.error (no inline alert) before issuing writes", async () => {
    render(<OnboardingPageClient />);

    const weightInput = await screen.findByLabelText("v2.step2.weightLabel");
    fireEvent.change(weightInput, { target: { value: "999" } });
    fireEvent.click(screen.getByRole("button", { name: "buttons.next" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("errors.weight");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.updateUserProfile).not.toHaveBeenCalled();
    expect(mocks.replaceUserBodyMetrics).not.toHaveBeenCalled();
  });

  it("shows toast.error (not an inline alert banner) when Step 2 save hits a network error", async () => {
    mocks.updateUserProfile.mockRejectedValueOnce(new Error("Network error"));
    render(<OnboardingPageClient />);

    fireEvent.click(await screen.findByRole("button", { name: "buttons.next" }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Network error");
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("OB05: preserves other dates when saving optional body metrics and advances to step 3", async () => {
    render(<OnboardingPageClient />);

    const weightInput = await screen.findByLabelText("v2.step2.weightLabel");
    fireEvent.change(weightInput, { target: { value: "70" } });
    fireEvent.click(screen.getByRole("button", { name: "buttons.next" }));

    await waitFor(() => {
      expect(mocks.replaceUserBodyMetrics).toHaveBeenCalledWith(
        "WEIGHT",
        expect.arrayContaining([expect.objectContaining({ value: "70" })]),
        { preserveOtherDates: true },
      );
      expect(screen.getByText("v2.step3.title")).toBeInTheDocument();
    });
  });

  it("maps legacy ?step=operation-analytics-consent cleanly to step 3", async () => {
    window.history.replaceState(
      {},
      "",
      "/en/onboarding?step=operation-analytics-consent&next=%2Fcalendar",
    );

    render(<OnboardingPageClient />);

    expect(await screen.findByText("v2.step3.title")).toBeInTheDocument();
  });

  it("restores per-userId sessionStorage draft on reload", async () => {
    writeOnboardingDraft("user-42", {
      primaryGoals: ["fat_loss"],
      freeTextNote: "Morning runner",
    });
    window.history.replaceState({}, "", "/en/onboarding?step=goal");

    render(<OnboardingPageClient />);

    expect(await screen.findByDisplayValue("Morning runner")).toBeInTheDocument();
    expect(readOnboardingDraft("user-42")?.primaryGoals).toEqual(["fat_loss"]);
  });
});
