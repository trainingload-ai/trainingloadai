"use client";

import dynamic from "next/dynamic";
import { CloudUploadIcon, Link02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { useIntervalsIcuStatus } from "@/api/intervals-icu";
import { usePersonalConnection } from "@/api/personal-integrations";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { GarminBrandIcon } from "@/components/icons/garmin";
import { IntervalsIcuBrandIcon } from "@/components/icons/intervals-icu";
import { useIsMobile } from "@/hooks/use-mobile";
import { OnboardingProviderList } from "./onboarding-provider-list";
import type { ThirdPartyConnectionItem } from "@/components/third-party/third-party-connection-card";

const ActivityUploadCard = dynamic(
  () =>
    import("@/components/activities/ActivityUploadCard").then(
      (module) => module.ActivityUploadCard,
    ),
  { ssr: false },
);

const ThirdPartyConnectionList = dynamic(
  () =>
    import("@/components/third-party/third-party-connection-card").then(
      (module) => module.ThirdPartyConnectionList,
    ),
  { ssr: false },
);

const IntervalsIcuConnectionDialog = dynamic(
  () =>
    import("@/components/third-party/intervals-icu-connection-dialog").then(
      (module) => module.IntervalsIcuConnectionDialog,
    ),
  { ssr: false },
);

const PersonalConnectionDialog = dynamic(
  () =>
    import("@/components/third-party/personal-connection-dialog").then(
      (module) => module.PersonalConnectionDialog,
    ),
  { ssr: false },
);

function getImportStepUrl() {
  if (typeof window === "undefined") return "/onboarding?step=import";
  const url = new URL(window.location.href);
  url.searchParams.set("step", "import");
  return url.toString();
}

function StepShell({ children }: { children: React.ReactNode }) {
  const t = useTranslations("OnboardingPage");
  const isMobile = useIsMobile();
  return (
    <section className="rounded-surface bg-muted/45 p-4 text-card-foreground sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        {t("step5.title")}
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
        {t(isMobile ? "step5.platforms.description" : "step5.subtitle")}
      </p>
      <div className="mt-4 sm:mt-6">{children}</div>
    </section>
  );
}

function ImportMethodHeader({
  description,
  icon,
  title,
}: {
  description: string;
  icon: React.ReactNode;
  title: string;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
        {icon}
      </div>
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-1 text-mobile-caption leading-5 text-muted-foreground pc:text-xs">
          {description}
        </p>
      </div>
    </div>
  );
}

/**
 * Shares ThirdPartyConnectionList with Account, but composes its own provider
 * list: Account builds the full self-host set; onboarding previously hardcoded
 * Intervals.icu only. Keep bind dialogs / capability gates aligned with Account.
 */
export function OnboardingImportStep({
  onConnectionStatusChange,
  onUploaded,
}: {
  onConnectionStatusChange: (connected: boolean) => void;
  onUploaded: () => void;
}) {
  const isMobile = useIsMobile();
  const t = useTranslations("OnboardingPage");
  const thirdPartyT = useTranslations("ThirdPartyConnections");
  const personalT = useTranslations("PersonalIntegrations");
  const runtimeCapabilities = useRuntimeCapabilities();
  const intervalsIcuAvailable = runtimeCapabilityAvailable(
    runtimeCapabilities.data?.capabilities["intervals-icu-api-key"],
  );
  const selfHost = runtimeCapabilities.data?.deployment === "self-host";
  const garminAvailable =
    selfHost &&
    runtimeCapabilities.data?.capabilities["garmin-personal-api-key"]?.state ===
      "enabled";
  const platformsAvailable = intervalsIcuAvailable || garminAvailable;

  const { data: status = { connected: false } } = useIntervalsIcuStatus(
    intervalsIcuAvailable,
  );
  const garmin = usePersonalConnection("garmin", garminAvailable);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [garminOpen, setGarminOpen] = useState(false);

  useEffect(() => {
    onConnectionStatusChange(
      Boolean(status.connected) || Boolean(garmin.data?.connected),
    );
  }, [garmin.data?.connected, onConnectionStatusChange, status.connected]);

  const intervalsItem: ThirdPartyConnectionItem | null = intervalsIcuAvailable
    ? {
        provider: "intervals_icu",
        name: thirdPartyT("providers.intervalsIcu.name"),
        description: t("step5.providers.intervals_icu.apiKeyDescription"),
        icon: IntervalsIcuBrandIcon,
        connected: Boolean(status.connected),
        connectedLabel: t("step5.connected"),
        showName: true,
        actionIcon: <HugeIcon icon={Link02Icon} className="mr-2 h-4 w-4" />,
        actionLabel: status.connected
          ? t("step5.connected")
          : t("step5.connect"),
        actionVariant: status.connected ? "outline" : "default",
        disabled: Boolean(status.connected),
        onAction: () => setDialogOpen(true),
      }
    : null;

  const garminConnected = Boolean(garmin.data?.connected);
  const garminItem: ThirdPartyConnectionItem | null = garminAvailable
    ? {
        provider: "garmin",
        name: "Garmin",
        description: personalT("garmin.description"),
        icon: GarminBrandIcon,
        connected: garminConnected,
        connectedLabel: t("step5.connected"),
        showName: true,
        actionIcon: garminConnected ? undefined : (
          <HugeIcon icon={Link02Icon} className="mr-2 h-4 w-4" />
        ),
        actionLabel: garminConnected ? t("step5.connected") : t("step5.connect"),
        actionVariant: garminConnected ? "outline" : "default",
        disabled: garminConnected,
        onAction: () => setGarminOpen(true),
      }
    : null;

  const items = [
    ...(intervalsItem ? [intervalsItem] : []),
    ...(garminItem ? [garminItem] : []),
  ];

  return (
    <StepShell>
      {isMobile ? (
        platformsAvailable ? (
          <OnboardingProviderList items={items} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("step5.platforms.empty")}
          </p>
        )
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <section className="rounded-surface bg-background/70 p-4">
            <ImportMethodHeader
              icon={<HugeIcon icon={CloudUploadIcon} className="h-5 w-5 text-muted-foreground" />}
              title={t("step5.uploadMethod.title")}
              description={t("step5.uploadMethod.description")}
            />
            <ActivityUploadCard
              maxFiles={10}
              cardTitle={t("step5.upload.title")}
              description={t("step5.upload.description")}
              buttonLabel={t("step5.upload.button")}
              onUploaded={onUploaded}
              skipProgressAfterUpload
            />
          </section>
          {platformsAvailable ? (
            <section className="rounded-surface bg-background/70 p-4">
              <ImportMethodHeader
                icon={<HugeIcon icon={Link02Icon} className="h-5 w-5 text-muted-foreground" />}
                title={t("step5.platforms.title")}
                description={t("step5.platforms.description")}
              />
              <ThirdPartyConnectionList
                items={items}
                layout="row"
                className="grid gap-3"
              />
            </section>
          ) : null}
        </div>
      )}
      {dialogOpen ? (
        <IntervalsIcuConnectionDialog
          open
          onOpenChange={setDialogOpen}
          returnUrl={getImportStepUrl()}
          showDisconnect={false}
          handleOAuthResult={false}
          oauthEnabled={false}
        />
      ) : null}
      {garminOpen && garminAvailable ? (
        <PersonalConnectionDialog
          provider="garmin"
          open
          returnUrl={getImportStepUrl()}
          onOpenChange={setGarminOpen}
        />
      ) : null}
    </StepShell>
  );
}
