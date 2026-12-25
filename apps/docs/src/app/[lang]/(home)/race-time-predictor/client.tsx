"use client";

import {
  useEffect,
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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { localePrefix } from "@/lib/locale-url";
import { trackMarketingEvent } from "@/lib/analytics";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  KM_PER_MILE,
  formatPaceClock,
  kmToDistance,
  pacePartsToSeconds,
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

const units = (["km", "mi"] as const).map((value) => ({ value, label: value }));

function DistanceField({
  id,
  label,
  unit,
  value,
  onChange,
  placeholder,
  hint,
}: {
  id: string;
  label: string;
  unit: DistanceUnit;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  const t = useTranslations("raceTimePredictor.client");
  const invalid =
    value.trim() !== "" && distanceKmFromInput(value, unit) == null;
  const description = invalid ? t("warnings.invalid") : hint;
  return (
    <Field className="gap-2" data-invalid={invalid}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          aria-invalid={invalid}
          className="aria-invalid:ring-0"
          aria-describedby={description ? `${id}-description` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>{t(`units.${unit}`)}</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
      {invalid ? (
        <FieldError id={`${id}-description`}>{description}</FieldError>
      ) : hint ? (
        <FieldDescription id={`${id}-description`}>{hint}</FieldDescription>
      ) : null}
    </Field>
  );
}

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
  const paceButtonRef = useRef<HTMLButtonElement>(null);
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

  const paceInvalid =
    editingPace &&
    pacePartsToSeconds({
      minutes: Number(paceDraftMinutes),
      seconds: Number(paceDraftSeconds),
    }) == null;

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

  const closePaceEditor = () => {
    setEditingPace(false);
    window.requestAnimationFrame(() => paceButtonRef.current?.focus());
  };

  const onPaceEditorKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      closePaceEditor();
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
        <Tabs
          id="calculator"
          className={styles.board}
          value={source}
          onValueChange={(value) => {
            if (value !== "manual" && value !== "file") return;
            setSource(value);
            if (value === "manual") setFileName("");
          }}
        >
          <div className={styles.topBar}>
            <TabsList
              aria-label={t("source.label")}
              className="h-auto w-full"
            >
              <TabsTrigger value="manual" className={styles.tab}>
                <Timer aria-hidden="true" />
                {t("tabs.manual")}
              </TabsTrigger>
              <TabsTrigger value="file" className={styles.tab}>
                <FileUp aria-hidden="true" />
                {t("tabs.file")}
                <span className={styles.tabExt}>{t("tabs.fileExt")}</span>
              </TabsTrigger>
            </TabsList>
            <ToolChoiceGroup
              value={share.unit}
              onValueChange={switchDistanceUnit}
              label={t("units.label")}
              options={units}
            />
          </div>

          <TabsContent value="manual" className="mt-4">
            <FieldGroup className="gap-4">
              <Field className="gap-2">
                <FieldTitle id="race-preset-label">
                  {t("inputs.preset.label")}
                </FieldTitle>
                <ToggleGroup
                  aria-labelledby="race-preset-label"
                  type="single"
                  variant="outline"
                  spacing={1}
                  value={share.preset}
                  onValueChange={(value) => {
                    const preset = PRESETS.find((key) => key === value);
                    if (preset) applyPreset(preset);
                  }}
                  className="flex-wrap"
                >
                  {PRESETS.map((value) => (
                    <ToggleGroupItem
                      key={value}
                      value={value}
                      className="flex-auto px-2"
                    >
                      {t(`presets.${value}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Field>

              {share.preset === "custom" && (
                <DistanceField
                  id="race-distance"
                  label={t("inputs.distance.label")}
                  unit={share.unit}
                  value={share.distance}
                  onChange={(distance) => patch({ distance })}
                />
              )}

              <FieldSet className={styles.clock}>
                <FieldLegend variant="label" className="mb-2">
                  {t("inputs.time.label")}
                </FieldLegend>
                <div className="grid grid-cols-3 gap-2">
                  {(["hours", "minutes", "seconds"] as const).map((part) => (
                    <Field
                      key={part}
                      data-invalid={timeInvalid}
                      className="min-w-0"
                    >
                      <InputGroup className="h-11">
                        <InputGroupInput
                          id={`race-${part}`}
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          placeholder={part === "hours" ? "0" : "00"}
                          value={share[part]}
                          aria-invalid={timeInvalid}
                          aria-describedby={
                            timeInvalid ? "race-time-error" : undefined
                          }
                          className="h-full text-center tabular-nums aria-invalid:ring-0"
                          onChange={(event) => {
                            setEditingPace(false);
                            patch({ mode: "race", [part]: event.target.value });
                          }}
                        />
                        <InputGroupAddon align="inline-end">
                          <FieldLabel htmlFor={`race-${part}`}>
                            {t(`inputs.time.${part}`)}
                          </FieldLabel>
                        </InputGroupAddon>
                      </InputGroup>
                    </Field>
                  ))}
                </div>
                {timeInvalid && (
                  <FieldError id="race-time-error">
                    {Number(share.minutes) >= 60
                      ? `${t("inputs.time.minutes")} < 60`
                      : Number(share.seconds) >= 60
                        ? `${t("inputs.time.seconds")} < 60`
                        : t("warnings.invalid")}
                  </FieldError>
                )}
              </FieldSet>

              {editingPace ? (
                <FieldSet className="min-w-0 gap-2">
                  <FieldLegend variant="label" className="mb-2">
                    {t("inlinePace.editHint")} ({paceUnitSuffix})
                  </FieldLegend>
                  <div className="flex items-end gap-2">
                    {(["minutes", "seconds"] as const).map((part) => {
                      const minutes = part === "minutes";
                      const id = minutes
                        ? "race-inline-pace-min"
                        : "race-inline-pace-sec";
                      return (
                        <Field
                          key={part}
                          data-invalid={paceInvalid}
                          className="min-w-0 gap-1.5"
                        >
                          <FieldLabel htmlFor={id}>
                            {t(`inputs.pace.${part}`)}
                          </FieldLabel>
                          <Input
                            ref={minutes ? paceMinutesRef : undefined}
                            id={id}
                            inputMode="numeric"
                            autoComplete="off"
                            value={
                              minutes ? paceDraftMinutes : paceDraftSeconds
                            }
                            aria-invalid={paceInvalid}
                            aria-describedby={
                              paceInvalid ? "race-pace-error" : undefined
                            }
                            onChange={({ target }) =>
                              minutes
                                ? updateInlinePace(
                                    target.value,
                                    paceDraftSeconds,
                                  )
                                : updateInlinePace(
                                    paceDraftMinutes,
                                    target.value,
                                  )
                            }
                            onKeyDown={onPaceEditorKeyDown}
                          />
                        </Field>
                      );
                    })}
                    <Button type="button" size="lg" onClick={closePaceEditor}>
                      {t("inlinePace.doneAction")}
                    </Button>
                  </div>
                  {paceInvalid && (
                    <FieldError id="race-pace-error">
                      {Number(paceDraftSeconds) >= 60
                        ? `${t("inputs.pace.seconds")} < 60`
                        : `${t("inputs.pace.label")} > 0`}
                    </FieldError>
                  )}
                </FieldSet>
              ) : (
                <Button
                  ref={paceButtonRef}
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="h-auto w-full flex-wrap justify-between gap-2 py-2 whitespace-normal"
                  onClick={openPaceEditor}
                >
                  <span>
                    {t("inlinePace.label")}{" "}
                    <strong className="tabular-nums">
                      {livePacePerActiveUnit == null
                        ? "—"
                        : `${formatPaceClock(livePacePerActiveUnit)}${paceUnitSuffix}`}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Pencil data-icon="inline-start" aria-hidden="true" />
                    {t("inlinePace.editAction")}
                  </span>
                </Button>
              )}

              <Field className="gap-2">
                <FieldTitle id="race-quick-label">
                  {t("quickPresets.label")}
                </FieldTitle>
                <ToggleGroup
                  type="single"
                  aria-labelledby="race-quick-label"
                  variant="outline"
                  spacing={2}
                  className={styles.quickPresets}
                  value={activePresetMatch ?? ""}
                  onValueChange={(id) => {
                    const preset = QUICK_RACE_PRESETS.find(
                      (item) => item.id === id,
                    );
                    if (preset) applyQuickPreset(preset);
                  }}
                >
                  {QUICK_RACE_PRESETS.map(({ id }) => (
                    <ToggleGroupItem
                      key={id}
                      value={id}
                      className="flex-auto px-2"
                    >
                      {t(`quickPresets.${id}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </Field>

              <details
                className={styles.disclosure}
                open={Boolean(share.target.trim())}
              >
                <summary className={styles.disclosureSummary}>
                  <ChevronDown
                    className={styles.disclosureChevron}
                    aria-hidden="true"
                  />
                  {t("customTargetToggle")}
                </summary>
                <div className={styles.disclosureBody}>
                  <DistanceField
                    id="race-target"
                    label={t("inputs.customTarget.label")}
                    unit={share.unit}
                    value={share.target}
                    placeholder={t("inputs.customTarget.placeholder")}
                    hint={t("inputs.customTarget.hint")}
                    onChange={(target) => patch({ target })}
                  />
                </div>
              </details>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="file" className="mt-4">
            <RaceFileInput
              onResult={({ filename, window }) => applyFile(filename, window)}
              onReset={() => setFileName("")}
            />
          </TabsContent>

          {fileName && (
            <p role="status" className={styles.fileHint}>
              {t("file.fromFile", { name: fileName })}
            </p>
          )}
        </Tabs>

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
                  {locale !== "zh" && gap && !highlight?.isSource ? (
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
                {locale !== "zh" && <p>{t("result.guidance.equivalent")}</p>}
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
