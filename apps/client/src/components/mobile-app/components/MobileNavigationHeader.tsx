"use client";

import { ArrowLeft01Icon, Notification01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { getRouteRoot, isMobileTabRoot } from "../models/mobile-route-model";
import { useRegisteredMobileNavigation } from "./MobileNavigationProvider";
import { useUnreadNotificationCount } from "../hooks/use-unread-notification-count";
import ThemeLogo from "@/components/ui/ThemeLogo";
import { MobileTopBar, MobileTopBarAction } from "./MobileTopBar";

const TITLES: Record<string, string> = {
  "": "today",
  plan: "plan",
  plans: "plans",
  "ai-coach": "coach",
  coach: "coach",
  calendar: "calendar",
  day: "day",
  me: "me",
  activities: "activities",
  map: "map",
  dashboard: "dashboard",
  metrics: "metrics",
  pmc: "pmc",
  power: "power",
  "heart-rate": "heartRate",
  pace: "pace",
  notifications: "notifications",
  usage: "usage",
  analysis: "analysis",
  account: "account",
  settings: "settings",
  competitions: "competitions",
};
function fallback(root: string) {
  return root === "day"
    ? "/"
    : root === "plans"
      ? "/calendar"
      : root === "ai-coach"
        ? "/ai-coach"
        : "/me";
}

export function MobileNavigationHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("MobileApp");
  const registered = useRegisteredMobileNavigation();
  const root = getRouteRoot(pathname);
  const { count } = useUnreadNotificationCount({
    enabled: root === "me" && !registered?.hidden && !registered?.trailing,
  });
  if (registered?.hidden) return null;
  const isRoot = isMobileTabRoot(pathname);
  const fallbackTitle = t(`titles.${TITLES[root] ?? "default"}`);
  const title =
    registered?.title ??
    (isRoot ? <ThemeLogo width={120} height={24} /> : fallbackTitle);
  const leading =
    registered?.leading ??
    (!isRoot ? (
      <MobileTopBarAction
        onClick={() =>
          window.history.length > 1
            ? router.back()
            : router.replace((registered?.backHref ?? fallback(root)) as never)
        }
        aria-label={t("actions.back")}
        edge="leading"
      >
        <HugeIcon icon={ArrowLeft01Icon} className="h-6 w-6" aria-hidden="true" />
      </MobileTopBarAction>
    ) : null);
  let trailing = registered?.trailing;
  if (!trailing && root === "me")
    trailing = (
      <MobileTopBarAction asChild edge="trailing">
        <Link
          href="/notifications"
          aria-label={t("actions.openNotifications", { count })}
        >
          <HugeIcon icon={Notification01Icon} className="h-5 w-5" />
          {count > 0 ? (
            <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-badge bg-destructive px-1 text-caption font-semibold text-destructive-foreground ring-2 ring-background">
              {count > 9 ? "9+" : count}
            </span>
          ) : null}
        </Link>
      </MobileTopBarAction>
    );
  return (
    <MobileTopBar
      title={title}
      subtitle={registered?.subtitle}
      leading={leading}
      trailing={trailing}
    />
  );
}
