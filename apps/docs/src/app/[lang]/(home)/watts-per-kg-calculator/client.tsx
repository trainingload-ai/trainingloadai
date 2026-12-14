"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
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
import { useCommittedFields } from "@/lib/use-committed-fields";
import {
  POWER_BOUNDS,
  TARGET_WKG_MAX,
  TARGET_WKG_MIN,
  TARGET_WKG_PRESETS,
  calculateWattsPerKg,
  classifyCogganTier,
  classifyZwiftCategory,
  convertWeightText,
  createDefaultWattsPerKgState,
  evaluatePowerProfile,
  formatCogganRange,
  formatZwiftRange,
  getNextCogganTier,
  isWeightUnit,
  isWkgGender,
  parsePowerInput,
  parseTargetWkgInput,
  parseWattsPerKgQuery,
  parseWeightInput,
  serializeWattsPerKgQuery,
  simulateWkgImprovement,
  toWeightKg,
  weightLimits,
  type PowerDuration,
  type WattsPerKgQueryState,
  type WeightUnit,
  type WkgGender,
} from "@/lib/watts-per-kg";
import { powerZonesHref } from "@/lib/zone-tool-links";
import styles from "./watts-per-kg-calculator.module.css";

const TOOL_ID = "watts_per_kg_calculator";

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function track(event: string, properties: Record<string, string> = {}) {
  trackMarketingEvent(event, {
    tool_id: TOOL_ID,
    lang: "en",
    ...properties,
  });
}

