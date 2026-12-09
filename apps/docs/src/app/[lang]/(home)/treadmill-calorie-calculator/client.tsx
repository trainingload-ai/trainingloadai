"use client";

import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ArrowRight, Check, Printer, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { FieldErrorAnnouncement } from "@/components/FieldErrorAnnouncement";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_TREADMILL_CALORIE_STATE,
  MAX_DURATION_MIN,
  MAX_INCLINE_PCT,
  MAX_SPEED_KPH,
  MAX_SPEED_MPH,
  MAX_WEIGHT_KG,
  MIN_DURATION_MIN,
  MIN_INCLINE_PCT,
  MIN_SPEED_KPH,
  MIN_SPEED_MPH,
  MIN_WEIGHT_KG,
  TREADMILL_CALORIE_PRESETS,
  buildTreadmillCalorieSearch,
  calculateTreadmillCalories,
  kgToWeight,
  matchTreadmillPreset,
  mphToSpeed,
  parseTreadmillCalorieQuery,
  resolveTreadmillGait,
  speedToMph,
  weightToKg,
  type TreadmillCaloriePreset,
  type TreadmillGaitMode,
  type TreadmillSpeedUnit,
  type TreadmillWeightUnit,
} from "@/lib/treadmill-calorie";
import { useCommittedFields } from "@/lib/use-committed-fields";
import styles from "./treadmill-calorie-calculator.module.css";

function readNumber(text: string): number | null {
  if (!text.trim()) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatInputNumber(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toFixed(decimals)));
}

