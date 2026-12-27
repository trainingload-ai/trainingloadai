import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OnboardingPageClient,
  resolveOnboardingUnitSystem,
} from "./OnboardingPageClient";

const mocks = vi.hoisted(() => ({
  isMobile: true,
  preferredSports: ["STRENGTH"] as string[],
  deployment: "managed" as "managed" | "self-host",
}));

vi.mock("next/dynamic", () => ({
  default: () => (props: { label?: string; placeholder?: string }) =>
    props.label ? <div data-testid={`picker-${props.label}`} /> : null,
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
    fn.has = () => false;
    return fn;
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: undefined, isLoading: false }),
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    clear: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    href,
    passHref: _passHref,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    passHref?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/onboarding",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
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
  useViewerSession: () => ({
    data: { user: { name: "QA 2026-12-11" } },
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
      capabilities: {},
    },
    isLoading: false,
  }),
  isSelfHostRuntime: (caps?: { deployment?: string; aiDataConsentRequired?: boolean }) =>
    caps?.aiDataConsentRequired === false || caps?.deployment === "self-host",
}));

vi.mock("@/api/use-user", () => ({
  useIsNewUser: () => ({ data: true, isLoading: false, isSuccess: true }),
  useChangeIsNewUser: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/api/ai-data-consent", () => ({
  fetchAiDataConsentStatus: vi.fn(),
  useAiDataConsent: () => ({ data: undefined, isLoading: false }),
  useUpdateAiDataConsent: () => ({ mutateAsync: vi.fn(), isPending: false }),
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
    setActivitiesSportType: vi.fn(),
    setDashboardSportType: vi.fn(),
    setMapSportType: vi.fn(),
    setPmcSportType: vi.fn(),
    setPowerSportType: vi.fn(),
    updateSetting: vi.fn(),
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
  DeploymentAccountBadge: ({ compact }: { compact?: boolean }) => (
    <span data-testid={compact ? "mobile-plan-badge" : "desktop-plan-badge"}>
      FREE
    </span>
  ),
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

describe("OnboardingPageClient", () => {
  beforeEach(() => {
    mocks.isMobile = true;
    mocks.preferredSports = ["STRENGTH"];
    mocks.deployment = "managed";
    window.history.replaceState({}, "", "/zh/onboarding");
  });

  it("hides plan badge, account menu, and notification bell on onboarding while preserving brand logo and theme/locale controls", async () => {
    render(<OnboardingPageClient />);

    await waitFor(() =>
      expect(screen.getAllByText("TrainingLoad.ai")).toHaveLength(2),
    );
    const brandLinks = screen.getAllByRole("link", {
      name: /Trainingload\.ai/i,
    });
    expect(brandLinks).toHaveLength(2);
    expect(brandLinks[0]).toHaveClass("left-1/2", "-translate-x-1/2");

    expect(screen.queryByTestId("mobile-plan-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("desktop-plan-badge")).not.toBeInTheDocument();
    expect(screen.queryByTestId("notification-drawer")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("account")).not.toBeInTheDocument();
    expect(screen.queryByText("QA 2026-12-11")).not.toBeInTheDocument();
    expect(screen.queryByText("FREE")).not.toBeInTheDocument();

    expect(screen.getByTestId("theme-toggle")).toBeInTheDocument();
    expect(screen.getByTestId("locale-switcher")).toBeInTheDocument();
  });

  it("always shows all optional threshold inputs on step 6 even when only strength is selected", async () => {
    mocks.isMobile = false;
    mocks.preferredSports = ["STRENGTH"];
    window.history.replaceState({}, "", "/zh/onboarding?step=thresholds");

    render(<OnboardingPageClient />);

    expect(await screen.findByText("fields.runFtp.label")).toBeInTheDocument();
    expect(screen.getByText("fields.cyclingFtp.label")).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("fields.runFtp.placeholder"),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText("fields.cyclingFtp.placeholder"),
    ).toBeInTheDocument();
    expect(screen.queryByText("step4.swimOnly")).not.toBeInTheDocument();
  });

  it("keeps step 8 AI consent actions pinned in a fixed non-scrolling footer outside the scrollable main region", async () => {
    mocks.isMobile = true;
    window.history.replaceState({}, "", "/zh/onboarding?step=ai-data-consent");

    const { container } = render(<OnboardingPageClient />);

    const scrollRegion = container.querySelector("[data-onboarding-scroll-region]");
    const footer = container.querySelector("[data-onboarding-footer]");
    expect(scrollRegion).toBeInTheDocument();
    expect(scrollRegion).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    expect(footer).toBeInTheDocument();
    expect(footer).toHaveClass(
      "shrink-0",
      "border-t",
      "border-divider",
      "bg-background",
      "pb-safe-or-4",
    );

    const acceptButton = await screen.findByRole("button", { name: "accept" });
    const declineButton = screen.getByRole("button", { name: "decline" });
    const backButton = screen.getByRole("button", { name: "buttons.back" });

    expect(footer).toContainElement(acceptButton);
    expect(footer).toContainElement(declineButton);
    expect(footer).toContainElement(backButton);
    expect(scrollRegion).not.toContainElement(acceptButton);
  });

  it("skips Cloud AI consent disclosure on step 8 in Self-host / Desktop mode", async () => {
    mocks.deployment = "self-host";
    mocks.isMobile = false;
    window.history.replaceState({}, "", "/zh/onboarding?step=ai-provider");

    render(<OnboardingPageClient />);

    expect(
      screen.queryByRole("button", { name: "accept" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "decline" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("processingLabel")).not.toBeInTheDocument();
  });
});

describe("resolveOnboardingUnitSystem", () => {
  const originalLanguageDescriptor = Object.getOwnPropertyDescriptor(
    window.navigator,
    "language",
  );

  afterEach(() => {
    if (originalLanguageDescriptor) {
      Object.defineProperty(
        window.navigator,
        "language",
        originalLanguageDescriptor,
      );
    } else {
      delete (window.navigator as { language?: unknown }).language;
    }
  });

  function mockNavigatorLanguage(value: string | undefined) {
    Object.defineProperty(window.navigator, "language", {
      configurable: true,
      enumerable: true,
      get: () => value,
    });
  }

  it("resolves POSIX US locale tags to imperial", () => {
    mockNavigatorLanguage("en-US@posix");
    expect(resolveOnboardingUnitSystem(undefined)).toBe("imperial");

    mockNavigatorLanguage("en_US@posix");
    expect(resolveOnboardingUnitSystem(undefined)).toBe("imperial");
  });

  it("resolves non-US POSIX, empty, and undefined locales to metric without throwing", () => {
    mockNavigatorLanguage("de-DE@posix");
    expect(resolveOnboardingUnitSystem(undefined)).toBe("metric");

    mockNavigatorLanguage("");
    expect(resolveOnboardingUnitSystem(undefined)).toBe("metric");

    mockNavigatorLanguage(undefined);
    expect(resolveOnboardingUnitSystem(undefined)).toBe("metric");
  });

  it("prefers an explicit saved unit system over navigator.language", () => {
    mockNavigatorLanguage("en-US@posix");
    expect(resolveOnboardingUnitSystem("metric")).toBe("metric");

    mockNavigatorLanguage("de-DE@posix");
    expect(resolveOnboardingUnitSystem("imperial")).toBe("imperial");
  });
});
