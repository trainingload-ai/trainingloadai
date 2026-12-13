"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import React from "react";
import { Resizable } from "re-resizable";
import { BubbleChatIcon, Settings01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import ThemeLogo from "@/components/ui/ThemeLogo";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useRuntimeEnvironment } from "@/hooks/use-runtime-environment";
import { useWorkspaceSidebarCollapsed } from "@/hooks/use-workspace-sidebar-collapsed";
import { TopBar } from "@/components/TopBar";
import { NotificationDrawer } from "@/components/notifications/NotificationDrawer";
import { useAccessNavigationGuard } from "@deployment/managed-ui";
import {
  COACH_SPACE_HREF,
  clearLastCoachSession,
} from "@/lib/app-space-memory";
import { useCoachSid } from "@/app/[locale]/(main)/ai-coach/use-coach-sid";
import {
  readSidFromLocationSearch,
  resolveActiveCoachSid,
} from "@/app/[locale]/(main)/ai-coach/coach-sid-model";
import {
  SIDEBAR_COLLAPSED_WIDTH,
  SIDEBAR_WIDTH_LIMITS,
  usePersistedSidebarWidth,
} from "@/hooks/use-persisted-sidebar-width";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapability,
} from "@/api/runtime-capabilities";
import { getTrainingSection, TRAINING_LINKS } from "./training-navigation";
import { CollapsedCoachFlyout } from "./CollapsedCoachFlyout";

const CoachSidebarHistoryList = dynamic(
  () =>
    import("@/app/[locale]/(main)/ai-coach/coach-history-panel").then(
      (module) => module.CoachSidebarHistoryList,
    ),
  {
    ssr: false,
    loading: () => <CoachHistoryListSkeleton />,
  },
);

const AccessOptionsDialog = dynamic(
  () =>
    import("@deployment/managed-ui").then(
      (module) => module.AccessOptionsDialog,
    ),
  { ssr: false },
);

const COMPACT_LAYOUT_WIDTH = 128;

function CoachHistoryListSkeleton() {
  return (
    <div className="min-h-0 flex-1 space-y-1 px-2 pb-2" aria-hidden="true">
      <div className="h-7 animate-pulse rounded-md bg-muted/55" />
      <div className="h-3 w-14 animate-pulse rounded-xs bg-muted/55" />
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="h-7 animate-pulse rounded-md bg-muted/35" />
      ))}
    </div>
  );
}

