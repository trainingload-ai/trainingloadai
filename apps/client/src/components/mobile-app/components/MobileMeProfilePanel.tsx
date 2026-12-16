"use client";

import { sectionHeaderClassName } from "@/components/ui/section-header";

import { useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight01Icon } from "@hugeicons/core-free-icons";
import {
  formatSwimPoolShortLabel,
  parseSwimPoolLength,
  resolveUserDefaultSwimPool,
  type ResolvedUserDefaultSwimPool,
  type SwimPoolLengthUnit,
} from "@shared/swim-pool";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useUserSettingsQuery, type UserProfile, type UserSettings } from "@/api/settings";
import { SportType } from "@/api/activities";
import { useUpdateUserProfile, useUserProfile } from "@/hooks/useUserProfile";
import { isProfileMetric, useMobileProfileMetric } from "../hooks/use-mobile-profile-metric";
import { queryKeys } from "@/lib/query-keys";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { MobileGroupedList } from "./MobileGroupedList";
import { MobileSegmentedControl } from "./MobileSegmentedControl";
import { MobileFieldSheet } from "./MobileFieldSheet";
import { resolveLocalTodayDateKey } from "@/lib/linked-workout-metrics";
import { UserZonePreviewTable } from "@/app/[locale]/(main)/account/component/UserZonePreviewTable";
import {
  getCurrentHeartRateZoneModel,
  getCurrentPaceZoneModel,
  getCurrentPowerZoneModel,
  getHeartRateZoneModelOptions,
  getPowerZoneModelOptions,
  getPaceZoneModelOptions,
  getLoadSourceOptions,
  normalizeLoadSources,
} from "@/app/[locale]/(main)/account/component/user-profile-sport-fields-model";
import { toPaceSeconds } from "@/app/[locale]/(main)/account/component/user-profile-metric-model";
import {
  BirthDatePicker,
  ProfileMetricHistoryView,
  ProfileMetricInputFooter,
  ProfileNumberPicker,
  type NumericField,
  formatProfileNumber,
  getBodyMeasurementKind,
  validProfileNumber,
} from "./MobileProfilePickers";
import {
  LoadSourceChoice,
  ProfileChoice,
  SwimPoolChoice,
  SwimPoolHero,
  TimezoneChoice,
} from "./MobileProfileChoices";

type SportTab = "DEFAULT" | "RUN" | "CYCLING" | "SWIM";
type SwimPoolField = {
  key: "swimPoolLength";
  label: string;
  kind: "swimPool";
  resolved: ResolvedUserDefaultSwimPool;
  defaultTag: string;
};
type ProfileFieldConfig = NumericField | {
  key: keyof UserProfile;
  label: string;
  value?: string;
  kind: "date" | "text";
} | {
  key: keyof UserProfile;
  label: string;
  value?: string;
  kind: "single";
  options: readonly { value: string; label: string }[];
} | {
  key: "loadSources";
  label: string;
  kind: "multi";
  value: UserProfile["loadSources"];
  options: ReturnType<typeof getLoadSourceOptions>;
};
type FieldConfig = ProfileFieldConfig | SwimPoolField;
type OpenField = { field: FieldConfig; trigger: HTMLButtonElement };
type ProfileSport = SportType.UNKNOWN | SportType.CYCLING | SportType.RUN | SportType.SWIM;

function displayValue(field: FieldConfig, notSet: string) {
  if (field.kind === "swimPool") {
    const label = formatSwimPoolShortLabel(field.resolved.poolLength, field.resolved.poolLengthUnit);
    return field.resolved.isCustomConfigured ? label : `${label} · ${field.defaultTag}`;
  }
  if (field.kind === "multi") {
    if (!field.value?.length) return notSet;
    return field.value.map(item => field.options.find(option => option.value === item)?.label ?? item).join(" › ");
  }
  if (field.value == null || field.value === "") return notSet;
  if (field.kind === "number") return formatProfileNumber(field, field.value);
  if (field.kind === "single") return field.options.find(item => item.value === field.value)?.label ?? field.value;
  return field.value;
}

