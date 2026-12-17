"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import {
  Check,
  ChevronDown,
  Copy,
  FileUp,
  Pencil,
  Printer,
  Share2,
  SlidersHorizontal,
  Timer,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolResultActions } from "@/components/ToolResultActions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { localePrefix } from "@/lib/locale-url";
import { trackMarketingEvent } from "@/lib/analytics";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  KM_PER_MILE,
  formatPaceClock,
  kmToDistance,
  raceDistanceKm,
  timePartsToSeconds,
  type DistanceUnit,
  type RacePreset,
} from "@/lib/running-pace";
import {
  ENDURANCE_TIERS,
  PREDICT_RACE_KEYS,
  QUICK_RACE_PRESETS,
  applyActivityWindowToShare,
  buildPaceBandHref,
  buildRaceTimeSearch,
  convertDistanceInput,
  displayedRacePaceSecPerKm,
  displayedRaceTimeSec,
  distanceGap,
  distanceKmFromInput,
  formatDistanceInput,
  formatPredictedClock,
  formatPredictionSummary,
  highlightedRaceKey,
  pacePartsFromDistanceTime,
  predictFromShare,
  predictTrainingPaces,
  readStoredDistanceUnit,
  roundVdot,
  sourceDistanceKm,
  subscribeStoredDistanceUnit,
  timePartsFromPace,
  writeStoredDistanceUnit,
  type EnduranceTier,
  type PredictedRaceRow,
  type QuickRacePreset,
  type RaceActivityWindow,
  type RaceTimeShareState,
} from "@/lib/race-time-predictor";
import styles from "./race-time-predictor.module.css";

const RaceFileInput = dynamic(
  () => import("./file-input").then((module) => module.RaceFileInput),
  { loading: () => <div className={styles.fileLoading} /> },
);

const PRESETS = [...PREDICT_RACE_KEYS, "custom"] as const;

