"use client";

import { useId, useMemo } from "react";
import { CancelCircleIcon } from "@hugeicons/core-free-icons";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import type { SportType } from "@/api/activities";
import {
  BodyMetricTypes,
  getUserEstimatedFitnessMetric,
  getUserFitnessMetricEffectiveHistory,
  type BodyMetricType,
  type UserFitnessMetricType,
  type UserProfile,
} from "@/api/settings";
import { HugeIcon } from "@/components/ui/huge-icon";
import { WheelColumn } from "@/components/ui/wheel-column";
import { useUserBodyMetrics } from "@/hooks/useUserProfile";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { formatPaceSeconds } from "@/app/[locale]/(main)/account/component/user-profile-metric-model";
import { fitnessMetrics } from "../hooks/use-mobile-profile-metric";
import { MobileBodyMeasurementRuler, type BodyMeasurementKind } from "./MobileBodyMeasurementRuler";

export type NumericField = {
  kind: "number";
  key: keyof UserProfile;
  label: string;
  value?: number;
  unit: string;
  min: number;
  max: number;
  step?: number;
};

type PickerProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

function range(min: number, max: number, step = 1) {
  return Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step);
}

const pad = (value: number) => String(value).padStart(2, "0");

export function isPaceField(field: NumericField) {
  return field.key === "cs" || field.key === "tp";
}

export function getBodyMeasurementKind(key: keyof UserProfile): BodyMeasurementKind | undefined {
  if (key === "height") return "height";
  if (key === "weight") return "weight";
  return undefined;
}

export function formatProfileNumber(field: NumericField, value: number) {
  const formatted = isPaceField(field)
    ? formatPaceSeconds(value)
    : field.step === 0.01
      ? value.toFixed(2)
      : String(value);
  return `${formatted} ${field.unit}`;
}

export function validProfileNumber(field: NumericField, draft: string) {
  const trimmed = draft.trim();
  if (!trimmed) return false;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < field.min || value > field.max) {
    return false;
  }
  const precisionStep = field.step === 0.1 ? 0.01 : (field.step ?? 1);
  const steps = value / precisionStep;
  return Math.abs(steps - Math.round(steps)) < 1e-7;
}

function parseIsoDateParts(raw: string, fallback: [number, number, number]): [number, number, number] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return fallback;
  const [y, m, d] = raw.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return fallback;
  if (m < 1 || m > 12 || d < 1 || d > 31) return fallback;
  return [y, m, d];
}

export function ProfileSheetCurrentValue({
  value,
  detail,
  caption,
}: {
  value: string;
  detail?: string;
  caption?: string;
}) {
  const empty = !value || value === "—";
  return (
    <div className="flex flex-col items-center gap-2 py-6 text-center">
      <p
        className={cn(
          "text-display font-semibold tabular-nums",
          empty ? "text-muted-foreground" : "text-foreground",
        )}
      >
        {value || "—"}
      </p>
      {detail ? <p className="text-mobile-body text-muted-foreground">{detail}</p> : null}
      {caption ? <p className="text-mobile-caption text-muted-foreground">{caption}</p> : null}
    </div>
  );
}

export function ProfileSheetHero({
  value,
  unit,
  caption,
}: {
  value: string;
  unit?: string;
  caption?: string | null;
}) {
  const empty = !value || value === "—";
  return (
    <div className="flex flex-col items-center py-6 text-center">
      <div className="flex max-w-full items-end justify-center gap-2">
        <span
          className={cn(
            "font-semibold tabular-nums",
            empty ? "text-muted-foreground" : "text-foreground",
          )}
          style={{ fontSize: 64, lineHeight: "72px" }}
        >
          {empty ? "—" : value}
        </span>
        {unit && !empty ? (
          <span className="mb-2 text-xl text-muted-foreground">{unit}</span>
        ) : null}
      </div>
      {caption ? (
        <p className="mt-2 text-mobile-caption text-muted-foreground">{caption}</p>
      ) : null}
    </div>
  );
}

