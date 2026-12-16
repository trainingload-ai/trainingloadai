"use client";

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import type { SportType } from "@/api/activities";
import { getUserEstimatedFitnessMetric, getUserFitnessMetricEffectiveHistory, type UserFitnessMetricType, type UserProfile } from "@/api/settings";
import { WheelColumn } from "@/components/ui/wheel-column";
import { queryKeys } from "@/lib/query-keys";
import { formatPaceSeconds } from "@/app/[locale]/(main)/account/component/user-profile-metric-model";
import { fitnessMetrics } from "../hooks/use-mobile-profile-metric";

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
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function isPace(field: NumericField) {
  return field.key === "cs" || field.key === "tp";
}

export function formatProfileNumber(field: NumericField, value: number) {
  const formatted = isPace(field)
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

function ManualToggle({ manual, onToggle }: { manual: boolean; onToggle: () => void }) {
  const t = useTranslations("UserProfile");
  const zh = useLocale().startsWith("zh");
  return (
    <button
      type="button"
      className="min-h-11 rounded-control px-3 text-mobile-body font-medium active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onToggle}
    >
      {manual ? (zh ? "使用滚轮" : "Use wheel") : t("fitnessMetricDialog.manualInput")}
    </button>
  );
}

function parseIsoDateParts(raw: string, fallback: [number, number, number]): [number, number, number] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return fallback;
  const [y, m, d] = raw.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return fallback;
  if (m < 1 || m > 12 || d < 1 || d > 31) return fallback;
  return [y, m, d];
}

export function BirthDatePicker({ label, value, savedValue, onChange, today }: PickerProps & { savedValue?: string; today: string }) {
  const [manual, setManual] = useState(false);
  const tProfile = useTranslations("UserProfile");
  const t = useTranslations("CalendarSettings.view");
  const [currentYear, currentMonth, currentDay] = today.split("-").map(Number);
  const fallback: [number, number, number] = [currentYear - 30, 1, 1];
  const [year, month, day] = parseIsoDateParts(value, fallback);
  const monthLimit = (y: number) => y === currentYear ? currentMonth : 12;
  const dayLimit = (y: number, m: number) => y === currentYear && m === currentMonth ? currentDay : new Date(y, m, 0).getDate();
  const clampedMonth = Math.min(month, monthLimit(year));
  const clampedDay = Math.min(day, dayLimit(year, clampedMonth));
  const formattedSelection = `${year}-${pad(clampedMonth)}-${pad(clampedDay)}`;
  const choose = (y: number, m: number, d: number) => {
    const mm = Math.min(m, monthLimit(y));
    onChange(`${y}-${pad(mm)}-${pad(Math.min(d, dayLimit(y, mm)))}`);
  };
  return (
    <div className="rounded-surface bg-card px-3 pb-2 text-center">
      <div className="flex min-h-12 items-center justify-between gap-2 text-mobile-body">
        <span className="text-muted-foreground">{tProfile("fitnessMetricDialog.sections.active")}</span>
        <span className="tabular-nums">{savedValue || "—"}</span>
        <ManualToggle manual={manual} onToggle={() => setManual(!manual)} />
      </div>
      {manual ? (
        <div className="rounded-control bg-muted px-3">
          <input type="date" required aria-label={label} value={value} max={today} onChange={event => onChange(event.target.value)} className="h-12 w-full bg-transparent text-base tabular-nums focus-visible:outline-none" />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <WheelColumn label={t("year")} value={year} options={range(Math.min(1900, year), currentYear)} onChange={y => choose(y, clampedMonth, clampedDay)} />
            <WheelColumn key={monthLimit(year)} label={t("month")} value={clampedMonth} options={range(1, monthLimit(year))} format={pad} onChange={m => choose(year, m, clampedDay)} />
            <WheelColumn key={dayLimit(year, clampedMonth)} label={t("day")} value={clampedDay} options={range(1, dayLimit(year, clampedMonth))} format={pad} onChange={d => choose(year, clampedMonth, d)} />
          </div>
          <button
            type="button"
            disabled={Boolean(value)}
            onClick={() => onChange(formattedSelection)}
            className="min-h-11 rounded-control px-3 text-mobile-headline font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {!value && <span className="mr-1 text-mobile-body">{tProfile("fitnessMetricDialog.actions.apply")}</span>}
            {formattedSelection}
          </button>
        </>
      )}
    </div>
  );
}

