"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, FileUp, Printer, Share2, Timer } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { buildToolAppUrl } from "@shared/product-analytics";
import {
  VDOT_ZONE_KEYS,
  VDOT_ZONE_PERCENTAGES,
  formatRaceDuration,
  type VdotZoneKey,
} from "@shared/vdot";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolResultActions } from "@/components/ToolResultActions";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { trackToolEvent } from "@/lib/tool-analytics";
import {
  briefRaceEquivalents,
  roundPaceSeconds,
  trainingPaceBands,
  vdotFromRace,
  type PaceUnit,
} from "@/lib/vdot-calculator";
import { parseFlexibleTime, parseTimeParts } from "@/lib/vdot-time";
import { VdotFileInput } from "./file-input";
import {
  VDOT_PRESET_METERS,
  exampleVdotInputs,
  type VdotPreset,
  type VdotShareInputs,
} from "./share-inputs";
import styles from "./vdot-calculator.module.css";

const PRESET_KEYS = Object.keys(VDOT_PRESET_METERS) as Array<
  keyof typeof VDOT_PRESET_METERS
>;

const ALL_PRESETS: readonly VdotPreset[] = [...PRESET_KEYS, "custom"];

const EQUIVALENT_KEYS = ["5k", "10k", "half", "marathon"] as const;

const RACE_LABEL = {
  "5k": "5k",
  "10k": "10k",
  half: "half",
  marathon: "full",
} as const;

const ZONE_NAME: Record<VdotZoneKey, string> = {
  E: "easy",
  M: "marathon",
  T: "threshold",
  I: "interval",
  R: "repetition",
};

function paceLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function sanitizeIntPart(raw: string, maxLen: number) {
  return raw.replace(/\D/g, "").slice(0, maxLen);
}

function sanitizeSecondsPart(raw: string) {
  const normalized = raw.replace(",", ".").replace(/[^\d.]/g, "");
  const [whole, ...rest] = normalized.split(".");
  if (rest.length === 0) return whole.slice(0, 2);
  return `${whole.slice(0, 2)}.${rest.join("").slice(0, 3)}`;
}

function clockParts(total: number) {
  const rounded = Math.max(0, Math.round(total * 1000) / 1000);
  const wholeMinutes = Math.floor(rounded / 60);
  const hrs = Math.floor(wholeMinutes / 60);
  const mins = wholeMinutes % 60;
  const rawSec = Number((rounded - wholeMinutes * 60).toFixed(3));
  const secStr = Number.isInteger(rawSec)
    ? String(rawSec).padStart(2, "0")
    : rawSec < 10
      ? `0${rawSec}`
      : String(rawSec);
  const minStr = String(mins).padStart(2, "0");
  return {
    hours: hrs > 0 ? String(hrs) : "",
    minutes: minStr,
    seconds: secStr,
    clock: hrs > 0 ? `${hrs}:${minStr}:${secStr}` : `${mins}:${secStr}`,
  };
}

