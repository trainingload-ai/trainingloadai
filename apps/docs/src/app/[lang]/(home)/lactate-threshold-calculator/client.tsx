"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
} from "react";
import { ArrowRight, Check, Copy, Printer, Share2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useLocale, useTranslations } from "next-intl";
import { ScrollableRegion } from "@/components/ScrollableRegion";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { ToolResultActions } from "@/components/ToolResultActions";
import { ToolTabsList } from "@/components/ToolTabsList";
import { TrackedLink } from "@/components/TrackedLink";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { localePrefix } from "@/lib/locale-url";
import { formatPaceClock, KM_PER_MILE } from "@/lib/running-pace";
import { trackToolEvent } from "@/lib/tool-analytics";
import { useInstantToolAnalytics } from "@/lib/use-instant-tool-analytics";
import {
  buildThresholdSearchParams,
  buildThresholdTrainingZones,
  DEFAULT_THRESHOLD_STATE,
  estimateFtpFromProtocol,
  estimateLt2PaceFromRace,
  formatThresholdZonesPlaintext,
  LT1_HEART_RATE_PERCENT,
  LT1_PACE_SPEED_PERCENT,
  LT1_POWER_PERCENT,
  lt1HeartRateBand,
  lt1PaceBand,
  lt1PowerBand,
  parseThresholdSearchParams,
  standardRaceDistanceKm,
  type PowerProtocol,
  type RacePresetKey,
  type ThresholdCalculatorState,
  type ThresholdMetricMode,
  type ThresholdUnitSystem,
  type ThresholdZoneModel,
} from "@/lib/lactate-threshold";
import {
  parseThresholdDuration,
  type ThresholdFileEstimate,
} from "@/lib/threshold-records";
import { heartRateZonesHref, powerZonesHref } from "@/lib/zone-tool-links";
import styles from "./lactate-threshold-calculator.module.css";

const ThresholdFileInput = dynamic(() =>
  import("./file-input").then((module) => module.ThresholdFileInput),
);

type SessionAnchor = {
  kind: "pace" | "heartRate" | "power";
  pace?: string;
  lt1Pace?: string;
  hr?: string;
  lt1Hr?: string;
  power?: string;
  lt1Power?: string;
};

type ScoreExtra = {
  label: string;
  value: string;
};

type CopyFeedbackState = "idle" | "copied" | "failed";

const SESSION_KEYS = ["tempo", "cruise", "progression", "aerobic"] as const;
const RACE_PRESETS: RacePresetKey[] = [
  "5k",
  "10k",
  "half",
  "marathon",
  "custom",
];
const POWER_PROTOCOLS: PowerProtocol[] = ["20MIN", "8MIN", "60MIN"];
const METRICS: ThresholdMetricMode[] = ["RACE", "HEART_RATE", "POWER", "PACE"];
const METRIC_OPTION: Record<
  ThresholdMetricMode,
  "race" | "heartRate" | "power" | "pace"
> = {
  RACE: "race",
  HEART_RATE: "heartRate",
  POWER: "power",
  PACE: "pace",
};

function UnitInput({
  suffix,
  className,
  ...props
}: { suffix: string } & ComponentProps<typeof Input>) {
  return (
    <div className={styles.inputShell}>
      <Input className={`pr-12 ${className ?? ""}`} {...props} />
      <span className={styles.inputSuffix} aria-hidden="true">
        {suffix}
      </span>
    </div>
  );
}

