"use client";

import { cn } from "@/lib/utils";
import { SectionHeader, sectionStackClassName, sectionTitleSpacingClassName } from "@/components/ui/section-header";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { isCalendarDate } from "@shared/plan-calendar";
import { useHealthOverview, useHealthObservations } from "@/api/health-data";
import { usePublicDemo } from "@/public-demo/public-demo-provider";
import { useSetPageTitle } from "@/hooks/useSetPageTitle";
import { HealthIcon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import { formatObservationTime } from "./health-record-format";
const metrics = [
  "DIETARY_ENERGY_KCAL",
  "DIETARY_CARBOHYDRATE_G",
  "DIETARY_FAT_G",
  "DIETARY_PROTEIN_G",
  "HYDRATION_ML",
  "SKIN_TEMPERATURE_DELTA_C",
] as const;
function normalizeHealthMetricParam(raw: string | null | undefined): string | null {
  const clean = (raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!clean) return null;
  if (clean === "blood_pressure" || clean === "bloodpressure" || clean === "bp") {
    return "BLOOD_PRESSURE";
  }
  if (clean === "breathing" || clean === "breathing_variation") {
    return "BREATHING_VARIATION";
  }
  if (clean === "hydration" || clean === "hydration_ml" || clean === "water") {
    return "HYDRATION_ML";
  }
  if (clean === "skin_temperature" || clean === "skin_temperature_delta_c" || clean === "skin_temp") {
    return "SKIN_TEMPERATURE_DELTA_C";
  }
  if (clean === "calories" || clean === "dietary_energy" || clean === "dietary_energy_kcal") {
    return "DIETARY_ENERGY_KCAL";
  }
  if (clean === "carbs" || clean === "dietary_carbohydrate_g") {
    return "DIETARY_CARBOHYDRATE_G";
  }
  if (clean === "fat" || clean === "dietary_fat_g") {
    return "DIETARY_FAT_G";
  }
  if (clean === "protein" || clean === "dietary_protein_g") {
    return "DIETARY_PROTEIN_G";
  }
  return clean.toUpperCase();
}

export function HealthRecordsPage() {
  const t = useTranslations("HealthRecords"),
    locale = useLocale(),
    searchParams = useSearchParams();
  useSetPageTitle(t("title"));
  const rawFromParam = searchParams?.get("from")?.trim().slice(0, 10) ?? null;
  const rawToParam = searchParams?.get("to")?.trim().slice(0, 10) ?? null;
  const rawDateParam = searchParams?.get("date")?.trim().slice(0, 10) ?? null;
  const validFrom = isCalendarDate(rawFromParam) ? rawFromParam : null;
  const validTo = isCalendarDate(rawToParam) ? rawToParam : null;
  const validDate = isCalendarDate(rawDateParam) ? rawDateParam : null;
  const targetEndDate = validTo ?? validDate ?? undefined;
  const focusedMetric = useMemo(
    () => normalizeHealthMetricParam(searchParams?.get("metric")),
    [searchParams],
  );
  const queryKey = `${validFrom ?? ""}|${validTo ?? ""}|${validDate ?? ""}|${focusedMetric ?? ""}`;
  const initialDays = useMemo(() => {
    if (validFrom && validTo) {
      const span =
        Math.round((Date.parse(validTo) - Date.parse(validFrom)) / 86_400_000) +
        1;
      if (Number.isFinite(span)) {
        if (span <= 1) return 1;
        if (span <= 7) return 7;
        return 30;
      }
    }
    if (validDate && !validFrom) return 1;
    return 7;
  }, [validDate, validFrom, validTo]);
  const [days, setDays] = useState(initialDays),
    [manualRangeOverride, setManualRangeOverride] = useState(false),
    [expanded, setExpanded] = useState(false);
  const prevQueryKeyRef = useRef(queryKey);
  useEffect(() => {
    if (prevQueryKeyRef.current !== queryKey) {
      prevQueryKeyRef.current = queryKey;
      setDays(initialDays);
      setManualRangeOverride(false);
      setExpanded(false);
    }
  }, [initialDays, queryKey]);

  const daily = useHealthOverview(30, targetEndDate),
    demo = usePublicDemo();
  const observations = useHealthObservations(
    days,
    targetEndDate ?? daily.data?.endDate,
    !demo.active,
  );
  const bloodPressureSectionRef = useRef<HTMLElement>(null);
  const breathingSectionRef = useRef<HTMLElement>(null);
  const quantitiesSectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusedMetric) return;
    const targetEl =
      focusedMetric === "BLOOD_PRESSURE"
        ? bloodPressureSectionRef.current
        : focusedMetric === "BREATHING_VARIATION"
          ? breathingSectionRef.current
          : quantitiesSectionRef.current;
    targetEl?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [focusedMetric]);
  const quantityRows = useMemo(() => {
    const rows = daily.data?.days ?? [];
    const scopedDays =
      !manualRangeOverride && validFrom && validTo
        ? rows.filter((day) => day.date >= validFrom && day.date <= validTo)
        : !manualRangeOverride && validDate && days === 1
          ? rows.filter((day) => day.date === validDate)
          : rows.slice(-days);
    return scopedDays
      .flatMap((day) =>
        day.metrics
          .filter((metric) =>
            (metrics as readonly string[]).includes(metric.type),
          )
          .map((metric) => ({ ...metric, date: day.date })),
      )
      .reverse();
  }, [daily.data?.days, days, manualRangeOverride, validDate, validFrom, validTo]);
  const readings = observations.data?.items ?? [],
    blood = readings.filter((row) => row.kind === "BLOOD_PRESSURE"),
    reports = observations.data?.reports ?? [];
  const breathing = useMemo(() => {
    const groups = new Map<string, typeof readings>();
    for (const row of readings)
      if (row.kind === "BREATHING_VARIATION") {
        const group = groups.get(row.groupId + ":" + row.localDate) ?? [];
        group.push(row);
        groups.set(row.groupId + ":" + row.localDate, group);
      }
    return [...groups.values()];
  }, [readings]);
  const number = (value: number | null, delta = false) =>
    value == null
      ? "—"
      : new Intl.NumberFormat(locale, {
          maximumFractionDigits: 1,
          ...(delta ? { signDisplay: "always" as const } : {}),
        }).format(value);
  const category = (code: string | null) =>
    code
      ? t.has(`categories.${code}`)
        ? t(`categories.${code}`)
        : code
      : t("noOverallCategory");
  const source = (provider: string, name: string | null) =>
    name ||
    (provider === "MANUAL"
      ? t("origins.MANUAL")
      : provider.replaceAll("_", " "));
  const rowsClass =
    "grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-control px-2 py-3 transition-colors hover:bg-muted/60";
  const allLoadedEmpty =
    !daily.isPending &&
    !daily.isError &&
    quantityRows.length === 0 &&
    (demo.active ||
      (!observations.isPending &&
        !observations.isError &&
        blood.length === 0 &&
        breathing.length === 0 &&
        reports.length === 0));
  return (
    <main
      data-health-focus-date={targetEndDate ?? undefined}
      data-health-focus-metric={focusedMetric ?? undefined}
      className={cn("mx-auto flex w-full max-w-5xl flex-col gap-6 p-4 pb-24 pc:p-6 pc:pt-0", sectionStackClassName)}
    >
      <header className={cn("flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between", sectionTitleSpacingClassName)}>
        <div>
          <h1 className="text-lg font-semibold">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
          {!manualRangeOverride && (validFrom || validDate) ? (
            <p
              data-health-active-range=""
              className="mt-2 inline-flex items-center rounded-badge bg-muted px-2 py-1 text-caption tabular-nums text-foreground"
            >
              {validFrom && validTo ? `${validFrom} – ${validTo}` : (validDate ?? validFrom)}
            </p>
          ) : null}
        </div>
        <Tabs
          value={String(days)}
          onValueChange={(value) => {
            setManualRangeOverride(true);
            setDays(Number(value));
            setExpanded(false);
          }}
        >
          <TabsList aria-label={t("range")}>
            {[1, 7, 30].map((value) => (
              <TabsTrigger key={value} value={String(value)}>
                {t("days", { count: value })}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </header>
      {allLoadedEmpty ? (
        <section className="flex flex-col items-center justify-center rounded-surface bg-surface px-6 py-12 text-center">
          <div className="flex size-11 items-center justify-center rounded-full bg-card text-muted-foreground shadow-card">
            <HugeIcon icon={HealthIcon} className="size-5" aria-hidden="true" />
          </div>
          <h2 className="mt-3 text-sm font-semibold text-foreground">
            {t("empty")}
          </h2>
          <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
            {t("description")}
          </p>
          <Button size="sm" className="mt-4" asChild>
            <Link href="/account#connections">{t("connections")}</Link>
          </Button>
        </section>
      ) : (
        <>
      <section ref={quantitiesSectionRef} className="flex flex-col">
        <SectionHeader title={t("quantities")} />
        <div className="flex flex-col gap-2">
          {daily.isPending ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t("loading")}
            </p>
          ) : daily.isError ? (
            <Button variant="outline" size="sm" onClick={() => daily.refetch()}>
              {t("retry")}
            </Button>
          ) : quantityRows.length ? (
            <div className="space-y-1 rounded-card bg-card p-3 shadow-card">
              {quantityRows.slice(0, expanded ? 180 : 12).map((row) => (
                <div
                  key={row.date + row.type}
                  data-highlighted-metric={focusedMetric === row.type ? "true" : undefined}
                  className={cn(
                    rowsClass,
                    focusedMetric === row.type && "bg-muted/70 ring-1 ring-ring",
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-sm">{t(`metrics.${row.type}`)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {row.date} · {source(row.provider ?? "", null)}
                    </p>
                    {row.type === "SKIN_TEMPERATURE_DELTA_C" && (
                      <p className="mt-1 text-xs text-muted-foreground">{t("deviationHint")}</p>
                    )}
                  </div>
                  <p className="whitespace-nowrap text-sm font-medium">
                    {number(row.value, row.type === "SKIN_TEMPERATURE_DELTA_C")}{" "}
                    {row.type === "SKIN_TEMPERATURE_DELTA_C" ? "°C" : row.unit}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          )}
          {quantityRows.length > 12 && (
            <Button
              className="self-start"
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? t("less") : t("more")}
            </Button>
          )}
        </div>
      </section>
      {!demo.active && (
        <>
          <section
            ref={bloodPressureSectionRef}
            data-highlighted-metric={focusedMetric === "BLOOD_PRESSURE" ? "true" : undefined}
            className="flex flex-col"
          >
            <SectionHeader title={t("bloodPressure")} />
            <div className="flex flex-col gap-2">
              {observations.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("loading")}
                </p>
              ) : observations.isError ? (
                <div className="flex items-center gap-3">
                  <p role="alert" className="text-sm text-muted-foreground">
                    {t("failed")}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => observations.refetch()}>
                    {t("retry")}
                  </Button>
                </div>
              ) : blood.length ? (
                <div className="space-y-1 rounded-card bg-card p-3 shadow-card">
                  {blood.slice(0, expanded ? 100 : 10).map((row) => (
                    <div
                      key={row.id}
                      className="flex flex-col gap-2 rounded-control px-2 py-3 transition-colors hover:bg-muted/60 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-sm">
                          {formatObservationTime(
                            row.measuredAt,
                            row.offsetSeconds,
                            row.timezone,
                            locale,
                          )}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {source(row.provider, row.sourceName)} ·{" "}
                          {t(`origins.${row.measurementOrigin ?? "UNKNOWN"}`)}
                          {!row.selected ? " · " + t("alternateSource") : ""}
                        </p>
                      </div>
                      <div className="shrink-0">
                        <p className="text-sm font-medium">
                          {number(row.systolicMmHg)} / {number(row.diastolicMmHg)} mmHg
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {t("pulse")}: {number(row.pulseBpm)} bpm
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("empty")}</p>
              )}
              {blood.length > 10 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => setExpanded((value) => !value)}
                >
                  {expanded ? t("less") : t("more")}
                </Button>
              )}
            </div>
          </section>
          <section
            ref={breathingSectionRef}
            data-highlighted-metric={focusedMetric === "BREATHING_VARIATION" ? "true" : undefined}
            className="flex flex-col"
          >
            <SectionHeader title={t("breathing")} />
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">{t("breathingHint")}</p>
              {observations.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("loading")}
                </p>
              ) : observations.isError ? (
                <p className="text-sm text-muted-foreground">{t("failed")}</p>
              ) : breathing.length ? (
                <div className="flex flex-col gap-3">
                  {breathing.slice(0, expanded ? 100 : 10).map((group) => {
                    const summary = group.find((row) => row.scope === "DAILY"),
                      head = summary ?? group[0],
                      periods = group
                        .filter((row) => row.scope === "INTERVAL")
                        .sort((a, b) => (a.intervalStart ?? "").localeCompare(b.intervalStart ?? ""));
                    return (
                      <div key={head.groupId} className="rounded-card bg-card p-4 shadow-card">
                        <div className="flex flex-wrap justify-between gap-2 text-sm">
                          <span>
                            {head.localDate} · {source(head.provider, head.sourceName)}
                          </span>
                          <span className="font-medium">
                            {category(summary?.categoryCode ?? null)}
                          </span>
                        </div>
                        {periods.length ? (
                          <details className="mt-2 text-xs text-muted-foreground">
                            <summary className="cursor-pointer py-1 focus-visible:outline-2 focus-visible:outline-ring">
                              {t("periods", { count: periods.length })}
                            </summary>
                            <ul className="mt-2 flex flex-col gap-2">
                              {periods.map((row) => (
                                <li
                                  key={row.id}
                                  className="flex flex-col gap-1 pt-2"
                                >
                                  <span>
                                    {formatObservationTime(
                                      row.intervalStart,
                                      row.offsetSeconds,
                                      row.timezone,
                                      locale,
                                    )}{" "}
                                    —{" "}
                                    {formatObservationTime(
                                      row.intervalEnd,
                                      row.offsetSeconds,
                                      row.timezone,
                                      locale,
                                    )}
                                  </span>
                                  <span>{category(row.categoryCode)}</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : (
                          <p className="mt-2 text-xs text-muted-foreground">{t("dateOnly")}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t("empty")}</p>
              )}
            </div>
          </section>
          {reports.length > 0 && (
            <section className="flex flex-col">
              <SectionHeader title={t("sourceReports")} />
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">{t("reportHint")}</p>
                <div className="space-y-1 rounded-card bg-card p-3 shadow-card">
                  {reports.slice(0, expanded ? 100 : 10).map((row) => (
                    <div key={row.id} className={rowsClass}>
                      <div>
                        <p className="text-sm">{t(`metrics.${row.type}`)}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {row.localDate} · {source(row.provider, row.sourceName)}
                        </p>
                      </div>
                      <p className="text-sm font-medium">
                        {number(row.value)} {row.unit}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}
          {(breathing.length > 10 || reports.length > 10) && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? t("less") : t("more")}
            </Button>
          )}
          {observations.data?.truncated && (
            <p role="status" className="text-xs text-muted-foreground">
              {t("truncated")}
            </p>
          )}
        </>
      )}
      <footer>
        <Button variant="outline" size="sm" asChild>
          <Link href="/account#connections">{t("connections")}</Link>
        </Button>
      </footer>
        </>
      )}
    </main>
  );
}