export function RaceTimePredictorClient({
  hero,
  method,
  initialInputs,
  hasInitialQuery = false,
}: {
  hero?: ReactNode;
  method: ReactNode;
  initialInputs: RaceTimeShareState;
  hasInitialQuery?: boolean;
}) {
  const t = useTranslations("raceTimePredictor.client");
  const locale = useLocale();
  const prefix = localePrefix(locale);
  const manualTabId = useId();
  const fileTabId = useId();
  const manualTabRef = useRef<HTMLButtonElement>(null);
  const fileTabRef = useRef<HTMLButtonElement>(null);
  const paceMinutesRef = useRef<HTMLInputElement>(null);

  const [rawShare, setShare] = useState<RaceTimeShareState>(initialInputs);
  const [unitTouched, setUnitTouched] = useState(hasInitialQuery);
  const storedUnit = useSyncExternalStore(
    subscribeStoredDistanceUnit,
    readStoredDistanceUnit,
    () => null,
  );
  const effectiveUnit: DistanceUnit =
    !unitTouched && storedUnit ? storedUnit : rawShare.unit;
  const share: RaceTimeShareState = useMemo(
    () =>
      effectiveUnit === rawShare.unit
        ? rawShare
        : {
            ...rawShare,
            unit: effectiveUnit,
            paceUnit: effectiveUnit === "mi" ? "min_per_mi" : "min_per_km",
            distance: convertDistanceInput(
              rawShare.distance,
              rawShare.unit,
              effectiveUnit,
            ),
            target: convertDistanceInput(
              rawShare.target,
              rawShare.unit,
              effectiveUnit,
            ),
          },
    [effectiveUnit, rawShare],
  );
  const [source, setSource] = useState<"manual" | "file">("manual");
  const [fileName, setFileName] = useState("");
  const [editingPace, setEditingPace] = useState(false);
  const [paceDraftMinutes, setPaceDraftMinutes] = useState("");
  const [paceDraftSeconds, setPaceDraftSeconds] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [shareError, setShareError] = useState(false);

  const userModified = useRef(hasInitialQuery);
  const copyLinkTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const copySummaryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(
    () => () => {
      clearTimeout(copyLinkTimer.current);
      clearTimeout(copySummaryTimer.current);
    },
    [],
  );

  // Sync URL query params once the user interacts (or when loaded from a shared URL).
  useEffect(() => {
    if (!userModified.current) return;
    const nextSearch = buildRaceTimeSearch(window.location.search, share);
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [share]);

  const result = predictFromShare(share);
  useInstantToolAnalytics(
    "race_time_predictor",
    "predict_race_times",
    Boolean(result?.vdotSupported),
  );

  const rows = result?.rows ?? emptyRows(share.preset);
  const highlightKey = highlightedRaceKey(rows);
  const highlight = rows.find((row) => row.key === highlightKey);
  const highlightTime =
    highlight == null
      ? null
      : displayedRaceTimeSec(highlight, result?.sourceTimeSec ?? null);
  const highlightPace = highlight
    ? displayedRacePaceSecPerKm(highlight, result)
    : null;
  const highlightBandHref = highlight
    ? buildPaceBandHref({
        key: highlight.key,
        distanceKm: highlight.distanceKm,
        timeSec: highlightTime,
        unit: share.unit,
      })
    : null;

  const trainingBands =
    result?.vdotSupported && result.vdot != null
      ? predictTrainingPaces(result.vdot, share.unit)
      : null;

  const activeDistanceKm = sourceDistanceKm(share);
  const livePaceSecPerKm =
    result && result.sourceDistanceKm > 0
      ? result.sourceTimeSec / result.sourceDistanceKm
      : null;
  const livePacePerActiveUnit =
    livePaceSecPerKm == null
      ? null
      : share.unit === "mi"
        ? livePaceSecPerKm * KM_PER_MILE
        : livePaceSecPerKm;

  const gap =
    result && highlight
      ? distanceGap(result.sourceDistanceKm, highlight.distanceKm)
      : null;

  const timeInvalid =
    share.mode === "race" &&
    [share.hours, share.minutes, share.seconds].some((part) => part.trim()) &&
    timePartsToSeconds({
      hours: Number(share.hours || 0),
      minutes: Number(share.minutes || 0),
      seconds: Number(share.seconds || 0),
    }) == null;

  const distanceInvalid =
    share.preset === "custom" &&
    share.distance.trim() !== "" &&
    distanceKmFromInput(share.distance, share.unit) == null;

  const warning =
    result && !result.vdotSupported
      ? t("warnings.vdotRange", {
          vdot: result.vdot == null ? "—" : roundVdot(result.vdot).toFixed(1),
        })
      : null;

  const patch = (partial: Partial<RaceTimeShareState>) => {
    userModified.current = true;
    setCopiedLink(false);
    setCopiedSummary(false);
    setShareError(false);
    setShare((current) => ({ ...current, example: false, ...partial }));
  };

  const applyPreset = (next: RacePreset | "custom") => {
    setEditingPace(false);
    patch({
      mode: "race",
      preset: next,
      distance:
        next === "custom"
          ? share.distance || formatDistanceInput(10, share.unit)
          : formatDistanceInput(raceDistanceKm(next), share.unit),
    });
  };

  const applyQuickPreset = (item: QuickRacePreset) => {
    setFileName("");
    setSource("manual");
    setEditingPace(false);
    patch({
      mode: "race",
      preset: item.preset,
      hours: item.hours,
      minutes: item.minutes,
      seconds: item.seconds,
      paceMinutes: "",
      paceSeconds: "",
    });
  };

  const switchDistanceUnit = (next: DistanceUnit) => {
    if (next === share.unit) return;
    setUnitTouched(true);
    writeStoredDistanceUnit(next);
    setEditingPace(false);
    patch({
      unit: next,
      paceUnit: next === "mi" ? "min_per_mi" : "min_per_km",
      distance: convertDistanceInput(share.distance, share.unit, next),
      target: convertDistanceInput(share.target, share.unit, next),
    });
  };

  const switchEndurance = (next: EnduranceTier) => {
    if (next === share.endurance) return;
    patch({ endurance: next });
  };

  const openPaceEditor = () => {
    const parts =
      activeDistanceKm && result
        ? pacePartsFromDistanceTime(
            activeDistanceKm,
            result.sourceTimeSec,
            share.unit,
          )
        : null;
    setPaceDraftMinutes(parts?.minutes ?? "5");
    setPaceDraftSeconds(parts?.seconds ?? "00");
    setEditingPace(true);
    window.requestAnimationFrame(() => {
      paceMinutesRef.current?.focus();
      paceMinutesRef.current?.select();
    });
  };

  const updateInlinePace = (nextMin: string, nextSec: string) => {
    setPaceDraftMinutes(nextMin);
    setPaceDraftSeconds(nextSec);
    if (!activeDistanceKm) return;
    const computed = timePartsFromPace(
      activeDistanceKm,
      nextMin,
      nextSec,
      share.unit,
    );
    if (!computed) return;
    patch({
      mode: "race",
      hours: computed.hours,
      minutes: computed.minutes,
      seconds: computed.seconds,
      paceMinutes: "",
      paceSeconds: "",
    });
  };

  const onPaceEditorKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      setEditingPace(false);
    }
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key !== "ArrowLeft" &&
      event.key !== "ArrowRight" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    event.preventDefault();
    const next: "manual" | "file" =
      event.key === "Home"
        ? "manual"
        : event.key === "End"
          ? "file"
          : source === "manual"
            ? "file"
            : "manual";
    setSource(next);
    if (next === "manual") {
      setFileName("");
      manualTabRef.current?.focus();
    } else {
      fileTabRef.current?.focus();
    }
  };

  const applyFile = (filename: string, window: RaceActivityWindow) => {
    userModified.current = true;
    setFileName(filename);
    setEditingPace(false);
    setCopiedLink(false);
    setCopiedSummary(false);
    setShareError(false);
    setShare((current) => applyActivityWindowToShare(current, window));
  };

  const onPrint = () => {
    trackToolEvent("tool_result_copied", "race_time_predictor", {
      action: "print_result_card",
    });
    window.print();
  };

  const onCopyPredictions = async () => {
    if (!result || !result.vdotSupported) return;
    setShareError(false);
    const tierTitle = t(`endurance.tiers.${share.endurance}.title`);
    const tierVolume = t(
      share.unit === "mi"
        ? `endurance.tiers.${share.endurance}.volumeMi`
        : `endurance.tiers.${share.endurance}.volumeKm`,
    );
    const summary = formatPredictionSummary({
      title: t("result.summaryTitle"),
      sourceLabel: sourceSummary(share, t, result.sourceTimeSec),
      tierLabel: `${t("endurance.label")}: ${tierTitle} (${tierVolume})`,
      vdotLabel: t("result.vdot"),
      vdot: result.vdot,
      unit: share.unit,
      unitPaceSuffix:
        share.unit === "mi" ? t("result.headers.paceMi") : t("result.headers.paceKm"),
      rangeLabel: t("range.label"),
      rows: rows.map((row) => ({
        label: rowLabel(row, share, t),
        timeSec: displayedRaceTimeSec(row, result.sourceTimeSec),
        paceSecPerKm: displayedRacePaceSecPerKm(row, result),
        range: row.range,
        isSource: row.isSource,
        sourceMark: t("result.sourceMark"),
      })),
    });

    try {
      await navigator.clipboard.writeText(summary);
      trackToolEvent("tool_result_copied", "race_time_predictor", {
        action: "copy_predictions_summary",
      });
      setCopiedSummary(true);
      clearTimeout(copySummaryTimer.current);
      copySummaryTimer.current = setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      setShareError(true);
      trackToolEvent("tool_failed", "race_time_predictor", {
        action: "copy_predictions_summary",
        error_code: "clipboard_failed",
      });
    }
  };

  const onShare = async () => {
    if (!result) return;
    setShareError(false);
    userModified.current = true;
    const nextSearch = buildRaceTimeSearch(window.location.search, share);
    const url = new URL(window.location.href);
    url.search = nextSearch;
    url.hash = "result";
    const href = url.toString();
    window.history.replaceState(
      null,
      "",
      `${url.pathname}${url.search}${url.hash}`,
    );
    try {
      if (navigator.share) {
        await navigator.share({ title: t("result.summaryTitle"), url: href });
        trackToolEvent("tool_result_copied", "race_time_predictor", {
          action: "share_result_card",
        });
        return;
      }
      await navigator.clipboard.writeText(href);
      trackToolEvent("tool_result_copied", "race_time_predictor", {
        action: "copy_share_link",
      });
      setCopiedLink(true);
      clearTimeout(copyLinkTimer.current);
      copyLinkTimer.current = setTimeout(() => setCopiedLink(false), 2000);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setShareError(true);
      trackToolEvent("tool_failed", "race_time_predictor", {
        action: "copy_share_link",
        error_code: "clipboard_failed",
      });
    }
  };

  const paceUnitSuffix =
    share.unit === "mi"
      ? t("result.headers.paceMi")
      : t("result.headers.paceKm");

  const activePresetMatch = QUICK_RACE_PRESETS.find(
    (item) =>
      share.mode === "race" &&
      share.preset === item.preset &&
      Number(share.hours || 0) === Number(item.hours || 0) &&
      Number(share.minutes || 0) === Number(item.minutes || 0) &&
      Number(share.seconds || 0) === Number(item.seconds || 0),
  )?.id;

  const wide =
    highlightTime != null && formatPredictedClock(highlightTime).length > 5;

  const rangeMarkerPct = (() => {
    if (!highlight?.range) return 50;
    const { idealSec, expectedSec, conservativeSec } = highlight.range;
    const span = conservativeSec - idealSec;
    if (!Number.isFinite(span) || span <= 0) return 50;
    const raw = ((expectedSec - idealSec) / span) * 100;
    return Math.round(Math.min(82, Math.max(18, raw)));
  })();

  return (
    <div className={styles.work}>
      {hero}

      <div className={styles.workspace}>
        <section id="calculator" className={styles.board}>
          <div className={styles.topBar}>
            <div
              role="tablist"
              aria-label={t("source.label")}
              className={styles.tablist}
            >
              <button
                ref={manualTabRef}
                id={manualTabId}
                type="button"
                role="tab"
                aria-selected={source === "manual"}
                tabIndex={source === "manual" ? 0 : -1}
                className={styles.tabButton}
                onClick={() => {
                  setSource("manual");
                  setFileName("");
                }}
                onKeyDown={onTabKeyDown}
              >
                <Timer className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t("tabs.manual")}</span>
              </button>
              <button
                ref={fileTabRef}
                id={fileTabId}
                type="button"
                role="tab"
                aria-selected={source === "file"}
                tabIndex={source === "file" ? 0 : -1}
                className={styles.tabButton}
                onClick={() => setSource("file")}
                onKeyDown={onTabKeyDown}
              >
                <FileUp className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {t("tabs.file")}{" "}
                  <span className={styles.tabExt}>{t("tabs.fileExt")}</span>
                </span>
              </button>
            </div>

            <div className={styles.unitToggle}>
              <ToolChoiceGroup
                value={share.unit}
                onValueChange={switchDistanceUnit}
                label={t("units.label")}
                options={(["km", "mi"] as const).map((value) => ({
                  value,
                  label: value,
                }))}
              />
            </div>
          </div>

          <div
            role="tabpanel"
            aria-labelledby={manualTabId}
            hidden={source !== "manual"}
          >
            <div className={styles.formStack}>
              <fieldset className={styles.field}>
                <legend className={styles.fieldLabel}>
                  {t("inputs.preset.label")}
                </legend>
                <div className={styles.presetRow}>
                  <ToolChoiceGroup
                    value={share.preset}
                    onValueChange={applyPreset}
                    label={t("inputs.preset.label")}
                    options={PRESETS.map((value) => ({
                      value,
                      label: t(`presets.${value}`),
                    }))}
                    presentation="chips"
                  />
                </div>
              </fieldset>

              {share.preset === "custom" ? (
                <div className={styles.field}>
                  <Label htmlFor="race-distance">
                    {t("inputs.distance.label")} ({t(`units.${share.unit}`)})
                  </Label>
                  <Input
                    id="race-distance"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={share.distance}
                    aria-invalid={distanceInvalid}
                    onChange={(event) =>
                      patch({ distance: event.target.value })
                    }
                  />
                </div>
              ) : null}

              <fieldset className={styles.field}>
                <legend className={styles.fieldLabel}>
                  {t("inputs.time.label")}
                </legend>
                <div className={styles.timeGrid}>
                  {(["hours", "minutes", "seconds"] as const).map((part) => (
                    <div key={part} className={styles.timeCell}>
                      <Label
                        htmlFor={`race-${part}`}
                        className={styles.timeCellLabel}
                      >
                        {t(`inputs.time.${part}`)}
                      </Label>
                      <Input
                        id={`race-${part}`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        placeholder={part === "hours" ? "0" : "00"}
                        value={share[part]}
                        aria-invalid={timeInvalid}
                        className={styles.timeInput}
                        onChange={(event) => {
                          setEditingPace(false);
                          patch({ mode: "race", [part]: event.target.value });
                        }}
                      />
                    </div>
                  ))}
                </div>
              </fieldset>

              <div className={styles.inlinePaceBar}>
                {editingPace ? (
                  <div className={styles.inlinePaceEditor}>
                    <div className={styles.inlinePaceEditorHead}>
                      <span className={styles.inlinePaceLabel}>
                        {t("inlinePace.editHint")} ({paceUnitSuffix})
                      </span>
                      <button
                        type="button"
                        className={styles.inlinePaceDone}
                        onClick={() => setEditingPace(false)}
                      >
                        {t("inlinePace.doneAction")}
                      </button>
                    </div>
                    <div className={styles.inlinePaceInputs}>
                      <div className={styles.inlinePaceInputWrap}>
                        <Label
                          htmlFor="race-inline-pace-min"
                          className="sr-only"
                        >
                          {t("inputs.pace.minutes")}
                        </Label>
                        <Input
                          ref={paceMinutesRef}
                          id="race-inline-pace-min"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          value={paceDraftMinutes}
                          className={styles.inlinePaceField}
                          onChange={(event) =>
                            updateInlinePace(
                              event.target.value,
                              paceDraftSeconds,
                            )
                          }
                          onKeyDown={onPaceEditorKeyDown}
                        />
                        <span className={styles.inlinePaceColon} aria-hidden>
                          :
                        </span>
                        <Label
                          htmlFor="race-inline-pace-sec"
                          className="sr-only"
                        >
                          {t("inputs.pace.seconds")}
                        </Label>
                        <Input
                          id="race-inline-pace-sec"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          value={paceDraftSeconds}
                          className={styles.inlinePaceField}
                          onChange={(event) =>
                            updateInlinePace(
                              paceDraftMinutes,
                              event.target.value,
                            )
                          }
                          onKeyDown={onPaceEditorKeyDown}
                        />
                        <span className={styles.inlinePaceUnit}>
                          {paceUnitSuffix}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={styles.inlinePaceButton}
                    onClick={openPaceEditor}
                    aria-expanded={false}
                  >
                    <span className={styles.inlinePaceMeta}>
                      <span className={styles.inlinePaceLabel}>
                        {t("inlinePace.label")}
                      </span>
                      <strong className={styles.inlinePaceValue}>
                        {livePacePerActiveUnit == null
                          ? "—"
                          : `${formatPaceClock(livePacePerActiveUnit)}${paceUnitSuffix}`}
                      </strong>
                    </span>
                    <span className={styles.inlinePaceAction}>
                      <Pencil className="size-3" aria-hidden="true" />
                      {t("inlinePace.editAction")}
                    </span>
                  </button>
                )}
              </div>

              <div className={styles.quickPresetsBlock}>
                <span className={styles.quickPresetsLabel}>
                  {t("quickPresets.label")}
                </span>
                <div className={styles.quickPresetsRow}>
                  {QUICK_RACE_PRESETS.map((item) => {
                    const active = activePresetMatch === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        className={styles.quickPresetPill}
                        onClick={() => applyQuickPreset(item)}
                      >
                        {t(`quickPresets.${item.id}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <details
                className={styles.disclosure}
                open={Boolean(share.target.trim())}
              >
                <summary className={styles.disclosureSummary}>
                  <ChevronDown
                    className={styles.disclosureChevron}
                    aria-hidden="true"
                  />
                  <span>{t("customTargetToggle")}</span>
                </summary>
                <div className={styles.disclosureBody}>
                  <div className={styles.field}>
                    <Label htmlFor="race-target">
                      {t("inputs.customTarget.label")} ({t(`units.${share.unit}`)})
                    </Label>
                    <Input
                      id="race-target"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      value={share.target}
                      placeholder={t("inputs.customTarget.placeholder")}
                      onChange={(event) =>
                        patch({ target: event.target.value })
                      }
                    />
                    <span className={styles.hint}>
                      {t("inputs.customTarget.hint")}
                    </span>
                  </div>
                </div>
              </details>
            </div>
          </div>

          <div
            role="tabpanel"
            aria-labelledby={fileTabId}
            hidden={source !== "file"}
          >
            {source === "file" ? (
              <RaceFileInput
                onResult={({ filename, window }) => applyFile(filename, window)}
                onReset={() => setFileName("")}
              />
            ) : null}
          </div>

          {fileName ? (
            <p role="status" className={styles.fileHint}>
              {t("file.fromFile", { name: fileName })}
            </p>
          ) : null}
          {timeInvalid || distanceInvalid ? (
            <p role="alert" className={styles.alert}>
              {t("warnings.invalid")}
            </p>
          ) : null}
        </section>

        <div className={styles.posterWrap}>
          <section id="result" aria-live="polite" className={styles.poster}>
            <div className={styles.posterSheet}>
              <div className={styles.posterBrand}>
                <h2 className={styles.posterHeading}>
                  {t("result.summaryTitle")}
                </h2>
                <div className={styles.vdotBadge}>
                  <span className={styles.vdotBadgeLabel}>
                    {t("result.vdot")}
                  </span>
                  <strong className={styles.vdotBadgeValue}>
                    {result?.vdot == null
                      ? "—"
                      : roundVdot(result.vdot).toFixed(1)}
                  </strong>
                </div>
              </div>

              <div className={styles.posterMain}>
                <div className={styles.heroMetric}>
                  <div className={styles.heroMetricTop}>
                    <p className={styles.posterEyebrow}>
                      {highlight
                        ? rowLabel(highlight, share, t)
                        : t("result.finish")}
                    </p>
                    {result ? (
                      <span className={styles.sourceChip}>
                        {t("result.source")}{" "}
                        {sourceSummary(share, t, result.sourceTimeSec)}
                      </span>
                    ) : null}
                  </div>
                  <div className={styles.heroMetricReadout}>
                    <p
                      className={styles.posterWatts}
                      data-wide={wide ? "true" : "false"}
                    >
                      <span className={styles.posterNumber}>
                        {highlightTime == null
                          ? "—"
                          : formatPredictedClock(highlightTime)}
                      </span>
                    </p>
                    <p className={styles.posterProtocol}>
                      {highlightPace != null
                        ? pacePair(highlightPace, share.unit)
                        : t("result.empty")}
                    </p>
                  </div>
                  {highlight?.range ? (
                    <div
                      className={styles.rangeBar}
                      role="group"
                      aria-label={t("range.label")}
                    >
                      <div className={styles.rangeTrack} aria-hidden="true">
                        <span
                          className={styles.rangeFill}
                          style={{ width: `${rangeMarkerPct}%` }}
                        />
                        <span
                          className={styles.rangeMarker}
                          style={{ left: `${rangeMarkerPct}%` }}
                        />
                      </div>
                      <dl className={styles.rangePoints}>
                        <div className={styles.rangePoint}>
                          <dt>{t("range.ideal")}</dt>
                          <dd>
                            {formatPredictedClock(highlight.range.idealSec)}
                          </dd>
                        </div>
                        <div
                          className={`${styles.rangePoint} ${styles.rangePointExpected}`}
                        >
                          <dt>{t("range.expected")}</dt>
                          <dd>
                            {formatPredictedClock(highlight.range.expectedSec)}
                          </dd>
                        </div>
                        <div
                          className={`${styles.rangePoint} ${styles.rangePointEnd}`}
                        >
                          <dt>{t("range.conservative")}</dt>
                          <dd>
                            {formatPredictedClock(
                              highlight.range.conservativeSec,
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>
                  ) : null}
                  {gap && !highlight?.isSource ? (
                    <p className={styles.posterHint}>
                      {t(`result.gap.${gap}`)} · {t("endurance.why")}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className={styles.enduranceSection}>
                <div className={styles.enduranceHeader}>
                  <span className={styles.enduranceLabel}>
                    <SlidersHorizontal
                      className="size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    {t("endurance.label")}
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label={t("endurance.label")}
                  className={styles.enduranceGroup}
                >
                  {ENDURANCE_TIERS.map((tier) => {
                    const checked = share.endurance === tier;
                    return (
                      <button
                        key={tier}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        className={styles.endurancePill}
                        onClick={() => switchEndurance(tier)}
                      >
                        <span className={styles.endurancePillTitle}>
                          {t(`endurance.tiers.${tier}.title`)}
                        </span>
                        <span className={styles.endurancePillSub}>
                          {t(
                            share.unit === "mi"
                              ? `endurance.tiers.${tier}.volumeMi`
                              : `endurance.tiers.${tier}.volumeKm`,
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className={styles.enduranceNote}>
                  {t(`endurance.tiers.${share.endurance}.note`)}
                </p>
              </div>

              <div className={styles.predictWrap}>
                <table className={styles.predictTable}>
                  <caption className="sr-only">{t("result.caption")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("result.headers.race")}</th>
                      <th scope="col">{t("result.headers.time")}</th>
                      <th
                        scope="col"
                        className={
                          share.unit === "km"
                            ? styles.pacePrimary
                            : styles.paceSecondary
                        }
                      >
                        {t("result.headers.paceKm")}
                      </th>
                      <th
                        scope="col"
                        className={
                          share.unit === "mi"
                            ? styles.pacePrimary
                            : styles.paceSecondary
                        }
                      >
                        {t("result.headers.paceMi")}
                      </th>
                      <th scope="col" className={styles.bandCol}>
                        <span className="sr-only">{t("actions.paceBand")}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const time = displayedRaceTimeSec(
                        row,
                        result?.sourceTimeSec ?? null,
                      );
                      const pace = displayedRacePaceSecPerKm(row, result);
                      const label = rowLabel(row, share, t);
                      const rowBandHref = buildPaceBandHref({
                        key: row.key,
                        distanceKm: row.distanceKm,
                        timeSec: time,
                        unit: share.unit,
                      });
                      return (
                        <tr
                          key={row.key}
                          data-highlight={
                            row.key === highlightKey ? "true" : "false"
                          }
                          data-source={row.isSource ? "true" : "false"}
                        >
                          <th scope="row">
                            <span className={styles.rowName}>
                              <span>{label}</span>
                              {row.isSource ? (
                                <span className={styles.sourceMark}>
                                  {t("result.sourceMark")}
                                </span>
                              ) : null}
                            </span>
                          </th>
                          <td
                            data-label={t("result.headers.time")}
                            className={styles.timeCol}
                          >
                            <span className={styles.rowTime}>
                              {time == null ? "—" : formatPredictedClock(time)}
                            </span>
                            {row.range ? (
                              <span className={styles.rowRange}>
                                {formatPredictedClock(row.range.idealSec)}–
                                {formatPredictedClock(row.range.conservativeSec)}
                              </span>
                            ) : null}
                          </td>
                          <td
                            data-label={t("result.headers.paceKm")}
                            className={
                              share.unit === "km"
                                ? styles.pacePrimary
                                : styles.paceSecondary
                            }
                          >
                            {pace == null ? "—" : formatPaceClock(pace)}
                          </td>
                          <td
                            data-label={t("result.headers.paceMi")}
                            className={
                              share.unit === "mi"
                                ? styles.pacePrimary
                                : styles.paceSecondary
                            }
                          >
                            {pace == null
                              ? "—"
                              : formatPaceClock(pace * KM_PER_MILE)}
                          </td>
                          <td className={styles.bandCol}>
                            {rowBandHref ? (
                              <a
                                href={rowBandHref}
                                hrefLang={locale !== "en" ? "en" : undefined}
                                className={styles.rowBandLink}
                                aria-label={t("actions.paceBandRowAria", {
                                  race: label,
                                })}
                                onClick={() =>
                                  trackMarketingEvent("related_tool_clicked", {
                                    tool_id: "race_time_predictor",
                                    href: rowBandHref,
                                    location: "race_predictor_row_pace_band",
                                  })
                                }
                              >
                                {t("actions.paceBandRow")} →
                              </a>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {trainingBands && trainingBands.length > 0 ? (
                <div className={styles.trainingBlock}>
                  <details className={styles.trainingDisclosure}>
                    <summary className={styles.trainingSummary}>
                      <span className={styles.trainingSummaryLeft}>
                        <ChevronDown
                          className={styles.disclosureChevron}
                          aria-hidden="true"
                        />
                        <span className={styles.trainingTitle}>
                          {t("trainingPaces.title")}
                        </span>
                        <span className={styles.trainingSubtitle}>
                          {t("trainingPaces.toggle")}
                        </span>
                      </span>
                      <span className={styles.trainingPreviewPills}>
                        {trainingBands.map((band) => (
                          <span
                            key={band.zone}
                            data-zone={band.zone}
                            className={styles.trainingMiniChip}
                          >
                            <span
                              className={styles.trainingZoneDot}
                              aria-hidden="true"
                            />
                            <em>{t(`trainingPaces.zones.${band.zone}.code`)}</em>{" "}
                            {formatPaceClock(band.fastSec)}
                          </span>
                        ))}
                      </span>
                    </summary>
                    <div className={styles.trainingGrid}>
                      {trainingBands.map((band) => (
                        <div
                          key={band.zone}
                          data-zone={band.zone}
                          className={styles.trainingCard}
                        >
                          <div className={styles.trainingCardHead}>
                            <span className={styles.trainingZoneBadge}>
                              {t(`trainingPaces.zones.${band.zone}.code`)}
                            </span>
                            <span className={styles.trainingZoneName}>
                              {t(`trainingPaces.zones.${band.zone}.name`)}
                            </span>
                          </div>
                          <p className={styles.trainingZonePace}>
                            {formatPaceClock(band.fastSec)}–
                            {formatPaceClock(band.slowSec)}
                            <span>{paceUnitSuffix}</span>
                          </p>
                          <p className={styles.trainingZoneHint}>
                            {t(`trainingPaces.zones.${band.zone}.hint`)}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className={styles.trainingFooter}>
                      <a
                        href={`${prefix}/vdot-calculator`}
                        className={styles.trainingVdotLink}
                      >
                        {t("result.handoffVdot")} →
                      </a>
                    </div>
                  </details>
                </div>
              ) : null}

              <div className={styles.resultActionsDock}>
                <ToolResultActions
                  className={styles.resultActionsRow}
                  leading={
                    highlightBandHref ? (
                      <a
                        href={highlightBandHref}
                        hrefLang={locale !== "en" ? "en" : undefined}
                        className={styles.paceBandCta}
                        onClick={() =>
                          trackMarketingEvent("related_tool_clicked", {
                            tool_id: "race_time_predictor",
                            href: highlightBandHref,
                            location: "race_predictor_result_cta",
                          })
                        }
                      >
                        {t("actions.paceBand")} →
                      </a>
                    ) : (
                      <a href={`${prefix}/vdot-calculator`}>
                        {t("result.handoffVdot")}
                      </a>
                    )
                  }
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={!result?.vdotSupported}
                    onClick={() => void onCopyPredictions()}
                  >
                    {copiedSummary ? (
                      <Check className="size-3.5" aria-hidden />
                    ) : (
                      <Copy className="size-3.5" aria-hidden />
                    )}
                    {copiedSummary
                      ? t("actions.copiedPredictions")
                      : t("actions.copyPredictions")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={!result}
                    onClick={() => void onShare()}
                  >
                    {copiedLink ? (
                      <Check className="size-3.5" aria-hidden />
                    ) : (
                      <Share2 className="size-3.5" aria-hidden />
                    )}
                    {copiedLink
                      ? t("result.linkCopied")
                      : t("actions.copyShareLink")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={!result}
                    onClick={onPrint}
                  >
                    <Printer className="size-3.5" aria-hidden />
                    {t("result.print")}
                  </Button>
                </ToolResultActions>
              </div>
            </div>
          </section>

          <div className={styles.resultFootnotes}>
            <p className={styles.formulaEcho}>{t("result.formula")}</p>
            {result?.vdotSupported ? (
              <div className={styles.resultGuidance}>
                <p>{t("result.guidance.equivalent")}</p>
                {source === "file" ? (
                  <p>{t("result.guidance.file")}</p>
                ) : null}
                <a href="#prediction-accuracy">
                  {t("result.guidance.learn")} →
                </a>
              </div>
            ) : null}
          </div>

          {warning ? (
            <p role="status" className={styles.alert}>
              {warning}
            </p>
          ) : null}
          {shareError ? (
            <p role="alert" className={styles.alert}>
              {t("result.shareError")}
            </p>
          ) : null}
        </div>
      </div>

      {method}
    </div>
  );
}

function emptyRows(preset: RaceTimeShareState["preset"]): PredictedRaceRow[] {
  return PREDICT_RACE_KEYS.map((key) => ({
    key,
    distanceKm: raceDistanceKm(key),
    timeSec: null,
    paceSecPerKm: null,
    range: null,
    isSource: key === preset,
  }));
}

function rowLabel(
  row: PredictedRaceRow,
  share: RaceTimeShareState,
  t: ReturnType<typeof useTranslations>,
) {
  if (row.key !== "custom") return t(`presets.${row.key}`);
  const value = kmToDistance(row.distanceKm, share.unit);
  return `${String(Number(value.toFixed(2)))} ${share.unit === "mi" ? t("units.mi") : t("units.km")}`;
}

function sourceSummary(
  share: RaceTimeShareState,
  t: ReturnType<typeof useTranslations>,
  sourceTimeSec: number,
) {
  const name =
    share.preset === "custom"
      ? `${share.distance || "—"} ${share.unit === "mi" ? t("units.mi") : t("units.km")}`
      : t(`presets.${share.preset}`);
  return `${name} · ${formatPredictedClock(sourceTimeSec)}`;
}

function pacePair(secPerKm: number | null, unit: DistanceUnit) {
  if (secPerKm == null) return "—";
  const kmText = `${formatPaceClock(secPerKm)}/km`;
  const miText = `${formatPaceClock(secPerKm * KM_PER_MILE)}/mi`;
  return unit === "mi" ? `${miText} · ${kmText}` : `${kmText} · ${miText}`;
}
