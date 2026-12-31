"use client";

import { useGuestAccessText } from "@deployment/managed-ui";

import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { UnfoldMoreIcon, User02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTheme } from "next-themes";
import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import { Button } from "./ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Skeleton } from "./ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { clearUserBrowserState } from "@/lib/clear-user-browser-state";
import { cn } from "@/lib/utils";
import { authClient } from "@/lib/auth";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useViewerSession } from "@/public-demo/use-viewer-session";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import ThemeLogo from "./ui/ThemeLogo";
import { getBaseUrl } from "@/lib/config";
import { NotificationDrawer } from "@/components/notifications/NotificationDrawer";
import { ChangeThemeButton } from "@/components/change-theme-button";
import LocaleSwitcher from "@/components/locale-switcher";
import {
  DeploymentUnauthenticatedAccountAction,
  ManagedAccountMenuItem,
  DeploymentAccountBadge,
  DeploymentAccountUsage,
} from "@deployment/managed-ui";
import { localeNativeLabel, routing } from "@/i18n/routing";
import type { Locale } from "@/i18n/routing";
import { persistLocalePreference } from "@/lib/locale-preference";
import {
  localeNavigationHref,
  localeNavigationQuery,
  replaceBrowserLocation,
} from "@/lib/locale-navigation";
import { useSelfHostSessionPolicy } from "@/api/self-host-bootstrap";

type TopBarProps = {
  placement?: "header" | "sidebar" | "rail" | "workspace";
  collapsed?: boolean;
  settingsControl?: React.ReactNode;
  unauthenticatedHref?: string;
  reloadOnLocaleChange?: boolean;
  hideAccountControls?: boolean;
};

