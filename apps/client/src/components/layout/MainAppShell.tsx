"use client";

import { useGuestAccessText } from "@deployment/managed-ui";
import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft02Icon, ArrowRight02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale, useTranslations } from "next-intl";
import { usePathname } from "@/i18n/navigation";

import { cn } from "@/lib/utils";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";

import Sidebar from "@/components/Sidebar/Sidebar";
import { MainAppFooter } from "@/components/MainAppFooter";
import SettingsBootstrap from "@/components/bootstrap/SettingsBootstrap";
import { Button } from "@/components/ui/button";
import { useWorkspaceSidebarCollapsed } from "@/hooks/use-workspace-sidebar-collapsed";
import { useMobileViewport } from "@/hooks/use-mobile";
import { SIDEBAR_WIDTH_LIMITS } from "@/hooks/use-persisted-sidebar-width";
import { MainContentContainer } from "@/components/layout/MainContentContainer";
import { DesktopWorkspaceTitleBar } from "@/components/layout/DesktopWindowFrame";
import { MainScrollRecovery } from "@/components/layout/MainScrollRecovery";
import { CalendarToolbarSkeleton } from "@/components/layout/MainPageSkeleton";
import { SidebarToggleIcon } from "@/components/layout/SidebarToggleIcon";
import { WorkspaceBreadcrumb } from "@/components/layout/WorkspaceBreadcrumb";
import { WorkspaceToolbarOutletContext } from "@/components/layout/workspace-toolbar-outlet";
import { MobileNavigationHeader } from "@/components/mobile-app/components/MobileNavigationHeader";
import { MobileNavigationProvider } from "@/components/mobile-app/components/MobileNavigationProvider";
import { MobileRouteTransition } from "@/components/mobile-app/components/MobileRouteTransition";
import { MobileTabBar } from "@/components/mobile-app/components/MobileTabBar";
import { MobileTopBarContent } from "@/components/mobile-app/components/MobileTopBar";
import { MainOnboardingRedirect } from "@/components/onboarding/MainOnboardingRedirect";
import { PersonalFocusSync } from "@/components/third-party/personal-focus-sync";
import {
  MOBILE_SIDE_PAGE_EVENT,
  MOBILE_SIDE_PAGE_OFFSET,
  MOBILE_SIDE_PAGE_TRANSITION,
  MobileSidePageScrim,
} from "@/components/mobile-app/components/MobilePushSidePage";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import {
  clearActivityFeedCaches,
  setActivityFeedCacheUser,
} from "@/api/v2-activities";
import {
  clearUserBrowserState,
  computeUserFingerprint,
  readStoredUserFingerprint,
  writeStoredUserFingerprint,
} from "@/lib/clear-user-browser-state";
import { CoachPanelProvider } from "@/components/coach-panel/CoachPanelProvider";
import { CoachCourseChangeSync } from "@/components/coach-panel/CoachCourseChangeSync";
import {
  CoachSidePanel,
  CoachSidePanelToggleButton,
} from "@/components/coach-panel/CoachSidePanel";

export function QuerySessionCacheGuard() {
  const queryClient = useQueryClient();
  const { data: viewer, isPending } = useViewerSession();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (isPending) return;
    const currentUserId = viewer?.user?.id ?? null;
    setActivityFeedCacheUser(currentUserId);

    const switchedInMemory =
      prevUserIdRef.current !== undefined &&
      prevUserIdRef.current !== null &&
      prevUserIdRef.current !== currentUserId;

    if (currentUserId) {
      const currentFingerprint = computeUserFingerprint(currentUserId);
      const storedFingerprint = readStoredUserFingerprint();
      const switchedAcrossReload =
        prevUserIdRef.current === undefined &&
        storedFingerprint !== null &&
        storedFingerprint !== currentFingerprint;

      if (switchedInMemory || switchedAcrossReload) {
        void queryClient.cancelQueries?.();
        queryClient.clear();
        clearActivityFeedCaches();
        clearUserBrowserState();
      }
      writeStoredUserFingerprint(currentFingerprint);
    } else if (switchedInMemory) {
      void queryClient.cancelQueries?.();
      queryClient.clear();
      clearActivityFeedCaches();
      clearUserBrowserState();
    }

    prevUserIdRef.current = currentUserId;
  }, [isPending, queryClient, viewer?.user?.id]);

  return null;
}

