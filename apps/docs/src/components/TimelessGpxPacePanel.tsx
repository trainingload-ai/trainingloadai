"use client";

import { useId, useMemo, useState } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  estimateTimelessGpxDurationSeconds,
  formatEstimatedDuration,
  formatPaceClock,
  isValidFlatPaceSecPerKm,
  kmPaceToMilePace,
  MAX_FLAT_PACE_SEC_PER_KM,
  milePaceToKmPace,
  MIN_FLAT_PACE_SEC_PER_KM,
  parsePaceClock,
  type PaceUnit,
  type ParsedTimelessGpx,
} from "@/lib/timeless-gpx-to-fit";

export interface TimelessGpxCopy {
  timelessNoticeTitle: string;
  timelessNoticeBody: string;
  paceLabel: string;
  paceHint: string;
  paceUnitLabel: string;
  unitKm: string;
  unitMi: string;
  presetsLabel: string;
  estimatedDuration: string;
  invalidPace: string;
}

const KM_PRESETS_SEC = [270, 300, 360, 420] as const; // 4:30, 5:00, 6:00, 7:00 /km
const MI_PRESETS_SEC = [435, 480, 570, 675] as const; // 7:15, 8:00, 9:30, 11:15 /mi

function formatDistanceLabel(distanceMeters: number, unit: PaceUnit): string {
  if (unit === "mi") {
    const miles = distanceMeters / 1609.344;
    return `${miles >= 100 ? miles.toFixed(0) : miles.toFixed(1)} mi`;
  }
  const km = distanceMeters / 1000;
  return `${km >= 100 ? km.toFixed(0) : km.toFixed(1)} km`;
}

