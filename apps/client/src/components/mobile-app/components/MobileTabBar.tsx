"use client";

import {
  BubbleChatIcon,
  Calendar03Icon,
  Home09Icon,
  User02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon, type HugeIconData } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import {
  getActiveMobileTab,
  getRouteRoot,
  type MobileTabId,
} from "../models/mobile-route-model";
import { useUnreadNotificationCount } from "../hooks/use-unread-notification-count";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapability,
} from "@/api/runtime-capabilities";

const TABS: Array<{
  id: MobileTabId;
  href: "/" | "/ai-coach" | "/calendar" | "/me";
  icon: HugeIconData;
}> = [
  { id: "today", href: "/", icon: Home09Icon },
  { id: "coach", href: "/ai-coach", icon: BubbleChatIcon },
  { id: "calendar", href: "/calendar", icon: Calendar03Icon },
  { id: "me", href: "/me", icon: User02Icon },
];

export function MobileTabBar() {
  const pathname = usePathname();
  if (getRouteRoot(pathname) === "day") return null;
  return <MobileTabBarContent pathname={pathname} />;
}

function MobileTabBarContent({ pathname }: { pathname: string }) {
  const activeTab = getActiveMobileTab(pathname);
  const t = useTranslations("MobileApp.tabs");
  const { count } = useUnreadNotificationCount();
  const aiAvailable = runtimeCapabilityAvailable(useRuntimeCapability("ai"));
  const tabs = aiAvailable ? TABS : TABS.filter((tab) => tab.id !== "coach");
  return (
    <div className="z-40 shrink-0 border-t border-divider bg-background pb-safe tablet:hidden">
      <nav
        aria-label={t("navigationLabel")}
        className="mx-auto grid h-14 max-w-xl px-safe"
        style={{
          gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))`,
        }}
      >
        {tabs.map(({ id, href, icon }) => {
          const active = activeTab === id;
          return (
            <Link
              key={id}
              href={href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex min-h-11 flex-col items-center justify-center gap-1 px-1 text-caption font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span
                className={cn(
                  "relative grid h-6 w-8 place-items-center rounded-full transition-colors",
                  active && "bg-brand text-brand-foreground",
                )}
                aria-hidden="true"
              >
                <HugeIcon
                  icon={icon}
                  strokeWidth={active ? 2.1 : 1.75}
                  className="size-[21px]"
                />
                {id === "me" && count > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-badge bg-destructive px-1 text-caption font-semibold text-destructive-foreground ring-2 ring-background">
                    {count > 9 ? "9+" : count}
                  </span>
                ) : null}
              </span>
              <span>{t(id)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