function MainSidebarFallback() {
  return (
    <div
      className="hidden h-full tablet:block"
      style={{ width: SIDEBAR_WIDTH_LIMITS.default }}
      aria-hidden="true"
    />
  );
}

function getBrowserNavigation() {
  if (typeof window === "undefined") return undefined;
  return (
    window as Window & {
      navigation?: EventTarget & { canGoBack: boolean; canGoForward: boolean };
    }
  ).navigation;
}

// Next.js App Router's HistoryUpdater calls history.pushState/replaceState inside
// useInsertionEffect, which synchronously dispatches Navigation's currententrychange
// event in browsers implementing the Navigation API. Deferring the store notification
// to a microtask keeps React's useSyncExternalStore rerender outside useInsertionEffect.
function subscribeToNavigation(callback: () => void) {
  const navigation = getBrowserNavigation();
  if (!navigation) return () => {};
  let active = true;
  let queued = false;
  const handleCurrentEntryChange = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (active) callback();
    });
  };
  navigation.addEventListener("currententrychange", handleCurrentEntryChange);
  return () => {
    active = false;
    navigation.removeEventListener(
      "currententrychange",
      handleCurrentEntryChange,
    );
  };
}

function WorkspaceToolbar({
  toolbarRef,
  isCalendar,
  disableCoachSidePanel = false,
  embeddedInPane = false,
}: {
  isCalendar: boolean;
  toolbarRef: React.RefObject<HTMLDivElement | null>;
  disableCoachSidePanel?: boolean;
  embeddedInPane?: boolean;
}) {
  const { collapsed, toggleCollapsed } = useWorkspaceSidebarCollapsed();
  const t = useTranslations("sidebar");
  const desktopT = useTranslations("desktopChrome");
  const canGoBack = useSyncExternalStore(
    subscribeToNavigation,
    () => getBrowserNavigation()?.canGoBack ?? false,
    () => false,
  );
  const canGoForward = useSyncExternalStore(
    subscribeToNavigation,
    () => getBrowserNavigation()?.canGoForward ?? false,
    () => false,
  );
  const label = collapsed ? t("expand") : t("collapse");

  return (
    <div
      ref={toolbarRef}
      data-scrolled="false"
      className="@container/toolbar relative z-20 hidden h-10 shrink-0 items-center gap-1 bg-background/95 px-2 backdrop-blur-sm transition-[box-shadow,background-color] duration-150 motion-reduce:transition-none data-[scrolled=true]:shadow-card dark:data-[scrolled=true]:bg-surface/95 dark:data-[scrolled=true]:shadow-sm tablet:flex"
    >
      <nav
        aria-label={desktopT("navigation")}
        className="flex shrink-0 items-center gap-1"
      >
        <Button
          variant="ghost"
          size="icon-compact"
          aria-label={label}
          title={label}
          aria-controls="workspace-sidebar"
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
        >
          <SidebarToggleIcon collapsed={collapsed} />
        </Button>
        <div
          className={cn(
            "ms-1 hidden items-center gap-1",
            embeddedInPane
              ? "@min-[180px]/toolbar:flex"
              : "@min-[440px]/toolbar:flex",
          )}
        >
          <Button
            variant="ghost"
            size="icon-compact"
            aria-label={desktopT("back")}
            title={desktopT("back")}
            disabled={!canGoBack}
            onClick={() => window.history.back()}
          >
            <HugeIcon icon={ArrowLeft02Icon} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-compact"
            aria-label={desktopT("forward")}
            title={desktopT("forward")}
            disabled={!canGoForward}
            onClick={() => window.history.forward()}
          >
            <HugeIcon icon={ArrowRight02Icon} aria-hidden="true" />
          </Button>
        </div>
      </nav>
      <WorkspaceBreadcrumb className="ms-1" />
      <div
        id="workspace-toolbar-slot"
        className="ms-1 flex min-w-0 flex-1 items-center gap-2 overflow-x-clip px-1"
      >
        {isCalendar ? <CalendarToolbarSkeleton /> : null}
      </div>
      {!disableCoachSidePanel ? (
        <div className="flex shrink-0 items-center">
          <CoachSidePanelToggleButton />
        </div>
      ) : null}
    </div>
  );
}