export function TimelessGpxPacePanel({
  copy,
  parsed,
  flatPaceSecPerKm,
  onFlatPaceChange,
  onPaceValidityChange,
  className,
}: {
  copy: TimelessGpxCopy;
  parsed: ParsedTimelessGpx;
  flatPaceSecPerKm: number;
  onFlatPaceChange: (nextSecPerKm: number) => void;
  onPaceValidityChange: (invalid: boolean) => void;
  className?: string;
}) {
  const paceInputId = useId();
  const paceHintId = useId();
  const paceErrorId = useId();

  const [unit, setUnit] = useState<PaceUnit>("km");
  const [inputValue, setInputValue] = useState<string>(() =>
    formatPaceClock(flatPaceSecPerKm),
  );
  const [paceError, setPaceError] = useState<string | null>(null);

  const presets = unit === "km" ? KM_PRESETS_SEC : MI_PRESETS_SEC;
  const activeDisplaySec =
    unit === "km" ? flatPaceSecPerKm : kmPaceToMilePace(flatPaceSecPerKm);

  const minDisplaySec =
    unit === "km"
      ? MIN_FLAT_PACE_SEC_PER_KM
      : kmPaceToMilePace(MIN_FLAT_PACE_SEC_PER_KM);
  const maxDisplaySec =
    unit === "km"
      ? MAX_FLAT_PACE_SEC_PER_KM
      : kmPaceToMilePace(MAX_FLAT_PACE_SEC_PER_KM);

  const estimatedDurationSec = useMemo(
    () => estimateTimelessGpxDurationSeconds(parsed, flatPaceSecPerKm),
    [parsed, flatPaceSecPerKm],
  );

  const rangeErrorText = copy.invalidPace
    .replace("{min}", formatPaceClock(minDisplaySec))
    .replace("{max}", formatPaceClock(maxDisplaySec));

  const handleUnitSwitch = (nextUnit: PaceUnit) => {
    if (nextUnit === unit) return;
    setUnit(nextUnit);
    const nextDisplaySec =
      nextUnit === "km"
        ? flatPaceSecPerKm
        : kmPaceToMilePace(flatPaceSecPerKm);
    setInputValue(formatPaceClock(nextDisplaySec));
    setPaceError(null);
    onPaceValidityChange(false);
  };

  const handlePresetClick = (presetSecInCurrentUnit: number) => {
    const secPerKm =
      unit === "km"
        ? presetSecInCurrentUnit
        : milePaceToKmPace(presetSecInCurrentUnit);
    setInputValue(formatPaceClock(presetSecInCurrentUnit));
    setPaceError(null);
    onPaceValidityChange(false);
    onFlatPaceChange(secPerKm);
  };

  const handleInputChange = (raw: string) => {
    setInputValue(raw);
    const parsedDisplaySec = parsePaceClock(raw);
    if (parsedDisplaySec !== null) {
      const secPerKm =
        unit === "km" ? parsedDisplaySec : milePaceToKmPace(parsedDisplaySec);
      if (isValidFlatPaceSecPerKm(secPerKm)) {
        setPaceError(null);
        onPaceValidityChange(false);
        onFlatPaceChange(secPerKm);
      }
    }
  };

  const handleInputBlur = () => {
    const parsedDisplaySec = parsePaceClock(inputValue);
    if (parsedDisplaySec === null) {
      setPaceError(rangeErrorText);
      onPaceValidityChange(true);
      return;
    }
    const secPerKm =
      unit === "km" ? parsedDisplaySec : milePaceToKmPace(parsedDisplaySec);
    if (!isValidFlatPaceSecPerKm(secPerKm)) {
      setPaceError(rangeErrorText);
      onPaceValidityChange(true);
      return;
    }
    setInputValue(formatPaceClock(parsedDisplaySec));
    setPaceError(null);
    onPaceValidityChange(false);
    onFlatPaceChange(secPerKm);
  };

  const unitSuffix = unit === "km" ? copy.unitKm : copy.unitMi;

  return (
    <div
      data-testid="timeless-gpx-panel"
      className={cn(
        "space-y-4 rounded-card bg-card p-4 text-foreground",
        className,
      )}
    >
      <div
        role="status"
        aria-live="polite"
        className="flex items-start gap-3 rounded-card bg-warning-soft px-3.5 py-3"
      >
        <Clock
          className="mt-0.5 size-4 shrink-0 text-warning"
          aria-hidden="true"
        />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {copy.timelessNoticeTitle}
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {copy.timelessNoticeBody}
          </p>
          <p className="pt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
            {formatDistanceLabel(parsed.distanceMeters, unit)}
            {parsed.hasElevation && parsed.ascentMeters > 0
              ? ` · +${parsed.ascentMeters.toLocaleString()} m`
              : ""}
            {" · "}
            {copy.estimatedDuration.replace(
              "{duration}",
              formatEstimatedDuration(estimatedDurationSec),
            )}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={paceInputId}
            className="text-sm font-semibold text-foreground"
          >
            {copy.paceLabel}
          </label>
          <div
            role="group"
            aria-label={copy.paceUnitLabel}
            className="inline-flex rounded-control bg-secondary p-0.5"
          >
            {(["km", "mi"] as const).map((option) => {
              const active = unit === option;
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleUnitSwitch(option)}
                  className={`min-h-8 min-w-11 rounded-[calc(var(--tl-radius-control)-2px)] px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    active
                      ? "bg-card text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {option === "km" ? copy.unitKm : copy.unitMi}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <input
              id={paceInputId}
              name="targetFlatPace"
              type="text"
              inputMode="numeric"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              value={inputValue}
              onChange={(event) => handleInputChange(event.target.value)}
              onBlur={handleInputBlur}
              aria-describedby={
                paceError ? `${paceHintId} ${paceErrorId}` : paceHintId
              }
              aria-invalid={Boolean(paceError)}
              className="w-28 rounded-control bg-secondary! px-3 py-2 pr-11 font-mono text-sm font-semibold tabular-nums text-foreground"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-3 text-xs font-medium text-muted-foreground"
            >
              {unitSuffix}
            </span>
          </div>

          <div
            role="group"
            aria-label={copy.presetsLabel}
            className="flex flex-wrap items-center gap-1.5"
          >
            {presets.map((presetSec) => {
              const active = Math.abs(activeDisplaySec - presetSec) <= 2;
              const label = formatPaceClock(presetSec);
              return (
                <button
                  key={presetSec}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handlePresetClick(presetSec)}
                  className={`min-h-10 rounded-control px-3 font-mono text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    active
                      ? "bg-foreground text-background"
                      : "bg-secondary text-foreground hover:bg-muted"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <p id={paceHintId} className="text-xs leading-relaxed text-muted-foreground">
          {copy.paceHint}
        </p>

        {paceError ? (
          <p
            id={paceErrorId}
            role="alert"
            className="text-xs font-medium text-destructive"
          >
            {paceError}
          </p>
        ) : null}
      </div>
    </div>
  );
}