function NumberWheels({ field, value, onChange }: { field: NumericField; value: number; onChange: (n: number) => void }) {
  const { min, max, label, step } = field;
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  if (isPace(field)) {
    const minutes = Math.floor(value / 60);
    const firstSecond = Math.max(0, min - minutes * 60);
    const lastSecond = Math.min(59, max - minutes * 60);
    return (
      <>
        <WheelColumn label={zh ? "分钟" : "Minutes"} value={minutes} options={range(Math.floor(min / 60), Math.floor(max / 60))} format={pad} onChange={n => onChange(n * 60 + value % 60)} />
        <span aria-hidden>:</span>
        <WheelColumn key={`${firstSecond}-${lastSecond}`} label={zh ? "秒" : "Seconds"} value={value % 60} options={range(firstSecond, lastSecond)} format={pad} onChange={n => onChange(minutes * 60 + n)} />
      </>
    );
  }
  if (step === 0.1) {
    const whole = Math.floor(value);
    const tenth = Math.round(value * 10) % 10;
    return (
      <>
        <WheelColumn label={label} value={whole} options={range(min, max)} onChange={n => onChange(n + tenth / 10)} />
        <span aria-hidden>.</span>
        <WheelColumn key={String(whole === max)} label={zh ? "十分位" : "Tenths"} value={tenth} options={range(0, whole === max ? 0 : 9)} onChange={n => onChange(whole + n / 10)} />
      </>
    );
  }
  if (step === 0.01) {
    return <WheelColumn label={label} options={range(Math.round(min * 100), Math.round(max * 100))} value={Math.round(value * 100)} format={n => (n / 100).toFixed(2)} onChange={n => onChange(n / 100)} />;
  }
  // Keep power wheels short. Fine adjustments retain the ones digit across 10 W jumps.
  if (field.unit === "W") {
    const offset = value % 10;
    return <WheelColumn key={offset} label={label} options={range(min + offset, max, 10)} value={value} onChange={onChange} />;
  }
  return <WheelColumn label={label} options={range(min, max)} value={value} onChange={onChange} />;
}

function MetricContext({ field, sport, type, onApply }: {
  field: NumericField; sport: SportType; type: UserFitnessMetricType; onApply: (n: number) => void;
}) {
  const t = useTranslations("UserProfile");
  const locale = useLocale();
  const estimate = useQuery({
    queryKey: queryKeys.user.fitnessMetricDialog(type, sport),
    queryFn: () => getUserEstimatedFitnessMetric(type, sport),
    refetchOnWindowFocus: false,
  });
  const history = useQuery({
    queryKey: queryKeys.user.fitnessMetricEffectiveHistory(type, sport),
    queryFn: () => getUserFitnessMetricEffectiveHistory(type, sport),
    refetchOnWindowFocus: false,
  });
  const rows = useMemo(() => [...(history.data ?? [])].sort((a,b) => b.effectiveDate.localeCompare(a.effectiveDate)), [history.data]);
  const rawEstimated = estimate.data;
  const estimated = rawEstimated != null && rawEstimated !== "" ? Number(rawEstimated) : Number.NaN;
  const hasEstimated = Number.isFinite(estimated) && validProfileNumber(field, String(estimated));
  return (
    <div className="rounded-surface bg-card px-4 text-mobile-body tabular-nums">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <span className="text-muted-foreground">{t("fitnessMetricDialog.sections.proposed")}</span>
        {estimate.isError ? (
          <button type="button" className="min-h-11 rounded-control px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void estimate.refetch()}>
            {t("zonePreview.retry")}
          </button>
        ) : hasEstimated ? (
          <button type="button" className="flex min-h-11 items-center gap-3 rounded-control px-2 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onApply(estimated)}>
            <span>{formatProfileNumber(field, estimated)}</span>
            <span className="font-medium">{t("fitnessMetricDialog.actions.apply")}</span>
          </button>
        ) : estimate.isPending ? t("loading") : "—"}
      </div>
      <details>
        <summary className="cursor-pointer py-3">{locale.startsWith("zh") ? "历史记录" : "History"} ({rows.length})</summary>
        {history.isError ? (
          <button type="button" className="min-h-11 rounded-control px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => void history.refetch()}>
            {t("zonePreview.retry")}
          </button>
        ) : history.isPending ? t("loading") : !rows.length ? t("empty") : (
          <ul>
            {rows.map(row => (
              <li key={row.id} className="flex min-h-11 items-center justify-between gap-2">
                <time className="text-muted-foreground">{row.effectiveDate}</time>
                <span>{formatProfileNumber(field, row.value)}</span>
              </li>
            ))}
          </ul>
        )}
      </details>
    </div>
  );
}

