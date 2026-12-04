"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ACTIVITY_PRESETS,
  CM_PER_INCH,
  INCHES_PER_FOOT,
  calculateStepsToDistance,
  formatDurationMinutes,
  type StepActivityMode,
  type StepSex,
} from "@/lib/steps-to-miles";

const HEIGHT_OPTIONS = Array.from({ length: 19 }, (_, idx) => {
  const totalInches = 58 + idx; // 4'10" to 6'4"
  const feet = Math.floor(totalInches / INCHES_PER_FOOT);
  const inches = totalInches % INCHES_PER_FOOT;
  const cm = Math.round(totalInches * CM_PER_INCH);
  return {
    totalInches,
    cm,
    label: `${feet}'${inches}" (${cm} cm)`,
  };
});

export function StepsToMilesWidget({
  defaultSteps = 5000,
}: {
  defaultSteps?: number;
}) {
  const [stepsText, setStepsText] = useState(String(defaultSteps));
  const [heightCm, setHeightCm] = useState(170); // ~5'7"
  const [sex, setSex] = useState<StepSex>("average");
  const [mode, setMode] = useState<StepActivityMode>("average_walk");

  const result = calculateStepsToDistance({
    steps: Number(stepsText),
    heightCm,
    sex,
    mode,
    weightKg: 72,
  });

  return (
    <div className="not-prose my-8 rounded-surface border border-border bg-secondary p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Interactive Estimator
          </p>
          <h3 className="mt-0.5 text-base font-bold tracking-tight text-foreground">
            Calculate your exact distance for {Number(stepsText) > 0 ? Number(stepsText).toLocaleString("en-US") : "5,000"} steps
          </h3>
        </div>
        <Link
          href="/steps-to-miles-calculator"
          className="text-xs font-semibold text-foreground underline underline-offset-4 hover:opacity-80"
        >
          Open full calculator →
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
          <span>Steps</span>
          <input
            type="number"
            inputMode="numeric"
            min={100}
            step={500}
            value={stepsText}
            onChange={(e) => setStepsText(e.target.value)}
            className="h-9 rounded-compact border border-border bg-card px-3 text-sm font-medium text-foreground tabular-nums focus:border-foreground focus:outline-none"
          />
        </label>

        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
          <span>Your height</span>
          <select
            value={heightCm}
            onChange={(e) => setHeightCm(Number(e.target.value))}
            className="h-9 rounded-compact border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:border-foreground focus:outline-none"
          >
            {HEIGHT_OPTIONS.map((opt) => (
              <option key={opt.totalInches} value={opt.cm}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="grid gap-1 text-xs font-semibold text-muted-foreground">
          <span>Stride profile</span>
          <select
            value={sex}
            onChange={(e) => setSex(e.target.value as StepSex)}
            className="h-9 rounded-compact border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:border-foreground focus:outline-none"
          >
            <option value="average">Average adult</option>
            <option value="female">Female average</option>
            <option value="male">Male average</option>
          </select>
        </label>
      </div>

      <div
        className="mt-3 flex flex-wrap gap-1.5"
        role="radiogroup"
        aria-label="Activity pace"
      >
        {ACTIVITY_PRESETS.map((preset) => {
          const active = mode === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setMode(preset.id)}
              className={`rounded-compact border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-card text-muted-foreground hover:border-foreground hover:text-foreground"
              }`}
            >
              {preset.shortLabel} ({preset.speedMph.toFixed(1)} mph)
            </button>
          );
        })}
      </div>

      <div
        className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        aria-live="polite"
      >
        <div className="rounded-compact border border-foreground bg-card p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Miles
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
            {result ? `${result.miles.toFixed(2)} mi` : "—"}
          </div>
        </div>

        <div className="rounded-compact border border-border bg-card p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Kilometers
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
            {result ? `${result.kilometers.toFixed(2)} km` : "—"}
          </div>
        </div>

        <div className="rounded-compact border border-border bg-card p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Est. Time
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
            {result ? formatDurationMinutes(result.durationMinutes) : "—"}
          </div>
        </div>

        <div className="rounded-compact border border-border bg-card p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Est. Calories
          </div>
          <div className="mt-0.5 text-xl font-bold tabular-nums text-foreground">
            {result ? `~${result.caloriesGross} kcal` : "—"}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {result ? `~${result.caloriesNet} net (160 lb)` : ""}
          </div>
        </div>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Need custom body weight, measured step length, or reverse miles-to-steps
        conversion?{" "}
        <Link
          href="/steps-to-miles-calculator"
          className="font-semibold text-foreground underline underline-offset-4"
        >
          Use the full Steps to Miles Calculator
        </Link>
        .
      </p>
    </div>
  );
}