/** Mirrors apps/mobile BaseMetricField BIRTHDAY: centered current value + rounded 3-column wheel card. */
export function BirthDatePicker({
  label,
  value,
  savedValue,
  onChange,
  today,
}: PickerProps & { savedValue?: string; today: string }) {
  const tProfile = useTranslations("UserProfile");
  const t = useTranslations("CalendarSettings.view");
  const [currentYear, currentMonth, currentDay] = today.split("-").map(Number);
  const fallback: [number, number, number] = [currentYear - 30, 1, 1];
  const [year, month, day] = parseIsoDateParts(value, fallback);
  const monthLimit = (y: number) => (y === currentYear ? currentMonth : 12);
  const dayLimit = (y: number, m: number) =>
    y === currentYear && m === currentMonth ? currentDay : new Date(y, m, 0).getDate();
  const clampedMonth = Math.min(month, monthLimit(year));
  const clampedDay = Math.min(day, dayLimit(year, clampedMonth));
  const choose = (y: number, m: number, d: number) => {
    const mm = Math.min(m, monthLimit(y));
    onChange(`${y}-${pad(mm)}-${pad(Math.min(d, dayLimit(y, mm)))}`);
  };

  return (
    <div className="flex flex-1 flex-col gap-4">
      <ProfileSheetCurrentValue
        value={value || savedValue || "—"}
        caption={tProfile("fitnessMetricDialog.sections.active")}
      />
      <div className="mt-auto overflow-hidden rounded-surface bg-card px-2 py-1" aria-label={label}>
        <div className="flex items-center gap-2">
          <WheelColumn
            label={t("year")}
            value={year}
            options={range(Math.min(1900, year), currentYear)}
            onChange={(y) => choose(y, clampedMonth, clampedDay)}
          />
          <WheelColumn
            key={monthLimit(year)}
            label={t("month")}
            value={clampedMonth}
            options={range(1, monthLimit(year))}
            format={pad}
            onChange={(m) => choose(year, m, clampedDay)}
          />
          <WheelColumn
            key={dayLimit(year, clampedMonth)}
            label={t("day")}
            value={clampedDay}
            options={range(1, dayLimit(year, clampedMonth))}
            format={pad}
            onChange={(d) => choose(year, clampedMonth, d)}
          />
        </div>
      </div>
    </div>
  );
}

