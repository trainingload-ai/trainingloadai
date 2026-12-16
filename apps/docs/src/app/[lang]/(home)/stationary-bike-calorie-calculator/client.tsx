"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { trackMarketingEvent } from "@/lib/analytics";
import {
  kgToLbs,
  lbsToKg,
  type FuelingEstimate,
  type WeightUnit,
} from "@/lib/calorie-calculator";
import {
  DEFAULT_TIER_BY_BIKE_TYPE,
  EFFICIENCY_PRESET_PCTS,
  QUICK_DURATION_PRESETS_MIN,
  STATIONARY_BIKE_DEFAULTS,
  STATIONARY_BIKE_LIMITS,
  STATIONARY_BIKE_TYPES,
  buildStationaryBikeSearch,
  calculateStationaryBikeByEffort,
  calculateStationaryBikeByPower,
  convertAndClampWeight,
  getTiersForBikeType,
  parseStationaryBikeQuery,
  type StationaryBikeMode,
  type StationaryBikeType,
  type StationaryEffortTierId,
} from "@/lib/stationary-bike-calories";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./stationary-bike-calorie-calculator.module.css";

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: "stationary_bike_calorie_calculator",
    lang: "en",
    ...properties,
  });
}

function parseFiniteNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function isOutOfRange(raw: string, min: number, max: number): boolean {
  const parsed = parseFiniteNumber(raw);
  return parsed == null || parsed < min || parsed > max;
}

function formatWhole(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

export function PrintStationaryBikeChart() {
  const t = useTranslations("stationaryBikeCalorieCalculator.client");

  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => {
        track("tool_exported", { output_format: "print" });
        window.print();
      }}
    >
      {t("actions.printPdf")}
    </Button>
  );
}

