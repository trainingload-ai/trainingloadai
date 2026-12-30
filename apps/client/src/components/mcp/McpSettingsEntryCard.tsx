"use client";

import { useSyncExternalStore } from "react";
import { ArrowRight02Icon, Plug01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { isSelfHostModeEnabled } from "@/lib/self-host-env";
import "./settings-layout.css";

const subscribeNoop = () => () => {};
const getClientHydratedSnapshot = () => true;
const getServerHydratedSnapshot = () => false;

export function McpSettingsEntryCard() {
  const t = useTranslations("McpHub");
  const isClientHydrated = useSyncExternalStore(
    subscribeNoop,
    getClientHydratedSnapshot,
    getServerHydratedSnapshot,
  );
  const capabilitiesQuery = useRuntimeCapabilities();
  const capability = capabilitiesQuery.data?.capabilities["agent-api"];
  const isSelfHostMode = isSelfHostModeEnabled(
    process.env.NEXT_PUBLIC_SELF_HOST_MODE,
  );
  const capabilitiesPending =
    isSelfHostMode &&
    (!isClientHydrated ||
      (capabilitiesQuery.isPending && !capabilitiesQuery.isError));
  const effectiveCapability = isClientHydrated ? capability : undefined;

  if (capabilitiesPending) {
    return (
      <div
        role="status"
        aria-busy="true"
        data-testid="mcp-settings-entry-skeleton"
      >
        <span className="sr-only">{t("loading")}</span>
        <Skeleton aria-hidden="true" className="h-[68px] w-full rounded-md" />
      </div>
    );
  }

  if (!runtimeCapabilityAvailable(effectiveCapability)) {
    return null;
  }

  return (
    <Link
      href="/settings/mcp"
      className="group flex items-center justify-between gap-3 rounded-md bg-neutral-100 px-3 py-3 transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:bg-muted/45 dark:hover:bg-muted"
      title={t("entry.rowDescription")}
    >
      <span className="flex min-w-0 items-start gap-3">
        <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground">
          <HugeIcon icon={Plug01Icon} className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">
            {t("entry.title")}
          </span>
          <span className="mt-1 block text-mobile-caption pc:text-xs leading-5 text-muted-foreground">
            {t("entry.rowTitle")}
          </span>
        </span>
      </span>
      <span className="sr-only">{t("entry.openAction")}</span>
      <HugeIcon
        icon={ArrowRight02Icon}
        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
        aria-hidden="true"
      />
    </Link>
  );
}