export function VdotCalculatorClient({
  methods,
  initialInputs,
}: {
  methods: ReactNode;
  initialInputs: VdotShareInputs;
}) {
  const t = useTranslations("vdotCalculator.client");
  const locale = useLocale();
  const prefix = localePrefix(locale);
  const initialClock =
    initialInputs.timeSec == null ? null : clockParts(initialInputs.timeSec);
  const [preset, setPreset] = useState<VdotPreset>(initialInputs.preset);
  const [customKm, setCustomKm] = useState(initialInputs.customKm);
  const [hours, setHours] = useState(initialClock?.hours ?? "");
  const [minutes, setMinutes] = useState(initialClock?.minutes ?? "");
  const [seconds, setSeconds] = useState(initialClock?.seconds ?? "");
  const [clockText, setClockText] = useState(initialClock?.clock ?? "");
  const [timeMode, setTimeMode] = useState<"parts" | "clock">("parts");
  const [timeSource, setTimeSource] = useState<"parts" | "clock" | "exact">(
    initialInputs.timeSec == null ? "parts" : "exact",
  );
  const [exactTime, setExactTime] = useState<number | null>(
    initialInputs.timeSec,
  );
  const [unit, setUnit] = useState<PaceUnit>(initialInputs.unit);
  const [example, setExample] = useState(initialInputs.example);
  const [entry, setEntry] = useState<"manual" | "file">("manual");
  const [fileName, setFileName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const completed = useRef<string | null>(null);

  const distanceM = useMemo(() => {
    if (preset !== "custom") return VDOT_PRESET_METERS[preset];
    const km = Number(customKm.trim().replace(",", "."));
    if (!Number.isFinite(km) || km <= 0) return null;
    return km * 1000;
  }, [customKm, preset]);

  const timeSec = useMemo(() => {
    if (timeSource === "exact") return exactTime;
    if (timeSource === "clock") {
      return clockText.trim() ? parseFlexibleTime(clockText) : null;
    }
    return parseTimeParts(hours, minutes, seconds);
  }, [clockText, exactTime, hours, minutes, seconds, timeSource]);

  const partsInvalid = useMemo(() => {
    if (timeMode !== "parts" || timeSource !== "parts") return false;
    const minTrim = minutes.trim();
    const secTrim = seconds.trim();
    if (minTrim !== "" && Number(minTrim) >= 60) return true;
    if (secTrim !== "" && Number(secTrim) >= 60) return true;
    if (minTrim !== "" && secTrim !== "" && timeSec == null) return true;
    return false;
  }, [minutes, seconds, timeMode, timeSec, timeSource]);

  const clockInvalid =
    timeMode === "clock" &&
    clockText.trim() !== "" &&
    timeSource === "clock" &&
    timeSec == null;
  const distanceInvalid =
    preset === "custom" && customKm.trim() !== "" && distanceM == null;

  const result = useMemo(() => {
    if (distanceM == null || timeSec == null) return null;
    const vdot = vdotFromRace(distanceM, timeSec);
    const equivalents = briefRaceEquivalents(distanceM, timeSec);
    const bands = vdot == null ? null : trainingPaceBands(vdot, unit);
    if (vdot == null || equivalents == null || bands == null) return null;
    const paceSecPerKm = timeSec / (distanceM / 1000);
    return {
      vdot,
      distanceM,
      timeSec,
      paceSec: roundPaceSeconds(paceSecPerKm, unit),
      bands,
      equivalents,
    };
  }, [distanceM, timeSec, unit]);

  const computeInvalid =
    distanceM != null && timeSec != null && result == null;

  useEffect(() => {
    const current = new URL(window.location.href);
    const next = new URL(current.href);
    next.search = "";
    if (result) {
      next.searchParams.set("d", String(result.distanceM));
      next.searchParams.set("t", String(result.timeSec));
      if (unit === "mi") next.searchParams.set("unit", "mi");
      if (example) next.searchParams.set("example", "1");
    }
    next.hash = current.hash;
    if (
      `${next.pathname}${next.search}${next.hash}` !==
      `${current.pathname}${current.search}${current.hash}`
    ) {
      window.history.replaceState(window.history.state, "", next);
    }
  }, [example, result, unit]);

  useEffect(() => {
    if (!result) return;
    const signature = `${result.distanceM}|${result.timeSec}|${result.vdot}`;
    if (completed.current === signature) return;
    completed.current = signature;
    trackToolEvent("tool_completed", "vdot_calculator", {
      action: "calculate_vdot",
    });
  }, [result]);

  useEffect(
    () => () => {
      if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  const applyTime = (total: number, nextExample: boolean) => {
    const parts = clockParts(total);
    setHours(parts.hours);
    setMinutes(parts.minutes);
    setSeconds(parts.seconds);
    setClockText(parts.clock);
    setExactTime(total);
    setTimeSource("exact");
    setExample(nextExample);
  };

  const updateTimePart = (
    part: "hours" | "minutes" | "seconds",
    raw: string,
  ) => {
    const clean =
      part === "seconds" ? sanitizeSecondsPart(raw) : sanitizeIntPart(raw, 2);
    const nextHours = part === "hours" ? clean : hours;
    const nextMinutes = part === "minutes" ? clean : minutes;
    const nextSeconds = part === "seconds" ? clean : seconds;
    setHours(nextHours);
    setMinutes(nextMinutes);
    setSeconds(nextSeconds);
    setTimeSource("parts");
    setExactTime(null);
    setExample(false);
    const parsed = parseTimeParts(nextHours, nextMinutes, nextSeconds);
    if (parsed != null) {
      setClockText(clockParts(parsed).clock);
    } else if (!nextHours && !nextMinutes && !nextSeconds) {
      setClockText("");
    }
  };

  const toggleTimeMode = () => {
    if (timeMode === "parts") {
      if (timeSec != null) {
        setClockText(clockParts(timeSec).clock);
      } else if (!hours && !minutes && !seconds) {
        setClockText("");
      }
      setTimeMode("clock");
      return;
    }
    if (timeSec != null) {
      const parts = clockParts(timeSec);
      setHours(parts.hours);
      setMinutes(parts.minutes);
      setSeconds(parts.seconds);
    } else if (!clockText.trim()) {
      setHours("");
      setMinutes("");
      setSeconds("");
    }
    setTimeMode("parts");
  };

  const useExample = () => {
    const sample = exampleVdotInputs(unit);
    setPreset(sample.preset);
    setCustomKm("");
    setEntry("manual");
    setFileName(null);
    applyTime(sample.timeSec ?? 25 * 60, true);
    trackToolEvent("tool_started", "vdot_calculator", {
      action: "try_example",
    });
  };

  const onUnitChange = (value: string) => {
    if (value !== "km" && value !== "mi") return;
    setUnit(value);
  };

  const onShare = async () => {
    if (!result) return;
    const shareUrl = new URL(window.location.href);
    shareUrl.hash = "result";
    const url = shareUrl.toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: t("scorecard.title"), url });
        trackToolEvent("tool_result_copied", "vdot_calculator", {
          action: "share_result_card",
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      trackToolEvent("tool_result_copied", "vdot_calculator", {
        action: "copy_share_link",
      });
      setShareError(null);
      setCopied(true);
      if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      trackToolEvent("tool_failed", "vdot_calculator", {
        action: "copy_share_link",
        error_code: "clipboard_failed",
      });
      setShareError(t("scorecard.shareError"));
    }
  };

  const onPrint = () => {
    if (!result) return;
    trackToolEvent("tool_result_copied", "vdot_calculator", {
      action: "print_result_card",
    });
    window.print();
  };

  const distanceLabel =
    preset === "custom"
      ? t("scorecard.customDistance", {
          km:
            distanceM == null
              ? customKm
              : String(Math.round((distanceM / 1000) * 1000) / 1000),
        })
      : t(`presets.${preset}`);

  const unitOptions = [
    { value: "km" as const, label: t("scorecard.unitsMetric") },
    { value: "mi" as const, label: t("scorecard.unitsImperial") },
  ];

  const zonePreviewRows = useMemo(
    () =>
      VDOT_ZONE_KEYS.map((zone) => ({
        zone,
        lowPercent: VDOT_ZONE_PERCENTAGES[zone].low,
        highPercent: VDOT_ZONE_PERCENTAGES[zone].high,
      })),
    [],
  );

  const paceUnitLabel =
    unit === "mi" ? t("scorecard.paceMi") : t("scorecard.paceKm");

  const partsModeToggleLabel = `${t("inputs.time.units.hour")}:${t("inputs.time.units.minute")}:${t("inputs.time.units.second")}`;

  return (
    <div className={styles.work}>
      <div className={styles.workspace}>
        <section
          id="calculator"
          aria-labelledby="vdot-calculator-heading"
          className={styles.board}
        >
          <h2 id="vdot-calculator-heading" className="sr-only">
            {t("panel.inputTitle")}
          </h2>

          <Tabs
            value={entry}
            onValueChange={(next) => {
              if (next === "manual" || next === "file") setEntry(next);
            }}
            className={styles.tabs}
          >
            <div className={styles.topBar}>
              <TabsList
                aria-label={t("file.legend")}
                className="h-auto w-full"
              >
                <TabsTrigger value="manual" className={styles.tab}>
                  <Timer aria-hidden="true" />
                  <span>{t("file.manual")}</span>
                </TabsTrigger>
                <TabsTrigger value="file" className={styles.tab}>
                  <FileUp aria-hidden="true" />
                  <span>{t("file.upload")}</span>
                </TabsTrigger>
              </TabsList>
              <ToolChoiceGroup
                value={unit}
                onValueChange={onUnitChange}
                label={t("scorecard.switchUnits")}
                options={unitOptions}
              />
            </div>

            <TabsContent value="manual" className="mt-4">
              <FieldGroup className="gap-4">
                <Field className="gap-2">
                  <FieldTitle id="vdot-distance-label">
                    {t("inputs.distancePreset.label")}
                  </FieldTitle>
                  <ToggleGroup
                    aria-labelledby="vdot-distance-label"
                    type="single"
                    variant="outline"
                    spacing={1}
                    value={preset}
                    onValueChange={(value) => {
                      const next = ALL_PRESETS.find((key) => key === value);
                      if (!next) return;
                      setPreset(next);
                      setExample(false);
                    }}
                    className={styles.presetGroup}
                  >
                    {ALL_PRESETS.map((key) => (
                      <ToggleGroupItem
                        key={key}
                        value={key}
                        className={styles.presetItem}
                      >
                        {t(`presets.${key}`)}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>

                {preset === "custom" ? (
                  <Field
                    className="gap-1.5"
                    data-invalid={distanceInvalid || undefined}
                  >
                    <FieldLabel htmlFor="vdot-custom-distance">
                      {t("inputs.distanceCustom.label")}
                    </FieldLabel>
                    <InputGroup className="h-10">
                      <InputGroupInput
                        id="vdot-custom-distance"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="10"
                        value={customKm}
                        aria-invalid={distanceInvalid || undefined}
                        aria-describedby={
                          distanceInvalid
                            ? "vdot-custom-distance-error"
                            : undefined
                        }
                        className="h-full tabular-nums aria-invalid:ring-0"
                        onChange={(event) => {
                          setCustomKm(event.target.value);
                          setExample(false);
                        }}
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupText>
                          {t("scorecard.unitsMetric")}
                        </InputGroupText>
                      </InputGroupAddon>
                    </InputGroup>
                    {distanceInvalid ? (
                      <FieldError id="vdot-custom-distance-error">
                        {t("errors.distance")}
                      </FieldError>
                    ) : null}
                  </Field>
                ) : null}

                <FieldSet className={styles.clock}>
                  <div className={styles.timeHeader}>
                    <FieldLegend variant="label" className="mb-0">
                      {t("inputs.time.label")}
                    </FieldLegend>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className={styles.timeModeToggle}
                      aria-pressed={timeMode === "clock"}
                      onClick={toggleTimeMode}
                    >
                      {timeMode === "parts"
                        ? t("inputs.time.clockLabel")
                        : partsModeToggleLabel}
                    </Button>
                  </div>

                  {timeMode === "parts" ? (
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ["hours", hours, t("inputs.time.units.hour")],
                          ["minutes", minutes, t("inputs.time.units.minute")],
                          ["seconds", seconds, t("inputs.time.units.second")],
                        ] as const
                      ).map(([key, value, label]) => {
                        const inputId = `vdot-time-${key}`;
                        return (
                          <Field
                            key={key}
                            data-invalid={partsInvalid || undefined}
                            className="min-w-0"
                          >
                            <InputGroup className="h-11">
                              <InputGroupInput
                                id={inputId}
                                type="text"
                                inputMode={
                                  key === "seconds" ? "decimal" : "numeric"
                                }
                                autoComplete="off"
                                placeholder={key === "hours" ? "0" : "00"}
                                value={value}
                                aria-invalid={partsInvalid || undefined}
                                aria-describedby={
                                  partsInvalid ? "vdot-time-error" : undefined
                                }
                                className="h-full text-center tabular-nums placeholder:text-muted-foreground/55 aria-invalid:ring-0"
                                onChange={(event) =>
                                  updateTimePart(key, event.target.value)
                                }
                              />
                              <InputGroupAddon align="inline-end">
                                <FieldLabel
                                  htmlFor={inputId}
                                  className={styles.unitAddon}
                                >
                                  {label}
                                </FieldLabel>
                              </InputGroupAddon>
                            </InputGroup>
                          </Field>
                        );
                      })}
                    </div>
                  ) : (
                    <Field
                      className="gap-1.5"
                      data-invalid={clockInvalid || undefined}
                    >
                      <FieldLabel htmlFor="vdot-clock" className="sr-only">
                        {t("inputs.time.clockLabel")}
                      </FieldLabel>
                      <InputGroup className="h-11">
                        <InputGroupInput
                          id="vdot-clock"
                          type="text"
                          inputMode="text"
                          autoComplete="off"
                          placeholder={t("inputs.time.clockPlaceholder")}
                          value={clockText}
                          aria-invalid={clockInvalid || undefined}
                          aria-describedby={
                            clockInvalid
                              ? "vdot-clock-error vdot-clock-help"
                              : "vdot-clock-help"
                          }
                          className="h-full tabular-nums aria-invalid:ring-0"
                          onChange={(event) => {
                            const val = event.target.value;
                            setClockText(val);
                            setTimeSource("clock");
                            setExactTime(null);
                            setExample(false);
                            if (!val.trim()) {
                              setHours("");
                              setMinutes("");
                              setSeconds("");
                              return;
                            }
                            const parsed = parseFlexibleTime(val);
                            if (parsed == null) return;
                            const parts = clockParts(parsed);
                            setHours(parts.hours);
                            setMinutes(parts.minutes);
                            setSeconds(parts.seconds);
                          }}
                        />
                      </InputGroup>
                      <FieldDescription
                        id="vdot-clock-help"
                        className={styles.clockHelp}
                      >
                        {t("inputs.time.help")}
                      </FieldDescription>
                    </Field>
                  )}

                  {partsInvalid ? (
                    <FieldError id="vdot-time-error">
                      {t("errors.timeFormat")}
                    </FieldError>
                  ) : null}
                  {clockInvalid ? (
                    <FieldError id="vdot-clock-error">
                      {t("errors.timeFormat")}
                    </FieldError>
                  ) : null}
                  {computeInvalid ? (
                    <FieldError id="vdot-compute-error">
                      {t("errors.compute")}
                    </FieldError>
                  ) : null}
                </FieldSet>
              </FieldGroup>
            </TabsContent>

            <TabsContent value="file" className="mt-4">
              <VdotFileInput
                active={entry === "file"}
                onApply={({
                  distanceM: meters,
                  timeSec: effort,
                  filename,
                }) => {
                  const matched = PRESET_KEYS.find(
                    (key) => Math.abs(VDOT_PRESET_METERS[key] - meters) < 1,
                  );
                  if (matched) {
                    setPreset(matched);
                    setCustomKm("");
                  } else {
                    setPreset("custom");
                    setCustomKm(
                      String(Math.round((meters / 1000) * 1000) / 1000),
                    );
                  }
                  setFileName(filename);
                  applyTime(effort, false);
                  trackToolEvent("tool_started", "vdot_calculator", {
                    action: "activity_file",
                  });
                }}
              />
            </TabsContent>
          </Tabs>

          {fileName ? (
            <p className={styles.fileSource} role="status">
              {t("file.source", { filename: fileName })}
            </p>
          ) : null}
        </section>

        <div className={styles.posterWrap}>
          <section id="result" aria-live="polite" className={styles.poster}>
            <div className={styles.posterSheet}>
              <div className={styles.posterBrand}>
                <h2 className={styles.posterHeading}>
                  {t("scorecard.title")}
                </h2>
                <div className={styles.posterBrandRight}>
                  {result ? (
                    example ? (
                      <span className={styles.exampleChip}>
                        {t("example.note")}
                      </span>
                    ) : (
                      <span className={styles.sourceChip}>
                        {distanceLabel} · {formatRaceDuration(result.timeSec)}
                      </span>
                    )
                  ) : null}
                  <p className={styles.posterMark}>Trainingload.ai</p>
                </div>
              </div>

              {result ? (
                <>
                  <div className={styles.posterMain}>
                    <div className={styles.vdotPrimary}>
                      <p className={styles.heroEyebrow}>{t("result.vdot")}</p>
                      <p
                        className={styles.posterNumber}
                        data-wide={result.vdot >= 100 || undefined}
                      >
                        {result.vdot.toFixed(1)}
                      </p>
                      <p className={styles.methodLine}>
                        {t("scorecard.method", {
                          distance: distanceLabel,
                          time: formatRaceDuration(result.timeSec),
                        })}
                      </p>
                    </div>

                    <div className={styles.prideCard}>
                      <p className={styles.eyebrow}>
                        {t("scorecard.paceLabel")}
                      </p>
                      <p className={styles.prideFigure}>
                        <span>
                          {result.paceSec == null
                            ? "—"
                            : paceLabel(result.paceSec)}
                        </span>
                        <span className={styles.prideUnit}>
                          {paceUnitLabel}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className={styles.posterZones} id="paces">
                    <div className={styles.subHeader}>
                      <h3 className={styles.subHeading}>
                        {t("trainingPaces.title")}
                      </h3>
                      <span className={styles.subMeta}>{paceUnitLabel}</span>
                    </div>
                    <ol className={styles.zoneList}>
                      {result.bands.map((band) => (
                        <li
                          key={band.zone}
                          className={styles.zoneRow}
                          data-zone={band.zone}
                        >
                          <span className={styles.zoneBadge}>{band.zone}</span>
                          <span className={styles.zoneMeta}>
                            <span className={styles.zoneName}>
                              {t(
                                `trainingPaces.rows.${ZONE_NAME[band.zone]}.label`,
                              )}
                            </span>
                            <span className={styles.zonePercent}>
                              {Math.round(band.lowPercent * 100)}–
                              {Math.round(band.highPercent * 100)}%
                            </span>
                          </span>
                          <span className={styles.zoneFigure}>
                            {paceLabel(band.fastSec)}–{paceLabel(band.slowSec)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className={styles.posterTables} id="equivalents">
                    <div className={styles.subHeader}>
                      <h3 className={styles.subHeading}>
                        {t("raceEquivalents.title")}
                      </h3>
                      <a
                        className={styles.textLink}
                        href={`${prefix}/race-time-predictor`}
                      >
                        {t("scorecard.equivalentsLink")}{" "}
                        <span aria-hidden="true">→</span>
                      </a>
                    </div>
                    <div className={styles.equivSurface}>
                      <table className={styles.equivTable}>
                        <caption className="sr-only">
                          {t("raceEquivalents.title")}
                        </caption>
                        <thead>
                          <tr>
                            {result.equivalents.rows.map((row) => (
                              <th
                                key={row.key}
                                scope="col"
                                data-source={row.isSource || undefined}
                              >
                                {t(
                                  `raceEquivalents.rows.${RACE_LABEL[row.key]}`,
                                )}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            {result.equivalents.rows.map((row) => (
                              <td
                                key={row.key}
                                className={styles.equivCell}
                                data-label={t(
                                  `raceEquivalents.rows.${RACE_LABEL[row.key]}`,
                                )}
                                data-source={row.isSource || undefined}
                              >
                                {row.timeSec == null
                                  ? "—"
                                  : formatRaceDuration(row.timeSec)}
                              </td>
                            ))}
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : (
                <div className={styles.emptyBody}>
                  <div className={styles.emptyLead}>
                    <p className={styles.emptyPrompt}>{t("scorecard.empty")}</p>
                    <Button
                      type="button"
                      variant="default"
                      size="lg"
                      className={styles.exampleCta}
                      onClick={useExample}
                    >
                      {t("example.button")}
                    </Button>
                  </div>

                  <div className={styles.emptyZones} id="paces">
                    <div className={styles.subHeader}>
                      <h3 className={styles.subHeading}>
                        {t("trainingPaces.title")}
                      </h3>
                      <span className={styles.subMeta}>{paceUnitLabel}</span>
                    </div>
                    <ol className={styles.emptyZoneChips}>
                      {zonePreviewRows.map((band) => (
                        <li
                          key={band.zone}
                          className={styles.emptyZoneChip}
                          data-zone={band.zone}
                        >
                          <span className={styles.emptyZoneDot} aria-hidden="true" />
                          <span className={styles.emptyZoneCode}>
                            {band.zone}
                          </span>
                          <span className={styles.emptyZoneName}>
                            {t(
                              `trainingPaces.rows.${ZONE_NAME[band.zone]}.label`,
                            )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  <div className={styles.emptyEquiv} id="equivalents">
                    <div className={styles.emptyEquivHead}>
                      <h3 className={styles.subHeading}>
                        {t("raceEquivalents.title")}
                      </h3>
                      <span className={styles.emptyEquivList}>
                        {EQUIVALENT_KEYS.map((key) =>
                          t(`raceEquivalents.rows.${RACE_LABEL[key]}`),
                        ).join(" · ")}
                      </span>
                    </div>
                    <a
                      className={styles.textLink}
                      href={`${prefix}/race-time-predictor`}
                    >
                      {t("scorecard.equivalentsLink")}{" "}
                      <span aria-hidden="true">→</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </section>

          {result ? (
            <ToolResultActions
              className={`${styles.actionsBar} vdot-share-actions`}
            >
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onPrint}
                disabled={!result}
              >
                <Printer data-icon="inline-start" aria-hidden="true" />
                {t("scorecard.print")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={onShare}
                disabled={!result}
              >
                <Share2 data-icon="inline-start" aria-hidden="true" />
                {copied ? t("scorecard.copied") : t("scorecard.share")}
              </Button>
              <a
                href={buildToolAppUrl({
                  locale,
                  toolId: "vdot_calculator",
                  ctaPlacement: "result",
                  destination: "app_home",
                })}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ size: "lg" })}
                onClick={() =>
                  trackToolEvent("tool_app_cta_clicked", "vdot_calculator", {
                    cta_placement: "result",
                    destination: "app_home",
                    lang: locale,
                  })
                }
              >
                {t("scorecard.trackInApp", {
                  vdot: result.vdot.toFixed(1),
                })}
                <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </a>
            </ToolResultActions>
          ) : null}

          {shareError ? (
            <p className={styles.alert} role="alert">
              {shareError}
            </p>
          ) : null}
        </div>
      </div>

      {methods}
    </div>
  );
}