export function StationaryBikeCalorieCalculatorClient() {
  const t = useTranslations("stationaryBikeCalorieCalculator.client");
  const idPrefix = useId();
  const committed = useCommittedFields();

  const [mode, setMode] = useState<StationaryBikeMode>(
    STATIONARY_BIKE_DEFAULTS.mode,
  );
  const [bikeType, setBikeType] = useState<StationaryBikeType>(
    STATIONARY_BIKE_DEFAULTS.bikeType,
  );
  const [effortTierId, setEffortTierId] = useState<StationaryEffortTierId>(
    STATIONARY_BIKE_DEFAULTS.effortTierId,
  );
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(
    STATIONARY_BIKE_DEFAULTS.weightUnit,
  );
  const [weightInput, setWeightInput] = useState<string>(
    String(STATIONARY_BIKE_DEFAULTS.weightKg),
  );
  const [durationInput, setDurationInput] = useState<string>(
    String(STATIONARY_BIKE_DEFAULTS.durationMin),
  );
  const [wattsInput, setWattsInput] = useState<string>(
    String(STATIONARY_BIKE_DEFAULTS.avgWatts),
  );
  const [efficiencyInput, setEfficiencyInput] = useState<string>(
    String(STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct),
  );

  const [copiedLink, setCopiedLink] = useState(false);
  const [urlReady, setUrlReady] = useState(false);
  const started = useRef(false);
  const effortTabRef = useRef<HTMLButtonElement>(null);
  const powerTabRef = useRef<HTMLButtonElement>(null);

  // Restore shared URL query parameters before paint so SSR stays deterministic and URLs never flash.
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if ([...params.keys()].length > 0) {
      const parsed = parseStationaryBikeQuery(params);
      setMode(parsed.mode);
      setBikeType(parsed.bikeType);
      setEffortTierId(parsed.effortTierId);
      setWeightUnit(parsed.weightUnit);
      setWeightInput(parsed.weightText);
      setDurationInput(parsed.durationText);
      setWattsInput(parsed.wattsText);
      setEfficiencyInput(parsed.efficiencyPctText);
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  // Synchronize URL query only after hydration while preserving window.history.state.
  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = buildStationaryBikeSearch({
      mode,
      bikeType,
      effortTierId,
      weightUnit,
      weightText: weightInput,
      durationText: durationInput,
      wattsText: wattsInput,
      efficiencyPctText: efficiencyInput,
    });
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [
    urlReady,
    mode,
    bikeType,
    effortTierId,
    weightUnit,
    weightInput,
    durationInput,
    wattsInput,
    efficiencyInput,
  ]);

  function markStarted(source: string) {
    if (!started.current) {
      started.current = true;
      track("tool_started", { source });
    }
  }

  function handleBikeTypeChange(nextBike: StationaryBikeType) {
    setBikeType(nextBike);
    setEffortTierId(DEFAULT_TIER_BY_BIKE_TYPE[nextBike]);
    markStarted("bike_type");
  }

  function switchWeightUnit(nextUnit: WeightUnit) {
    if (nextUnit === weightUnit) return;
    const current = parseFiniteNumber(weightInput);
    setWeightUnit(nextUnit);
    if (current != null && current > 0) {
      const converted = convertAndClampWeight(current, weightUnit, nextUnit);
      setWeightInput(String(converted));
    }
    markStarted("weight_unit");
  }

  function selectMode(nextMode: StationaryBikeMode) {
    setMode(nextMode);
    track("tool_mode_changed", { mode: nextMode });
  }

  function handleTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const nextMode: StationaryBikeMode =
      event.key === "Home"
        ? "effort"
        : event.key === "End"
          ? "power"
          : mode === "effort"
            ? "power"
            : "effort";
    selectMode(nextMode);
    (nextMode === "effort" ? effortTabRef : powerTabRef).current?.focus();
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      track("tool_shared", { mode });
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function resetDefaults() {
    setMode(STATIONARY_BIKE_DEFAULTS.mode);
    setBikeType(STATIONARY_BIKE_DEFAULTS.bikeType);
    setEffortTierId(STATIONARY_BIKE_DEFAULTS.effortTierId);
    setWeightUnit(STATIONARY_BIKE_DEFAULTS.weightUnit);
    setWeightInput(String(STATIONARY_BIKE_DEFAULTS.weightKg));
    setDurationInput(String(STATIONARY_BIKE_DEFAULTS.durationMin));
    setWattsInput(String(STATIONARY_BIKE_DEFAULTS.avgWatts));
    setEfficiencyInput(String(STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct));
  }

  function formatFuelingGuide(fueling: FuelingEstimate): string {
    if (fueling.fuelingTier === "short") {
      return t("results.fuelingShort");
    }
    if (fueling.recommendedGels === 1) {
      return t("results.fuelingOneGel", {
        gramsPerHour: fueling.recommendedIntakeGramsPerHour,
      });
    }
    return t("results.fuelingMultiGels", {
      gramsPerHour: fueling.recommendedIntakeGramsPerHour,
      gels: fueling.recommendedGels,
    });
  }

  const weightLimits =
    weightUnit === "kg"
      ? STATIONARY_BIKE_LIMITS.weightKg
      : STATIONARY_BIKE_LIMITS.weightLbs;

  // Raw validation messages strictly aligned with STATIONARY_BIKE_LIMITS and en.json
  const effortWeightErrorRaw = isOutOfRange(
    weightInput,
    weightLimits.min,
    weightLimits.max,
  )
    ? weightUnit === "kg"
      ? t("fields.weight.errorKg")
      : t("fields.weight.errorLbs")
    : null;

  const powerWeightErrorRaw =
    weightInput.trim() === ""
      ? null
      : isOutOfRange(weightInput, weightLimits.min, weightLimits.max)
        ? weightUnit === "kg"
          ? t("fields.weight.errorKg")
          : t("fields.weight.errorLbs")
        : null;

  const durationErrorRaw = isOutOfRange(
    durationInput,
    STATIONARY_BIKE_LIMITS.durationMin.min,
    STATIONARY_BIKE_LIMITS.durationMin.max,
  )
    ? t("fields.duration.error")
    : null;

  const wattsErrorRaw = isOutOfRange(
    wattsInput,
    STATIONARY_BIKE_LIMITS.avgWatts.min,
    STATIONARY_BIKE_LIMITS.avgWatts.max,
  )
    ? t("fields.watts.error")
    : null;

  const efficiencyErrorRaw = isOutOfRange(
    efficiencyInput,
    STATIONARY_BIKE_LIMITS.grossEfficiencyPct.min,
    STATIONARY_BIKE_LIMITS.grossEfficiencyPct.max,
  )
    ? t("fields.efficiency.error")
    : null;

  // Blur/commit-gated visible errors
  const effortWeightError = committed.isCommitted("effortWeight", weightInput)
    ? effortWeightErrorRaw
    : null;
  const powerWeightError = committed.isCommitted("powerWeight", weightInput)
    ? powerWeightErrorRaw
    : null;
  const durationError = committed.isCommitted("duration", durationInput)
    ? durationErrorRaw
    : null;
  const wattsError = committed.isCommitted("watts", wattsInput)
    ? wattsErrorRaw
    : null;
  const efficiencyError = committed.isCommitted("efficiency", efficiencyInput)
    ? efficiencyErrorRaw
    : null;

  const announcedError =
    mode === "effort"
      ? (effortWeightError ?? durationError ?? "")
      : (wattsError ?? durationError ?? efficiencyError ?? powerWeightError ?? "");

  const parsedWeight = parseFiniteNumber(weightInput);
  const parsedDuration = parseFiniteNumber(durationInput);
  const parsedWatts = parseFiniteNumber(wattsInput);
  const parsedEfficiency = parseFiniteNumber(efficiencyInput);

  const effortResult =
    !effortWeightErrorRaw &&
    !durationErrorRaw &&
    parsedWeight != null &&
    parsedDuration != null
      ? calculateStationaryBikeByEffort({
          effortTierId,
          weight: parsedWeight,
          weightUnit,
          durationMin: parsedDuration,
        })
      : null;

  const powerResult =
    !wattsErrorRaw &&
    !durationErrorRaw &&
    !efficiencyErrorRaw &&
    !powerWeightErrorRaw &&
    parsedWatts != null &&
    parsedDuration != null &&
    parsedEfficiency != null
      ? calculateStationaryBikeByPower({
          avgWatts: parsedWatts,
          durationMin: parsedDuration,
          grossEfficiencyPct: parsedEfficiency,
          weight: weightInput.trim() === "" ? null : parsedWeight,
          weightUnit,
        })
      : null;

  const bikeTypeOptions = STATIONARY_BIKE_TYPES.map((type) => ({
    value: type,
    label: t(`bikeTypes.${type}`),
  }));
  const activeTiers = getTiersForBikeType(bikeType);

  const effortTabId = `${idPrefix}-tab-effort`;
  const powerTabId = `${idPrefix}-tab-power`;

  const weightEquivalentText =
    parsedWeight != null && !effortWeightErrorRaw
      ? weightUnit === "kg"
        ? t("fields.weight.equivLbs", {
            value: Math.round(kgToLbs(parsedWeight)),
          })
        : t("fields.weight.equivKg", {
            value: lbsToKg(parsedWeight).toFixed(1),
          })
      : "";

  const displayWeightText =
    parsedWeight != null
      ? `${parsedWeight} ${weightUnit === "kg" ? t("fields.weight.unitKg") : t("fields.weight.unitLbs")}`
      : "";

  const renderDurationPresets = (testPrefix: string) => (
    <div
      className={styles.presetPillRow}
      role="group"
      aria-label={t("durationPresets.label")}
    >
      {QUICK_DURATION_PRESETS_MIN.map((presetMin) => {
        const isActive = parsedDuration === presetMin;
        return (
          <button
            key={presetMin}
            type="button"
            data-testid={`${testPrefix}-duration-preset-${presetMin}`}
            aria-pressed={isActive}
            className={styles.presetPill}
            onClick={() => {
              const nextVal = String(presetMin);
              setDurationInput(nextVal);
              committed.commit("duration", nextVal);
              markStarted("duration_preset");
            }}
          >
            {t("durationPresets.pill", { min: presetMin })}
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      id="calculator"
      aria-label={t("regionLabel")}
      className={styles.calculator}
    >
      <FieldErrorAnnouncement message={announcedError} />

      <div className={styles.calculatorTop}>
        <div
          role="tablist"
          aria-label={t("tablistLabel")}
          className={styles.tablist}
          onKeyDown={handleTabKeyDown}
        >
          <button
            ref={effortTabRef}
            type="button"
            role="tab"
            id={effortTabId}
            aria-selected={mode === "effort"}
            tabIndex={mode === "effort" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("effort")}
          >
            {t("tabs.effort")}
          </button>
          <button
            ref={powerTabRef}
            type="button"
            role="tab"
            id={powerTabId}
            aria-selected={mode === "power"}
            tabIndex={mode === "power" ? 0 : -1}
            className={styles.tabButton}
            onClick={() => selectMode("power")}
          >
            <span>{t("tabs.power")}</span>
            <span className={styles.tabBadge}>{t("tabs.powerBadge")}</span>
          </button>
        </div>

        <div className={styles.toolbarActions}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={copyShareLink}
          >
            {copiedLink ? t("actions.linkCopied") : t("actions.copyLink")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={resetDefaults}
          >
            {t("actions.reset")}
          </Button>
        </div>
      </div>

      {/* Tab 1: By Effort & Bike Type (Default) */}
      <div
        role="tabpanel"
        aria-labelledby={effortTabId}
        hidden={mode !== "effort"}
      >
        <div className={styles.bikeSplit}>
          <div className={styles.bikeInputsCol}>
            <div className={styles.controlRow}>
            <span className={styles.controlLabel}>{t("bikeTypes.label")}</span>
            <ToolChoiceGroup
              value={bikeType}
              onValueChange={handleBikeTypeChange}
              label={t("bikeTypes.label")}
              presentation="segmented"
              options={bikeTypeOptions}
            />
          </div>

          <div className={styles.controlRow}>
            <span id="stationary-tier-label" className={styles.controlLabel}>
              {t("effort.label")}
            </span>
            <div
              className={styles.tierGrid}
              role="group"
              aria-labelledby="stationary-tier-label"
            >
              {activeTiers.map((tier) => {
                const isSelected = effortTierId === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    data-testid={`tier-${tier.id}`}
                    aria-pressed={isSelected}
                    className={styles.tierCard}
                    onClick={() => {
                      setEffortTierId(tier.id);
                      markStarted("effort_tier");
                    }}
                  >
                    <span className={styles.tierName}>
                      {t(`tiers.${tier.id}.label`)}
                    </span>
                    <span className={styles.tierDetail}>
                      {t(`tiers.${tier.id}.detail`)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <FieldGroup className={styles.inputGridTwo}>
            <Field data-invalid={Boolean(effortWeightError) || undefined}>
              <FieldLabel htmlFor="stationary-weight">
                {t("fields.weight.label")}
              </FieldLabel>
              <FieldDescription id="stationary-weight-hint">
                {weightUnit === "kg"
                  ? t("fields.weight.rangeKg")
                  : t("fields.weight.rangeLbs")}
                {weightEquivalentText}
              </FieldDescription>
              <div className={styles.inputWithUnit}>
                <Input
                  id="stationary-weight"
                  name="stationary-weight"
                  type="number"
                  inputMode="decimal"
                  min={weightLimits.min}
                  max={weightLimits.max}
                  step="0.5"
                  value={weightInput}
                  aria-invalid={effortWeightError ? "true" : "false"}
                  aria-describedby={
                    effortWeightError
                      ? "stationary-weight-hint stationary-weight-error"
                      : "stationary-weight-hint"
                  }
                  onChange={(e) => {
                    setWeightInput(e.target.value);
                    markStarted("weight");
                  }}
                  onBlur={(e) => {
                    committed.commit("effortWeight", e.target.value);
                    if (!effortWeightErrorRaw) {
                      track("tool_completed", { mode: "effort" });
                    }
                  }}
                  autoComplete="off"
                />
                <div
                  className={styles.unitSwitch}
                  role="group"
                  aria-label={t("fields.weight.unitGroupLabel")}
                >
                  <button
                    type="button"
                    id="stationary-weight-unit-kg"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "kg"}
                    onClick={() => switchWeightUnit("kg")}
                  >
                    {t("fields.weight.unitKg")}
                  </button>
                  <button
                    type="button"
                    id="stationary-weight-unit-lbs"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "lbs"}
                    onClick={() => switchWeightUnit("lbs")}
                  >
                    {t("fields.weight.unitLbs")}
                  </button>
                </div>
              </div>
              {effortWeightError ? (
                <p id="stationary-weight-error" className={styles.fieldError}>
                  {effortWeightError}
                </p>
              ) : null}
            </Field>

            <Field data-invalid={Boolean(durationError) || undefined}>
              <FieldLabel htmlFor="stationary-duration">
                {t("fields.duration.label")}
              </FieldLabel>
              <FieldDescription id="stationary-duration-hint">
                {t("fields.duration.hint")}
              </FieldDescription>
              <Input
                id="stationary-duration"
                name="stationary-duration"
                type="number"
                inputMode="decimal"
                min={STATIONARY_BIKE_LIMITS.durationMin.min}
                max={STATIONARY_BIKE_LIMITS.durationMin.max}
                step="1"
                value={durationInput}
                aria-invalid={durationError ? "true" : "false"}
                aria-describedby={
                  durationError
                    ? "stationary-duration-hint stationary-duration-error"
                    : "stationary-duration-hint"
                }
                onChange={(e) => {
                  setDurationInput(e.target.value);
                  markStarted("duration");
                }}
                onBlur={(e) => {
                  committed.commit("duration", e.target.value);
                  if (!durationErrorRaw) {
                    track("tool_completed", { mode: "effort" });
                  }
                }}
                autoComplete="off"
              />
              {renderDurationPresets("effort")}
              {durationError ? (
                <p id="stationary-duration-error" className={styles.fieldError}>
                  {durationError}
                </p>
              ) : null}
            </Field>
          </FieldGroup>
          </div>

          <div className={styles.bikeResultCol}>
          {effortResult ? (
            <div className={styles.resultPanel} aria-live="polite">
              <div className={styles.resultHeader}>
                <h2>{t("results.headingEffort")}</h2>
                <span className={styles.resultContext}>
                  {t("results.contextEffort", {
                    bike: t(`bikeTypes.${effortResult.tier.bikeType}`),
                    tier: t(`tiers.${effortResult.tier.id}.label`),
                    weight: displayWeightText,
                    duration: effortResult.durationMin,
                  })}
                </span>
              </div>

              <dl className={styles.metricGrid}>
                <div
                  className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                >
                  <dt>{t("results.grossLabel")}</dt>
                  <dd data-testid="gross-kcal">
                    {`${formatWhole(effortResult.grossKcal)} ${t("results.kcalUnit")}`}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.grossSubEffort", {
                      bmr: formatWhole(effortResult.restingBmrKcal),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.netLabel")}</dt>
                  <dd data-testid="net-kcal">
                    {`${formatWhole(effortResult.netKcal)} ${t("results.kcalUnit")}`}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.netSubEffort")}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.rateLabel")}</dt>
                  <dd data-testid="kcal-per-hour">
                    {`${formatWhole(effortResult.kcalPerHour)} ${t("results.kcalPerHourUnit")}`}
                  </dd>
                  <span
                    className={styles.metricSub}
                    data-testid="kcal-per-min"
                  >
                    {t("results.rateSubEffort", {
                      perMin: effortResult.kcalPerMin.toFixed(1),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.metLabel")}</dt>
                  <dd data-testid="effort-met">
                    {effortResult.tier.met.toFixed(1)}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.metSub", {
                      wattsMin: effortResult.tier.wattsMin,
                      wattsMax: effortResult.tier.wattsMax,
                      rpeMin: effortResult.tier.rpeMin,
                      rpeMax: effortResult.tier.rpeMax,
                    })}
                  </span>
                </div>
              </dl>

              <div className={styles.fuelingBar}>
                <div className={styles.fuelingStats}>
                  <span className={styles.fuelingLabel}>
                    {t("results.substrateLabel")}
                  </span>
                  <span
                    className={styles.fuelingValue}
                    data-testid="effort-substrate"
                  >
                    {t("results.substrateValue", {
                      carbPct: effortResult.substrate.carbPct,
                      fatPct: effortResult.substrate.fatPct,
                    })}
                  </span>
                </div>
                <span className={styles.fuelingGuide}>
                  {t("results.substrateDetail", {
                    carbGrams: effortResult.substrate.carbGrams,
                    fatGrams: effortResult.substrate.fatGrams,
                  })}
                  {formatFuelingGuide(effortResult.fueling)}
                </span>
              </div>

              <aside className={styles.consoleNotice}>
                <strong className={styles.consoleNoticeTitle}>
                  {t("results.consoleWarningTitle")}
                </strong>
                <p className={styles.consoleNoticeBody}>
                  {t("results.consoleWarningBody")}
                </p>
              </aside>

              <div className={styles.resultCtas}>
                <TrackedLink
                  href="/cycling-calorie-calculator"
                  className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "effort_result_cta",
                    href: "/cycling-calorie-calculator",
                  }}
                >
                  <span>{t("results.ctaOutdoor")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
                <TrackedLink
                  href="/ftp-calculator"
                  className={styles.resultCtaLink}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "effort_result_cta",
                    href: "/ftp-calculator",
                  }}
                >
                  <span>{t("results.ctaFtp")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
                <TrackedLink
                  href="/power-zones-calculator"
                  className={styles.resultCtaLink}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "effort_result_cta",
                    href: "/power-zones-calculator",
                  }}
                >
                  <span>{t("results.ctaZones")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
              </div>
            </div>
          ) : (
            <div className={styles.invalidNotice} role="status">
              {t("results.invalidNotice")}
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Tab 2: By Power / Watts (Peloton / Zwift / BikeErg / Power Meter) */}
      <div
        role="tabpanel"
        aria-labelledby={powerTabId}
        hidden={mode !== "power"}
      >
        <div className={styles.bikeSplit}>
          <div className={styles.bikeInputsCol}>
          <FieldGroup className={styles.inputGridThree}>
            <Field data-invalid={Boolean(wattsError) || undefined}>
              <FieldLabel htmlFor="stationary-watts">
                {t("fields.watts.label")}
              </FieldLabel>
              <FieldDescription id="stationary-watts-hint">
                {t("fields.watts.hint")}
              </FieldDescription>
              <Input
                id="stationary-watts"
                name="stationary-watts"
                type="number"
                inputMode="decimal"
                min={STATIONARY_BIKE_LIMITS.avgWatts.min}
                max={STATIONARY_BIKE_LIMITS.avgWatts.max}
                step="1"
                value={wattsInput}
                aria-invalid={wattsError ? "true" : "false"}
                aria-describedby={
                  wattsError
                    ? "stationary-watts-hint stationary-watts-error"
                    : "stationary-watts-hint"
                }
                onChange={(e) => {
                  setWattsInput(e.target.value);
                  markStarted("watts");
                }}
                onBlur={(e) => {
                  committed.commit("watts", e.target.value);
                  if (!wattsErrorRaw) {
                    track("tool_completed", { mode: "power" });
                  }
                }}
                autoComplete="off"
              />
              {wattsError ? (
                <p id="stationary-watts-error" className={styles.fieldError}>
                  {wattsError}
                </p>
              ) : null}
            </Field>

            <Field data-invalid={Boolean(durationError) || undefined}>
              <FieldLabel htmlFor="stationary-power-duration">
                {t("fields.duration.label")}
              </FieldLabel>
              <FieldDescription id="stationary-power-duration-hint">
                {t("fields.duration.hint")}
              </FieldDescription>
              <Input
                id="stationary-power-duration"
                name="stationary-power-duration"
                type="number"
                inputMode="decimal"
                min={STATIONARY_BIKE_LIMITS.durationMin.min}
                max={STATIONARY_BIKE_LIMITS.durationMin.max}
                step="1"
                value={durationInput}
                aria-invalid={durationError ? "true" : "false"}
                aria-describedby={
                  durationError
                    ? "stationary-power-duration-hint stationary-power-duration-error"
                    : "stationary-power-duration-hint"
                }
                onChange={(e) => {
                  setDurationInput(e.target.value);
                  markStarted("power_duration");
                }}
                onBlur={(e) => {
                  committed.commit("duration", e.target.value);
                  if (!durationErrorRaw) {
                    track("tool_completed", { mode: "power" });
                  }
                }}
                autoComplete="off"
              />
              {renderDurationPresets("power")}
              {durationError ? (
                <p
                  id="stationary-power-duration-error"
                  className={styles.fieldError}
                >
                  {durationError}
                </p>
              ) : null}
            </Field>

            <Field data-invalid={Boolean(efficiencyError) || undefined}>
              <FieldLabel htmlFor="stationary-efficiency">
                {t("fields.efficiency.label")}
              </FieldLabel>
              <FieldDescription id="stationary-efficiency-hint">
                {t("fields.efficiency.hint")}
              </FieldDescription>
              <Input
                id="stationary-efficiency"
                name="stationary-efficiency"
                type="number"
                inputMode="decimal"
                min={STATIONARY_BIKE_LIMITS.grossEfficiencyPct.min}
                max={STATIONARY_BIKE_LIMITS.grossEfficiencyPct.max}
                step="0.1"
                value={efficiencyInput}
                aria-invalid={efficiencyError ? "true" : "false"}
                aria-describedby={
                  efficiencyError
                    ? "stationary-efficiency-hint stationary-efficiency-error"
                    : "stationary-efficiency-hint"
                }
                onChange={(e) => {
                  setEfficiencyInput(e.target.value);
                  markStarted("efficiency");
                }}
                onBlur={(e) => {
                  committed.commit("efficiency", e.target.value);
                  if (!efficiencyErrorRaw) {
                    track("tool_completed", { mode: "power" });
                  }
                }}
                autoComplete="off"
              />
              <div
                className={styles.presetPillRow}
                role="group"
                aria-label={t("fields.efficiency.presetsLabel")}
              >
                {EFFICIENCY_PRESET_PCTS.map((pct) => {
                  const isActive = parsedEfficiency === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      data-testid={`eff-preset-${pct}`}
                      aria-pressed={isActive}
                      className={styles.presetPill}
                      onClick={() => {
                        const nextVal = String(pct);
                        setEfficiencyInput(nextVal);
                        committed.commit("efficiency", nextVal);
                        markStarted("efficiency_preset");
                      }}
                    >
                      {pct === STATIONARY_BIKE_DEFAULTS.grossEfficiencyPct
                        ? t("fields.efficiency.presetDefault", { pct })
                        : t("fields.efficiency.presetOption", { pct })}
                    </button>
                  );
                })}
              </div>
              {efficiencyError ? (
                <p
                  id="stationary-efficiency-error"
                  className={styles.fieldError}
                >
                  {efficiencyError}
                </p>
              ) : null}
            </Field>
          </FieldGroup>

          <FieldGroup className={styles.inputGridTwo}>
            <Field data-invalid={Boolean(powerWeightError) || undefined}>
              <FieldLabel htmlFor="stationary-power-weight">
                {t("fields.weight.labelOptional")}
              </FieldLabel>
              <FieldDescription id="stationary-power-weight-hint">
                {weightInput.trim() === ""
                  ? t("fields.weight.powerEmptyHint")
                  : powerResult?.restingBmrKcal != null
                    ? t("fields.weight.powerHint", {
                        bmr: formatWhole(powerResult.restingBmrKcal),
                      })
                    : weightUnit === "kg"
                      ? t("fields.weight.rangeKg")
                      : t("fields.weight.rangeLbs")}
              </FieldDescription>
              <div className={styles.inputWithUnit}>
                <Input
                  id="stationary-power-weight"
                  name="stationary-power-weight"
                  type="number"
                  inputMode="decimal"
                  min={weightLimits.min}
                  max={weightLimits.max}
                  step="0.5"
                  value={weightInput}
                  aria-invalid={powerWeightError ? "true" : "false"}
                  aria-describedby={
                    powerWeightError
                      ? "stationary-power-weight-hint stationary-power-weight-error"
                      : "stationary-power-weight-hint"
                  }
                  onChange={(e) => {
                    setWeightInput(e.target.value);
                    markStarted("power_weight");
                  }}
                  onBlur={(e) => {
                    committed.commit("powerWeight", e.target.value);
                  }}
                  autoComplete="off"
                />
                <div
                  className={styles.unitSwitch}
                  role="group"
                  aria-label={t("fields.weight.unitGroupLabel")}
                >
                  <button
                    type="button"
                    id="stationary-power-weight-unit-kg"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "kg"}
                    onClick={() => switchWeightUnit("kg")}
                  >
                    {t("fields.weight.unitKg")}
                  </button>
                  <button
                    type="button"
                    id="stationary-power-weight-unit-lbs"
                    className={styles.unitToggle}
                    aria-pressed={weightUnit === "lbs"}
                    onClick={() => switchWeightUnit("lbs")}
                  >
                    {t("fields.weight.unitLbs")}
                  </button>
                </div>
              </div>
              {powerWeightError ? (
                <p
                  id="stationary-power-weight-error"
                  className={styles.fieldError}
                >
                  {powerWeightError}
                </p>
              ) : null}
            </Field>
          </FieldGroup>
          </div>

          <div className={styles.bikeResultCol}>
          {powerResult ? (
            <div className={styles.resultPanel} aria-live="polite">
              <div className={styles.resultHeader}>
                <h2>{t("results.headingPower")}</h2>
                <span className={styles.resultContext}>
                  {t("results.contextPower", {
                    watts: powerResult.avgWatts,
                    duration: powerResult.durationMin,
                    eff: powerResult.grossEfficiencyPct,
                  })}
                </span>
              </div>

              <dl className={styles.metricGrid}>
                <div
                  className={`${styles.metricCard} ${styles.metricCardPrimary}`}
                >
                  <dt>{t("results.activePowerLabel")}</dt>
                  <dd data-testid="power-active-kcal">
                    {`${formatWhole(powerResult.activeKcal)} ${t("results.kcalUnit")}`}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.activePowerSub", {
                      low: formatWhole(powerResult.activeKcalRangeLow),
                      high: formatWhole(powerResult.activeKcalRangeHigh),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.grossLabel")}</dt>
                  <dd data-testid="power-gross-kcal">
                    {powerResult.grossKcal != null
                      ? `${formatWhole(powerResult.grossKcal)} ${t("results.kcalUnit")}`
                      : t("results.empty")}
                  </dd>
                  <span className={styles.metricSub}>
                    {powerResult.grossKcal != null &&
                    powerResult.restingBmrKcal != null
                      ? t("results.grossSubPower", {
                          active: formatWhole(powerResult.activeKcal),
                          bmr: formatWhole(powerResult.restingBmrKcal),
                        })
                      : t("results.grossSubPowerNoWeight")}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.workKjLabel")}</dt>
                  <dd data-testid="power-kj">
                    {`${formatWhole(powerResult.workKj)} ${t("results.kjUnit")}`}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.workKjSub", {
                      watts: powerResult.avgWatts,
                      duration: powerResult.durationMin,
                      kcalPerKj: powerResult.kcalPerKj.toFixed(2),
                    })}
                  </span>
                </div>

                <div className={styles.metricCard}>
                  <dt>{t("results.rateLabel")}</dt>
                  <dd data-testid="power-kcal-per-hour">
                    {`${formatWhole(powerResult.activeKcalPerHour)} ${t("results.kcalPerHourUnit")}`}
                  </dd>
                  <span className={styles.metricSub}>
                    {t("results.rateSubPower", {
                      perMin: powerResult.activeKcalPerMin.toFixed(1),
                    })}
                  </span>
                </div>
              </dl>

              <div className={styles.fuelingBar}>
                <div className={styles.fuelingStats}>
                  <span className={styles.fuelingLabel}>
                    {t("results.substrateLabel")}
                  </span>
                  <span
                    className={styles.fuelingValue}
                    data-testid="power-substrate"
                  >
                    {t("results.substrateValue", {
                      carbPct: powerResult.substrate.carbPct,
                      fatPct: powerResult.substrate.fatPct,
                    })}
                  </span>
                </div>
                <span className={styles.fuelingGuide}>
                  {t("results.substrateDetail", {
                    carbGrams: powerResult.substrate.carbGrams,
                    fatGrams: powerResult.substrate.fatGrams,
                  })}
                  {formatFuelingGuide(powerResult.fueling)}
                </span>
              </div>

              <div className={styles.resultCtas}>
                <TrackedLink
                  href="/ftp-calculator"
                  className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "power_result_cta",
                    href: "/ftp-calculator",
                  }}
                >
                  <span>{t("results.ctaFtp")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
                <TrackedLink
                  href="/power-zones-calculator"
                  className={styles.resultCtaLink}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "power_result_cta",
                    href: "/power-zones-calculator",
                  }}
                >
                  <span>{t("results.ctaZones")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
                <TrackedLink
                  href="/cycling-calorie-calculator"
                  className={styles.resultCtaLink}
                  eventName="related_tool_clicked"
                  eventProperties={{
                    tool_id: "stationary_bike_calorie_calculator",
                    location: "power_result_cta",
                    href: "/cycling-calorie-calculator",
                  }}
                >
                  <span>{t("results.ctaOutdoor")}</span>
                  <span aria-hidden="true">→</span>
                </TrackedLink>
              </div>
            </div>
          ) : (
            <div className={styles.invalidNotice} role="status">
              {t("results.invalidNotice")}
            </div>
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