export function ProfileNumberPicker({ field, sport, value, onChange }: Omit<PickerProps,"label"> & { field: NumericField; sport: SportType }) {
  const { key, label, min, max, step = 1 } = field;
  const manualOnly = key === "wPrime";
  const [manual, setManual] = useState(manualOnly);
  const t = useTranslations("UserProfile");
  const id = useId();
  const type = fitnessMetrics[key];
  const unit = isPace(field) ? "s" : field.unit;
  const valid = validProfileNumber(field, value);
  const initial = key === "weight" ? 70 : key === "height" ? 170 : isPace(field) ? (sport === "SWIM" ? 100 : 300) : unit === "W" ? 200 : Math.round((min + max) / 2);
  const wheelSelected = valid
    ? step === 0.1
      ? clamp(Number(Number(value).toFixed(1)), min, max)
      : Number(value)
    : initial;
  const displaySelected = valid ? Number(value) : initial;
  const choose = (n: number) => onChange(String(clamp(Number(n.toFixed(2)), min, max)));
  return (
    <>
      <div className="rounded-surface bg-card px-3 pb-2">
        <div className="flex min-h-12 items-center justify-between gap-2 text-mobile-body">
          <span className="text-muted-foreground">{t("fitnessMetricDialog.sections.active")}</span>
          <span className="tabular-nums">{field.value == null ? "—" : formatProfileNumber(field, field.value)}</span>
          {!manualOnly ? <ManualToggle manual={manual} onToggle={() => setManual(!manual)} /> : null}
        </div>
        {manual ? (
          <div className="flex items-center gap-2 rounded-control bg-muted px-3">
            <input
              aria-label={label} aria-describedby={id} aria-invalid={Boolean(value && !valid)}
              type="number" inputMode={step < 1 ? "decimal" : "numeric"} required
              min={min} max={max} step={step === 0.1 ? "0.01" : step} value={value} onChange={event => onChange(event.target.value)}
              className="h-12 min-w-0 flex-1 bg-transparent text-mobile-headline tabular-nums focus-visible:outline-none"
            />
            <span>{unit}</span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <NumberWheels field={field} value={wheelSelected} onChange={choose} />
            </div>
            <div className="flex items-center justify-between gap-2">
              {[-1, 0, 1].map(direction => direction === 0 ? (
                <button type="button" key={direction} disabled={valid} onClick={() => choose(wheelSelected)} className="min-h-11 rounded-control px-2 text-mobile-headline font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {!valid && <span className="mr-1 text-mobile-body">{t("fitnessMetricDialog.actions.apply")}</span>}
                  {formatProfileNumber(field, displaySelected)}
                </button>
              ) : (
                <button type="button" key={direction} disabled={direction < 0 ? wheelSelected <= min : wheelSelected >= max}
                  aria-label={`${direction < 0 ? "-" : "+"}${step} ${unit}`}
                  onClick={() => choose(wheelSelected + direction * step)}
                  className="min-h-11 min-w-14 rounded-control bg-muted px-2 text-mobile-body font-medium active:bg-primary active:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45">
                  {direction < 0 ? "−" : "+"}{step}
                </button>
              ))}
            </div>
          </>
        )}
        {manual && <p id={id} className="pt-2 text-center text-mobile-body text-muted-foreground">{min}–{max} {unit}</p>}
      </div>
      {type && <MetricContext field={field} type={type} sport={sport} onApply={choose} />}
    </>
  );
}
