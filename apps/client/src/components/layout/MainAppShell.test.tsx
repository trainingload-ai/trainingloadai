import { act, render, screen } from "@testing-library/react";
import { useInsertionEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MainAppShell } from "./MainAppShell";

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ clear: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "zh",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
}));

vi.mock("@deployment/managed-ui", () => ({
  useGuestAccessText: () => (key: string) => key,
}));

vi.mock("@/hooks/use-runtime-environment", () => ({
  useRuntimeEnvironment: () => ({
    isDesktopSelfHost: false,
    desktop: null,
  }),
}));

vi.mock("@/hooks/use-workspace-sidebar-collapsed", () => ({
  useWorkspaceSidebarCollapsed: () => ({
    collapsed: false,
    toggleCollapsed: vi.fn(),
  }),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useMobileViewport: () => false,
}));

vi.mock("@/components/Sidebar/Sidebar", () => ({
  default: () => <div data-testid="sidebar" />,
}));

vi.mock("@/components/MainAppFooter", () => ({
  MainAppFooter: () => null,
}));

vi.mock("@/components/bootstrap/SettingsBootstrap", () => ({
  default: () => null,
}));

vi.mock("@/components/layout/DesktopWindowFrame", () => ({
  DesktopWorkspaceTitleBar: () => null,
}));

vi.mock("@/components/layout/MainScrollRecovery", () => ({
  MainScrollRecovery: () => null,
}));

vi.mock("@/components/layout/WorkspaceBreadcrumb", () => ({
  WorkspaceBreadcrumb: () => null,
}));

vi.mock("@/components/mobile-app/components/MobileNavigationHeader", () => ({
  MobileNavigationHeader: () => null,
}));

vi.mock("@/components/mobile-app/components/MobileNavigationProvider", () => ({
  MobileNavigationProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/mobile-app/components/MobileRouteTransition", () => ({
  MobileRouteTransition: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/mobile-app/components/MobileTabBar", () => ({
  MobileTabBar: () => null,
}));

vi.mock("@/components/mobile-app/components/MobileTopBar", async () => {
  const React = await import("react");
  const MobileTopBarContent = React.forwardRef<
    HTMLDivElement,
    React.HTMLAttributes<HTMLDivElement>
  >(function MobileTopBarContent({ children, ...props }, ref) {
    return (
      <div ref={ref} {...props}>
        {children}
      </div>
    );
  });
  return { MobileTopBarContent };
});

vi.mock("@/components/onboarding/MainOnboardingRedirect", () => ({
  MainOnboardingRedirect: () => null,
}));

vi.mock("@/components/third-party/personal-focus-sync", () => ({
  PersonalFocusSync: () => null,
}));

vi.mock("@/components/mobile-app/components/MobilePushSidePage", () => ({
  MOBILE_SIDE_PAGE_EVENT: "mobile-side-page",
  MOBILE_SIDE_PAGE_OFFSET: "0px",
  MOBILE_SIDE_PAGE_TRANSITION: "",
  MobileSidePageScrim: () => null,
}));

vi.mock("@/public-demo/public-demo-provider", () => ({
  usePublicDemo: () => ({ active: false, loading: false }),
}));

vi.mock("@/public-demo/use-viewer-session", () => ({
  useViewerSession: () => ({ data: null, isPending: false }),
}));

vi.mock("@/api/v2-activities", () => ({
  clearActivityFeedCaches: vi.fn(),
  setActivityFeedCacheUser: vi.fn(),
}));