function parsePositiveNumber(value: string) {
  const raw = value.trim();
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function displayDistanceToKm(value: number, units: ThresholdUnitSystem) {
  return units === "imperial" ? value * KM_PER_MILE : value;
}

function formatDisplayDistance(km: number, units: ThresholdUnitSystem) {
  const value = units === "imperial" ? km / KM_PER_MILE : km;
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function convertDistanceText(
  text: string,
  from: ThresholdUnitSystem,
  to: ThresholdUnitSystem,
) {
  if (from === to) return text;
  const parsed = parsePositiveNumber(text);
  if (parsed == null) return text;
  return formatDisplayDistance(displayDistanceToKm(parsed, from), to);
}

function convertPaceText(
  text: string,
  from: ThresholdUnitSystem,
  to: ThresholdUnitSystem,
) {
  if (from === to) return text;
  const parsed = parseThresholdDuration(text);
  if (parsed == null) return text;
  const secPerKm = from === "imperial" ? parsed / KM_PER_MILE : parsed;
  const converted = to === "imperial" ? secPerKm * KM_PER_MILE : secPerKm;
  return formatPaceClock(converted);
}

function paceParts(secPerKm: number, units: ThresholdUnitSystem) {
  const seconds = units === "imperial" ? secPerKm * KM_PER_MILE : secPerKm;
  const unit = units === "imperial" ? "mi" : "km";
  const clock = formatPaceClock(seconds);
  return { clock, unit, label: `${clock} /${unit}` };
}

function paceRangeLabel(
  fastSecPerKm: number,
  slowSecPerKm: number,
  units: ThresholdUnitSystem,
) {
  const fast = paceParts(fastSecPerKm, units);
  const slow = paceParts(slowSecPerKm, units);
  return {
    clock: `${fast.clock}–${slow.clock}`,
    label: `${fast.clock}–${slow.clock} /${fast.unit}`,
  };
}

function legacyCopyText(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = Object.assign(document.createElement("textarea"), {
    value: text,
  });
  field.setAttribute("readonly", "");
  field.style.cssText = "position:fixed;inset-block-start:0;opacity:0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand when clipboard API permission is denied
  }
  return legacyCopyText(text);
}

export function LactateThresholdCalculatorClient() {
  const t = useTranslations("lactateThresholdCalculator.client");
  const locale = useLocale();
  const prefix = localePrefix(locale);

  const [metric, setMetric] = useState<ThresholdMetricMode>(
    DEFAULT_THRESHOLD_STATE.metric,
  );
  const [units, setUnits] = useState<ThresholdUnitSystem>(
    DEFAULT_THRESHOLD_STATE.units,
  );
  const [zoneModel, setZoneModel] = useState<ThresholdZoneModel>(
    DEFAULT_THRESHOLD_STATE.zoneModel,
  );
  const [racePreset, setRacePreset] = useState<RacePresetKey>(
    DEFAULT_THRESHOLD_STATE.racePreset,
  );
  const [raceDistanceText, setRaceDistanceText] = useState(
    DEFAULT_THRESHOLD_STATE.raceDistanceText,
  );
  const [raceTimeText, setRaceTimeText] = useState(
    DEFAULT_THRESHOLD_STATE.raceTimeText,
  );
  const [avgHr20Text, setAvgHr20Text] = useState(
    DEFAULT_THRESHOLD_STATE.avgHr20Text,
  );
  const [hrPaceText, setHrPaceText] = useState(
    DEFAULT_THRESHOLD_STATE.hrPaceText,
  );
  const [powerProtocol, setPowerProtocol] = useState<PowerProtocol>(
    DEFAULT_THRESHOLD_STATE.powerProtocol,
  );
  const [avgPowerText, setAvgPowerText] = useState(
    DEFAULT_THRESHOLD_STATE.avgPowerText,
  );
  const [distanceText, setDistanceText] = useState(
    DEFAULT_THRESHOLD_STATE.distanceText,
  );
  const [timeText, setTimeText] = useState(DEFAULT_THRESHOLD_STATE.timeText);
  const [inputTab, setInputTab] = useState<"manual" | "file">("manual");
  const [ready, setReady] = useState(false);

  const [zonesCopyState, setZonesCopyState] =
    useState<CopyFeedbackState>("idle");
  const [linkCopyState, setLinkCopyState] = useState<CopyFeedbackState>("idle");
  const [liveStatus, setLiveStatus] = useState("");
  const lastLiveRef = useRef("");
  const zonesTimerRef = useRef<number | null>(null);
  const linkTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (zonesTimerRef.current) window.clearTimeout(zonesTimerRef.current);
      if (linkTimerRef.current) window.clearTimeout(linkTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- restore a shared result link after SSR */
    const { state, fromUrl } = parseThresholdSearchParams(
      window.location.search,
    );
    if (fromUrl) {
      setMetric(state.metric);
      setUnits(state.units);
      setZoneModel(state.zoneModel);
      setRacePreset(state.racePreset);
      setRaceDistanceText(state.raceDistanceText);
      setRaceTimeText(state.raceTimeText);
      setAvgHr20Text(state.avgHr20Text);
      setHrPaceText(state.hrPaceText);
      setPowerProtocol(state.powerProtocol);
      setAvgPowerText(state.avgPowerText);
      setDistanceText(state.distanceText);
      setTimeText(state.timeText);
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const currentState: ThresholdCalculatorState = useMemo(
    () => ({
      metric,
      units,
      zoneModel,
      racePreset,
      raceDistanceText,
      raceTimeText,
      avgHr20Text,
      hrPaceText,
      powerProtocol,
      avgPowerText,
      distanceText,
      timeText,
    }),
    [
      avgHr20Text,
      avgPowerText,
      distanceText,
      hrPaceText,
      metric,
      powerProtocol,
      raceDistanceText,
      racePreset,
      raceTimeText,
      timeText,
      units,
      zoneModel,
    ],
  );

  useEffect(() => {
    if (!ready) return;
    const nextSearch = buildThresholdSearchParams(
      currentState,
      window.location.search,
      false,
    );
    const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [currentState, ready]);

  const distanceUnit = units === "imperial" ? "mi" : "km";
  const paceSuffix = units === "imperial" ? "/mi" : "/km";

  const raceDistanceKm = useMemo(() => {
    if (racePreset !== "custom") return standardRaceDistanceKm(racePreset);
    const parsed = parsePositiveNumber(raceDistanceText);
    return parsed == null ? null : displayDistanceToKm(parsed, units);
  }, [raceDistanceText, racePreset, units]);

  const raceTimeSeconds = useMemo(
    () => parseThresholdDuration(raceTimeText),
    [raceTimeText],
  );

  const avgHr20 = useMemo(
    () => parsePositiveNumber(avgHr20Text),
    [avgHr20Text],
  );

  const hrOptionalPaceSecPerKm = useMemo(() => {
    const parsed = parseThresholdDuration(hrPaceText);
    if (parsed == null) return null;
    return units === "imperial" ? parsed / KM_PER_MILE : parsed;
  }, [hrPaceText, units]);

  const avgPower = useMemo(
    () => parsePositiveNumber(avgPowerText),
    [avgPowerText],
  );

  const distanceKm = useMemo(() => {
    const parsed = parsePositiveNumber(distanceText);
    return parsed == null ? null : displayDistanceToKm(parsed, units);
  }, [distanceText, units]);

  const timeSeconds = useMemo(
    () => parseThresholdDuration(timeText),
    [timeText],
  );

  const lthrRounded = useMemo(
    () => (avgHr20 != null ? Math.round(avgHr20) : null),
    [avgHr20],
  );
  const lt1HrBand = useMemo(
    () => (lthrRounded != null ? lt1HeartRateBand(lthrRounded) : null),
    [lthrRounded],
  );

  const calculated = useMemo(() => {
    const other: ThresholdUnitSystem =
      units === "metric" ? "imperial" : "metric";

    if (metric === "RACE") {
      if (!raceDistanceKm || !raceTimeSeconds) return null;
      const estimate = estimateLt2PaceFromRace(raceDistanceKm, raceTimeSeconds);
      if (!estimate) return null;
      const lt1 = lt1PaceBand(estimate.secPerKm);
      if (!lt1) return null;
      const racePace = raceTimeSeconds / raceDistanceKm;
      const primary = paceParts(estimate.secPerKm, units);
      const lt1Range = paceRangeLabel(
        lt1.fastSecPerKm,
        lt1.slowSecPerKm,
        units,
      );
      const protocol = `${
        racePreset === "custom"
          ? `${formatDisplayDistance(raceDistanceKm, units)} ${distanceUnit}`
          : t(`race.presets.${racePreset}`)
      } · ${raceTimeText.trim()}`;

      return {
        primaryMetricKind: "pace" as const,
        lt2SecPerKm: estimate.secPerKm,
        ftpWatts: null,
        lthr: lthrRounded,
        protocol,
        lt2Display: primary.clock,
        lt2Unit: `/${primary.unit}`,
        lt2Full: primary.label,
        lt1PrimaryDisplay: lt1Range.clock,
        lt1PrimaryUnit: `/${primary.unit}`,
        lt1Full: lt1HrBand
          ? `${lt1Range.label} · ${lt1HrBand.min}–${lt1HrBand.max} bpm`
          : lt1Range.label,
        extras: [
          {
            label: t("result.race.racePace"),
            value: paceParts(racePace, units).label,
          },
          {
            label: t("scorecard.also"),
            value: paceParts(estimate.secPerKm, other).label,
          },
        ] as ScoreExtra[],
        disclaimer: t("result.disclaimer.race"),
        explainer: t("result.lt1Explainer.pace", {
          minPct: LT1_PACE_SPEED_PERCENT.min,
          maxPct: LT1_PACE_SPEED_PERCENT.max,
        }),
        anchor: {
          kind: "pace",
          pace: primary.label,
          lt1Pace: lt1Range.label,
        } as SessionAnchor,
      };
    }

    if (metric === "HEART_RATE") {
      if (!lthrRounded || !lt1HrBand) return null;
      const pace =
        hrOptionalPaceSecPerKm != null
          ? paceParts(hrOptionalPaceSecPerKm, units)
          : null;
      const lt1Pace =
        hrOptionalPaceSecPerKm != null
          ? lt1PaceBand(hrOptionalPaceSecPerKm)
          : null;
      const lt1PaceText = lt1Pace
        ? paceRangeLabel(lt1Pace.fastSecPerKm, lt1Pace.slowSecPerKm, units)
            .label
        : null;

      return {
        primaryMetricKind: "pace" as const,
        lt2SecPerKm: hrOptionalPaceSecPerKm,
        ftpWatts: null,
        lthr: lthrRounded,
        protocol: t("heartRate.avgHr20.label"),
        lt2Display: pace ? pace.clock : String(lthrRounded),
        lt2Unit: pace ? `/${pace.unit}` : "bpm",
        lt2Full: pace ? pace.label : `${lthrRounded} bpm`,
        lt1PrimaryDisplay: `${lt1HrBand.min}–${lt1HrBand.max}`,
        lt1PrimaryUnit: "bpm",
        lt1Full: lt1PaceText
          ? `${lt1HrBand.min}–${lt1HrBand.max} bpm · ${lt1PaceText}`
          : `${lt1HrBand.min}–${lt1HrBand.max} bpm`,
        extras: pace
          ? [
              {
                label: t("scorecard.also"),
                value: paceParts(hrOptionalPaceSecPerKm!, other).label,
              },
            ]
          : ([] as ScoreExtra[]),
        disclaimer: t("result.disclaimer.field"),
        explainer: t("result.lt1Explainer.heartRate", {
          minPct: LT1_HEART_RATE_PERCENT.min,
          maxPct: LT1_HEART_RATE_PERCENT.max,
        }),
        anchor: {
          kind: "heartRate",
          hr: t("zones.bpmPoint", { value: lthrRounded }),
          lt1Hr: t("zones.bpmRange", {
            min: lt1HrBand.min,
            max: lt1HrBand.max,
          }),
        } as SessionAnchor,
      };
    }

    if (metric === "POWER") {
      if (!avgPower) return null;
      const ftp = estimateFtpFromProtocol(avgPower, powerProtocol);
      if (!ftp) return null;
      const lt1 = lt1PowerBand(ftp);
      if (!lt1) return null;
      const protocol =
        powerProtocol === "60MIN"
          ? t("power.protocols.60min")
          : powerProtocol === "8MIN"
            ? t("power.protocols.8min")
            : t("power.protocols.20min");
      return {
        primaryMetricKind: "power" as const,
        lt2SecPerKm: null,
        ftpWatts: ftp,
        lthr: lthrRounded,
        protocol,
        lt2Display: String(ftp),
        lt2Unit: "W",
        lt2Full: `${ftp} W`,
        lt1PrimaryDisplay: `${lt1.min}–${lt1.max}`,
        lt1PrimaryUnit: "W",
        lt1Full: lt1HrBand
          ? `${lt1.min}–${lt1.max} W · ${lt1HrBand.min}–${lt1HrBand.max} bpm`
          : `${lt1.min}–${lt1.max} W`,
        extras: [] as ScoreExtra[],
        disclaimer: t("result.disclaimer.field"),
        explainer: t("result.lt1Explainer.power", {
          minPct: LT1_POWER_PERCENT.min,
          maxPct: LT1_POWER_PERCENT.max,
        }),
        anchor: {
          kind: "power",
          power: t("zones.wattPoint", { value: ftp }),
          lt1Power: t("zones.wattRange", { min: lt1.min, max: lt1.max }),
        } as SessionAnchor,
      };
    }

    if (!distanceKm || !timeSeconds) return null;
    const paceSecPerKm = timeSeconds / distanceKm;
    const lt1 = lt1PaceBand(paceSecPerKm);
    if (!lt1) return null;
    const primary = paceParts(paceSecPerKm, units);
    const lt1Range = paceRangeLabel(lt1.fastSecPerKm, lt1.slowSecPerKm, units);
    const speedKmh = Number((3600 / paceSecPerKm).toFixed(2));
    return {
      primaryMetricKind: "pace" as const,
      lt2SecPerKm: paceSecPerKm,
      ftpWatts: null,
      lthr: lthrRounded,
      protocol: `${formatDisplayDistance(distanceKm, units)} ${distanceUnit} · ${timeText.trim()}`,
      lt2Display: primary.clock,
      lt2Unit: `/${primary.unit}`,
      lt2Full: primary.label,
      lt1PrimaryDisplay: lt1Range.clock,
      lt1PrimaryUnit: `/${primary.unit}`,
      lt1Full: lt1HrBand
        ? `${lt1Range.label} · ${lt1HrBand.min}–${lt1HrBand.max} bpm`
        : lt1Range.label,
      extras: [
        { label: t("result.pace.speed"), value: `${speedKmh} km/h` },
        {
          label: t("scorecard.also"),
          value: paceParts(paceSecPerKm, other).label,
        },
      ] as ScoreExtra[],
      disclaimer: t("result.disclaimer.paceEffort"),
      explainer: t("result.lt1Explainer.pace", {
        minPct: LT1_PACE_SPEED_PERCENT.min,
        maxPct: LT1_PACE_SPEED_PERCENT.max,
      }),
      anchor: {
        kind: "pace",
        pace: primary.label,
        lt1Pace: lt1Range.label,
      } as SessionAnchor,
    };
  }, [
    avgPower,
    distanceKm,
    distanceUnit,
    hrOptionalPaceSecPerKm,
    lt1HrBand,
    lthrRounded,
    metric,
    powerProtocol,
    raceDistanceKm,
    racePreset,
    raceTimeSeconds,
    raceTimeText,
    t,
    timeSeconds,
    timeText,
    units,
  ]);

  const zoneRows = useMemo(() => {
    if (!calculated) return [];
    return buildThresholdTrainingZones({
      model: zoneModel,
      units,
      lthr: calculated.lthr,
      lt2SecPerKm: calculated.lt2SecPerKm,
      ftpWatts: calculated.ftpWatts,
    });
  }, [calculated, units, zoneModel]);

  const warnings = useMemo(() => {
    const items: string[] = [];
    if (metric === "RACE") {
      if (
        racePreset === "custom" &&
        raceDistanceKm &&
        (raceDistanceKm < 1 || raceDistanceKm > 100)
      ) {
        items.push(
          units === "imperial"
            ? t("warnings.distanceRangeMi")
            : t("warnings.distanceRange"),
        );
      }
      if (raceDistanceKm && raceTimeSeconds) {
        const paceSecPerKm = raceTimeSeconds / raceDistanceKm;
        if (paceSecPerKm < 120 || paceSecPerKm > 900)
          items.push(t("warnings.racePace"));
        const estimate = estimateLt2PaceFromRace(
          raceDistanceKm,
          raceTimeSeconds,
        );
        if (estimate && !estimate.vdotSupported)
          items.push(t("warnings.modelRange"));
      }
    }
    if (avgHr20 && (avgHr20 < 100 || avgHr20 > 220)) {
      items.push(t("warnings.heartRateRange"));
    }
    if (metric === "POWER" && avgPower && (avgPower < 50 || avgPower > 700)) {
      items.push(t("warnings.powerRange"));
    }
    if (metric === "PACE") {
      if (distanceKm && (distanceKm < 1 || distanceKm > 100)) {
        items.push(
          units === "imperial"
            ? t("warnings.distanceRangeMi")
            : t("warnings.distanceRange"),
        );
      }
      if (distanceKm && timeSeconds) {
        const paceSecPerKm = timeSeconds / distanceKm;
        if (paceSecPerKm < 120 || paceSecPerKm > 900)
          items.push(t("warnings.paceRange"));
      }
    }
    return items;
  }, [
    avgHr20,
    avgPower,
    distanceKm,
    metric,
    raceDistanceKm,
    racePreset,
    raceTimeSeconds,
    t,
    timeSeconds,
    units,
  ]);

  const sessionKind = calculated?.anchor.kind ?? "pace";
  const sessionFill = {
    value:
      calculated?.anchor[sessionKind === "heartRate" ? "hr" : sessionKind] ??
      (units === "imperial"
        ? t("workouts.examples.paceMi")
        : t("workouts.examples.pace")),
    easy:
      calculated?.anchor[
        sessionKind === "heartRate"
          ? "lt1Hr"
          : sessionKind === "power"
            ? "lt1Power"
            : "lt1Pace"
      ] ??
      (units === "imperial"
        ? t("workouts.examples.lt1PaceMi")
        : t("workouts.examples.lt1Pace")),
  };
  const sessionNote = t(
    calculated ? "workouts.personalNote" : "workouts.exampleNote",
  );

  useInstantToolAnalytics(
    "lactate_threshold_calculator",
    "calculate_lactate_threshold",
    Boolean(calculated),
  );

  function announceStatus(message: string) {
    // Append a no-break space when repeating the same announcement so VoiceOver
    // does not suppress consecutive copy confirmations.
    const next =
      message === lastLiveRef.current ? `${message}\u00A0` : message;
    lastLiveRef.current = next;
    setLiveStatus(next);
  }

  function selectUnits(next: ThresholdUnitSystem) {
    if (next === units) return;
    setRaceDistanceText((text) => convertDistanceText(text, units, next));
    setDistanceText((text) => convertDistanceText(text, units, next));
    setHrPaceText((text) => convertPaceText(text, units, next));
    setUnits(next);
  }

  async function onCopyZones() {
    if (!calculated || zoneRows.length === 0) return;
    const modelLabel =
      zoneModel === "3-zone"
        ? t("zoneTable.models.threeZone")
        : t("zoneTable.models.fiveZone");
    const plaintext = formatThresholdZonesPlaintext({
      title: t("scorecard.summaryTitle"),
      modelLabel,
      lt2Label: "LT2",
      lt2Value: calculated.lt2Full,
      lthrLabel: "LTHR",
      lthrValue: calculated.lthr ? `${calculated.lthr} bpm` : null,
      lt1Label: "LT1",
      lt1Value: calculated.lt1Full,
      zones: zoneRows.map((row) => ({
        code: row.code,
        name: t(`zoneTable.names.${row.purposeKey}`),
        hrPercent: row.hrPercentLabel,
        hrBpm: row.hrBpmLabel,
        primaryMetric:
          calculated.primaryMetricKind === "power"
            ? row.powerLabel
            : row.paceLabel,
        purpose: t(`zoneTable.purposes.${row.purposeKey}`),
      })),
    });

    if (zonesTimerRef.current) window.clearTimeout(zonesTimerRef.current);
    const ok = await writeClipboardText(plaintext);
    setZonesCopyState(ok ? "copied" : "failed");
    announceStatus(
      ok ? t("scorecard.zonesCopied") : t("scorecard.copyFailed"),
    );
    trackToolEvent(
      ok ? "tool_result_copied" : "tool_failed",
      "lactate_threshold_calculator",
      ok
        ? { action: "copy_zones_table" }
        : { action: "copy_zones_table", error_code: "clipboard_failed" },
    );
    zonesTimerRef.current = window.setTimeout(() => {
      setZonesCopyState("idle");
      setLiveStatus("");
    }, 2200);
  }

  async function onShareLink() {
    const shareSearch = buildThresholdSearchParams(
      currentState,
      window.location.search,
      true,
    );
    const url = `${window.location.origin}${window.location.pathname}${shareSearch}#result`;
    window.history.replaceState(window.history.state, "", url);

    if (linkTimerRef.current) window.clearTimeout(linkTimerRef.current);
    const ok = await writeClipboardText(url);
    setLinkCopyState(ok ? "copied" : "failed");
    announceStatus(ok ? t("scorecard.copied") : t("scorecard.copyFailed"));
    trackToolEvent(
      ok ? "tool_result_copied" : "tool_failed",
      "lactate_threshold_calculator",
      ok
        ? { action: "copy_link" }
        : { action: "copy_link", error_code: "clipboard_failed" },
    );
    linkTimerRef.current = window.setTimeout(() => {
      setLinkCopyState("idle");
      setLiveStatus("");
    }, 2200);
  }

  function onPrint() {
    trackToolEvent("tool_result_copied", "lactate_threshold_calculator", {
      action: "print_result_card",
    });
    window.print();
  }

  function useFileResult(estimate: ThresholdFileEstimate) {
    const clock = `${Math.floor(estimate.seconds / 60)}:${String(Math.round(estimate.seconds % 60)).padStart(2, "0")}`;
    if (estimate.metric === "HEART_RATE") {
      setAvgHr20Text(String(Math.round(estimate.average!)));
      if (estimate.distanceKm && estimate.distanceKm > 0) {
        const paceSec = estimate.seconds / estimate.distanceKm;
        setHrPaceText(paceParts(paceSec, units).clock);
      }
    }
    if (estimate.metric === "POWER") {
      setAvgPowerText(String(Math.round(estimate.average!)));
      setPowerProtocol("20MIN");
      if (estimate.heartRateAverage) {
        setAvgHr20Text(String(Math.round(estimate.heartRateAverage)));
      }
    }
    if (estimate.metric === "RACE") {
      setRacePreset("custom");
      setRaceDistanceText(formatDisplayDistance(estimate.distanceKm!, units));
      setRaceTimeText(clock);
      if (estimate.heartRateAverage) {
        setAvgHr20Text(String(Math.round(estimate.heartRateAverage)));
      }
    }
    if (estimate.metric === "PACE") {
      setDistanceText(formatDisplayDistance(estimate.distanceKm!, units));
      setTimeText(clock);
      if (estimate.heartRateAverage) {
        setAvgHr20Text(String(Math.round(estimate.heartRateAverage)));
      }
    }
  }

  function resetFileResult() {
    if (metric === "HEART_RATE") {
      setAvgHr20Text(DEFAULT_THRESHOLD_STATE.avgHr20Text);
      setHrPaceText("");
    }
    if (metric === "POWER") {
      setAvgPowerText(DEFAULT_THRESHOLD_STATE.avgPowerText);
    }
    if (metric === "RACE") {
      setRacePreset(DEFAULT_THRESHOLD_STATE.racePreset);
      setRaceTimeText(DEFAULT_THRESHOLD_STATE.raceTimeText);
    }
    if (metric === "PACE") {
      setDistanceText(DEFAULT_THRESHOLD_STATE.distanceText);
      setTimeText(DEFAULT_THRESHOLD_STATE.timeText);
    }
  }

  const zone2Href = calculated?.lthr
    ? `${prefix}/zone-2-heart-rate-calculator?lthr=${calculated.lthr}`
    : `${prefix}/zone-2-heart-rate-calculator`;
  const lactateCurveHref = `${prefix}/lactate-curve-calculator`;
  const racePredictorHref = `${prefix}/race-time-predictor`;

  const isPowerMode = calculated?.primaryMetricKind === "power";
  const hrZonesDeepLink = calculated?.lthr
    ? heartRateZonesHref(prefix, calculated.lthr)
    : `${prefix}/heart-rate-zones-calculator`;
  const powerZonesDeepLink = calculated?.ftpWatts
    ? powerZonesHref(prefix, calculated.ftpWatts, "FRIEL")
    : `${prefix}/power-zones-calculator`;

  return (
    <>
      <div className={styles.workspace}>
        <section id="calculator" className={styles.inputCard}>
          <Tabs
            value={metric}
            onValueChange={(value) => setMetric(value as ThresholdMetricMode)}
            className="min-w-0 max-w-full"
          >
            <div className={styles.modeTabsWrap}>
              <ToolTabsList
                value={metric}
                label={t("inputs.metric.label")}
                options={METRICS.map((key) => ({
                  value: key,
                  label: t(`inputs.metric.options.${METRIC_OPTION[key]}`),
                }))}
              />
            </div>

            <div className={styles.controlsBar}>
              <ToolChoiceGroup
                value={inputTab}
                onValueChange={setInputTab}
                label={t("source.label")}
                presentation="segmented"
                options={[
                  { value: "manual", label: t("source.manual") },
                  { value: "file", label: t("source.file") },
                ]}
              />
              <ToolChoiceGroup
                value={units}
                onValueChange={selectUnits}
                label={t("manual.unitsLabel")}
                options={[
                  {
                    value: "metric",
                    id: "lt-units-metric",
                    label: t("manual.unitsMetric"),
                  },
                  {
                    value: "imperial",
                    id: "lt-units-imperial",
                    label: t("manual.unitsImperial"),
                  },
                ]}
              />
            </div>

            {METRICS.map((key) => (
              <TabsContent key={key} value={key} className="mt-0">
                {key === metric ? (
                  inputTab === "file" ? (
                    <ThresholdFileInput
                      key={metric}
                      metric={metric}
                      onResult={useFileResult}
                      onReset={resetFileResult}
                    />
                  ) : (
                    <div className={styles.formStack}>
                      <p className={styles.modeHint}>
                        {t(`inputs.metric.hint.${metric}`)}
                      </p>

                      {metric === "RACE" ? (
                        <>
                          <div className={styles.field}>
                            <span
                              id="lt-race-preset-label"
                              className={styles.fieldLabel}
                            >
                              {t("race.preset.label")}
                            </span>
                            <ToolChoiceGroup
                              value={racePreset}
                              onValueChange={setRacePreset}
                              label={t("race.preset.label")}
                              presentation="chips"
                              options={RACE_PRESETS.map((preset) => ({
                                value: preset,
                                label: t(`race.presets.${preset}`),
                              }))}
                            />
                          </div>

                          {racePreset === "custom" ? (
                            <div className={styles.field}>
                              <Label htmlFor="lt-race-distance">
                                {units === "imperial"
                                  ? t("race.distanceMi.label")
                                  : t("race.distanceKm.label")}
                              </Label>
                              <UnitInput
                                id="lt-race-distance"
                                suffix={distanceUnit}
                                inputMode="decimal"
                                placeholder={
                                  units === "imperial"
                                    ? t("race.distanceMi.placeholder")
                                    : t("race.distanceKm.placeholder")
                                }
                                value={raceDistanceText}
                                onChange={(event) =>
                                  setRaceDistanceText(event.target.value)
                                }
                                aria-invalid={
                                  raceDistanceText.trim() !== "" &&
                                  !parsePositiveNumber(raceDistanceText)
                                }
                              />
                            </div>
                          ) : null}

                          <div className={styles.effortGrid}>
                            <div className={styles.field}>
                              <Label htmlFor="lt-race-time">
                                {t("race.time.label")}
                              </Label>
                              <Input
                                id="lt-race-time"
                                inputMode="text"
                                placeholder={t("race.time.placeholder")}
                                value={raceTimeText}
                                onChange={(event) =>
                                  setRaceTimeText(event.target.value)
                                }
                                aria-invalid={
                                  raceTimeText.trim() !== "" && !raceTimeSeconds
                                }
                              />
                            </div>
                            <div className={styles.field}>
                              <Label htmlFor="lt-optional-lthr">
                                {t("optionalLthr.label")}
                              </Label>
                              <UnitInput
                                id="lt-optional-lthr"
                                suffix="bpm"
                                inputMode="numeric"
                                placeholder={t("optionalLthr.placeholder")}
                                value={avgHr20Text}
                                onChange={(event) =>
                                  setAvgHr20Text(event.target.value)
                                }
                                aria-invalid={
                                  avgHr20Text.trim() !== "" && !avgHr20
                                }
                              />
                            </div>
                          </div>
                        </>
                      ) : null}

                      {metric === "HEART_RATE" ? (
                        <div className={styles.effortGrid}>
                          <div className={styles.field}>
                            <Label htmlFor="lt-hr">
                              {t("heartRate.avgHr20.label")}
                            </Label>
                            <UnitInput
                              id="lt-hr"
                              suffix="bpm"
                              inputMode="numeric"
                              placeholder={t("heartRate.avgHr20.placeholder")}
                              value={avgHr20Text}
                              onChange={(event) =>
                                setAvgHr20Text(event.target.value)
                              }
                              aria-invalid={
                                avgHr20Text.trim() !== "" && !avgHr20
                              }
                            />
                          </div>
                          <div className={styles.field}>
                            <Label htmlFor="lt-hr-pace">
                              {units === "imperial"
                                ? t("optionalPace.labelMi")
                                : t("optionalPace.labelKm")}
                            </Label>
                            <UnitInput
                              id="lt-hr-pace"
                              suffix={paceSuffix}
                              inputMode="text"
                              placeholder={
                                units === "imperial"
                                  ? t("optionalPace.placeholderMi")
                                  : t("optionalPace.placeholderKm")
                              }
                              value={hrPaceText}
                              onChange={(event) =>
                                setHrPaceText(event.target.value)
                              }
                              aria-invalid={
                                hrPaceText.trim() !== "" &&
                                hrOptionalPaceSecPerKm == null
                              }
                            />
                          </div>
                        </div>
                      ) : null}

                      {metric === "POWER" ? (
                        <>
                          <div className={styles.field}>
                            <span className={styles.fieldLabel}>
                              {t("power.protocol.label")}
                            </span>
                            <ToolChoiceGroup
                              value={powerProtocol}
                              onValueChange={setPowerProtocol}
                              label={t("power.protocol.label")}
                              presentation="chips"
                              options={POWER_PROTOCOLS.map((protocol) => ({
                                value: protocol,
                                label: t(
                                  `power.protocols.${
                                    protocol === "60MIN"
                                      ? "60min"
                                      : protocol === "8MIN"
                                        ? "8min"
                                        : "20min"
                                  }`,
                                ),
                              }))}
                            />
                          </div>
                          <div className={styles.effortGrid}>
                            <div className={styles.field}>
                              <Label htmlFor="lt-power">
                                {t("power.avgPower.label")}
                              </Label>
                              <UnitInput
                                id="lt-power"
                                suffix="W"
                                inputMode="numeric"
                                placeholder={t("power.avgPower.placeholder")}
                                value={avgPowerText}
                                onChange={(event) =>
                                  setAvgPowerText(event.target.value)
                                }
                                aria-invalid={
                                  avgPowerText.trim() !== "" && !avgPower
                                }
                              />
                            </div>
                            <div className={styles.field}>
                              <Label htmlFor="lt-power-lthr">
                                {t("optionalLthr.label")}
                              </Label>
                              <UnitInput
                                id="lt-power-lthr"
                                suffix="bpm"
                                inputMode="numeric"
                                placeholder={t("optionalLthr.placeholder")}
                                value={avgHr20Text}
                                onChange={(event) =>
                                  setAvgHr20Text(event.target.value)
                                }
                                aria-invalid={
                                  avgHr20Text.trim() !== "" && !avgHr20
                                }
                              />
                            </div>
                          </div>
                        </>
                      ) : null}

                      {metric === "PACE" ? (
                        <>
                          <div className={styles.effortGrid}>
                            <div className={styles.field}>
                              <Label htmlFor="lt-distance">
                                {units === "imperial"
                                  ? t("pace.distanceMi.label")
                                  : t("pace.distanceKm.label")}
                              </Label>
                              <UnitInput
                                id="lt-distance"
                                suffix={distanceUnit}
                                inputMode="decimal"
                                placeholder={
                                  units === "imperial"
                                    ? t("pace.distanceMi.placeholder")
                                    : t("pace.distanceKm.placeholder")
                                }
                                value={distanceText}
                                onChange={(event) =>
                                  setDistanceText(event.target.value)
                                }
                                aria-invalid={
                                  distanceText.trim() !== "" &&
                                  !parsePositiveNumber(distanceText)
                                }
                              />
                            </div>
                            <div className={styles.field}>
                              <Label htmlFor="lt-time">
                                {t("pace.time.label")}
                              </Label>
                              <Input
                                id="lt-time"
                                inputMode="text"
                                placeholder={t("pace.time.placeholder")}
                                value={timeText}
                                onChange={(event) =>
                                  setTimeText(event.target.value)
                                }
                                aria-invalid={
                                  timeText.trim() !== "" && !timeSeconds
                                }
                              />
                            </div>
                          </div>
                          <div className={styles.field}>
                            <Label htmlFor="lt-pace-lthr">
                              {t("optionalLthr.label")}
                            </Label>
                            <UnitInput
                              id="lt-pace-lthr"
                              suffix="bpm"
                              inputMode="numeric"
                              placeholder={t("optionalLthr.placeholder")}
                              value={avgHr20Text}
                              onChange={(event) =>
                                setAvgHr20Text(event.target.value)
                              }
                              aria-invalid={
                                avgHr20Text.trim() !== "" && !avgHr20
                              }
                            />
                          </div>
                        </>
                      ) : null}

                      {warnings.length > 0 ? (
                        <div role="status" className={styles.alert}>
                          <ul>
                            {warnings.map((warning) => (
                              <li key={warning}>{warning}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                    </div>
                  )
                ) : null}
              </TabsContent>
            ))}
          </Tabs>
        </section>

        <div className={styles.resultColumn}>
          <section
            id="result"
            aria-live="polite"
            className={styles.scorecard}
          >
            <div className={styles.scorecardHead}>
              <h2 className={styles.scorecardTitle}>
                {t("scorecard.summaryTitle")}
              </h2>
              {calculated ? (
                <span className={styles.protocolBadge}>
                  {calculated.protocol}
                </span>
              ) : null}
            </div>

            <div className={styles.kpiGrid}>
              <div className={styles.kpiCard} data-accent="lt2">
                <p className={styles.kpiLabel}>{t("scorecard.lt2Kpi")}</p>
                <p className={styles.kpiFigure}>
                  <span className={styles.kpiValue}>
                    {calculated?.lt2Display ?? "—"}
                  </span>
                  {calculated ? (
                    <span className={styles.kpiUnit}>{calculated.lt2Unit}</span>
                  ) : null}
                </p>
                <p className={styles.kpiMeta}>
                  {calculated
                    ? calculated.extras.length > 0
                      ? calculated.extras
                          .map((extra) => `${extra.label} ${extra.value}`)
                          .join(" · ")
                      : calculated.protocol
                    : t("scorecard.empty")}
                </p>
              </div>

              <div className={styles.kpiCard} data-accent="lthr">
                <p className={styles.kpiLabel}>{t("scorecard.lthrKpi")}</p>
                <p className={styles.kpiFigure}>
                  <span className={styles.kpiValue}>
                    {calculated?.lthr ?? "—"}
                  </span>
                  {calculated?.lthr ? (
                    <span className={styles.kpiUnit}>bpm</span>
                  ) : null}
                </p>
                <p className={styles.kpiMeta}>
                  {calculated?.lthr && lt1HrBand
                    ? t("scorecard.z2Ceiling", { value: lt1HrBand.max })
                    : t("scorecard.lthrEmpty")}
                </p>
              </div>

              <div className={styles.kpiCard} data-accent="lt1">
                <p className={styles.kpiLabel}>{t("scorecard.lt1Kpi")}</p>
                <p className={styles.kpiFigure}>
                  <span className={styles.kpiValue} data-compact="true">
                    {calculated?.lt1PrimaryDisplay ?? "—"}
                  </span>
                  {calculated ? (
                    <span className={styles.kpiUnit}>
                      {calculated.lt1PrimaryUnit}
                    </span>
                  ) : null}
                </p>
                <p className={styles.kpiMeta}>
                  {calculated && lt1HrBand && metric !== "HEART_RATE"
                    ? `${lt1HrBand.min}–${lt1HrBand.max} bpm`
                    : calculated && metric === "HEART_RATE"
                      ? `${LT1_HEART_RATE_PERCENT.min}–${LT1_HEART_RATE_PERCENT.max}% LTHR`
                      : "—"}
                </p>
              </div>
            </div>

            {calculated && zoneRows.length > 0 ? (
              <div className={styles.zonesSection}>
                <div className={styles.zonesHeader}>
                  <h3 className={styles.zonesTitle}>{t("zones.title")}</h3>
                  <ToolChoiceGroup
                    value={zoneModel}
                    onValueChange={setZoneModel}
                    label={t("zoneTable.modelLabel")}
                    presentation="segmented"
                    options={[
                      {
                        value: "5-zone",
                        label: t("zoneTable.models.fiveZone"),
                      },
                      {
                        value: "3-zone",
                        label: t("zoneTable.models.threeZone"),
                      },
                    ]}
                  />
                </div>

                <ScrollableRegion
                  label={t("scorecard.zonesTableCaption")}
                  className={styles.zoneTableWrap}
                >
                  <table className={styles.zoneTable}>
                    <caption className="sr-only">
                      {t("scorecard.zonesTableCaption")}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">{t("zoneTable.headers.zone")}</th>
                        <th scope="col">{t("zoneTable.headers.heartRate")}</th>
                        <th scope="col">
                          {isPowerMode
                            ? t("zoneTable.headers.power")
                            : t("zoneTable.headers.pace")}
                        </th>
                        <th scope="col">{t("zoneTable.headers.purpose")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {zoneRows.map((row) => (
                        <tr key={row.id} data-zone={row.colorKey}>
                          <th scope="row" className={styles.zoneStickyCol}>
                            <span className={styles.zoneNameCell}>
                              <span
                                className={styles.zoneBar}
                                aria-hidden="true"
                              />
                              <span className={styles.zoneCode}>
                                {row.code}
                              </span>
                              <span className={styles.zoneLabelText}>
                                {t(`zoneTable.names.${row.purposeKey}`)}
                              </span>
                            </span>
                          </th>
                          <td className={styles.zoneNumericCell}>
                            <span className={styles.zonePrimaryVal}>
                              {row.hrBpmLabel ? `${row.hrBpmLabel} bpm` : "—"}
                            </span>
                            <span className={styles.zoneSubPct}>
                              {row.hrPercentLabel}
                            </span>
                          </td>
                          <td className={styles.zoneNumericCell}>
                            <span className={styles.zonePrimaryVal}>
                              {isPowerMode
                                ? (row.powerLabel ?? "—")
                                : (row.paceLabel ?? "—")}
                            </span>
                            <span className={styles.zoneSubPct}>
                              {isPowerMode
                                ? row.powerPercentLabel
                                : row.pacePercentLabel}
                            </span>
                          </td>
                          <td className={styles.zonePurposeCell}>
                            {t(`zoneTable.purposes.${row.purposeKey}`)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollableRegion>
              </div>
            ) : null}

            <div className={styles.actionsBar}>
              <ToolResultActions
                className={`lt-share-actions ${styles.resultActions}`}
              >
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  className={styles.primaryAction}
                  disabled={!calculated}
                  data-copied={zonesCopyState === "copied" ? "" : undefined}
                  data-failed={zonesCopyState === "failed" ? "" : undefined}
                  onClick={onCopyZones}
                >
                  {zonesCopyState === "copied" ? (
                    <Check className="size-3.5" aria-hidden />
                  ) : (
                    <Copy className="size-3.5" aria-hidden />
                  )}
                  {zonesCopyState === "copied"
                    ? t("scorecard.zonesCopied")
                    : zonesCopyState === "failed"
                      ? t("scorecard.copyFailed")
                      : t("scorecard.copyZones")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={styles.secondaryAction}
                  disabled={!calculated}
                  data-copied={linkCopyState === "copied" ? "" : undefined}
                  data-failed={linkCopyState === "failed" ? "" : undefined}
                  onClick={onShareLink}
                >
                  {linkCopyState === "copied" ? (
                    <Check className="size-3.5" aria-hidden />
                  ) : (
                    <Share2 className="size-3.5" aria-hidden />
                  )}
                  {linkCopyState === "copied"
                    ? t("scorecard.copied")
                    : linkCopyState === "failed"
                      ? t("scorecard.copyFailed")
                      : t("scorecard.copyLinkLabel")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={styles.secondaryAction}
                  disabled={!calculated}
                  onClick={onPrint}
                >
                  <Printer className="size-3.5" aria-hidden />
                  {t("scorecard.print")}
                </Button>
              </ToolResultActions>
              <span role="status" className="sr-only">
                {liveStatus}
              </span>
            </div>

            <nav aria-label={t("relay.label")} className={styles.relayStrip}>
              <TrackedLink
                href={zone2Href}
                className={styles.relayLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: zone2Href,
                  location: "lactate_threshold_result_relay",
                }}
              >
                <span>{t("relay.zone2")}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </TrackedLink>
              <TrackedLink
                href={lactateCurveHref}
                className={styles.relayLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: lactateCurveHref,
                  location: "lactate_threshold_result_relay",
                }}
              >
                <span>{t("relay.lactateCurve")}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </TrackedLink>
              <TrackedLink
                href={racePredictorHref}
                className={styles.relayLink}
                eventName="related_tool_clicked"
                eventProperties={{
                  href: racePredictorHref,
                  location: "lactate_threshold_result_relay",
                }}
              >
                <span>{t("relay.racePredictor")}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </TrackedLink>
            </nav>

            {calculated ? (
              <details className={styles.resultDetails}>
                <summary>{t("scorecard.evidence")}</summary>
                <p>{calculated.disclaimer}</p>
                <p>{calculated.explainer}</p>
                <div className={styles.evidenceLinks}>
                  <a href={hrZonesDeepLink}>{t("handoff.heartRate")}</a>
                  <a href={powerZonesDeepLink}>{t("handoff.power")}</a>
                </div>
              </details>
            ) : null}
          </section>
        </div>
      </div>

      <section id="workouts" className={styles.section}>
        <div className={styles.sectionHeading}>
          <h2 className={styles.sectionTitle}>{t("workouts.title")}</h2>
          <p className={styles.sectionBody}>{t("workouts.description")}</p>
        </div>
        <p className={styles.note}>{sessionNote}</p>
        <div className={styles.sessionGrid}>
          {SESSION_KEYS.map((key) => (
            <div key={key} className={styles.infoCard}>
              <h3>{t(`workouts.sessions.${key}.title`)}</h3>
              <p>{t(`workouts.byMetric.${sessionKind}.${key}`, sessionFill)}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