function DesktopSidebar() {
  const { isDesktopSelfHost } = useRuntimeEnvironment();
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { sid, applySid, openNewCoachChat } = useCoachSid();
  const route = pathname.split("/")[1] ?? "";
  const trainingSection = getTrainingSection(pathname);
  const isCoachSpace = route === "ai-coach";
  const activeSid = isCoachSpace
    ? resolveActiveCoachSid({
        searchParamsSid: searchParams.get("sid") ?? "",
        storeSid: sid,
        locationSid: readSidFromLocationSearch(),
      })
    : "";
  const t = useTranslations("sidebar");
  const { collapsed } = useWorkspaceSidebarCollapsed();
  const { setWidth: setSidebarWidth, width: sidebarWidth } =
    usePersistedSidebarWidth();
  const vipGate = useAccessNavigationGuard();
  const aiAvailable = runtimeCapabilityAvailable(useRuntimeCapability("ai"));
  const [isResizing, setIsResizing] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);
  const [compactLayout, setCompactLayout] = React.useState(collapsed);

  React.useEffect(() => {
    const content = contentRef.current;
    if (!content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width > 0) setCompactLayout(width < COMPACT_LAYOUT_WIDTH);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  React.useEffect(() => {
    if (!isResizing) return;

    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
    };
  }, [isResizing]);

  const startNewCoachConversation = () => {
    clearLastCoachSession();
    if (isCoachSpace) {
      openNewCoachChat();
    } else {
      router.push(COACH_SPACE_HREF);
    }
  };

  const handleCoachLinkClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    onAfterNavigate?: () => void,
  ) => {
    vipGate.guardNavigation(event, COACH_SPACE_HREF);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    if (isCoachSpace) {
      event.preventDefault();
    } else {
      clearLastCoachSession();
    }
    onAfterNavigate?.();
  };

  const renderCoachHeading = (onAfterNavigate?: () => void) => (
    <Link
      href={COACH_SPACE_HREF}
      aria-current={isCoachSpace ? "page" : undefined}
      className={cn(
        "flex h-8 min-w-0 items-center rounded-control px-2 text-body font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        isCoachSpace && "font-semibold",
      )}
      title={t("coach")}
      onClick={(event) => handleCoachLinkClick(event, onAfterNavigate)}
    >
      <span className="truncate">{t("coach")}</span>
    </Link>
  );

  const renderCoachHistory = (options?: {
    onAfterNavigate?: () => void;
    onNestedOverlayOpenChange?: (open: boolean) => void;
  }) => (
    <CoachSidebarHistoryList
      activeSid={activeSid}
      heading={renderCoachHeading(options?.onAfterNavigate)}
      onNestedOverlayOpenChange={options?.onNestedOverlayOpenChange}
      onNewChat={() => {
        startNewCoachConversation();
        options?.onAfterNavigate?.();
      }}
      onSelectSession={(nextSid) => {
        if (isCoachSpace) {
          applySid(nextSid);
        } else {
          router.push(
            `${COACH_SPACE_HREF}?${new URLSearchParams({ sid: nextSid })}`,
          );
        }
        options?.onAfterNavigate?.();
      }}
      onSessionDeleted={(deletedSid) => {
        if (deletedSid === activeSid) startNewCoachConversation();
      }}
      onViewAll={() => {
        const next = new URLSearchParams({ view: "history" });
        if (activeSid) next.set("sid", activeSid);
        router.push(`${COACH_SPACE_HREF}?${next}`, {
          scroll: false,
        });
        options?.onAfterNavigate?.();
      }}
    />
  );

  return (
    <Resizable
      as="aside"
      size={{
        width: collapsed ? SIDEBAR_COLLAPSED_WIDTH : sidebarWidth,
        height: "100%",
      }}
      minWidth={isResizing ? SIDEBAR_WIDTH_LIMITS.min : SIDEBAR_COLLAPSED_WIDTH}
      maxWidth={SIDEBAR_WIDTH_LIMITS.max}
      enable={!collapsed && { right: true }}
      handleClasses={{
        right:
          "group/resize touch-none outline-none focus-visible:outline-none",
      }}
      handleStyles={{
        right: {
          cursor: "col-resize",
          right: -5,
          top: 42,
          height: "calc(100% - 82px)",
          width: 10,
          zIndex: 40,
        },
      }}
      handleComponent={{
        right: collapsed ? undefined : (
          <SidebarResizeHandle
            currentWidth={sidebarWidth}
            isResizing={isResizing}
            label={t("resize")}
            maxWidth={SIDEBAR_WIDTH_LIMITS.max}
            minWidth={SIDEBAR_WIDTH_LIMITS.min}
            onCommit={setSidebarWidth}
          />
        ),
      }}
      onResizeStart={() => setIsResizing(true)}
      onResizeStop={(_event, _direction, element) => {
        setIsResizing(false);
        const width = Number.parseFloat(element.style.width);
        setSidebarWidth(
          Number.isFinite(width)
            ? width
            : element.getBoundingClientRect().width,
        );
      }}
      className={cn(
        "relative hidden shrink-0 flex-col py-2 text-sidebar-foreground tablet:flex",
        isResizing
          ? "transition-none"
          : "transition-[width] duration-350 ease-in-out motion-reduce:transition-none",
      )}
    >
      <div
        ref={contentRef}
        data-sidebar-collapsed={collapsed}
        className="group/workspace flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <TooltipProvider delayDuration={180}>
          {collapsed ? (
            <div className="flex shrink-0 flex-col items-center gap-1 px-2 pb-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    href="/"
                    aria-label="Trainingload.ai"
                    className="grid size-8 place-items-center rounded-control transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <Image
                      src="/LOGO.png"
                      alt="Trainingload.ai"
                      width={24}
                      height={24}
                      className="size-6 rounded-[6px] object-contain dark:ring-1 dark:ring-foreground/15"
                      priority
                    />
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right" sideOffset={8}>
                  Trainingload.ai
                </TooltipContent>
              </Tooltip>
              <NotificationDrawer placement="sidebar" />
            </div>
          ) : (
            <div className="flex h-9 shrink-0 items-center px-2 pb-1">
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="ms-2 w-[106px]">
                  <ThemeLogo width={106} height={20} />
                </div>
              </div>
              <NotificationDrawer placement="sidebar" />
            </div>
          )}
          <nav
            aria-label={t("navigationLabel")}
            className="grid shrink-0 gap-1 px-2 pb-1"
          >
            {TRAINING_LINKS.map(({ key, href, icon }) => (
              <SidebarLink
                key={key}
                href={href}
                label={t(key)}
                icon={<HugeIcon icon={icon} />}
                active={key === trainingSection}
                collapsed={collapsed}
              />
            ))}
          </nav>
          {aiAvailable || isDesktopSelfHost ? (
            <div className="flex min-h-0 flex-1 flex-col pt-2">
              {compactLayout ? (
                <div className="w-12 px-2">
                  {aiAvailable && vipGate.canAccess ? (
                    <CollapsedCoachFlyout
                      active={isCoachSpace}
                      collapsed={collapsed}
                      label={t("coach")}
                      renderContent={({
                        closeFlyout,
                        onNestedOverlayOpenChange,
                      }) =>
                        renderCoachHistory({
                          onAfterNavigate: closeFlyout,
                          onNestedOverlayOpenChange,
                        })
                      }
                    />
                  ) : (
                    <SidebarLink
                      href={COACH_SPACE_HREF}
                      label={t("coach")}
                      icon={<HugeIcon icon={BubbleChatIcon} />}
                      active={isCoachSpace}
                      collapsed={collapsed}
                      onClick={(event) => handleCoachLinkClick(event)}
                    />
                  )}
                </div>
              ) : !aiAvailable || !vipGate.canAccess ? (
                <div className="px-2">{renderCoachHeading()}</div>
              ) : (
                <div
                  inert={collapsed}
                  className={cn(
                    "flex min-h-0 flex-1 flex-col transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0",
                    collapsed && "opacity-0",
                  )}
                >
                  {renderCoachHistory()}
                </div>
              )}
            </div>
          ) : null}
          <div
            className={cn(
              "mt-auto shrink-0 px-2 pt-2",
              compactLayout && "w-12 px-1",
            )}
          >
            <div className="rounded-control bg-muted/50 p-1">
              <TopBar
                placement="workspace"
                collapsed={compactLayout}
                settingsControl={
                  <nav
                    aria-label={t("secondaryNavigationLabel")}
                    className={compactLayout ? "w-8" : "min-w-0 flex-1"}
                  >
                    <SidebarLink
                      href="/settings"
                      label={t("settings")}
                      icon={<HugeIcon icon={Settings01Icon} />}
                      active={route === "settings" || route === "account"}
                      collapsed={collapsed}
                    />
                  </nav>
                }
              />
            </div>
          </div>
        </TooltipProvider>
      </div>
      {vipGate.pricingOpen ? (
        <AccessOptionsDialog
          open
          onOpenChange={vipGate.setPricingOpen}
        />
      ) : null}
    </Resizable>
  );
}