export function PrintWattsPerKgChart() {
  const t = useTranslations("wattsPerKgCalculator.client");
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

export function WattsPerKgCalculatorClient() {
  const t = useTranslations("wattsPerKgCalculator.client");
  const [state, setState] = useState<WattsPerKgQueryState>(() =>
    createDefaultWattsPerKgState(),
  );
  const [urlReady, setUrlReady] = useState(false);
  const committed = useCommittedFields();
  const [copiedLink, setCopiedLink] = useState(false);
  const [liveErrorAnnouncement, setLiveErrorAnnouncement] = useState("");
  const started = useRef(false);

  useIsomorphicLayoutEffect(() => {
    const search = window.location.search;
    if (search) {
      setState(parseWattsPerKgQuery(search));
    }
    setUrlReady(true);
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeWattsPerKgQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  function markStarted(source: string) {
    if (!started.current) {
      started.current = true;
      track("tool_started", { source });
    }
  }

  function updateState(
    patch: Partial<WattsPerKgQueryState>,
    source: string,
  ) {
    setState((prev) => ({ ...prev, ...patch }));
    setLiveErrorAnnouncement("");
    markStarted(source);
  }

  function handleUnitToggle(nextUnit: WeightUnit) {
    if (nextUnit === state.weightUnit) return;
    const convertedWeight = convertWeightText(
      state.weightText,
      state.weightUnit,
      nextUnit,
    );
    updateState(
      { weightUnit: nextUnit, weightText: convertedWeight },
      "weight_unit",
    );
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      track("tool_shared", {
        gender: state.gender,
        unit: state.weightUnit,
      });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  }

  function resetDefaults() {
    setState(createDefaultWattsPerKgState());
    setLiveErrorAnnouncement("");
    setCopiedLink(false);
  }

  const genderOptions: readonly { value: WkgGender; label: string }[] = [
    { value: "male", label: t("genders.male") },
    { value: "female", label: t("genders.female") },
  ];

  const unitOptions: readonly { value: WeightUnit; label: string }[] = [
    { value: "kg", label: t("units.kg") },
    { value: "lbs", label: t("units.lbs") },
  ];

  const currentWeightLimits = weightLimits(state.weightUnit);
  const ftpWatts = parsePowerInput(state.ftpText, "ftp");
  const weightInUnit = parseWeightInput(state.weightText, state.weightUnit);
  const weightKg =
    weightInUnit != null ? toWeightKg(weightInUnit, state.weightUnit) : null;

  const ftpErrorText = ftpWatts == null ? t("fields.ftp.error") : null;
  const showFtpError =
    ftpErrorText != null && committed.isCommitted("ftp", state.ftpText);

  const weightErrorText =
    weightInUnit == null
      ? state.weightUnit === "lbs"
        ? t("fields.weight.errorLbs")
        : t("fields.weight.errorKg")
      : null;
  const showWeightError =
    weightErrorText != null &&
    committed.isCommitted(`weight-${state.weightUnit}`, state.weightText);

  const parsedCustomTarget =
    state.targetWkgText.trim() !== ""
      ? parseTargetWkgInput(state.targetWkgText)
      : null;
  const targetErrorText =
    state.targetWkgText.trim() !== "" && parsedCustomTarget == null
      ? t("fields.targetWkg.error")
      : null;
  const showTargetError =
    targetErrorText != null &&
    committed.isCommitted("targetWkg", state.targetWkgText);

  const coreResult = useMemo(() => {
    if (ftpWatts == null || weightKg == null) return null;
    const wkg = calculateWattsPerKg(ftpWatts, weightKg);
    if (wkg == null) return null;
    const cogganTier = classifyCogganTier(wkg, state.gender, "ftp");
    const nextTier = getNextCogganTier(cogganTier.id, state.gender);
    const zwiftCategory = classifyZwiftCategory(wkg);
    return {
      ftpWatts,
      weightKg,
      wkg,
      cogganTier,
      nextTier,
      zwiftCategory,
    };
  }, [ftpWatts, weightKg, state.gender]);

  // Synchronize matched Coggan tier and Zwift category row highlights in SSR tables
  useEffect(() => {
    const cogganRows = document.querySelectorAll<HTMLTableRowElement>(
      "[data-coggan-table] tr[data-coggan-tier]",
    );
    cogganRows.forEach((row) => {
      row.removeAttribute("data-highlight");
      row.removeAttribute("aria-current");
    });

    const zwiftRows = document.querySelectorAll<HTMLTableRowElement>(
      "[data-zwift-table] tr[data-zwift-cat]",
    );
    zwiftRows.forEach((row) => {
      row.removeAttribute("data-highlight");
      row.removeAttribute("aria-current");
    });

    if (!coreResult) return;

    const matchedCogganRow = document.querySelector<HTMLTableRowElement>(
      `[data-coggan-table="${state.gender}"] tr[data-coggan-tier="${coreResult.cogganTier.id}"]`,
    );
    if (matchedCogganRow) {
      matchedCogganRow.setAttribute("data-highlight", "true");
      matchedCogganRow.setAttribute("aria-current", "true");
    }

    const matchedZwiftRow = document.querySelector<HTMLTableRowElement>(
      `[data-zwift-table] tr[data-zwift-cat="${coreResult.zwiftCategory.id}"]`,
    );
    if (matchedZwiftRow) {
      matchedZwiftRow.setAttribute("data-highlight", "true");
      matchedZwiftRow.setAttribute("aria-current", "true");
    }
  }, [coreResult, state.gender]);

  const defaultTargetWkg = useMemo(() => {
    if (!coreResult) return 4.0;
    if (coreResult.nextTier) return coreResult.nextTier.ftp.min;
    return Math.min(
      TARGET_WKG_MAX,
      Math.round((coreResult.wkg + 0.25) * 20) / 20,
    );
  }, [coreResult]);

  const activeTargetWkg = parsedCustomTarget ?? defaultTargetWkg;

  const simulation = useMemo(() => {
    if (!coreResult) return null;
    return simulateWkgImprovement({
      ftpWatts: coreResult.ftpWatts,
      weightKg: coreResult.weightKg,
      gender: state.gender,
      targetWkg: activeTargetWkg,
    });
  }, [coreResult, state.gender, activeTargetWkg]);

  const targetContextLabel = useMemo(() => {
    if (!coreResult) return "";
    if (state.targetWkgText.trim() === "") {
      if (coreResult.nextTier) {
        return t("simulator.nextTierLabel", {
          tier: t(`results.tiers.${coreResult.nextTier.id}`),
        });
      }
      return t("simulator.customTargetLabel");
    }
    const presetMatch = TARGET_WKG_PRESETS.find(
      (preset) => Math.abs(preset - activeTargetWkg) < 1e-6,
    );
    if (presetMatch != null) {
      return t("simulator.presetLabel", { wkg: presetMatch.toFixed(1) });
    }
    return t("simulator.customTargetLabel");
  }, [coreResult, state.targetWkgText, activeTargetWkg, t]);

  // 4-Duration Power Profile validation & calculation
  const p5sWatts = parsePowerInput(state.p5sText, "5s");
  const p1mWatts = parsePowerInput(state.p1mText, "1m");
  const p5mWatts = parsePowerInput(state.p5mText, "5m");

  const p5sError = p5sWatts == null ? t("powerProfile.fields.p5s.error") : null;
  const p1mError = p1mWatts == null ? t("powerProfile.fields.p1m.error") : null;
  const p5mError = p5mWatts == null ? t("powerProfile.fields.p5m.error") : null;

  const showP5sError =
    p5sError != null && committed.isCommitted("p5s", state.p5sText);
  const showP1mError =
    p1mError != null && committed.isCommitted("p1m", state.p1mText);
  const showP5mError =
    p5mError != null && committed.isCommitted("p5m", state.p5mText);

  const powerProfile = useMemo(() => {
    if (
      !state.profileExpanded ||
      !coreResult ||
      p5sWatts == null ||
      p1mWatts == null ||
      p5mWatts == null
    ) {
      return null;
    }
    return evaluatePowerProfile({
      gender: state.gender,
      weightKg: coreResult.weightKg,
      watts: {
        "5s": p5sWatts,
        "1m": p1mWatts,
        "5m": p5mWatts,
        ftp: coreResult.ftpWatts,
      },
    });
  }, [
    state.profileExpanded,
    state.gender,
    coreResult,
    p5sWatts,
    p1mWatts,
    p5mWatts,
  ]);

  const genderLabel = t(`genders.${state.gender}`);
  const unitLabel = t(`units.${state.weightUnit}`);

  function renderProfileField(
    duration: Exclude<PowerDuration, "ftp">,
    fieldKey: "p5s" | "p1m" | "p5m",
    value: string,
    errorText: string | null,
    showError: boolean,
  ) {
    const id = `wkg-${fieldKey}`;
    const hintId = `${id}-hint`;
    const errorId = `${id}-error`;
    const bounds = POWER_BOUNDS[duration];
    const stateKey =
      fieldKey === "p5s"
        ? "p5sText"
        : fieldKey === "p1m"
          ? "p1mText"
          : "p5mText";

    return (
      <Field key={fieldKey}>
        <FieldLabel htmlFor={id}>
          {t(`powerProfile.fields.${fieldKey}.label`)}
        </FieldLabel>
        <FieldDescription id={hintId}>
          {t(`powerProfile.fields.${fieldKey}.hint`)}
        </FieldDescription>
        <Input
          id={id}
          type="number"
          inputMode="decimal"
          min={bounds.min}
          max={bounds.max}
          step="1"
          value={value}
          aria-invalid={showError ? "true" : "false"}
          aria-describedby={showError ? `${hintId} ${errorId}` : hintId}
          onChange={(event) =>
            updateState({ [stateKey]: event.target.value }, fieldKey)
          }
          onBlur={() => {
            committed.commit(fieldKey, value);
            if (errorText) {
              setLiveErrorAnnouncement(errorText);
            } else {
              setLiveErrorAnnouncement("");
            }
          }}
        />
        {showError ? (
          <p id={errorId} className={styles.fieldError}>
            <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
            {errorText}
          </p>
        ) : null}
      </Field>
    );
  }

  return (
    <section
      id="calculator"
      className={styles.calculator}
      aria-label={t("calculatorAria")}
    >
      <div className={styles.visuallyHidden} aria-live="polite" role="status">
        {liveErrorAnnouncement}
      </div>

      <div className={styles.calculatorTop}>
        <p className={styles.calculatorLead}>{t("results.heading")}</p>
        <div className={styles.toolbarActions}>
          <Button type="button" variant="outline" size="sm" onClick={copyShareLink}>
            {copiedLink ? t("actions.copied") : t("actions.copyLink")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={resetDefaults}>
            {t("actions.reset")}
          </Button>
        </div>
      </div>

      <FieldGroup className={styles.inputGrid}>
        <Field>
          <FieldLabel>{t("fields.gender.label")}</FieldLabel>
          <ToolChoiceGroup
            label={t("fields.gender.label")}
            value={state.gender}
            options={genderOptions}
            onValueChange={(nextGender) => {
              if (isWkgGender(nextGender)) {
                updateState({ gender: nextGender }, "gender");
              }
            }}
          />
        </Field>

        <Field>
          <FieldLabel>{t("fields.weightUnit.label")}</FieldLabel>
          <ToolChoiceGroup
            label={t("fields.weightUnit.label")}
            value={state.weightUnit}
            options={unitOptions}
            onValueChange={(nextUnit) => {
              if (isWeightUnit(nextUnit)) {
                handleUnitToggle(nextUnit);
              }
            }}
          />
        </Field>

        <Field>
          <FieldLabel htmlFor="wkg-ftp">{t("fields.ftp.label")}</FieldLabel>
          <FieldDescription id="wkg-ftp-hint">
            {t("fields.ftp.hint")}
          </FieldDescription>
          <Input
            id="wkg-ftp"
            type="number"
            inputMode="decimal"
            min={POWER_BOUNDS.ftp.min}
            max={POWER_BOUNDS.ftp.max}
            step="1"
            value={state.ftpText}
            placeholder={t("fields.ftp.placeholder")}
            aria-invalid={showFtpError ? "true" : "false"}
            aria-describedby={
              showFtpError ? "wkg-ftp-hint wkg-ftp-error" : "wkg-ftp-hint"
            }
            onChange={(event) =>
              updateState({ ftpText: event.target.value }, "ftp")
            }
            onBlur={() => {
              committed.commit("ftp", state.ftpText);
              if (ftpErrorText) {
                setLiveErrorAnnouncement(ftpErrorText);
              } else {
                setLiveErrorAnnouncement("");
                track("tool_completed", { gender: state.gender });
              }
            }}
          />
          {showFtpError ? (
            <p id="wkg-ftp-error" className={styles.fieldError}>
              <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
              {ftpErrorText}
            </p>
          ) : null}
        </Field>

        <Field>
          <FieldLabel htmlFor="wkg-weight">
            {state.weightUnit === "lbs"
              ? t("fields.weight.labelLbs")
              : t("fields.weight.labelKg")}
          </FieldLabel>
          <FieldDescription id="wkg-weight-hint">
            {state.weightUnit === "lbs"
              ? t("fields.weight.hintLbs")
              : t("fields.weight.hintKg")}
          </FieldDescription>
          <Input
            id="wkg-weight"
            type="number"
            inputMode="decimal"
            min={currentWeightLimits.min}
            max={currentWeightLimits.max}
            step="0.1"
            value={state.weightText}
            placeholder={
              state.weightUnit === "lbs"
                ? t("fields.weight.placeholderLbs")
                : t("fields.weight.placeholderKg")
            }
            aria-invalid={showWeightError ? "true" : "false"}
            aria-describedby={
              showWeightError
                ? "wkg-weight-hint wkg-weight-error"
                : "wkg-weight-hint"
            }
            onChange={(event) =>
              updateState({ weightText: event.target.value }, "weight")
            }
            onBlur={() => {
              committed.commit(`weight-${state.weightUnit}`, state.weightText);
              if (weightErrorText) {
                setLiveErrorAnnouncement(weightErrorText);
              } else {
                setLiveErrorAnnouncement("");
                track("tool_completed", { gender: state.gender });
              }
            }}
          />
          {showWeightError ? (
            <p id="wkg-weight-error" className={styles.fieldError}>
              <span className={styles.errorPrefix}>{t("errorPrefix")} </span>
              {weightErrorText}
            </p>
          ) : null}
        </Field>
      </FieldGroup>

      {coreResult && simulation ? (
        <div className={styles.resultPanel} data-testid="wkg-result-panel">
          <div className={styles.resultHeader}>
            <div className={styles.resultHeadingGroup}>
              <p className={styles.resultTitle} data-testid="wkg-summary-title">
                {coreResult.wkg.toFixed(2)} {t("results.wkgUnit")} ·{" "}
                {t(`results.tiers.${coreResult.cogganTier.id}`)}
              </p>
              <p className={styles.resultContext}>
                {t("results.contextSummary", {
                  gender: genderLabel,
                  ftp: Math.round(coreResult.ftpWatts),
                  weight: state.weightText.trim(),
                  unit: unitLabel,
                  weightKg: coreResult.weightKg.toFixed(1),
                })}
              </p>
            </div>
            <div className={styles.badgeGroup}>
              <span
                className={styles.primaryBadge}
                data-testid="coggan-tier-badge"
              >
                {t(`results.tiers.${coreResult.cogganTier.id}`)}
              </span>
              <span
                className={styles.zwiftBadge}
                data-testid="zwift-category-badge"
              >
                {t("results.zwiftBadge", {
                  category: coreResult.zwiftCategory.id,
                })}
              </span>
            </div>
          </div>

          <dl className={styles.metricGrid}>
            <div className={`${styles.metricCard} ${styles.metricCardPrimary}`}>
              <dt>{t("results.wkgLabel")}</dt>
              <dd data-testid="wkg-value">
                {coreResult.wkg.toFixed(2)} {t("results.wkgUnit")}
              </dd>
              <span className={styles.metricSub}>
                {t("results.wkgSub", {
                  ftp: Math.round(coreResult.ftpWatts),
                  weightKg: coreResult.weightKg.toFixed(1),
                })}
              </span>
            </div>

            <div className={styles.metricCard}>
              <dt>{t("results.cogganLabel")}</dt>
              <dd data-testid="coggan-tier-name">
                {t(`results.tiers.${coreResult.cogganTier.id}`)}
              </dd>
              <span className={styles.metricSub}>
                {t("results.cogganSub", {
                  gender: genderLabel,
                  range: formatCogganRange(coreResult.cogganTier.ftp),
                })}
              </span>
            </div>

            <div className={styles.metricCard}>
              <dt>{t("results.zwiftLabel")}</dt>
              <dd data-testid="zwift-category-name">
                {t("results.zwiftBadge", {
                  category: coreResult.zwiftCategory.id,
                })}
              </dd>
              <span className={styles.metricSub}>
                {t("results.zwiftSub", {
                  range: formatZwiftRange(coreResult.zwiftCategory),
                })}{" "}
                {t("results.zwiftEnforcementNote")}
              </span>
            </div>
          </dl>

          {/* Gain Watts vs. Lose Weight Simulator */}
          <div className={styles.simulatorBox} data-testid="wkg-simulator">
            <div className={styles.simulatorHeader}>
              <p className={styles.simulatorTitle}>{t("simulator.title")}</p>
              <p className={styles.simulatorSubtitle}>
                {t("simulator.subtitle", {
                  targetWkg: simulation.targetWkg.toFixed(2),
                  targetLabel: targetContextLabel,
                })}
              </p>
            </div>

            <div className={styles.targetControls}>
              <div className={styles.presetRow} role="group" aria-label={t("fields.targetWkg.label")}>
                <button
                  type="button"
                  className={styles.presetButton}
                  aria-pressed={state.targetWkgText.trim() === ""}
                  onClick={() => updateState({ targetWkgText: "" }, "target_next")}
                >
                  {t("fields.targetWkg.nextTierButton", {
                    wkg: defaultTargetWkg.toFixed(2),
                  })}
                </button>
                {TARGET_WKG_PRESETS.map((preset) => {
                  const presetText = preset.toFixed(1);
                  const isPressed =
                    state.targetWkgText.trim() !== "" &&
                    parsedCustomTarget != null &&
                    Math.abs(parsedCustomTarget - preset) < 1e-6;
                  return (
                    <button
                      key={preset}
                      type="button"
                      className={styles.presetButton}
                      aria-pressed={isPressed}
                      onClick={() =>
                        updateState({ targetWkgText: presetText }, "target_preset")
                      }
                    >
                      {t("simulator.presetLabel", { wkg: presetText })}
                    </button>
                  );
                })}
              </div>

              <div className={styles.targetInputRow}>
                <Field>
                  <FieldLabel htmlFor="wkg-target">
                    {t("fields.targetWkg.label")}
                  </FieldLabel>
                  <Input
                    id="wkg-target"
                    type="number"
                    inputMode="decimal"
                    min={TARGET_WKG_MIN}
                    max={TARGET_WKG_MAX}
                    step="0.05"
                    value={state.targetWkgText}
                    placeholder={defaultTargetWkg.toFixed(2)}
                    aria-invalid={showTargetError ? "true" : "false"}
                    aria-describedby={
                      showTargetError ? "wkg-target-error" : undefined
                    }
                    onChange={(event) =>
                      updateState(
                        { targetWkgText: event.target.value },
                        "target_custom",
                      )
                    }
                    onBlur={() => {
                      committed.commit("targetWkg", state.targetWkgText);
                      if (targetErrorText) {
                        setLiveErrorAnnouncement(targetErrorText);
                      } else {
                        setLiveErrorAnnouncement("");
                      }
                    }}
                  />
                  {showTargetError ? (
                    <p id="wkg-target-error" className={styles.fieldError}>
                      <span className={styles.errorPrefix}>
                        {t("errorPrefix")}{" "}
                      </span>
                      {targetErrorText}
                    </p>
                  ) : null}
                </Field>
              </div>
            </div>

            {simulation.warning === "already_met" ? (
              <p className={styles.simNotice} data-testid="sim-already-met">
                {t("simulator.alreadyMetNotice", {
                  targetWkg: simulation.targetWkg.toFixed(2),
                  currentWkg: simulation.currentWkg.toFixed(2),
                })}
              </p>
            ) : (
              <div className={styles.simulatorGrid}>
                <div className={`${styles.simCard} ${styles.simCardPrimary}`}>
                  <span className={styles.simCardLabel}>
                    {t("simulator.gainWattsTitle")}
                  </span>
                  <span
                    className={styles.simCardValue}
                    data-testid="sim-watts-needed"
                  >
                    {t("simulator.gainWattsValue", {
                      watts: Math.ceil(simulation.wattsNeeded),
                    })}
                  </span>
                  <span className={styles.simCardDetail}>
                    {t("simulator.gainWattsDetail", {
                      currentFtp: Math.round(coreResult.ftpWatts),
                      targetFtp: Math.ceil(simulation.targetWatts),
                      weight: state.weightText.trim(),
                      unit: unitLabel,
                    })}
                  </span>
                </div>

                <div className={styles.simCard}>
                  <span className={styles.simCardLabel}>
                    {t("simulator.loseWeightTitle")}
                  </span>
                  <span
                    className={styles.simCardValue}
                    data-testid="sim-weight-loss"
                  >
                    {state.weightUnit === "lbs"
                      ? t("simulator.loseWeightValueLbs", {
                          lossLbs: simulation.weightToLoseLbs.toFixed(1),
                        })
                      : t("simulator.loseWeightValueKg", {
                          lossKg: simulation.weightToLoseKg.toFixed(1),
                        })}
                  </span>
                  <span className={styles.simCardDetail}>
                    {state.weightUnit === "lbs"
                      ? t("simulator.loseWeightDetailLbs", {
                          currentLbs: (coreResult.weightKg / 0.45359237).toFixed(1),
                          targetLbs: simulation.targetWeightLbs.toFixed(1),
                          pct: simulation.weightLossPercent.toFixed(1),
                          currentFtp: Math.round(coreResult.ftpWatts),
                        })
                      : t("simulator.loseWeightDetailKg", {
                          currentKg: coreResult.weightKg.toFixed(1),
                          targetKg: simulation.targetWeightKg.toFixed(1),
                          pct: simulation.weightLossPercent.toFixed(1),
                          currentFtp: Math.round(coreResult.ftpWatts),
                        })}
                  </span>
                </div>
              </div>
            )}

            {simulation.warning === "below_floor" ? (
              <p className={styles.simWarning} data-testid="sim-floor-warning">
                {t("simulator.warningBelowFloor", {
                  targetWkg: simulation.targetWkg.toFixed(2),
                  targetWeight:
                    state.weightUnit === "lbs"
                      ? simulation.targetWeightLbs.toFixed(1)
                      : simulation.targetWeightKg.toFixed(1),
                  floor:
                    state.weightUnit === "lbs"
                      ? simulation.healthyFloorLbs.toFixed(1)
                      : simulation.healthyFloorKg.toFixed(0),
                  unit: unitLabel,
                })}
              </p>
            ) : simulation.warning === "large_drop" ? (
              <p className={styles.simWarning} data-testid="sim-floor-warning">
                {t("simulator.warningLargeDrop", {
                  pct: simulation.weightLossPercent.toFixed(1),
                })}
              </p>
            ) : null}

            <p className={styles.simDisclaimer}>{t("simulator.disclaimer")}</p>
          </div>

          <div className={styles.resultCtas}>
            <TrackedLink
              href={powerZonesHref("", coreResult.ftpWatts, "COGGAN")}
              className={`${styles.resultCtaLink} ${styles.resultCtaPrimary}`}
              data-testid="wkg-power-zones-cta"
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: TOOL_ID,
                href: "/power-zones-calculator",
                location: "wkg_result_cta",
              }}
            >
              {t("results.ctas.powerZones", {
                ftp: Math.round(coreResult.ftpWatts),
              })}
              <span aria-hidden="true">→</span>
            </TrackedLink>

            <TrackedLink
              href="/ftp-calculator"
              className={styles.resultCtaLink}
              data-testid="wkg-ftp-cta"
              eventName="related_tool_clicked"
              eventProperties={{
                tool_id: TOOL_ID,
                href: "/ftp-calculator",
                location: "wkg_result_cta",
              }}
            >
              {t("results.ctas.ftpCalculator")}
              <span aria-hidden="true">→</span>
            </TrackedLink>

            <a href="#coggan-chart" className={styles.resultCtaLink}>
              {t("results.ctas.cogganTable")}
              <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
      ) : (
        <p className={styles.invalidNotice} data-testid="wkg-invalid-notice">
          {t("results.invalidNotice")}
        </p>
      )}

      {/* Optional Expandable 4-Duration Power Profile Mode */}
      <details
        className={styles.profileDetails}
        open={state.profileExpanded}
        onToggle={(event) => {
          const isOpen = event.currentTarget.open;
          if (isOpen !== state.profileExpanded) {
            updateState({ profileExpanded: isOpen }, "power_profile_toggle");
          }
        }}
        data-testid="power-profile-disclosure"
      >
        <summary className={styles.profileSummary}>
          <span className={styles.profileSummaryText}>
            <span className={styles.profileSummaryTitle}>
              {t("powerProfile.toggleSummary")}
            </span>
            <span className={styles.profileSummarySub}>
              {t("powerProfile.toggleSub")}
            </span>
          </span>
        </summary>

        <div className={styles.profileBody}>
          <FieldGroup className={styles.profileInputGrid}>
            {renderProfileField("5s", "p5s", state.p5sText, p5sError, showP5sError)}
            {renderProfileField("1m", "p1m", state.p1mText, p1mError, showP1mError)}
            {renderProfileField("5m", "p5m", state.p5mText, p5mError, showP5mError)}
          </FieldGroup>

          {powerProfile ? (
            <>
              <dl className={styles.profileOutputGrid} data-testid="power-profile-grid">
                {powerProfile.metrics.map((item) => (
                  <div
                    key={item.duration}
                    className={styles.profileMetricCard}
                    data-duration={item.duration}
                    data-strongest={
                      item.duration === powerProfile.strongestDuration
                        ? "true"
                        : undefined
                    }
                  >
                    <dt>{t(`powerProfile.durations.${item.duration}`)}</dt>
                    <dd>{item.wkg.toFixed(2)} {t("results.wkgUnit")}</dd>
                    <span className={styles.metricSub}>
                      {Math.round(item.watts)} W ·{" "}
                      {t(`results.tiers.${item.tier.id}`)}
                    </span>
                  </div>
                ))}
              </dl>

              <div
                className={styles.riderTypeBanner}
                data-testid="rider-type-result"
              >
                <div className={styles.riderTypeHead}>
                  <span className={styles.riderTypeName} data-testid="rider-type-name">
                    {t("powerProfile.riderTypeLabel")}:{" "}
                    {t(`powerProfile.riderTypes.${powerProfile.riderType}.name`)}
                  </span>
                  <div className={styles.riderTypeMeta}>
                    <span>
                      {t("powerProfile.strongestLabel", {
                        duration: t(
                          `powerProfile.durations.${powerProfile.strongestDuration}`,
                        ),
                      })}
                    </span>
                    <span>
                      {t("powerProfile.limiterLabel", {
                        duration: t(
                          `powerProfile.durations.${powerProfile.limiterDuration}`,
                        ),
                      })}
                    </span>
                  </div>
                </div>
                <p className={styles.riderTypeDesc}>
                  {t(
                    `powerProfile.riderTypes.${powerProfile.riderType}.description`,
                  )}
                </p>
              </div>
            </>
          ) : (
            <p className={styles.invalidNotice}>
              {t("powerProfile.invalidProfileNotice")}
            </p>
          )}
        </div>
      </details>
    </section>
  );
}