function TopBarComponent({
  placement = "header",
  collapsed = false,
  settingsControl,
  unauthenticatedHref,
  reloadOnLocaleChange = false,
  hideAccountControls = false,
}: TopBarProps) {
  const { data: session, isPending } = useViewerSession();
  const publicDemo = usePublicDemo();
  const [hydrated, setHydrated] = React.useState(false);
  const [signingOut, setSigningOut] = React.useState(false);
  const [mobileAccountMenuOpen, setMobileAccountMenuOpen] =
    React.useState(false);
  const [desktopAccountMenuOpen, setDesktopAccountMenuOpen] =
    React.useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const params = useParams();
  const locale = useLocale();
  const [, startTransition] = React.useTransition();
  const queryClient = useQueryClient();
  const { setTheme } = useTheme();
  const t = useTranslations("topBar");
  const tStrengthLibrary = useTranslations("StrengthLibrary");
  const tCompetition = useTranslations("CompetitionEvents");
  const tSettings = useTranslations("settings");
  const tSettingsPage = useTranslations("SettingsPage");
  const tAccountDelete = useTranslations("AccountInner.deleteAccount");
  const [signOutConfirmOpen, setSignOutConfirmOpen] = React.useState(false);
  const tPublicDemo = useGuestAccessText();
  const { canSignOut } = useSelfHostSessionPolicy();
  const userName = session?.user.name?.trim() ?? "";
  const accountLabel = userName || t("account");
  const showSessionPending = !hydrated || isPending;
  const isSidebar = placement !== "header";
  const inWorkspace = placement === "workspace";
  const isAuthRoute = [
    "/setup",
    "/login",
    "/signup",
    "/forgot-password",
    "/reset-password",
  ].includes(pathname ?? "");

  React.useEffect(() => {
    setHydrated(true);
  }, []);

  React.useEffect(() => {
    setMobileAccountMenuOpen(false);
    setDesktopAccountMenuOpen(false);
  }, [pathname]);

  const onSignOutClick = async () => {
    if (publicDemo.active || signingOut) return;
    setSigningOut(true);
    clearUserBrowserState();
    await queryClient.cancelQueries();
    queryClient.clear();
    try {
      await authClient.signOut({
        fetchOptions: {
          onSuccess: () => window.location.replace(`/${locale}/login`),
        },
      });
    } finally {
      setSigningOut(false);
    }
  };

  const onLocaleSelect = (nextLocale: Locale) => {
    persistLocalePreference(nextLocale);
    if (reloadOnLocaleChange) {
      replaceBrowserLocation(
        localeNavigationHref(nextLocale, pathname, window.location.search),
      );
      return;
    }
    startTransition(() => {
      router.replace(
        {
          pathname,
          // @ts-expect-error -- The current route params match the current pathname.
          params,
          query: localeNavigationQuery(window.location.search),
        },
        { locale: nextLocale },
      );
    });
  };

  const renderAccountMenuContent = () => (
    <DropdownMenuContent
      align={isSidebar ? "start" : "end"}
      side={isSidebar ? "right" : "bottom"}
      className="w-56"
    >
      <DropdownMenuGroup>
        <ManagedAccountMenuItem />
        <Link href="/account" passHref>
          <DropdownMenuItem>{t("account")}</DropdownMenuItem>
        </Link>
        <Link href="/competitions" passHref>
          <DropdownMenuItem>{tCompetition("page.title")}</DropdownMenuItem>
        </Link>
        <Link href="/pace/best-distance" passHref>
          <DropdownMenuItem>{t("bestDistance")}</DropdownMenuItem>
        </Link>
        <Link href="/exercise-library" passHref>
          <DropdownMenuItem>{tStrengthLibrary("title")}</DropdownMenuItem>
        </Link>
        <DropdownMenuSeparator />
        <Link href="/settings" passHref>
          <DropdownMenuItem>{tSettingsPage("settings")}</DropdownMenuItem>
        </Link>
      </DropdownMenuGroup>
      {!isSidebar ? (
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {tSettings("theme")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => setTheme("light")}>
                {tSettings("light")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme("dark")}>
                {tSettings("dark")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setTheme("system")}>
                {tSettings("system")}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {tSettings("language")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {routing.locales.map((cur) => (
                <DropdownMenuItem
                  key={cur}
                  onClick={() => onLocaleSelect(cur)}
                  className={cur === locale ? "font-medium" : undefined}
                >
                  {localeNativeLabel(cur)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
      ) : null}
      {canSignOut ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            disabled={publicDemo.active || signingOut}
            title={
              publicDemo.active ? tPublicDemo("readOnlyAction") : undefined
            }
            onClick={() => setSignOutConfirmOpen(true)}
          >
            {t("signOut")}
          </DropdownMenuItem>
        </>
      ) : null}
    </DropdownMenuContent>
  );

  const signOutConfirmDialog =
    !hideAccountControls && canSignOut ? (
    <AlertDialog open={signOutConfirmOpen} onOpenChange={setSignOutConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("signOut")}</AlertDialogTitle>
          <AlertDialogDescription>
            {tAccountDelete("signOutDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={signingOut}>
            {tAccountDelete("cancel")}
          </AlertDialogCancel>
          <AlertDialogAction
            disabled={signingOut}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => {
              setSignOutConfirmOpen(false);
              void onSignOutClick();
            }}
          >
            {t("signOut")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  ) : null;

  const preferences = (
    <>
      <ChangeThemeButton
        inCollapsedSidebar={inWorkspace && collapsed}
        labels={{
          trigger: tSettings("theme"),
          light: tSettings("light"),
          dark: tSettings("dark"),
          system: tSettings("system"),
        }}
      />
      <LocaleSwitcher
        ariaLabel={tSettings("language")}
        inCollapsedSidebar={inWorkspace && collapsed}
        reloadOnLocaleChange={reloadOnLocaleChange}
      />
    </>
  );
  const notifications =
    !hideAccountControls && !showSessionPending && session && !signingOut ? (
      <NotificationDrawer placement={placement === "rail" ? "rail" : "header"} />
    ) : null;

  if (isSidebar) {
    return (
      <div
        className={cn(
          "shrink-0",
          placement === "rail" && "px-1 py-2",
          placement === "sidebar" && "px-3 py-2",
        )}
      >
        <div
          className={cn(
            "flex min-w-0 items-center gap-1",
            collapsed && "flex-col",
            placement === "rail" && "flex-col-reverse gap-2",
          )}
        >
          {showSessionPending ? (
            <Skeleton className="size-8 shrink-0 rounded-full" />
          ) : session ? (
            <DropdownMenu
              open={desktopAccountMenuOpen}
              onOpenChange={setDesktopAccountMenuOpen}
            >
              <DropdownMenuTrigger
                variant="ghost"
                size="sm"
                aria-label={userName ? `${t("account")}: ${userName}` : accountLabel}
                title={accountLabel}
                className={cn(
                  "min-w-0 flex-1 justify-start gap-2 px-2 font-medium",
                  collapsed && "size-8 flex-none justify-center px-0",
                  inWorkspace && "h-8 text-body pc:text-body",
                  inWorkspace && !collapsed && "gap-0 pl-0 pr-2",
                  inWorkspace && collapsed && "w-8",
                  placement === "rail" && "desktop-rail-control",
                )}
              >
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center justify-center",
                    inWorkspace && !collapsed && "w-8",
                  )}
                >
                  <Avatar className={inWorkspace ? "size-5" : "size-7"}>
                    <AvatarImage
                      src={session.user.image ?? undefined}
                      alt={accountLabel}
                    />
                    <AvatarFallback>
                      {userName.slice(0, 1).toUpperCase() || (
                        <HugeIcon icon={User02Icon} aria-hidden="true" />
                      )}
                    </AvatarFallback>
                  </Avatar>
                </span>
                {!collapsed ? (
                  <span className="flex min-w-0 flex-1 items-center gap-2 transition-opacity duration-150 group-data-[sidebar-collapsed=true]/workspace:opacity-0 motion-reduce:transition-none">
                    <span className="min-w-0 flex-1 truncate text-left">
                      {accountLabel}
                    </span>
                    <HugeIcon icon={UnfoldMoreIcon} aria-hidden="true" />
                  </span>
                ) : null}
              </DropdownMenuTrigger>
              {renderAccountMenuContent()}
            </DropdownMenu>
          ) : null}
          {inWorkspace ? (
            !showSessionPending && session && !collapsed ? (
              <span className="hidden w-17 shrink-0 items-center justify-center transition-opacity duration-150 empty:hidden pc:flex group-data-[sidebar-collapsed=true]/workspace:opacity-0 motion-reduce:transition-none">
                <DeploymentAccountBadge />
              </span>
            ) : null
          ) : notifications}
        </div>
        {inWorkspace ? (
          <div className={cn(
            "mt-1 flex items-center gap-1 [&_button]:size-8",
            collapsed && "flex-col",
          )}>
            {settingsControl}
            {!showSessionPending && session && !signingOut && !publicDemo.active ? (
              <DeploymentAccountUsage />
            ) : null}
            {preferences}
          </div>
        ) : null}
        {signOutConfirmDialog}
      </div>
    );
  }

  return (
    <>
      <div className="relative flex h-12 w-full items-center bg-background px-safe-or-3 pt-safe-or-1 pc:hidden">
        <Link
          href={hydrated && session ? "/" : getBaseUrl()}
          className="absolute left-1/2 flex -translate-x-1/2 items-center"
          aria-label="Trainingload.ai"
        >
          <ThemeLogo width={104} height={19} />
        </Link>
        {hideAccountControls ? null : (
          <div className="relative z-10 ml-auto flex h-9 min-w-20 items-center justify-end">
            {showSessionPending ? (
              <Skeleton className="h-8 w-8 rounded-full" />
            ) : session ? (
              <DropdownMenu
                open={mobileAccountMenuOpen}
                onOpenChange={setMobileAccountMenuOpen}
              >
                <DropdownMenuTrigger
                  className="flex h-8 w-auto items-center justify-center gap-1 rounded-full px-2"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("account")}
                >
                  <DeploymentAccountBadge compact />
                  <HugeIcon icon={User02Icon} className="size-5" aria-hidden="true" />
                </DropdownMenuTrigger>
                {renderAccountMenuContent()}
              </DropdownMenu>
            ) : isAuthRoute ? (
              <div className="flex items-center gap-1">{preferences}</div>
            ) : (
              <DeploymentUnauthenticatedAccountAction
                href={unauthenticatedHref}
                mobile
              />
            )}
          </div>
        )}
      </div>

      <div className="hidden w-full items-center justify-center bg-background py-2 pl-safe-or-6 pr-safe-or-3 pt-safe-or-2 pc:flex">
        <div className="max-w-[1400px] mx-auto my-0 flex items-center justify-between flex-1">
          <div className="hidden pc:flex items-center space-x-4">
            <Link href={hydrated && session ? "/" : getBaseUrl()}>
              <ThemeLogo width={120} height={22} />
            </Link>
          </div>
          <div className="flex items-center space-x-2">
            <div className="hidden items-center gap-1 pc:flex">
              {preferences}
            </div>
            {notifications}
            {hideAccountControls ? null : showSessionPending ? (
              <Skeleton className="w-20 h-4 mr-2" />
            ) : session ? (
              <div className="flex items-center gap-2">
                <DropdownMenu
                  open={desktopAccountMenuOpen}
                  onOpenChange={setDesktopAccountMenuOpen}
                >
                  <DropdownMenuTrigger
                    className="flex items-center gap-2 text-caption font-medium px-2 py-0"
                    variant="ghost"
                    size="xs"
                  >
                    <HugeIcon icon={User02Icon} className="size-4" aria-hidden="true" />
                    <span className="hidden pc:inline">
                      {session?.user.name}
                    </span>
                  </DropdownMenuTrigger>
                  {renderAccountMenuContent()}
                </DropdownMenu>
                <DeploymentAccountBadge />
              </div>
            ) : isAuthRoute ? null : (
              <DeploymentUnauthenticatedAccountAction
                href={unauthenticatedHref}
              />
            )}
          </div>
        </div>
      </div>
      {signOutConfirmDialog}
    </>
  );
}

export const TopBar = React.memo(TopBarComponent);
