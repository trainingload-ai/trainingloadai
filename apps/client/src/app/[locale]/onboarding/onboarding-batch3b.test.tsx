import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { canProceedFromStep2 } from "@/app/[locale]/(main)/_home/components/new-user-dialog-model";
import { OnboardingPageClient } from "./OnboardingPageClient";
import { OnboardingNumberPicker } from "./onboarding-basics-pickers";

const mocks = vi.hoisted(() => ({
  isMobile: false,
  deployment: "managed" as "managed" | "self-host",
  isNewUser: {
    data: true as boolean | undefined,
    isLoading: false,
    isSuccess: true,
  },
  settingsQuery: {
    data: {
      UNIT_SYSTEM: "metric",
      POWER_UNIT: "watts",
      TIME_FORMAT: "24h",
    } as Record<string, string> | undefined,
    isLoading: false,
    isSuccess: true,
    isFetched: true,
    isError: false,
    refetch: vi.fn(),
  },
  profile: {} as Record<string, unknown>,
  runProfile: {} as Record<string, unknown>,
  cyclingProfile: {} as Record<string, unknown>,
  routerReplace: vi.fn(),
  replaceUserBodyMetrics: vi.fn(),
  replaceUserFitnessMetricManualHistory: vi.fn(),
  updateUserProfile: vi.fn(),
  updateSetting: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock("next/dynamic", () => ({
  default: () => (props: Record<string, unknown>) => {
    if ("surface" in props && typeof props.renderActions === "function") {
      return (
        <div data-testid="self-host-ai-settings">
          {(props.renderActions as (s: { busy: boolean; canSubmit: boolean }) => React.ReactNode)({
            busy: false,
            canSubmit: true,
          })}
        </div>
      );
    }
    if (props.label) return <div data-testid={`picker-${String(props.label)}`} />;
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
  useLocale: () => "en",
  useTranslations: () => {
    const fn = (key: string) => key;
    fn.has = () => false;
    return fn;
  },
}));

vi.mock("sonner", () => ({
  toast: {
    error: (...args: unknown[]) => mocks.toastError(...args),
    success: (...args: unknown[]) => mocks.toastSuccess(...args),
  },
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => mocks.settingsQuery,
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    clear: vi.fn(),
    invalidateQueries: vi.fn(),
  }),
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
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
  useViewerSession: () => ({ data: { user: { name: "Test" } }, isPending: false }),
}));

vi.mock("@/api/self-host-bootstrap", () => ({
  useSelfHostSessionPolicy: () => ({ canSignOut: true }),
}));

vi.mock("@/api/runtime-capabilities", () => ({
  isSelfHostRuntime: (caps?: { deployment?: string } | null) =>
    caps?.deployment === "self-host",
  useRuntimeCapabilities: () => ({
    data: { deployment: mocks.deployment, capabilities: {} },
    isLoading: false,
  }),
}));

vi.mock("@/api/use-user", () => ({
  useIsNewUser: () => mocks.isNewUser,
  useChangeIsNewUser: () => ({ mutateAsync: vi.fn() }),
}));

vi.mock("@/api/settings", () => ({
  BodyMetricTypes: {
    BIRTHDAY: "BIRTHDAY",
    WEIGHT: "WEIGHT",
    HEIGHT: "HEIGHT",
  },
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
  useAiDataConsent: () => ({ data: undefined, isLoading: false }),
  useUpdateAiDataConsent: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/useUserProfile", () => ({
  useUserProfile: (sport?: string) => ({
    data:
      sport === "RUN"
        ? mocks.runProfile
        : sport === "CYCLING"
          ? mocks.cyclingProfile
          : mocks.profile,
  }),
}));

vi.mock("@/hooks/useSetPageTitle", () => ({
  useSetPageTitle: vi.fn(),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => mocks.isMobile,
  useMobileOnlyOpen: (open: boolean) => open,
}));

vi.mock("@/lib/store", () => ({
  useStore: () => ({
    setActivitiesSportType: vi.fn(),
    setDashboardSportType: vi.fn(),
    setMapSportType: vi.fn(),
    setPmcSportType: vi.fn(),
    setPowerSportType: vi.fn(),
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

const animationStyles = document.createElement("style");
animationStyles.textContent =
  "[data-vaul-drawer], [data-vaul-overlay] { animation-name: none !important; }";
document.head.append(animationStyles);

afterAll(() => {
  animationStyles.remove();
});

describe("Onboarding Batch 3B (OB01, OB02, OB04, OB08, OB09)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isMobile = false;
    mocks.deployment = "managed";
    mocks.isNewUser = { data: true, isLoading: false, isSuccess: true };
    mocks.settingsQuery = {
      data: { UNIT_SYSTEM: "metric", POWER_UNIT: "watts", TIME_FORMAT: "24h" },
      isLoading: false,
      isSuccess: true,
      isFetched: true,
      isError: false,
      refetch: vi.fn(),
    };
    mocks.profile = {};
    mocks.runProfile = {};
    mocks.cyclingProfile = {};
    mocks.replaceUserBodyMetrics.mockResolvedValue(true);
    mocks.replaceUserFitnessMetricManualHistory.mockResolvedValue(true);
    mocks.updateUserProfile.mockResolvedValue({});
    mocks.updateSetting.mockResolvedValue(true);
    window.history.replaceState({}, "", "/en/onboarding");
  });

  it("OB01: redirects already-completed accounts directly to /account without rendering step forms", async () => {
    mocks.isNewUser = { data: false, isLoading: false, isSuccess: true };
    window.history.replaceState({}, "", "/en/onboarding?step=basics");

    const { container } = render(<OnboardingPageClient />);

    await waitFor(() => expect(mocks.routerReplace).toHaveBeenCalledWith("/account"));
    expect(container.firstChild).toBeNull();
    expect(mocks.replaceUserBodyMetrics).not.toHaveBeenCalled();
  });

  it("OB01: preserves untouched birthday/weight/height/FTP on incomplete accounts and uses today + preserveOtherDates when edited", async () => {
    mocks.profile = {
      birthDate: "2000-05-19",
      weight: 72.5,
      height: 178,
      timezone: "America/New_York",
      maxHeartRate: 190,
      restingHeartRate: 52,
    };
    mocks.runProfile = { ftp: 266 };
    window.history.replaceState({}, "", "/en/onboarding?step=basics");

    render(<OnboardingPageClient />);
    const weightInput = await screen.findByPlaceholderText("fields.weight.placeholder");
    await waitFor(() => expect(weightInput).toHaveValue(72.5));

    // Clicking Continue without editing emits zero writes (preserves 2000-05-19 & history).
    fireEvent.click(screen.getByRole("button", { name: /buttons\.next/ }));
    await waitFor(() =>
      expect(window.location.search).toContain("step=heart-rate"),
    );
    expect(mocks.replaceUserBodyMetrics).not.toHaveBeenCalled();
    expect(mocks.updateUserProfile).not.toHaveBeenCalled();

    // Navigate back to basics, explicitly edit weight, and verify preserveOtherDates + non-1970 date.
    fireEvent.click(screen.getByRole("button", { name: /buttons\.back/ }));
    const editedWeight = await screen.findByPlaceholderText("fields.weight.placeholder");
    fireEvent.change(editedWeight, { target: { value: "74.2" } });
    fireEvent.click(screen.getByRole("button", { name: /buttons\.next/ }));

    await waitFor(() => expect(mocks.replaceUserBodyMetrics).toHaveBeenCalledTimes(1));
    const [metricType, rows, options] = mocks.replaceUserBodyMetrics.mock.calls[0];
    expect(metricType).toBe("WEIGHT");
    expect(rows[0].value).toBe("74.2");
    expect(rows[0].effectiveDate).not.toBe("1970-01-01");
    expect(options).toEqual({ preserveOtherDates: true });
  });

  it("OB02: validates all fields before issuing any request and rejects invalid FTP or narrow HR gap", async () => {
    expect(canProceedFromStep2({ maxHR: "120", restHR: "100" })).toBe(false);
    expect(canProceedFromStep2({ maxHR: "160", restHR: "60" })).toBe(true);

    // Basics: valid weight + invalid height 79 must not write birthday or weight.
    window.history.replaceState({}, "", "/en/onboarding?step=basics");
    const { unmount } = render(<OnboardingPageClient />);
    const weightInput = await screen.findByPlaceholderText("fields.weight.placeholder");
    const heightInput = screen.getByPlaceholderText("fields.height.placeholder");
    fireEvent.change(weightInput, { target: { value: "70" } });
    fireEvent.change(heightInput, { target: { value: "79" } });
    fireEvent.click(screen.getByRole("button", { name: /buttons\.next/ }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("errors.height"));
    expect(mocks.replaceUserBodyMetrics).not.toHaveBeenCalled();

    // Weight 0 kg must also be rejected instead of silently ignored.
    mocks.toastError.mockClear();
    fireEvent.change(weightInput, { target: { value: "0" } });
    fireEvent.change(heightInput, { target: { value: "175" } });
    fireEvent.click(screen.getByRole("button", { name: /buttons\.next/ }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("errors.weight"));
    expect(mocks.replaceUserBodyMetrics).not.toHaveBeenCalled();
    unmount();

    // Thresholds: invalid run FTP 620 must reject instead of silently skipping and advancing.
    mocks.toastError.mockClear();
    window.history.replaceState({}, "", "/en/onboarding?step=thresholds");
    render(<OnboardingPageClient />);
    const runFtpInput = await screen.findByPlaceholderText("fields.runFtp.placeholder");
    const cyclingFtpInput = screen.getByPlaceholderText("fields.cyclingFtp.placeholder");
    fireEvent.change(runFtpInput, { target: { value: "620" } });
    fireEvent.change(cyclingFtpInput, { target: { value: "200" } });
    fireEvent.click(screen.getByRole("button", { name: /buttons\.toImport/ }));

    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledWith("errors.ftp"));
    expect(mocks.replaceUserFitnessMetricManualHistory).not.toHaveBeenCalled();
    expect(window.location.search).toContain("step=thresholds");
  });

  it("OB04: blocks step 3/4 writes when settings failed or are still loading, and offers retry", async () => {
    mocks.settingsQuery = {
      data: undefined,
      isLoading: false,
      isSuccess: false,
      isFetched: true,
      isError: true,
      refetch: vi.fn(),
    };
    window.history.replaceState({}, "", "/en/onboarding?step=basics");

    render(<OnboardingPageClient />);

    const weightInput = await screen.findByPlaceholderText("fields.weight.placeholder");
    expect(weightInput).toBeDisabled();
    expect(screen.getByRole("button", { name: /buttons\.next/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "buttons.retry" }));
    expect(mocks.settingsQuery.refetch).toHaveBeenCalledTimes(1);
    expect(mocks.updateSetting).not.toHaveBeenCalled();
  });

  it("OB08: normalizes legacy step=operation-analytics-consent in Self-host to step 8 while preserving next", async () => {
    mocks.deployment = "self-host";
    window.history.replaceState(
      {},
      "",
      "/en/onboarding?step=operation-analytics-consent&next=%2Fcalendar",
    );

    render(<OnboardingPageClient />);

    expect(await screen.findByTestId("self-host-ai-settings")).toBeInTheDocument();
    await waitFor(() => {
      const params = new URLSearchParams(window.location.search);
      expect(params.get("step")).toBe("ai-provider");
      expect(params.get("next")).toBe("/calendar");
    });
  });

  it.each([14, 16, 18, 20])(
    "OB09: ScrollWheel aligns visual center, aria-selected, and confirmed value at %dpx root font size",
    async (rootFontPx) => {
      const rowHeight = rootFontPx * 2.75; // h-11 = 2.75rem
      const containerHeight = rowHeight * 5; // h-[13.75rem]
      const paddingTop = rowHeight * 2; // py-[5.5rem]
      const user = userEvent.setup();
      const onChange = vi.fn();
      let resizeCallback: (() => void) | undefined;

      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(cb: () => void) {
            resizeCallback = cb;
          }
          observe() {}
          disconnect() {}
        },
      );

      render(
        <OnboardingNumberPicker
          label="Max HR"
          description="Heart rate"
          unit="bpm"
          min={80}
          max={240}
          initial={190}
          value=""
          onChange={onChange}
        />,
      );

      await user.click(screen.getByRole("button", { name: /Max HR/ }));
      const wheel = (await screen.findByRole("listbox", {
        name: "Max HR",
      })) as HTMLDivElement;
      const options = Array.from(
        wheel.querySelectorAll<HTMLDivElement>('[role="option"]'),
      );

      // Simulate real browser geometry for the given root font size.
      const installGeometry = (activeRowHeight: number) => {
        const activeContainerHeight = activeRowHeight * 5;
        const activePadding = activeRowHeight * 2;
        Object.defineProperty(wheel, "clientHeight", {
          configurable: true,
          value: activeContainerHeight,
        });
        wheel.getBoundingClientRect = () =>
          ({
            top: 100,
            bottom: 100 + activeContainerHeight,
            height: activeContainerHeight,
            left: 0,
            right: 200,
            width: 200,
            x: 0,
            y: 100,
            toJSON: () => ({}),
          }) as DOMRect;
        options.forEach((opt, idx) => {
          const offsetTop = activePadding + idx * activeRowHeight;
          Object.defineProperty(opt, "offsetTop", {
            configurable: true,
            value: offsetTop,
          });
          Object.defineProperty(opt, "offsetHeight", {
            configurable: true,
            value: activeRowHeight,
          });
          opt.getBoundingClientRect = () => {
            const top = 100 + offsetTop - wheel.scrollTop;
            return {
              top,
              bottom: top + activeRowHeight,
              height: activeRowHeight,
              left: 0,
              right: 200,
              width: 200,
              x: 0,
              y: top,
              toJSON: () => ({}),
            } as DOMRect;
          };
        });
      };

      installGeometry(rowHeight);
      // Trigger ResizeObserver to re-center initial option (190, index 110) under measured rowHeight.
      if (resizeCallback) (resizeCallback as () => void)();
      expect(wheel.scrollTop).toBeCloseTo(110 * rowHeight, 1);

      // Scroll so option 172 (index 92) sits right at the visual center of the highlight band.
      const targetIndex = 172 - 80;
      wheel.scrollTop = targetIndex * rowHeight;
      fireEvent.scroll(wheel);

      const selectedOption = options[targetIndex];
      const containerCenter = 100 + containerHeight / 2;
      const selectedRect = selectedOption.getBoundingClientRect();
      expect(selectedRect.top + selectedRect.height / 2).toBeCloseTo(
        containerCenter,
        1,
      );
      expect(selectedOption).toHaveAttribute("aria-selected", "true");
      expect(selectedOption).toHaveTextContent("172 bpm");

      // Dynamically resize font (e.g. +2px) and ensure selected row stays centered.
      const nextRowHeight = (rootFontPx + 2) * 2.75;
      installGeometry(nextRowHeight);
      if (resizeCallback) (resizeCallback as () => void)();
      expect(wheel.scrollTop).toBeCloseTo(targetIndex * nextRowHeight, 1);

      await user.click(screen.getByRole("button", { name: "confirm" }));
      expect(onChange).toHaveBeenCalledWith("172");
      void paddingTop;
    },
  );
});
