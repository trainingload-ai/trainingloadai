"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, Copy, Link2, Minus, Plus, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  CARB_INTENSITY_PRESETS,
  CARB_LOADING_LIMITS,
  CARB_PROTOCOL_DAYS,
  CARB_RACE_PRESETS,
  calculateCarbLoading,
  clampGramsPerKg,
  convertCarbWeight,
  createDefaultCarbLoadingState,
  getCarbRacePreset,
  parseBoundedDecimal,
  parseCarbLoadingQuery,
  serializeCarbLoadingQuery,
  weightToKg,
  type CarbLoadingDays,
  type CarbLoadingQueryState,
  type CarbRacePresetId,
  type CarbWeightUnit,
} from "@/lib/carb-loading";
import styles from "@/components/calculators/race-physiology-tool.module.css";

function formatInt(value: number): string {
  return Math.round(value).toLocaleString("en-US");
}

function formatOneDecimal(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

export function CarbLoadingCalculatorClient() {
  const t = useTranslations("carbLoadingCalculator.client");

  const weightInputId = useId();
  const intensityInputId = useId();
  const foodsCaptionId = useId();

  const [state, setState] = useState<CarbLoadingQueryState>(() =>
    createDefaultCarbLoadingState(),
  );
  const [intensityDraft, setIntensityDraft] = useState<string | null>(null);
  const [urlReady, setUrlReady] = useState(false);
  const [copyMode, setCopyMode] = useState<"idle" | "summary" | "link" | "err">(
    "idle",
  );
  const [statusMessage, setStatusMessage] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useLayoutEffect(() => {
    const search = window.location.search;
    /* eslint-disable react-hooks/set-state-in-effect -- restore shared URL query after SSR */
    if (search) {
      setState(parseCarbLoadingQuery(search));
    }
    setUrlReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!urlReady) return;
    const nextSearch = serializeCarbLoadingQuery(state);
    if (window.location.search !== nextSearch) {
      const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [state, urlReady]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const parsedWeight = useMemo(
    () =>
      parseBoundedDecimal(
        state.weightText,
        state.weightUnit === "kg"
          ? CARB_LOADING_LIMITS.weightKg
          : CARB_LOADING_LIMITS.weightLb,
      ),
    [state.weightText, state.weightUnit],
  );

  const weightError = parsedWeight.ok
    ? null
    : state.weightUnit === "kg"
      ? t("errors.weightKg")
      : t("errors.weightLb");

  const result = useMemo(() => {
    if (!parsedWeight.ok) return null;
    const weightKg = weightToKg(parsedWeight.value, state.weightUnit);
    return calculateCarbLoading({
      weightKg,
      days: state.days,
      gramsPerKg: state.gramsPerKg,
    });
  }, [parsedWeight, state.weightUnit, state.days, state.gramsPerKg]);

  function handleUnitChange(nextUnit: CarbWeightUnit) {
    if (nextUnit === state.weightUnit) return;
    const numeric = Number(state.weightText.trim());
    const nextWeightText =
      Number.isFinite(numeric) && numeric > 0
        ? String(convertCarbWeight(numeric, state.weightUnit, nextUnit))
        : state.weightText;
    setState((prev) => ({
      ...prev,
      weightUnit: nextUnit,
      weightText: nextWeightText,
    }));
  }

  function handleRacePresetSelect(presetId: CarbRacePresetId) {
    const preset = getCarbRacePreset(presetId);
    setIntensityDraft(null);
    setState((prev) => ({
      ...prev,
      racePreset: presetId,
      days: preset.defaultDays,
      gramsPerKg: preset.defaultGramsPerKg,
    }));
  }

  function handleDaysChange(days: CarbLoadingDays) {
    setState((prev) => ({ ...prev, days }));
  }

  function handleGramsPerKgChange(gramsPerKg: number) {
    setIntensityDraft(null);
    setState((prev) => ({ ...prev, gramsPerKg: clampGramsPerKg(gramsPerKg) }));
  }

  function handleIntensityInputChange(raw: string) {
    setIntensityDraft(raw);
    const trimmed = raw.trim();
    if (!trimmed) return;
    const numeric = Number(trimmed);
    if (
      Number.isFinite(numeric) &&
      numeric >= CARB_LOADING_LIMITS.gramsPerKg.min &&
      numeric <= CARB_LOADING_LIMITS.gramsPerKg.max
    ) {
      setState((prev) => ({ ...prev, gramsPerKg: clampGramsPerKg(numeric) }));
    }
  }

  function flashStatus(
    mode: "summary" | "link" | "err",
    message: string,
  ) {
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopyMode(mode);
    setStatusMessage(message);
    timerRef.current = setTimeout(() => {
      setCopyMode("idle");
      setStatusMessage("");
    }, 2400);
  }

  async function handleCopySummary() {
    if (!result) return;
    const unitLabel =
      state.weightUnit === "kg" ? t("units.kgShort") : t("units.lbShort");
    const waterRange =
      state.weightUnit === "kg"
        ? t("results.waterGainValueKg", {
            min: result.waterGainMinKg.toFixed(1),
            max: result.waterGainMaxKg.toFixed(1),
          })
        : t("results.waterGainValueLb", {
            min: result.waterGainMinLb.toFixed(1),
            max: result.waterGainMaxLb.toFixed(1),
          });
    const mealMap = Object.fromEntries(
      result.meals.map((meal) => [meal.id, meal.grams]),
    );
    const summary = t("results.summaryTemplate", {
      weight: state.weightText.trim(),
      unit: unitLabel,
      days: result.days,
      gkg: formatOneDecimal(result.gramsPerKg),
      dailyG: formatInt(result.dailyCarbsG),
      dailyKcal: formatInt(result.dailyCarbKcal),
      totalG: formatInt(result.totalProtocolCarbsG),
      waterRange,
      breakfast: mealMap.breakfast ?? 0,
      midMorning: mealMap.mid_morning ?? 0,
      lunch: mealMap.lunch ?? 0,
      afternoon: mealMap.afternoon ?? 0,
      dinner: mealMap.dinner ?? 0,
      preBed: mealMap.pre_bed ?? 0,
    });
    try {
      await navigator.clipboard.writeText(summary);
      flashStatus("summary", t("results.copiedSummary"));
    } catch {
      flashStatus("err", t("results.copyFailed"));
    }
  }

  async function handleCopyLink() {
    try {
      const shareUrl = `${window.location.origin}${window.location.pathname}${serializeCarbLoadingQuery(state)}`;
      await navigator.clipboard.writeText(shareUrl);
      flashStatus("link", t("results.copiedLink"));
    } catch {
      flashStatus("err", t("results.copyFailed"));
    }
  }

  function handleReset() {
    setIntensityDraft(null);
    setState(createDefaultCarbLoadingState());
    setCopyMode("idle");
    setStatusMessage("");
  }

  const maxMealGrams = result
    ? Math.max(...result.meals.map((meal) => meal.grams), 1)
    : 1;

  return (
    <>
      <section
        id="calculator"
        aria-label={t("workbenchAria")}
        className={styles.workbench}
      >
        <form
          className={styles.inputPanel}
          aria-label={t("formAria")}
          onSubmit={(event) => event.preventDefault()}
        >
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t("unitSystemLabel")}</legend>
            <div
              role="radiogroup"
              aria-label={t("unitSystemLabel")}
              className={styles.segmentedGroup}
            >
              {(["kg", "lb"] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  role="radio"
                  aria-checked={state.weightUnit === unit}
                  className={styles.segmentedButton}
                  onClick={() => handleUnitChange(unit)}
                >
                  {t(`units.${unit}`)}
                </button>
              ))}
            </div>
          </fieldset>

          <div className={styles.field}>
            <label htmlFor={weightInputId} className={styles.fieldLabel}>
              <span>{t("fields.bodyWeightLabel")}</span>
              <span className={styles.fieldMeta}>
                {state.weightUnit === "kg"
                  ? t("fields.bodyWeightRangeKg")
                  : t("fields.bodyWeightRangeLb")}
              </span>
            </label>
            <div className={styles.inputWrap}>
              <input
                id={weightInputId}
                name="bodyWeight"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={state.weightText}
                onChange={(event) =>
                  setState((prev) => ({
                    ...prev,
                    weightText: event.target.value,
                  }))
                }
                aria-invalid={weightError ? "true" : undefined}
                aria-describedby={
                  weightError ? `${weightInputId}-error` : undefined
                }
                className={`${styles.input} ${styles.inputWithSuffix}`}
              />
              <span className={styles.inputSuffix} aria-hidden="true">
                {state.weightUnit === "kg"
                  ? t("units.kgShort")
                  : t("units.lbShort")}
              </span>
            </div>
            {weightError ? (
              <p
                id={`${weightInputId}-error`}
                role="alert"
                className={styles.fieldError}
              >
                {weightError}
              </p>
            ) : null}
          </div>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              <span>{t("fields.racePresetLabel")}</span>
              <span className={styles.fieldMeta}>
                {t("fields.racePresetMeta")}
              </span>
            </legend>
            <div
              role="radiogroup"
              aria-label={t("fields.racePresetLabel")}
              className={styles.choiceGridTwo}
            >
              {CARB_RACE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={state.racePreset === preset.id}
                  className={styles.choiceTile}
                  onClick={() => handleRacePresetSelect(preset.id)}
                >
                  <span className={styles.choiceTitle}>
                    {t(`racePresets.${preset.id}.title`)}
                  </span>
                  <span className={styles.choiceMeta}>
                    {t(`racePresets.${preset.id}.meta`)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              {t("fields.protocolLabel")}
            </legend>
            <div
              role="radiogroup"
              aria-label={t("fields.protocolLabel")}
              className={styles.choiceGridThree}
            >
              {CARB_PROTOCOL_DAYS.map((dayCount) => (
                <button
                  key={dayCount}
                  type="button"
                  role="radio"
                  aria-checked={state.days === dayCount}
                  className={styles.choiceTile}
                  onClick={() => handleDaysChange(dayCount)}
                >
                  <span className={styles.choiceTitle}>
                    {t(`protocols.${dayCount}.title`)}
                  </span>
                  <span className={styles.choiceMeta}>
                    {t(`protocols.${dayCount}.meta`)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>
              <span>{t("fields.intensityLabel")}</span>
              <span className={styles.intensityReadout}>
                {formatOneDecimal(state.gramsPerKg)} {t("fields.intensityUnit")}
              </span>
            </legend>

            <div
              role="radiogroup"
              aria-label={t("fields.intensityLabel")}
              className={`${styles.segmentedGroup} ${styles.segmentedGroupThree}`}
            >
              {CARB_INTENSITY_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={state.gramsPerKg === preset.gramsPerKg}
                  className={styles.segmentedButton}
                  onClick={() => handleGramsPerKgChange(preset.gramsPerKg)}
                >
                  {t(`intensityPresets.${preset.id}`)}
                </button>
              ))}
            </div>

            <div className={styles.stepperCapsule}>
              <button
                type="button"
                className={styles.stepperBtn}
                aria-label={t("fields.intensityDecreaseAria")}
                disabled={
                  state.gramsPerKg <= CARB_LOADING_LIMITS.gramsPerKg.min
                }
                onClick={() =>
                  handleGramsPerKgChange(
                    state.gramsPerKg - CARB_LOADING_LIMITS.gramsPerKg.step,
                  )
                }
              >
                <Minus className="size-3.5" aria-hidden="true" />
              </button>

              <div className={styles.stepperCenter}>
                <input
                  id={intensityInputId}
                  name="gramsPerKg"
                  type="number"
                  inputMode="decimal"
                  min={CARB_LOADING_LIMITS.gramsPerKg.min}
                  max={CARB_LOADING_LIMITS.gramsPerKg.max}
                  step={CARB_LOADING_LIMITS.gramsPerKg.step}
                  value={intensityDraft ?? formatOneDecimal(state.gramsPerKg)}
                  aria-label={t("fields.intensityInputAria")}
                  onChange={(event) =>
                    handleIntensityInputChange(event.target.value)
                  }
                  onBlur={() => setIntensityDraft(null)}
                  className={styles.stepperInput}
                />
                <span className={styles.stepperUnit} aria-hidden="true">
                  {t("fields.intensityUnit")}
                </span>
              </div>

              <button
                type="button"
                className={styles.stepperBtn}
                aria-label={t("fields.intensityIncreaseAria")}
                disabled={
                  state.gramsPerKg >= CARB_LOADING_LIMITS.gramsPerKg.max
                }
                onClick={() =>
                  handleGramsPerKgChange(
                    state.gramsPerKg + CARB_LOADING_LIMITS.gramsPerKg.step,
                  )
                }
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </fieldset>
        </form>

        <section
          className={styles.resultPanel}
          aria-label={t("resultsAria")}
          aria-live="polite"
        >
          {result ? (
            <>
              <div className={styles.dualFocusGrid}>
                <div className={styles.primaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.dailyTargetLabel")}
                  </span>
                  <div className={styles.statValue}>
                    {formatInt(result.dailyCarbsG)}
                    <span className={styles.statUnit}>
                      {t("results.dailyTargetUnit")}
                    </span>
                  </div>
                  <span className={styles.statSub}>
                    {t("results.dailyTargetSub", {
                      kcal: formatInt(result.dailyCarbKcal),
                      gkg: formatOneDecimal(result.gramsPerKg),
                    })}
                  </span>
                </div>

                <div className={styles.secondaryStatCard}>
                  <span className={styles.statLabel}>
                    {t("results.protocolTotalLabel", { days: result.days })}
                  </span>
                  <div className={styles.statValue}>
                    {formatInt(result.totalProtocolCarbsG)}
                    <span className={styles.statUnit}>
                      {t("results.protocolTotalUnit")}
                    </span>
                  </div>
                  <span className={styles.statSub}>
                    {t("results.protocolTotalSub", {
                      kcal: formatInt(result.totalProtocolCarbKcal),
                      days: result.days,
                      dayWord:
                        result.days === 1
                          ? t("results.daySingular")
                          : t("results.dayPlural"),
                    })}
                  </span>
                </div>
              </div>

              <div className={styles.mealBlock}>
                <div className={styles.blockHeader}>
                  <span className={styles.blockTitle}>
                    {t("results.mealSplitTitle")}
                  </span>
                  <span className={styles.blockCaption}>
                    {t("results.mealSplitCaption", {
                      total: formatInt(result.dailyCarbsG),
                    })}
                  </span>
                </div>
                <ul className={styles.mealList}>
                  {result.meals.map((meal) => {
                    const widthPct = Math.max(
                      12,
                      Math.round((meal.grams / maxMealGrams) * 100),
                    );
                    return (
                      <li key={meal.id} className={styles.mealRow}>
                        <div className={styles.mealRowTop}>
                          <span className={styles.mealName}>
                            {t(`results.meals.${meal.id}`)}
                          </span>
                          <span className={styles.mealNumbers}>
                            <strong>
                              {t("results.mealGrams", { grams: meal.grams })}
                            </strong>{" "}
                            · {t("results.mealShare", { percent: meal.percent })}
                          </span>
                        </div>
                        <div className={styles.barTrack} aria-hidden="true">
                          <div
                            className={styles.barFill}
                            data-kind={meal.percent >= 20 ? "meal" : "snack"}
                            style={{ inlineSize: `${widthPct}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className={styles.infoBanner}>
                <span className={styles.infoLabel}>
                  {t("results.waterGainLabel")}
                </span>
                <span className={styles.infoValue}>
                  {state.weightUnit === "kg"
                    ? t("results.waterGainValueKg", {
                        min: result.waterGainMinKg.toFixed(1),
                        max: result.waterGainMaxKg.toFixed(1),
                      })
                    : t("results.waterGainValueLb", {
                        min: result.waterGainMinLb.toFixed(1),
                        max: result.waterGainMaxLb.toFixed(1),
                      })}
                </span>
                <span className={styles.infoNote}>
                  {t("results.waterGainNote")}
                </span>
              </div>

              <div className={`${styles.microGrid} ${styles.microGridThree}`}>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.fiberLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {t("results.fiberValue")}
                  </span>
                </div>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.proteinLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {t("results.proteinValue", {
                      min: result.proteinMinG,
                      max: result.proteinMaxG,
                    })}
                  </span>
                </div>
                <div className={styles.microItem}>
                  <span className={styles.microLabel}>
                    {t("results.fatLabel")}
                  </span>
                  <span className={styles.microValue}>
                    {t("results.fatValue")}
                  </span>
                </div>
              </div>

              <div className={styles.actionRow}>
                <button
                  type="button"
                  className={styles.primaryActionBtn}
                  onClick={handleCopySummary}
                >
                  {copyMode === "summary" ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Copy className="size-4" aria-hidden="true" />
                  )}
                  <span>{t("results.copySummary")}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryActionBtn}
                  onClick={handleCopyLink}
                >
                  {copyMode === "link" ? (
                    <Check className="size-4" aria-hidden="true" />
                  ) : (
                    <Link2 className="size-4" aria-hidden="true" />
                  )}
                  <span>{t("results.copyLink")}</span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryActionBtn}
                  onClick={handleReset}
                >
                  <RotateCcw className="size-4" aria-hidden="true" />
                  <span>{t("results.reset")}</span>
                </button>
                {statusMessage ? (
                  <span role="status" className={styles.actionStatus}>
                    {statusMessage}
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <p className={styles.emptyState}>{t("errors.fixInputs")}</p>
          )}
        </section>
      </section>

      {result ? (
        <section id="low-fiber-foods" className={styles.section}>
          <h2 className={styles.sectionTitle}>{t("foodsSection.title")}</h2>
          <p className={styles.sectionLead}>
            {t("foodsSection.lead", {
              dailyG: formatInt(result.dailyCarbsG),
            })}
          </p>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={foodsCaptionId}
            className={styles.tableWrapper}
          >
            <table className={styles.table}>
              <caption id={foodsCaptionId} className={styles.srCaption}>
                {t("foodsSection.tableCaption")}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("foodsSection.colFood")}</th>
                  <th scope="col">{t("foodsSection.colCarbs")}</th>
                  <th scope="col">{t("foodsSection.colDailyShare")}</th>
                  <th scope="col">{t("foodsSection.colTip")}</th>
                </tr>
              </thead>
              <tbody>
                {result.foods.map((food) => (
                  <tr key={food.id}>
                    <th scope="row">
                      {t(`foodsSection.items.${food.id}.name`)}
                    </th>
                    <td className={styles.tableCellNoWrap}>
                      {food.carbsMaxG != null
                        ? t("foodsSection.carbsRange", {
                            min: food.carbsG,
                            max: food.carbsMaxG,
                          })
                        : t("foodsSection.carbsSingle", {
                            grams: food.carbsG,
                          })}
                    </td>
                    <td className={styles.tableCellNoWrap}>
                      {food.dailyPctMax != null
                        ? t("foodsSection.pctRange", {
                            min: food.dailyPctMin,
                            max: food.dailyPctMax,
                          })
                        : t("foodsSection.pctSingle", {
                            pct: food.dailyPctMin,
                          })}
                    </td>
                    <td>{t(`foodsSection.items.${food.id}.tip`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </>
  );
}