function SwimPoolEditor({ field, trigger, onClose }: {
  field: SwimPoolField;
  trigger: HTMLButtonElement;
  onClose: () => void;
}) {
  const t = useTranslations("UserProfile");
  const queryClient = useQueryClient();
  const updateSwimPoolSettings = useStore((state) => state.updateSwimPoolSettings);
  const [length, setLength] = useState(String(field.resolved.poolLength));
  const [unit, setUnit] = useState<SwimPoolLengthUnit>(field.resolved.poolLengthUnit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const parsed = parseSwimPoolLength(length);
  const save = async () => {
    if (parsed === null || saving) return;
    setSaving(true);
    setError(undefined);
    try {
      await updateSwimPoolSettings(parsed, unit);
      queryClient.setQueryData<UserSettings>(queryKeys.user.settings(), (prev) => ({
        ...(prev ?? {}),
        SWIM_POOL_LENGTH: String(parsed),
        SWIM_POOL_LENGTH_UNIT: unit,
      }));
      toast.success(t("fields.swimPoolLength.saved"));
      onClose();
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : t("fields.swimPoolLength.saveFailed");
      setError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <MobileFieldSheet
      title={field.label}
      trigger={trigger}
      onCancel={onClose}
      onSave={() => void save()}
      valid={parsed !== null}
      pending={saving}
      error={error}
      footerContent={
        <SwimPoolChoice
          length={length}
          unit={unit}
          disabled={saving}
          onLengthChange={setLength}
          onUnitChange={setUnit}
        />
      }
    >
      <SwimPoolHero
        length={length}
        fallbackLength={field.resolved.poolLength}
        unit={unit}
      />
    </MobileFieldSheet>
  );
}

function ProfileEditor({ field, trigger, sport, timezone, onClose }: {
  field: ProfileFieldConfig;
  trigger: HTMLButtonElement;
  sport: ProfileSport;
  timezone?: string;
  onClose: () => void;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const t = useTranslations("UserProfile");
  const [page, setPage] = useState<"edit" | "history">("edit");
  const measurementKind = field.kind === "number" ? getBodyMeasurementKind(field.key) : undefined;
  const [draft, setDraft] = useState(() => {
    if (field.kind === "multi") return "";
    if (field.value != null && field.value !== "") return String(field.value);
    if (measurementKind === "weight") return "70";
    if (measurementKind === "height") return "175";
    return "";
  });
  const [sources, setSources] = useState(() => normalizeLoadSources(field.kind === "multi" ? field.value ?? [] : []));
  const metric = useMobileProfileMetric(sport, timezone);
  const update = useUpdateUserProfile();
  const pending = update.isPending || metric.isPending;
  const today = resolveLocalTodayDateKey(timezone);
  const hasHistory =
    field.kind === "number" && (isProfileMetric(field.key) || Boolean(measurementKind));
  const valid = field.kind === "multi" || (field.kind === "number" ? validProfileNumber(field, draft) :
    Boolean(draft) && (field.kind !== "date" || draft <= today));
  const save = () => {
    if (isProfileMetric(field.key)) {
      metric.mutate({ key: field.key, value: draft }, { onSuccess: onClose });
    } else {
      const value = field.kind === "multi" ? sources : field.kind === "number" ? Number(draft) : draft;
      update.mutate({ [field.key]: value }, { onSuccess: onClose });
    }
  };
  const historyLabel = zh ? "历史记录" : "History";
  const todayFooter = zh ? "将作为今日生效值保存" : "Saved as today's effective value";
  const currentSingleDisplay =
    field.kind === "single"
      ? (field.options.find((item) => item.value === field.value)?.label ?? "—")
      : undefined;

  return (
    <MobileFieldSheet
      title={page === "history" ? historyLabel : field.label}
      trigger={trigger}
      onBack={page === "history" ? () => setPage("edit") : undefined}
      backLabel={zh ? "返回" : "Back"}
      onCancel={onClose}
      onSave={save}
      showSave={page === "edit"}
      valid={valid}
      pending={pending}
      error={(metric.error ?? update.error)?.message}
      footerContent={
        page === "edit" && field.kind === "number" && !measurementKind ? (
          <ProfileMetricInputFooter
            field={field}
            value={draft}
            disabled={pending}
            footnote={todayFooter}
            onChange={setDraft}
          />
        ) : undefined
      }
      secondaryAction={
        page === "edit" && hasHistory
          ? {
              label: historyLabel,
              disabled: pending,
              onPress: () => setPage("history"),
            }
          : undefined
      }
    >
      {page === "history" && field.kind === "number" ? (
        <ProfileMetricHistoryView field={field} sport={sport} />
      ) : (
        <>
          {field.kind === "multi" && <LoadSourceChoice value={sources} onChange={setSources} />}
          {field.kind === "single" && (
            <ProfileChoice
              label={field.label}
              options={field.options}
              value={draft}
              onChange={setDraft}
              currentValue={field.key === "heartRateZoneModel" ? undefined : currentSingleDisplay}
              currentCaption={t("fitnessMetricDialog.sections.active")}
            />
          )}
          {field.key === "heartRateZoneModel" && (
            <UserZonePreviewTable sport={sport} zoneType="HEART_RATE" model={getCurrentHeartRateZoneModel(draft)} />
          )}
          {field.kind === "number" && (
            <ProfileNumberPicker field={field} sport={sport} value={draft} onChange={setDraft} />
          )}
          {field.kind === "date" && (
            <BirthDatePicker
              label={field.label}
              savedValue={field.value}
              today={today}
              value={draft}
              onChange={setDraft}
            />
          )}
          {field.kind === "text" && (
            <TimezoneChoice label={field.label} value={draft} onChange={setDraft} />
          )}
        </>
      )}
    </MobileFieldSheet>
  );
}

function ProfileSection({ title, fields, notSet, onOpen }: { title: string; fields: FieldConfig[]; notSet: string; onOpen: (field: OpenField) => void }) {
  if (!fields.length) return null;
  return (
    <section>
      <header className={`${sectionHeaderClassName} px-1`}>
        <h2 className="text-mobile-caption font-medium text-muted-foreground">{title}</h2>
      </header>
      <MobileGroupedList>
        {fields.map((field) => {
          const value = displayValue(field, notSet);
          return (
            <button
              key={field.key}
              type="button"
              aria-haspopup="dialog" onClick={event => onOpen({field,trigger:event.currentTarget})}
              className="flex min-h-[50px] w-full items-center gap-3 px-4 text-left active:bg-muted/65"
            >
              <span className="min-w-0 flex-1 truncate text-mobile-subtitle">{field.label}</span>
              <span
                className={cn(
                  "max-w-[52%] truncate text-right text-mobile-body",
                  value === notSet ? "text-muted-foreground/70" : "text-muted-foreground",
                )}
              >
                {value}
              </span>
              <HugeIcon icon={ArrowRight01Icon} className="size-[13px] shrink-0 text-muted-foreground/45" />
            </button>
          );
        })}
      </MobileGroupedList>
    </section>
  );
}

export function MobileProfilePanel() {
  const locale = useLocale();
  const t = useTranslations("UserProfile");
  const [sport, setSport] = useState<SportTab>("DEFAULT");
  const [editing, setEditing] = useState<OpenField | null>(null);
  const sportType = sport === "DEFAULT" ? SportType.UNKNOWN : SportType[sport];
  const profileQuery = useUserProfile(sport === "DEFAULT" ? undefined : sportType);
  const profile = profileQuery.data ?? {};
  const systemUnit = useStore((state) => state.systemUnit);
  const swimPoolLength = useStore((state) => state.swimPoolLength);
  const swimPoolLengthUnit = useStore((state) => state.swimPoolLengthUnit);
  const settingsQuery = useUserSettingsQuery({ enabled: sport === "SWIM" });
  const resolvedSwimPool = useMemo(
    () =>
      resolveUserDefaultSwimPool({
        swimPoolLength: swimPoolLength ?? settingsQuery.data?.SWIM_POOL_LENGTH,
        swimPoolLengthUnit:
          swimPoolLengthUnit ?? settingsQuery.data?.SWIM_POOL_LENGTH_UNIT,
        unitSystem:
          swimPoolLength != null
            ? systemUnit
            : (settingsQuery.data?.UNIT_SYSTEM ?? systemUnit),
      }),
    [swimPoolLength, swimPoolLengthUnit, systemUnit, settingsQuery.data],
  );
  const zh = locale === "zh" || locale === "zh-hant";
  const labels = {
    hint: zh ? "管理基础资料、区间模型与负荷来源优先级。" : "Manage basic profile data, zone models, and load-source priority.",
    basic: zh ? "基础信息" : "Basic information",
    heart: zh ? "心率" : "Heart rate",
    power: zh ? "功率" : "Power",
    pace: zh ? "配速" : "Pace",
    models: zh ? "模型与负荷" : "Models and load",
    notSet: zh ? "未设置" : "Not set",
  };

  const option = (key: string, value: string) => t(`fields.${key}.options.${value}`);
  const fieldGroups = useMemo(() => {
    const normalizedBirthDate =
      typeof profile.birthDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(profile.birthDate)
        ? profile.birthDate.slice(0, 10)
        : undefined;
    const normalizedGender =
      typeof profile.gender === "string" ? profile.gender.toLowerCase() : undefined;
    const basic: FieldConfig[] = sport === "DEFAULT" ? [
      { key: "weight", label: t("fields.weight.label"), value: profile.weight, kind: "number", unit: "kg", min: 20, max: 300, step: 0.1 },
      { key: "height", label: t("fields.height.label"), value: profile.height, kind: "number", unit: "cm", min: 50, max: 260, step: 0.1 },
      { key: "birthDate", label: t("fields.birthDate.label"), value: normalizedBirthDate, kind: "date" },
      { key: "gender", label: t("fields.gender.label"), value: normalizedGender, kind: "single", options: ["male", "female", "other"].map((value) => ({ value, label: option("gender", value) })) },
      { key: "timezone", label: t("fields.timezone.label"), value: profile.timezone, kind: "text" },
    ] : [];
    const heart: FieldConfig[] = [
      { key: "maxHeartRate", label: t("fields.maxHeartRate.label"), value: profile.maxHeartRate, kind: "number", unit: "bpm", min: 80, max: 240 },
      { key: "restingHeartRate", label: t("fields.restingHeartRate.label"), value: profile.restingHeartRate, kind: "number", unit: "bpm", min: 25, max: 120 },
      { key: "lthr", label: t("fields.lactateThresholdHeartRate.label"), value: profile.lthr, kind: "number", unit: "bpm", min: 70, max: 230 },
    ];
    const power: FieldConfig[] = sport === "RUN" || sport === "CYCLING" ? [
      { key: "ftp", label: "FTP", value: profile.ftp, kind: "number", unit: "W", min: 30, max: 2000 },
      { key: "cp", label: "CP", value: profile.cp, kind: "number", unit: "W", min: 30, max: 2000 },
      { key: "wPrime", label: "W′", value: profile.wPrime, kind: "number", unit: "J", min: 500, max: 100000 },
      { key: "Pmax", label: "Pmax", value: profile.Pmax, kind: "number", unit: "W", min: 50, max: 3000 },
    ] : [];
    // The composed profile returns m/s. The history API accepts pace seconds.
    const distance = sport === "SWIM" ? 100 : 1000;
    const unit = sport === "SWIM" ? "/100m" : "/km";
    const pace: FieldConfig[] = sport === "RUN" || sport === "SWIM" ? (["cs", "tp"] as const).map(key => ({
      key, label: `${key.toUpperCase()} ${unit}`, value: toPaceSeconds(profile[key], distance), kind: "number", unit,
      min: Math.ceil(distance / (sport === "SWIM" ? 3 : 12)), max: Math.floor(distance / 0.3),
    })) : [];
    const models: FieldConfig[] = [
      { key: "heartRateZoneModel", label: t("fields.heartRateZoneModel.label"), value: getCurrentHeartRateZoneModel(profile.heartRateZoneModel), kind: "single", options: getHeartRateZoneModelOptions(t) },
    ];
    if (sport !== "SWIM") models.push({ key: "powerZoneModel", label: t("fields.powerZoneModel.label"), value: getCurrentPowerZoneModel(profile.powerZoneModel), kind: "single", options: getPowerZoneModelOptions(t) });
    if (sport !== "CYCLING") models.push({ key: "paceZoneModel", label: t("fields.paceZoneModel.label"), value: getCurrentPaceZoneModel(profile.paceZoneModel), kind: "single", options: getPaceZoneModelOptions(t) });
    if (sport === "RUN") models.push({ key: "vo2maxCorrectionFactor", label: t("fields.vo2maxCorrectionFactor.label"), value: profile.vo2maxCorrectionFactor ?? 1, kind: "number", unit: "×", min: 0.01, max: 1.2, step: 0.01 });
    if (sport === "SWIM") {
      models.push({
        key: "swimPoolLength",
        label: t("fields.swimPoolLength.label"),
        kind: "swimPool",
        resolved: resolvedSwimPool,
        defaultTag: t("fields.swimPoolLength.defaultTag"),
      });
    }
    models.push({ key: "loadSources", label: t("fields.loadSources.label"), value: profile.loadSources, kind: "multi", options: getLoadSourceOptions(t) });
    return { basic, heart, power, pace, models };
  }, [profile, resolvedSwimPool, sport, t]);

  if (profileQuery.isLoading) {
    return <div className="mx-4 h-[420px] animate-pulse rounded-surface bg-muted" />;
  }
  if (profileQuery.isError) {
    return <button type="button" onClick={() => void profileQuery.refetch()} className="min-h-[260px] w-full px-6 text-mobile-body text-destructive">{t("loadError")}</button>;
  }

  return (
    <>
      <div>
        <div className="space-y-4">
        <p className="px-1 text-mobile-caption text-muted-foreground">{labels.hint}</p>
        <MobileSegmentedControl<SportTab>
          label={t("title")}
          value={sport}
          onChange={setSport}
          options={(["DEFAULT", "RUN", "CYCLING", "SWIM"] as const).map((value) => ({
            value,
            label: t(`tabs.${value.toLowerCase()}`),
          }))}
        />
        </div>
        <div>
          <ProfileSection title={labels.basic} fields={fieldGroups.basic} notSet={labels.notSet} onOpen={setEditing} />
          <ProfileSection title={labels.heart} fields={fieldGroups.heart} notSet={labels.notSet} onOpen={setEditing} />
          <ProfileSection title={labels.power} fields={fieldGroups.power} notSet={labels.notSet} onOpen={setEditing} />
          <ProfileSection title={labels.pace} fields={fieldGroups.pace} notSet={labels.notSet} onOpen={setEditing} />
          <ProfileSection title={labels.models} fields={fieldGroups.models} notSet={labels.notSet} onOpen={setEditing} />
        </div>
      </div>

      {editing ? (
        editing.field.kind === "swimPool" ? (
          <SwimPoolEditor field={editing.field} trigger={editing.trigger} onClose={() => setEditing(null)} />
        ) : (
          <ProfileEditor field={editing.field} trigger={editing.trigger} sport={sportType} timezone={profile.timezone} onClose={() => setEditing(null)} />
        )
      ) : null}
    </>
  );
}
