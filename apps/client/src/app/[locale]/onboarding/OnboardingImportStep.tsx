"use client";

import dynamic from "next/dynamic";
import { CloudUploadIcon, Link02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { normalizeOnboardingAnalyticsProvider } from "@shared/onboarding-contract";

import { useIntervalsIcuStatus } from "@/api/intervals-icu";
import { usePersonalConnection } from "@/api/personal-integrations";
import {
  runtimeCapabilityAvailable,
  useRuntimeCapabilities,
} from "@/api/runtime-capabilities";
import { GarminBrandIcon } from "@/components/icons/garmin";
import { IntervalsIcuBrandIcon } from "@/components/icons/intervals-icu";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { track } from "@/lib/analytics";
import { OnboardingProviderList } from "./onboarding-provider-list";
import { getOnboardingOAuthReturnUrl } from "./onboarding-oauth-return";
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

function StepShell({
  children,
  onSkipDataSource,
}: {
  children: React.ReactNode;
  onSkipDataSource?: () => void;
}) {
  const t = useTranslations("OnboardingPage");

  return (
    <section className="rounded-surface border border-border bg-card p-4 text-card-foreground sm:p-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1
            tabIndex={-1}
            data-onboarding-step-heading
            className="text-xl font-semibold tracking-tight text-foreground outline-none sm:text-2xl"
          >
            {t("v2.step1.title")}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
            {t("v2.step1.subtitle")}
          </p>
        </div>
      </div>
      <div className="mt-5">{children}</div>
      {onSkipDataSource ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <p className="text-xs text-muted-foreground">
            {t("v2.step1.noDeviceHint")}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSkipDataSource}
          >
            {t("v2.step1.noDeviceAction")}
          </Button>
        </div>
      ) : null}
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
    <div className="mb-3 flex items-start gap-3">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-control-lg bg-muted">
        {icon}
      </div>
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {description}
        </p>
      </div>
    </div>
  );
}

/**
 * Self-host / Core Step 1 data source import step.
 * Restores FIT/TCX/GPX upload on mobile browsers alongside platform links.
 */
export function OnboardingImportStep({
  onConnectionStatusChange,
  onUploaded,
  onSkipDataSource,
}: {
  onConnectionStatusChange: (
    connected: boolean,
    connectedProviders?: string[],
  ) => void;
  onUploaded: () => void;
  onSkipDataSource?: () => void;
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

  const connectedProviders = useMemo(() => {
    const list: string[] = [];
    if (status.connected) list.push("intervals_icu");
    if (garmin.data?.connected) list.push("garmin");
    return list;
  }, [garmin.data?.connected, status.connected]);

  useEffect(() => {
    onConnectionStatusChange(connectedProviders.length > 0, connectedProviders);
  }, [connectedProviders, onConnectionStatusChange]);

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
        onAction: () => {
          track("onboarding_provider_connection_started", {
            provider: normalizeOnboardingAnalyticsProvider("intervals_icu"),
          });
          setDialogOpen(true);
        },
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
        onAction: () => {
          track("onboarding_provider_connection_started", {
            provider: normalizeOnboardingAnalyticsProvider("garmin"),
          });
          setGarminOpen(true);
        },
      }
    : null;

  const items = [
    ...(intervalsItem ? [intervalsItem] : []),
    ...(garminItem ? [garminItem] : []),
  ];

  const uploadSection = (
    <section
      data-testid="onboarding-upload-card"
      className="rounded-surface border border-border bg-muted/30 p-4"
    >
      <ImportMethodHeader
        icon={
          <HugeIcon
            icon={CloudUploadIcon}
            className="h-5 w-5 text-muted-foreground"
          />
        }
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
  );

  const platformsSection = platformsAvailable ? (
    <section className="rounded-surface border border-border bg-muted/30 p-4">
      <ImportMethodHeader
        icon={
          <HugeIcon
            icon={Link02Icon}
            className="h-5 w-5 text-muted-foreground"
          />
        }
        title={t("step5.platforms.title")}
        description={t("step5.platforms.description")}
      />
      {isMobile ? (
        <OnboardingProviderList items={items} />
      ) : (
        <ThirdPartyConnectionList
          items={items}
          layout="row"
          className="grid gap-2.5"
        />
      )}
    </section>
  ) : null;

  return (
    <StepShell onSkipDataSource={onSkipDataSource}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
        {platformsSection}
        {uploadSection}
      </div>
      {dialogOpen ? (
        <IntervalsIcuConnectionDialog
          open
          onOpenChange={setDialogOpen}
          returnUrl={getOnboardingOAuthReturnUrl("intervals_icu")}
          showDisconnect={false}
          handleOAuthResult={false}
          oauthEnabled={false}
        />
      ) : null}
      {garminOpen && garminAvailable ? (
        <PersonalConnectionDialog
          provider="garmin"
          open
          returnUrl={getOnboardingOAuthReturnUrl("garmin")}
          onOpenChange={setGarminOpen}
        />
      ) : null}
    </StepShell>
  );
}