/** Mirrors apps/mobile ProfileSheetValueInputRow anchored in the sheet footer. */
export function ProfileMetricInputFooter({
  field,
  value,
  onChange,
  disabled,
  footnote,
}: {
  field: NumericField;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  footnote: string;
}) {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const id = useId();
  const unit = isPaceField(field) ? "s" : field.unit;
  const step = field.step ?? 1;
  const valid = validProfileNumber(field, value);
  const showInvalid = Boolean(value.trim() && !valid);

  return (
    <div className="space-y-2 pb-1">
      <div className="flex min-h-[50px] items-center rounded-surface bg-muted px-4">
        <input
          aria-label={field.label}
          aria-describedby={id}
          aria-invalid={showInvalid}
          disabled={disabled}
          type="number"
          inputMode={step < 1 ? "decimal" : "numeric"}
          required
          min={field.min}
          max={field.max}
          step={step === 0.1 ? "0.01" : step}
          placeholder={field.value != null ? String(field.value) : `${field.min}–${field.max}`}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-base tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none disabled:opacity-50"
        />
        <span className="ml-2 shrink-0 text-base text-muted-foreground">{unit}</span>
        {value ? (
          <button
            type="button"
            disabled={disabled}
            aria-label={zh ? "清除" : "Clear"}
            onClick={() => onChange("")}
            className="ml-2 grid size-8 shrink-0 place-items-center text-muted-foreground active:opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <HugeIcon icon={CancelCircleIcon} className="size-[18px]" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <p
        id={id}
        className={cn(
          "px-1 text-mobile-caption",
          showInvalid ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {showInvalid ? `${field.min}–${field.max} ${unit}` : footnote}
      </p>
    </div>
  );
}

function MetricEstimateSection({
  field,
  sport,
  type,
  onApply,
}: {
  field: NumericField;
  sport: SportType;
  type: UserFitnessMetricType;
  onApply: (n: number) => void;
}) {
  const t = useTranslations("UserProfile");
  const zh = useLocale().startsWith("zh");
  const estimate = useQuery({
    queryKey: queryKeys.user.fitnessMetricDialog(type, sport),
    queryFn: () => getUserEstimatedFitnessMetric(type, sport),
    refetchOnWindowFocus: false,
  });
  const rawEstimated = estimate.data;
  const estimated = rawEstimated != null && rawEstimated !== "" ? Number(rawEstimated) : Number.NaN;
  const hasEstimated = Number.isFinite(estimated) && validProfileNumber(field, String(estimated));

  if (!hasEstimated && !estimate.isError) return null;

  return (
    <section className="space-y-2">
      <h3 className="px-1 text-mobile-caption font-medium text-muted-foreground">
        {t("fitnessMetricDialog.sections.proposed")}
      </h3>
      <div className="flex min-h-[54px] items-center gap-3 rounded-surface bg-card px-4">
        <span className="min-w-0 flex-1 truncate text-mobile-body text-muted-foreground">
          {zh ? "基于近期训练数据" : "Based on recent training data"}
        </span>
        {estimate.isError ? (
          <button
            type="button"
            onClick={() => void estimate.refetch()}
            className="h-9 rounded-control bg-secondary px-3 text-mobile-control font-medium text-secondary-foreground active:opacity-75"
          >
            {t("zonePreview.retry")}
          </button>
        ) : (
          <>
            <span className="shrink-0 text-mobile-headline tabular-nums text-muted-foreground">
              {formatProfileNumber(field, estimated)}
            </span>
            <button
              type="button"
              onClick={() => onApply(estimated)}
              className="h-9 min-w-16 shrink-0 rounded-control bg-secondary px-3 text-mobile-control font-medium text-secondary-foreground active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("fitnessMetricDialog.actions.apply")}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/** Mirrors apps/mobile MetricValueSheet: BodyMeasurementEditor for height/weight, Hero + Estimate for physiological metrics. */
export function ProfileNumberPicker({
  field,
  sport,
  value,
  onChange,
}: Omit<PickerProps, "label"> & { field: NumericField; sport: SportType }) {
  const t = useTranslations("UserProfile");
  const zh = useLocale().startsWith("zh");
  const measurementKind = getBodyMeasurementKind(field.key);
  const type = fitnessMetrics[field.key];
  const todayFooter = zh ? "将作为今日生效值保存" : "Saved as today's effective value";

  if (measurementKind) {
    return (
      <MobileBodyMeasurementRuler
        kind={measurementKind}
        label={field.label}
        unit={field.unit}
        min={field.min}
        max={field.max}
        value={value}
        currentValue={field.value}
        currentLabel={t("fitnessMetricDialog.sections.active")}
        todayFooter={todayFooter}
        onChange={onChange}
      />
    );
  }

  const valid = validProfileNumber(field, value);
  const numericDraft = valid ? Number(value) : field.value;
  const heroValue =
    numericDraft == null
      ? "—"
      : isPaceField(field)
        ? formatPaceSeconds(numericDraft)
        : field.step === 0.01
          ? numericDraft.toFixed(2)
          : String(numericDraft);

  return (
    <div className="flex flex-1 flex-col justify-center gap-6">
      <ProfileSheetHero
        value={heroValue}
        unit={field.unit}
        caption={t("fitnessMetricDialog.sections.active")}
      />
      {type ? (
        <MetricEstimateSection
          field={field}
          sport={sport}
          type={type}
          onApply={(next) => onChange(String(next))}
        />
      ) : null}
    </div>
  );
}

/** Mirrors apps/mobile MetricHistoryPage inside the same ProfileSheet navigation stack. */
export function ProfileMetricHistoryView({
  field,
  sport,
}: {
  field: NumericField;
  sport: SportType;
}) {
  const t = useTranslations("UserProfile");
  const fitnessType = fitnessMetrics[field.key];
  const bodyType: BodyMetricType | undefined =
    field.key === "weight"
      ? BodyMetricTypes.WEIGHT
      : field.key === "height"
        ? BodyMetricTypes.HEIGHT
        : undefined;

  const fitnessHistory = useQuery({
    queryKey: fitnessType
      ? queryKeys.user.fitnessMetricEffectiveHistory(fitnessType, sport)
      : ["mobile-profile-history-disabled", field.key],
    queryFn: () => getUserFitnessMetricEffectiveHistory(fitnessType!, sport),
    enabled: Boolean(fitnessType),
    refetchOnWindowFocus: false,
  });

  const bodyHistory = useUserBodyMetrics(bodyType ?? BodyMetricTypes.WEIGHT, Boolean(bodyType));

  const rows = useMemo(() => {
    if (fitnessType) {
      return [...(fitnessHistory.data ?? [])]
        .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
        .map((row) => ({
          id: String(row.id ?? row.effectiveDate),
          date: row.effectiveDate,
          display: formatProfileNumber(field, row.value),
        }));
    }
    if (bodyType) {
      return [...(bodyHistory.data ?? [])]
        .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))
        .map((row) => {
          const parsed = Number(row.value);
          return {
            id: `${row.effectiveDate}-${row.value}`,
            date: row.effectiveDate,
            display: Number.isFinite(parsed) ? formatProfileNumber(field, parsed) : `${row.value} ${field.unit}`,
          };
        });
    }
    return [];
  }, [bodyHistory.data, bodyType, field, fitnessHistory.data, fitnessType]);

  const isLoading = fitnessType ? fitnessHistory.isPending : bodyHistory.isPending;
  const isError = fitnessType ? fitnessHistory.isError : bodyHistory.isError;
  const retry = () => {
    if (fitnessType) void fitnessHistory.refetch();
    else if (bodyType) void bodyHistory.refetch();
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[160px] items-center justify-center rounded-surface bg-card px-4 text-mobile-body text-muted-foreground">
        {t("loading")}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-surface bg-card px-4">
        <button
          type="button"
          onClick={retry}
          className="h-10 rounded-control bg-secondary px-4 text-mobile-control font-medium text-secondary-foreground"
        >
          {t("zonePreview.retry")}
        </button>
      </div>
    );
  }
  if (!rows.length) {
    return (
      <div className="flex min-h-[140px] items-center justify-center rounded-surface bg-card px-4 text-mobile-body text-muted-foreground">
        {t("empty")}
      </div>
    );
  }

  return (
    <ul className="divide-y divide-divider overflow-hidden rounded-surface bg-card">
      {rows.map((row) => (
        <li key={row.id} className="flex min-h-[52px] items-center justify-between gap-3 px-4">
          <time className="text-mobile-subtitle tabular-nums text-foreground">{row.date}</time>
          <span className="text-mobile-subtitle tabular-nums text-muted-foreground">{row.display}</span>
        </li>
      ))}
    </ul>
  );
}