vi.mock("@/components/coach-panel/CoachPanelProvider", () => ({
  CoachPanelProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock("@/components/coach-panel/CoachCourseChangeSync", () => ({
  CoachCourseChangeSync: () => null,
}));

vi.mock("@/components/coach-panel/CoachSidePanel", () => ({
  CoachSidePanel: () => null,
  CoachSidePanelToggleButton: () => null,
}));

class MockNavigation extends EventTarget {
  canGoBack = false;
  canGoForward = false;

  commitEntryChange(next: { canGoBack: boolean; canGoForward: boolean }) {
    this.canGoBack = next.canGoBack;
    this.canGoForward = next.canGoForward;
    this.dispatchEvent(new Event("currententrychange"));
  }
}

/**
 * Mirrors Next.js App Router's `HistoryUpdater`, which calls
 * `window.history.pushState` / `replaceState` inside `useInsertionEffect`.
 * In Chromium/Safari with the Navigation API, those calls synchronously fire
 * `window.navigation`'s `currententrychange` event during insertion effects.
 */
function SimulatedNextHistoryUpdater({
  navigation,
  entry,
}: {
  navigation: MockNavigation;
  entry: { key: string; canGoBack: boolean; canGoForward: boolean };
}) {
  useInsertionEffect(() => {
    navigation.commitEntryChange({
      canGoBack: entry.canGoBack,
      canGoForward: entry.canGoForward,
    });
  }, [navigation, entry.key, entry.canGoBack, entry.canGoForward]);
  return null;
}

describe("MainAppShell workspace navigation subscription", () => {
  const originalNavigationDescriptor = Object.getOwnPropertyDescriptor(
    window,
    "navigation",
  );
  let navigation: MockNavigation;

  beforeEach(() => {
    navigation = new MockNavigation();
    Object.defineProperty(window, "navigation", {
      configurable: true,
      writable: true,
      value: navigation,
    });
  });

  afterEach(() => {
    if (originalNavigationDescriptor) {
      Object.defineProperty(window, "navigation", originalNavigationDescriptor);
    } else {
      delete (window as Window & { navigation?: unknown }).navigation;
    }
    vi.restoreAllMocks();
  });

  it("does not schedule updates during useInsertionEffect when history updates emit currententrychange synchronously", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const { rerender } = render(
      <>
        <SimulatedNextHistoryUpdater
          navigation={navigation}
          entry={{ key: "initial", canGoBack: false, canGoForward: false }}
        />
        <MainAppShell disableCoachSidePanel>
          <div>overview</div>
        </MainAppShell>
      </>,
    );

    const backButton = screen.getByRole("button", { name: "back" });
    const forwardButton = screen.getByRole("button", { name: "forward" });
    expect(backButton).toBeDisabled();
    expect(forwardButton).toBeDisabled();

    await act(async () => {
      rerender(
        <>
          <SimulatedNextHistoryUpdater
            navigation={navigation}
            entry={{ key: "push-zh", canGoBack: true, canGoForward: false }}
          />
          <MainAppShell disableCoachSidePanel>
            <div>overview</div>
          </MainAppShell>
        </>,
      );
    });

    const insertionEffectErrors = consoleErrorSpy.mock.calls
      .flat()
      .map(String)
      .filter((message) =>
        message.includes("useInsertionEffect must not schedule updates"),
      );
    expect(insertionEffectErrors).toEqual([]);
    expect(backButton).toBeEnabled();
    expect(forwardButton).toBeDisabled();

    await act(async () => {
      rerender(
        <>
          <SimulatedNextHistoryUpdater
            navigation={navigation}
            entry={{ key: "back-nav", canGoBack: false, canGoForward: true }}
          />
          <MainAppShell disableCoachSidePanel>
            <div>overview</div>
          </MainAppShell>
        </>,
      );
    });

    const postBackErrors = consoleErrorSpy.mock.calls
      .flat()
      .map(String)
      .filter((message) =>
        message.includes("useInsertionEffect must not schedule updates"),
      );
    expect(postBackErrors).toEqual([]);
    expect(backButton).toBeDisabled();
    expect(forwardButton).toBeEnabled();
  });

  it("unsubscribes and ignores pending microtask notifications after unmount", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const removeListenerSpy = vi.spyOn(navigation, "removeEventListener");

    const { unmount } = render(
      <MainAppShell disableCoachSidePanel>
        <div>overview</div>
      </MainAppShell>,
    );

    navigation.commitEntryChange({ canGoBack: true, canGoForward: true });
    unmount();

    await act(async () => {
      await Promise.resolve();
    });

    expect(removeListenerSpy).toHaveBeenCalledWith(
      "currententrychange",
      expect.any(Function),
    );
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("coalesces back-to-back synchronous currententrychange events to the latest navigation state", async () => {
    render(
      <MainAppShell disableCoachSidePanel>
        <div>overview</div>
      </MainAppShell>,
    );

    const backButton = screen.getByRole("button", { name: "back" });
    const forwardButton = screen.getByRole("button", { name: "forward" });

    await act(async () => {
      navigation.commitEntryChange({ canGoBack: true, canGoForward: false });
      navigation.commitEntryChange({ canGoBack: true, canGoForward: true });
    });

    expect(backButton).toBeEnabled();
    expect(forwardButton).toBeEnabled();
  });
});