export function MainAppShell({
  children,
  disableCoachSidePanel = false,
}: {
  children: React.ReactNode;
  disableCoachSidePanel?: boolean;
}) {
  const { isDesktopSelfHost, desktop } = useRuntimeEnvironment();
  const usesDesktopTitleBar = isDesktopSelfHost && Boolean(desktop?.windowChrome);
  const isMobileViewport = useMobileViewport();
  const usesDesktopWorkspaceTitleBar = usesDesktopTitleBar && isMobileViewport === false;
  const [mobileSidePageOpen, setMobileSidePageOpen] = useState(false);
  const [toolbarOutlet, setToolbarOutlet] = useState<HTMLDivElement | null>(
    null,
  );
  const mainContentRef = useRef<HTMLElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname();
  const isCalendar =
    pathname === "/calendar" || pathname?.startsWith("/calendar/");
  const publicDemo = usePublicDemo();
  const demoText = useGuestAccessText();
  const locale = useLocale();

  useEffect(() => {
    const mainEl = mainContentRef.current;
    if (!mainEl) return;
    const syncScroll = (event?: Event) => {
      const target = event?.target;
      if (
        target instanceof HTMLElement &&
        target !== mainEl &&
        !target.hasAttribute("data-calendar-scroll")
      ) {
        return;
      }
      const calendarScroll = mainEl.querySelector<HTMLElement>(
        "[data-calendar-scroll]",
      );
      const scrollTop =
        mainEl.scrollTop > 0
          ? mainEl.scrollTop
          : (calendarScroll?.scrollTop ?? 0);
      const nextScrolled = scrollTop > 0 ? "true" : "false";
      const toolbarEl = toolbarRef.current;
      if (toolbarEl && toolbarEl.getAttribute("data-scrolled") !== nextScrolled) {
        toolbarEl.setAttribute("data-scrolled", nextScrolled);
      }
    };
    syncScroll();
    mainEl.addEventListener("scroll", syncScroll, {
      passive: true,
      capture: true,
    });
    return () => mainEl.removeEventListener("scroll", syncScroll, true);
  }, [pathname]);

  useEffect(() => {
    const handleSidePage = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      setMobileSidePageOpen(Boolean(detail?.open));
    };
    window.addEventListener(MOBILE_SIDE_PAGE_EVENT, handleSidePage);
    return () =>
      window.removeEventListener(MOBILE_SIDE_PAGE_EVENT, handleSidePage);
  }, []);

  const toolbarNode = !usesDesktopTitleBar ? (
    <WorkspaceToolbar
      toolbarRef={toolbarRef}
      isCalendar={isCalendar}
      disableCoachSidePanel={disableCoachSidePanel}
      embeddedInPane={toolbarOutlet !== null}
    />
  ) : null;

  return (
    <WorkspaceToolbarOutletContext.Provider value={setToolbarOutlet}>
    <CoachPanelProvider>
      <MobileNavigationProvider>
      {/* 新用户 onboarding 跳转 */}
      <MainOnboardingRedirect />
      <PersonalFocusSync />
      <QuerySessionCacheGuard />
      {!disableCoachSidePanel ? <CoachCourseChangeSync /> : null}
      <div
        className={cn(
          "flex flex-col overflow-x-clip bg-background",
          usesDesktopTitleBar
            ? "h-full min-h-0"
            : "h-dvh-safe min-h-dvh-safe",
        )}
      >
        <a
          href="#main-content"
          className={cn(
            "sr-only z-[100] rounded-md bg-background px-4 py-2 focus:not-sr-only focus:absolute focus:left-2",
            usesDesktopTitleBar ? "focus:top-10" : "focus:top-2",
          )}
        >
          Skip to content
        </a>
        <SettingsBootstrap />
        <MainScrollRecovery />
        {publicDemo.active && !publicDemo.loading ? (
          <div
            role="status"
            className="flex min-h-10 items-center justify-center gap-3 bg-muted px-4 py-2 text-center text-sm text-foreground"
          >
            <span>{demoText("banner")}</span>
            <a
              href={`${process.env.NEXT_PUBLIC_APP_URL || "https://app.trainingload.ai"}/${locale}/signup`}
              className="shrink-0 font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {demoText("createAccount")}
            </a>
          </div>
        ) : null}
        <div
          className={cn(
            "relative flex min-h-0 w-full flex-1 flex-col transition-transform motion-reduce:transition-none pc:contents",
            MOBILE_SIDE_PAGE_TRANSITION,
          )}
          style={{
            transform: mobileSidePageOpen
              ? `translate3d(${MOBILE_SIDE_PAGE_OFFSET}, 0, 0)`
              : undefined,
          }}
        >
          {isMobileViewport === true ? <MobileNavigationHeader /> : null}
          <div
            className={cn(
              "flex min-h-0 w-full flex-1 overflow-hidden tablet:bg-sidebar",
              isDesktopSelfHost && "desktop-workspace-row",
            )}
          >
            <div
              id="workspace-sidebar"
              className={cn(
                "hidden shrink-0 tablet:block",
                usesDesktopWorkspaceTitleBar && "desktop-workspace-sidebar",
              )}
            >
              {isMobileViewport === false ? (
                <Suspense fallback={<MainSidebarFallback />}>
                  <Sidebar />
                </Suspense>
              ) : (
                <MainSidebarFallback />
              )}
            </div>
            <div
              className={
                usesDesktopWorkspaceTitleBar
                  ? "flex min-h-0 min-w-0 flex-1 flex-col"
                  : "contents"
              }
            >
              {usesDesktopWorkspaceTitleBar ? <DesktopWorkspaceTitleBar /> : null}
              <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden bg-background tablet:mb-2 tablet:me-2 tablet:rounded-surface">
                <div
                  data-calendar-popover-boundary=""
                  className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                >
                  {toolbarNode
                    ? toolbarOutlet
                      ? createPortal(toolbarNode, toolbarOutlet)
                      : toolbarNode
                    : null}
                  <MobileTopBarContent
                    ref={mainContentRef}
                    id="main-content"
                    tabIndex={-1}
                    className={cn(
                      "@container/main",
                      publicDemo.active && "overscroll-y-auto",
                      isCalendar && "pc:overflow-hidden",
                    )}
                  >
                    <MobileRouteTransition>
                      <MainContentContainer>{children}</MainContentContainer>
                    </MobileRouteTransition>
                  </MobileTopBarContent>
                  <MainAppFooter />
                </div>
                {!disableCoachSidePanel ? <CoachSidePanel /> : null}
              </div>
            </div>
          </div>
          {isMobileViewport === true ? <MobileTabBar /> : null}
          <MobileSidePageScrim open={mobileSidePageOpen} />
        </div>
      </div>
    </MobileNavigationProvider>
    </CoachPanelProvider>
    </WorkspaceToolbarOutletContext.Provider>
  );
}