function SidebarResizeHandle({
  currentWidth,
  isResizing,
  label,
  maxWidth,
  minWidth,
  onCommit,
}: {
  currentWidth: number;
  isResizing: boolean;
  label: string;
  maxWidth: number;
  minWidth: number;
  onCommit: (width: number) => void;
}) {
  const clampWidth = React.useCallback(
    (width: number) =>
      Math.min(maxWidth, Math.max(minWidth, Math.round(width))),
    [maxWidth, minWidth],
  );

  const resizeFromKeyboard = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 8;
    let nextWidth: number | null = null;

    if (event.key === "ArrowLeft") nextWidth = currentWidth - step;
    if (event.key === "ArrowRight") nextWidth = currentWidth + step;
    if (event.key === "Home") nextWidth = minWidth;
    if (event.key === "End") nextWidth = maxWidth;
    if (nextWidth === null) return;

    event.preventDefault();
    const clampedWidth = clampWidth(nextWidth);
    onCommit(clampedWidth);
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemax={maxWidth}
      aria-valuemin={minWidth}
      aria-valuenow={currentWidth}
      tabIndex={0}
      className="group/handle relative flex h-full w-full cursor-col-resize items-center justify-center outline-none"
      onKeyDown={resizeFromKeyboard}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent group-hover/resize:bg-brand/75 group-focus-visible/handle:bg-brand/85",
          isResizing && "bg-brand",
        )}
      />
    </div>
  );
}

function SidebarLink({
  href,
  label,
  icon,
  active,
  collapsed,
  onClick,
}: {
  href: string;
  label: string;
  icon: React.ReactElement<{
    className?: string;
    "aria-hidden"?: boolean;
  }>;
  active: boolean;
  collapsed: boolean;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const [tooltipOpen, setTooltipOpen] = React.useState(false);
  if (!collapsed && tooltipOpen) setTooltipOpen(false);

  const preventExpandedTooltip = collapsed
    ? undefined
    : (event: React.SyntheticEvent) => event.preventDefault();
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "relative flex h-8 min-w-0 touch-manipulation items-center overflow-hidden rounded-control text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        active
          ? "bg-nav-active font-semibold text-nav-active-foreground before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
          : "text-muted-foreground hover:bg-muted hover:text-sidebar-foreground",
      )}
    >
      <span className="grid w-8 max-w-full shrink-0 place-items-center">
        {React.cloneElement(icon, {
          className: "size-4 shrink-0",
          "aria-hidden": true,
        })}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "min-w-0 truncate pe-1 transition-opacity duration-250 motion-reduce:transition-none",
          collapsed ? "opacity-0" : "delay-75",
        )}
      >
        {label}
      </span>
    </Link>
  );

  return (
    <Tooltip
      open={collapsed && tooltipOpen}
      onOpenChange={(open) => setTooltipOpen(collapsed && open)}
    >
      <TooltipTrigger
        asChild
        onFocus={preventExpandedTooltip}
        onPointerMove={preventExpandedTooltip}
      >
        {link}
      </TooltipTrigger>
      {collapsed && (
        <TooltipContent side="right" sideOffset={8}>
          {label}
        </TooltipContent>
      )}
    </Tooltip>
  );
}

export default React.memo(DesktopSidebar);
