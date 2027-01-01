import { act, render, screen } from "@testing-library/react";
import { useInsertionEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeUserFingerprint,
  LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY,
  USER_LOCAL_STORAGE_KEYS,
} from "@/lib/clear-user-browser-state";
import { MainAppShell, QuerySessionCacheGuard } from "./MainAppShell";
import { WorkspaceToolbarOutlet } from "./workspace-toolbar-outlet";

const shellMocks = vi.hoisted(() => ({
  queryClientClear: vi.fn(),
  queryClientCancelQueries: vi.fn(),
  clearActivityFeedCaches: vi.fn(),
  setActivityFeedCacheUser: vi.fn(),
  clearUserBrowserState: vi.fn(),
  viewerSession: { data: null as { user: { id: string } } | null, isPending: false },
}));

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    clear: shellMocks.queryClientClear,
    cancelQueries: shellMocks.queryClientCancelQueries,
  }),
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
  useViewerSession: () => shellMocks.viewerSession,
}));

vi.mock("@/api/v2-activities", () => ({
  clearActivityFeedCaches: (...args: unknown[]) =>
    shellMocks.clearActivityFeedCaches(...args),
  setActivityFeedCacheUser: (...args: unknown[]) =>
    shellMocks.setActivityFeedCacheUser(...args),
}));

vi.mock("@/lib/clear-user-browser-state", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/clear-user-browser-state")
  >("@/lib/clear-user-browser-state");
  return {
    ...actual,
    clearUserBrowserState: (
      ...args: Parameters<typeof actual.clearUserBrowserState>
    ) => {
      shellMocks.clearUserBrowserState(...args);
      return actual.clearUserBrowserState(...args);
    },
  };
});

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

  it("portals WorkspaceToolbar into WorkspaceToolbarOutlet when mounted and restores it on unmount", () => {
    const { container, rerender } = render(
      <MainAppShell disableCoachSidePanel>
        <div data-testid="left-pane">
          <WorkspaceToolbarOutlet />
        </div>
      </MainAppShell>,
    );

    const outlet = container.querySelector("[data-workspace-toolbar-outlet]");
    expect(outlet).not.toBeNull();
    expect(
      outlet?.querySelector('[aria-label="navigation"]'),
    ).not.toBeNull();
    expect(
      container.querySelectorAll('[aria-label="navigation"]'),
    ).toHaveLength(1);

    rerender(
      <MainAppShell disableCoachSidePanel>
        <div data-testid="plain-page">overview</div>
      </MainAppShell>,
    );

    expect(container.querySelector("[data-workspace-toolbar-outlet]")).toBeNull();
    expect(
      container.querySelectorAll('[aria-label="navigation"]'),
    ).toHaveLength(1);
  });
});

describe("QuerySessionCacheGuard", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    shellMocks.queryClientClear.mockReset();
    shellMocks.queryClientCancelQueries.mockReset();
    shellMocks.clearActivityFeedCaches.mockReset();
    shellMocks.setActivityFeedCacheUser.mockReset();
    shellMocks.clearUserBrowserState.mockReset();
    shellMocks.viewerSession = { data: null, isPending: false };
  });

  it("does not clear browser state on initial mount, but clears when switching accounts or signing out", () => {
    shellMocks.viewerSession = {
      data: { user: { id: "user-A" } },
      isPending: false,
    };
    const { rerender } = render(<QuerySessionCacheGuard />);

    expect(shellMocks.setActivityFeedCacheUser).toHaveBeenCalledWith("user-A");
    expect(shellMocks.clearUserBrowserState).not.toHaveBeenCalled();
    expect(shellMocks.queryClientClear).not.toHaveBeenCalled();
    const storedAfterA = window.localStorage.getItem(
      LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY,
    );
    expect(storedAfterA).toBe(computeUserFingerprint("user-A"));
    expect(storedAfterA).not.toContain("user-A");

    // Switching to another account triggers full cleanup
    shellMocks.viewerSession = {
      data: { user: { id: "user-B" } },
      isPending: false,
    };
    rerender(<QuerySessionCacheGuard />);

    expect(shellMocks.queryClientCancelQueries).toHaveBeenCalledTimes(1);
    expect(shellMocks.queryClientClear).toHaveBeenCalledTimes(1);
    expect(shellMocks.clearActivityFeedCaches).toHaveBeenCalledTimes(1);
    expect(shellMocks.clearUserBrowserState).toHaveBeenCalledTimes(1);
    expect(shellMocks.setActivityFeedCacheUser).toHaveBeenLastCalledWith(
      "user-B",
    );
    expect(
      window.localStorage.getItem(LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY),
    ).toBe(computeUserFingerprint("user-B"));

    // Signing out (user-B -> null) also triggers cleanup and clears fingerprint
    shellMocks.viewerSession = { data: null, isPending: false };
    rerender(<QuerySessionCacheGuard />);

    expect(shellMocks.queryClientCancelQueries).toHaveBeenCalledTimes(2);
    expect(shellMocks.queryClientClear).toHaveBeenCalledTimes(2);
    expect(shellMocks.clearActivityFeedCaches).toHaveBeenCalledTimes(2);
    expect(shellMocks.clearUserBrowserState).toHaveBeenCalledTimes(2);
    expect(
      window.localStorage.getItem(LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY),
    ).toBeNull();
  });

  it("clears Account A browser state across a full page reload or SSR redirect when Account B mounts fresh", () => {
    window.localStorage.setItem(USER_LOCAL_STORAGE_KEYS[0], "sid-account-A");
    shellMocks.viewerSession = {
      data: { user: { id: "user-A" } },
      isPending: false,
    };
    const firstMount = render(<QuerySessionCacheGuard />);
    expect(shellMocks.clearUserBrowserState).not.toHaveBeenCalled();

    // Simulate tab close / SSR redirect to /login without an in-memory sign-out
    firstMount.unmount();
    expect(window.localStorage.getItem(USER_LOCAL_STORAGE_KEYS[0])).toBe(
      "sid-account-A",
    );

    // Account B logs in and mounts a brand-new QuerySessionCacheGuard (prevUserIdRef starts undefined)
    shellMocks.viewerSession = {
      data: { user: { id: "user-B" } },
      isPending: false,
    };
    render(<QuerySessionCacheGuard />);

    expect(shellMocks.queryClientCancelQueries).toHaveBeenCalledTimes(1);
    expect(shellMocks.queryClientClear).toHaveBeenCalledTimes(1);
    expect(shellMocks.clearActivityFeedCaches).toHaveBeenCalledTimes(1);
    expect(shellMocks.clearUserBrowserState).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(USER_LOCAL_STORAGE_KEYS[0])).toBeNull();
    expect(
      window.localStorage.getItem(LAST_ACTIVE_USER_FINGERPRINT_STORAGE_KEY),
    ).toBe(computeUserFingerprint("user-B"));
  });

  it("does not clear browser state when the same account reloads the page", () => {
    window.localStorage.setItem(USER_LOCAL_STORAGE_KEYS[0], "sid-account-A");
    shellMocks.viewerSession = {
      data: { user: { id: "user-A" } },
      isPending: false,
    };
    const firstMount = render(<QuerySessionCacheGuard />);
    firstMount.unmount();

    // Fresh mount for the same user-A
    render(<QuerySessionCacheGuard />);

    expect(shellMocks.queryClientClear).not.toHaveBeenCalled();
    expect(shellMocks.clearActivityFeedCaches).not.toHaveBeenCalled();
    expect(shellMocks.clearUserBrowserState).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(USER_LOCAL_STORAGE_KEYS[0])).toBe(
      "sid-account-A",
    );
  });
});