export function TreadmillCalorieClient() {
  const t = useTranslations("treadmillCalorieCalculator.client");
  const committed = useCommittedFields();

  const [weightUnit, setWeightUnit] = useState<TreadmillWeightUnit>(
    DEFAULT_TREADMILL_CALORIE_STATE.weightUnit,
  );
  const [weight, setWeight] = useState<{ text: string; kg: number | null }>({
    text: String(DEFAULT_TREADMILL_CALORIE_STATE.weightKg),
    kg: DEFAULT_TREADMILL_CALORIE_STATE.weightKg,
  });

  const [speedUnit, setSpeedUnit] = useState<TreadmillSpeedUnit>(
    DEFAULT_TREADMILL_CALORIE_STATE.speedUnit,
  );
  const [speed, setSpeed] = useState<{ text: string; mph: number | null }>({
    text: formatInputNumber(DEFAULT_TREADMILL_CALORIE_STATE.speedMph, 1),
    mph: DEFAULT_TREADMILL_CALORIE_STATE.speedMph,
  });

  const [inclineText, setInclineText] = useState(
    String(DEFAULT_TREADMILL_CALORIE_STATE.inclinePct),
  );
  const [durationText, setDurationText] = useState(
    String(DEFAULT_TREADMILL_CALORIE_STATE.durationMin),
  );
  const [gaitMode, setGaitMode] = useState<TreadmillGaitMode>(
    DEFAULT_TREADMILL_CALORIE_STATE.gaitMode,
  );
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">(
    "idle",
  );
  const [urlReady, setUrlReady] = useState(false);

  // Restore shared URL query parameters after SSR so server HTML does not depend on window.location.
  useLayoutEffect(() => {
    const params = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if ([...params.keys()].length > 0) {
      const parsed = parseTreadmillCalorieQuery(params);
      setWeightUnit(parsed.weightUnit);
      setWeight({
        text: formatInputNumber(
          kgToWeight(parsed.weightKg, parsed.weightUnit),
          1,
        ),
        kg: parsed.weightKg,
      });
      setSpeedUnit(parsed.speedUnit);
      setSpeed({
        text: formatInputNumber(
          mphToSpeed(parsed.speedMph, parsed.speedUnit),
          2,
        ),
        mph: parsed.speedMph,
      });
      setInclineText(formatInputNumber(parsed.inclinePct, 1));
      setDurationText(formatInputNumber(parsed.durationMin, 1));
      setGaitMode(parsed.gaitMode);
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const inclineNum = readNumber(inclineText);
  const durationNum = readNumber(durationText);

  const rawErrors = {
    weight:
      weight.kg != null &&
      weight.kg >= MIN_WEIGHT_KG &&
      weight.kg <= MAX_WEIGHT_KG
        ? null
        : t("errors.weight"),
    speed:
      speed.mph != null &&
      speed.mph >= MIN_SPEED_MPH - 1e-6 &&
      speed.mph <= MAX_SPEED_MPH + 1e-6
        ? null
        : t("errors.speed"),
    incline:
      inclineNum != null &&
      inclineNum >= MIN_INCLINE_PCT &&
      inclineNum <= MAX_INCLINE_PCT
        ? null
        : t("errors.incline"),
    duration:
      durationNum != null &&
      durationNum >= MIN_DURATION_MIN &&
      durationNum <= MAX_DURATION_MIN
        ? null
        : t("errors.duration"),
  };

  const weightError = committed.isCommitted("weight", weight.text)
    ? rawErrors.weight
    : null;
  const speedError = committed.isCommitted("speed", speed.text)
    ? rawErrors.speed
    : null;
  const inclineError = committed.isCommitted("incline", inclineText)
    ? rawErrors.incline
    : null;
  const durationError = committed.isCommitted("duration", durationText)
    ? rawErrors.duration
    : null;

  const announcedError =
    weightError ?? speedError ?? inclineError ?? durationError ?? "";

  const result = useMemo(() => {
    if (
      weight.kg == null ||
      speed.mph == null ||
      inclineNum == null ||
      durationNum == null
    ) {
      return null;
    }
    return calculateTreadmillCalories({
      weightKg: weight.kg,
      speed: speed.mph,
      speedUnit: "mph",
      inclinePct: inclineNum,
      durationMin: durationNum,
      gaitMode,
    });
  }, [weight.kg, speed.mph, inclineNum, durationNum, gaitMode]);

  // Keep URL query synchronized with valid committed/live inputs after hydration.
  useEffect(() => {
    if (!urlReady || !result) return;
    const nextSearch = buildTreadmillCalorieSearch({
      weightKg: weight.kg!,
      weightUnit,
      speedMph: speed.mph!,
      speedUnit,
      inclinePct: inclineNum!,
      durationMin: durationNum!,
      gaitMode,
    });
    const current = window.location.search;
    if (nextSearch !== current) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [
    urlReady,
    result,
    weight.kg,
    weightUnit,
    speed.mph,
    speedUnit,
    inclineNum,
    durationNum,
    gaitMode,
  ]);

  const activePresetId = matchTreadmillPreset({
    speedMph: speed.mph,
    inclinePct: inclineNum,
    durationMin: durationNum,
    gaitMode,
  });

  const switchWeightUnit = (next: TreadmillWeightUnit) => {
    if (next === weightUnit) return;
    setWeightUnit(next);
    setWeight((current) =>
      current.kg == null
        ? current
        : {
            ...current,
            text: formatInputNumber(kgToWeight(current.kg, next), 1),
          },
    );
  };

  const switchSpeedUnit = (next: TreadmillSpeedUnit) => {
    if (next === speedUnit) return;
    setSpeedUnit(next);
    setSpeed((current) =>
      current.mph == null
        ? current
        : {
            ...current,
            text: formatInputNumber(mphToSpeed(current.mph, next), 1),
          },
    );
  };

  const applyPreset = (preset: TreadmillCaloriePreset) => {
    const displaySpeed = formatInputNumber(
      mphToSpeed(preset.speedMph, speedUnit),
      1,
    );
    setSpeed({ text: displaySpeed, mph: preset.speedMph });
    setInclineText(String(preset.inclinePct));
    setDurationText(String(preset.durationMin));
    setGaitMode(preset.gaitMode);
  };

  const clampedSliderIncline =
    inclineNum != null
      ? Math.min(MAX_INCLINE_PCT, Math.max(MIN_INCLINE_PCT, inclineNum))
      : 0;

  const resolvedGaitForHint =
    speed.mph != null
      ? resolveTreadmillGait(speed.mph, gaitMode)
      : gaitMode === "run"
        ? "run"
        : "walk";

  const gaitHint =
    gaitMode === "auto"
      ? resolvedGaitForHint === "walk"
        ? t("fields.gaitAutoWalkHint")
        : t("fields.gaitAutoRunHint")
      : gaitMode === "walk"
        ? t("fields.gaitManualWalkHint")
        : t("fields.gaitManualRunHint");

  const sliderStyle = {
    "--attr-min": String(MIN_INCLINE_PCT),
    "--attr-max": String(MAX_INCLINE_PCT),
    "--control-value": String(clampedSliderIncline),
  } as CSSProperties;

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
      window.setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
      window.setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  const weightMin =
    weightUnit === "kg"
      ? MIN_WEIGHT_KG
      : Math.floor(kgToWeight(MIN_WEIGHT_KG, "lbs"));
  const weightMax =
    weightUnit === "kg"
      ? MAX_WEIGHT_KG
      : Math.ceil(kgToWeight(MAX_WEIGHT_KG, "lbs"));
  const speedMin = speedUnit === "mph" ? MIN_SPEED_MPH : Number(MIN_SPEED_KPH.toFixed(1));
  const speedMax = speedUnit === "mph" ? MAX_SPEED_MPH : Number(MAX_SPEED_KPH.toFixed(1));

  return (
    <div className={styles.workbench}>
      <FieldErrorAnnouncement message={announcedError} />

      <section
        className={styles.panel}
        aria-labelledby="treadmill-calorie-inputs-title"
      >
        <div className={styles.panelHead}>
          <h2 id="treadmill-calorie-inputs-title" className={styles.panelTitle}>
            {t("panelTitle")}
          </h2>
        </div>

        <div className={styles.presetGroup}>
          <span className={styles.presetLabel}>{t("presetsLabel")}</span>
          <div className={styles.presetList}>
            {TREADMILL_CALORIE_PRESETS.map((preset) => {
              const isActive = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-preset={preset.id}
                  data-active={isActive ? "true" : undefined}
                  aria-pressed={isActive}
                  className={styles.presetButton}
                  onClick={() => applyPreset(preset)}
                >
                  <span className={styles.presetName}>
                    {t(`presets.${preset.id}.name`)}
                  </span>
                  <span className={styles.presetMeta}>
                    {t(`presets.${preset.id}.meta`)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Field className="gap-1.5" data-invalid={weightError ? "true" : undefined}>
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="treadmill-weight-input">
              {t("fields.weightLabel")} ({t(`fields.${weightUnit}`)})
            </FieldLabel>
            <ToolChoiceGroup
              value={weightUnit}
              onValueChange={(next) =>
                switchWeightUnit(next as TreadmillWeightUnit)
              }
              label={t("fields.weightUnitAria")}
              options={[
                { value: "kg", label: t("fields.kg") },
                { value: "lbs", label: t("fields.lbs") },
              ]}
            />
          </div>
          <Input
            id="treadmill-weight-input"
            type="number"
            inputMode="decimal"
            min={weightMin}
            max={weightMax}
            step="0.5"
            value={weight.text}
            aria-invalid={weightError ? "true" : "false"}
            aria-describedby={weightError ? "treadmill-weight-error" : undefined}
            onChange={(e) => {
              const nextText = e.target.value;
              const num = readNumber(nextText);
              setWeight({
                text: nextText,
                kg: num != null ? weightToKg(num, weightUnit) : null,
              });
            }}
            onBlur={(e) => committed.commit("weight", e.target.value)}
          />
          {weightError ? (
            <FieldError id="treadmill-weight-error">{weightError}</FieldError>
          ) : null}
        </Field>

        <Field className="gap-1.5" data-invalid={speedError ? "true" : undefined}>
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="treadmill-speed-input">
              {t("fields.speedLabel")} ({t(`fields.${speedUnit}`)})
            </FieldLabel>
            <ToolChoiceGroup
              value={speedUnit}
              onValueChange={(next) =>
                switchSpeedUnit(next as TreadmillSpeedUnit)
              }
              label={t("fields.speedUnitAria")}
              options={[
                { value: "mph", label: t("fields.mph") },
                { value: "kph", label: t("fields.kph") },
              ]}
            />
          </div>
          <Input
            id="treadmill-speed-input"
            type="number"
            inputMode="decimal"
            min={speedMin}
            max={speedMax}
            step="0.1"
            value={speed.text}
            aria-invalid={speedError ? "true" : "false"}
            aria-describedby={speedError ? "treadmill-speed-error" : undefined}
            onChange={(e) => {
              const nextText = e.target.value;
              const num = readNumber(nextText);
              setSpeed({
                text: nextText,
                mph: num != null ? speedToMph(num, speedUnit) : null,
              });
            }}
            onBlur={(e) => committed.commit("speed", e.target.value)}
          />
          {speedError ? (
            <FieldError id="treadmill-speed-error">{speedError}</FieldError>
          ) : null}
        </Field>

        <Field
          className="gap-1.5"
          data-invalid={inclineError ? "true" : undefined}
        >
          <div className={styles.fieldHead}>
            <FieldLabel htmlFor="treadmill-incline-input">
              {t("fields.inclineLabel")} (%)
            </FieldLabel>
          </div>
          <div className={styles.inclineControlRow}>
            <input
              id="treadmill-incline-slider"
              type="range"
              min={MIN_INCLINE_PCT}
              max={MAX_INCLINE_PCT}
              step={0.5}
              value={clampedSliderIncline}
              style={sliderStyle}
              aria-label={t("fields.inclineSliderAria")}
              aria-valuetext={t("fields.inclineValueText", {
                incline: formatInputNumber(clampedSliderIncline, 1),
              })}
              className={styles.rangeInput}
              onChange={(e) => {
                setInclineText(e.target.value);
                committed.commit("incline", e.target.value);
              }}
            />
            <Input
              id="treadmill-incline-input"
              type="number"
              inputMode="decimal"
              min={MIN_INCLINE_PCT}
              max={MAX_INCLINE_PCT}
              step="0.5"
              aria-label={t("fields.inclineNumberAria")}
              value={inclineText}
              aria-invalid={inclineError ? "true" : "false"}
              aria-describedby={
                inclineError ? "treadmill-incline-error" : undefined
              }
              onChange={(e) => setInclineText(e.target.value)}
              onBlur={(e) => committed.commit("incline", e.target.value)}
            />
          </div>
          <div className={styles.inclineTicks} aria-hidden="true">
            <span>0%</span>
            <span>5%</span>
            <span>12%</span>
            <span>15%</span>
            <span>30%</span>
          </div>
          {inclineError ? (
            <FieldError id="treadmill-incline-error">{inclineError}</FieldError>
          ) : null}
        </Field>

        <Field
          className="gap-1.5"
          data-invalid={durationError ? "true" : undefined}
        >
          <FieldLabel htmlFor="treadmill-duration-input">
            {t("fields.durationLabel")}
          </FieldLabel>
          <Input
            id="treadmill-duration-input"
            type="number"
            inputMode="decimal"
            min={MIN_DURATION_MIN}
            max={MAX_DURATION_MIN}
            step="1"
            value={durationText}
            aria-invalid={durationError ? "true" : "false"}
            aria-describedby={
              durationError ? "treadmill-duration-error" : undefined
            }
            onChange={(e) => setDurationText(e.target.value)}
            onBlur={(e) => committed.commit("duration", e.target.value)}
          />
          {durationError ? (
            <FieldError id="treadmill-duration-error">
              {durationError}
            </FieldError>
          ) : null}
        </Field>

        <Field className="gap-1.5">
          <div className={styles.fieldHead}>
            <FieldLabel>{t("fields.gaitLabel")}</FieldLabel>
            <ToolChoiceGroup
              value={gaitMode}
              onValueChange={(next) => setGaitMode(next as TreadmillGaitMode)}
              label={t("fields.gaitUnitAria")}
              options={[
                { value: "auto", label: t("fields.gaitAuto") },
                { value: "walk", label: t("fields.gaitWalk") },
                { value: "run", label: t("fields.gaitRun") },
              ]}
            />
          </div>
          <p className={styles.fieldHint}>{gaitHint}</p>
        </Field>
      </section>

      <div id="result" className={styles.resultsCol} aria-live="polite">
        <div className={styles.heroResultGrid}>
          <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
            <span className={styles.metricLabel}>{t("results.grossLabel")}</span>
            <strong
              className={styles.metricValueHero}
              data-testid="gross-calories-value"
            >
              {result
                ? `${Math.round(result.totalGrossKcal).toLocaleString("en-US")} ${t("results.kcalUnit")}`
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.grossSub", {
                    perMin: result.grossKcalPerMin.toFixed(1),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>{t("results.netLabel")}</span>
            <strong
              className={styles.metricValueHero}
              data-testid="net-calories-value"
            >
              {result
                ? `${Math.round(result.totalNetKcal).toLocaleString("en-US")} ${t("results.kcalUnit")}`
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.netSub", {
                    perMin: result.netKcalPerMin.toFixed(1),
                  })
                : t("results.empty")}
            </span>
          </div>
        </div>

        <div className={styles.secondaryResultGrid}>
          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>{t("results.vo2Label")}</span>
            <strong className={styles.metricValue} data-testid="vo2-value">
              {result
                ? t("results.vo2Value", { vo2: result.vo2.toFixed(1) })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.vo2Sub", {
                    mets: result.mets.toFixed(1),
                    equation:
                      result.resolvedGait === "walk"
                        ? t("results.equationWalk")
                        : t("results.equationRun"),
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.distanceLabel")}
            </span>
            <strong className={styles.metricValue}>
              {result
                ? t("results.distanceValue", {
                    miles: result.distanceMiles.toFixed(2),
                    km: result.distanceKm.toFixed(2),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.distanceSub", {
                    paceMile: result.pacePerMile,
                    paceKm: result.pacePerKm,
                  })
                : t("results.empty")}
            </span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>{t("results.bmrLabel")}</span>
            <strong className={styles.metricValue}>
              {result
                ? t("results.bmrValue", {
                    kcal: String(Math.round(result.restingKcal)),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>{t("results.bmrSub")}</span>
          </div>

          <div className={styles.metricCard}>
            <span className={styles.metricLabel}>
              {t("results.perUnitLabel")}
            </span>
            <strong className={styles.metricValue}>
              {result
                ? t("results.perUnitValue", {
                    perMile: String(Math.round(result.grossKcalPerMile)),
                  })
                : t("results.empty")}
            </strong>
            <span className={styles.metricSub}>
              {result
                ? t("results.perUnitSub", {
                    perKm: String(Math.round(result.grossKcalPerKm)),
                  })
                : t("results.empty")}
            </span>
          </div>
        </div>

        <aside
          className={styles.handrailNote}
          aria-label={t("handrail.title")}
        >
          <p className={styles.handrailTitle}>
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span>{t("handrail.title")}</span>
          </p>
          <p className={styles.handrailBody}>{t("handrail.body")}</p>
          {result && result.grade > 0 ? (
            <p className={styles.handrailRange}>
              {t("handrail.adjustedRange", {
                min: String(Math.round(result.handrailGrossMin)),
                max: String(Math.round(result.handrailGrossMax)),
              })}
            </p>
          ) : null}
        </aside>

        <div className={styles.resultFooter}>
          <div className={styles.paceCtaCopy}>
            <strong className={styles.paceCtaTitle}>
              {t("paceCta.title")}
            </strong>
            <span className={styles.paceCtaBody}>{t("paceCta.body")}</span>
          </div>
          <div className={styles.resultActions}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyShareLink}
            >
              {copyState === "copied" ? (
                <Check className="size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Share2 className="size-4 shrink-0" aria-hidden="true" />
              )}
              {copyState === "copied"
                ? t("actions.copied")
                : copyState === "error"
                  ? t("actions.copyError")
                  : t("actions.copyLink")}
            </Button>
            <Button
              variant="default"
              size="sm"
              nativeButton={false}
              render={
                <TrackedLink
                  href="/treadmill-pace-calculator"
                  eventName="related_tool_clicked"
                  eventProperties={{
                    href: "/treadmill-pace-calculator",
                    label: t("paceCta.action"),
                    location: "treadmill_calorie_result_cta",
                  }}
                />
              }
            >
              <span>{t("paceCta.action")}</span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function PrintChartButton({ label }: { label: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => window.print()}
    >
      <Printer className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </Button>
  );
}
