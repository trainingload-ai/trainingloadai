"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Input } from "@/components/ui/input";
import {
  ACTIVITY_PRESETS,
  feetInchesToCm,
  type StepActivityMode,
  type StepSex,
} from "@/lib/steps-to-miles";
import {
  calculateStepsPerMileByHeight,
  calculateStepsPerMileByPaceCadence,
} from "@/lib/steps-in-a-mile";

type CalcMode = "height" | "pace";
type HeightUnit = "imperial" | "metric";

export function StepsPerMileWidget() {
  const [calcMode, setCalcMode] = useState<CalcMode>("height");
  const [heightUnit, setHeightUnit] = useState<HeightUnit>("imperial");
  const [feet, setFeet] = useState("5");
  const [inches, setInches] = useState("7");
  const [cm, setCm] = useState("170");
  const [sex, setSex] = useState<StepSex>("average");
  const [activity, setActivity] = useState<StepActivityMode>("brisk_walk");

  // Pace & cadence mode defaults
  const [paceMin, setPaceMin] = useState("10");
  const [paceSec, setPaceSec] = useState("00");
  const [cadence, setCadence] = useState("170");

  const heightCm = useMemo(() => {
    if (heightUnit === "metric") {
      const parsed = Number(cm);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 170;
    }
    const f = Number(feet);
    const i = Number(inches);
    return feetInchesToCm(
      Number.isFinite(f) ? f : 5,
      Number.isFinite(i) ? i : 7,
    );
  }, [heightUnit, cm, feet, inches]);

  const result = useMemo(() => {
    if (calcMode === "pace") {
      const m = Number(paceMin);
      const s = Number(paceSec);
      const totalMin =
        (Number.isFinite(m) ? Math.max(3, m) : 10) +
        (Number.isFinite(s) ? Math.max(0, Math.min(59, s)) : 0) / 60;
      const spm = Number(cadence);
      return calculateStepsPerMileByPaceCadence({
        paceMinutesPerMile: totalMin,
        cadenceSpm: Number.isFinite(spm) ? spm : 170,
      });
    }
    return calculateStepsPerMileByHeight({
      heightCm,
      mode: activity,
      sex,
    });
  }, [calcMode, heightCm, activity, sex, paceMin, paceSec, cadence]);

  return (
    <section
      aria-label="Steps per mile calculator"
      className="not-prose my-6 rounded-surface border border-border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            Interactive Calculator
          </p>
          <p className="mt-1 text-base font-semibold text-foreground">
            Steps per Mile Calculator (By Height or Pace)
          </p>
        </div>
        <ToolChoiceGroup
          label="Calculation method"
          value={calcMode}
          onValueChange={(next) => setCalcMode(next as CalcMode)}
          options={[
            { value: "height", label: "By Height & Activity" },
            { value: "pace", label: "By Pace & Cadence" },
          ]}
        />
      </div>

      {calcMode === "height" ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Height
              </span>
              <ToolChoiceGroup
                label="Height unit"
                value={heightUnit}
                onValueChange={(next) => setHeightUnit(next as HeightUnit)}
                presentation="chips"
                options={[
                  { value: "imperial", label: "ft / in" },
                  { value: "metric", label: "cm" },
                ]}
              />
            </div>

            {heightUnit === "imperial" ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs text-muted-foreground">
                  Feet
                  <Input
                    type="number"
                    min={4}
                    max={7}
                    value={feet}
                    onChange={(e) => setFeet(e.target.value)}
                    className="mt-1 tabular-nums"
                  />
                </label>
                <label className="block text-xs text-muted-foreground">
                  Inches
                  <Input
                    type="number"
                    min={0}
                    max={11}
                    value={inches}
                    onChange={(e) => setInches(e.target.value)}
                    className="mt-1 tabular-nums"
                  />
                </label>
              </div>
            ) : (
              <label className="block text-xs text-muted-foreground">
                Centimeters (cm)
                <Input
                  type="number"
                  min={120}
                  max={230}
                  value={cm}
                  onChange={(e) => setCm(e.target.value)}
                  className="mt-1 tabular-nums"
                />
              </label>
            )}

            <div>
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Step-Length Profile
              </span>
              <ToolChoiceGroup
                label="Step length profile"
                value={sex}
                onValueChange={(next) => setSex(next as StepSex)}
                presentation="chips"
                options={[
                  { value: "average", label: "Average" },
                  { value: "female", label: "Female" },
                  { value: "male", label: "Male" },
                ]}
              />
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Walking or Running Pace
            </span>
            <div className="grid grid-cols-1 gap-1.5">
              {ACTIVITY_PRESETS.map((preset) => {
                const active = activity === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActivity(preset.id)}
                    className={`flex items-center justify-between rounded-control border px-3 py-2 text-left text-sm transition-colors ${
                      active
                        ? "border-foreground bg-secondary font-semibold text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground"
                    }`}
                  >
                    <span>{preset.label}</span>
                    <span className="font-mono text-xs tabular-nums">
                      {preset.speedMph.toFixed(1)} mph
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Pace (min/mile)
            </span>
            <div className="grid grid-cols-2 gap-2">
              <label className="block text-xs text-muted-foreground">
                Minutes
                <Input
                  type="number"
                  min={4}
                  max={30}
                  value={paceMin}
                  onChange={(e) => setPaceMin(e.target.value)}
                  className="mt-1 tabular-nums"
                />
              </label>
              <label className="block text-xs text-muted-foreground">
                Seconds
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={paceSec}
                  onChange={(e) => setPaceSec(e.target.value)}
                  className="mt-1 tabular-nums"
                />
              </label>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Cadence (steps per minute)
              <Input
                type="number"
                min={80}
                max={220}
                value={cadence}
                onChange={(e) => setCadence(e.target.value)}
                className="mt-1.5 tabular-nums"
              />
            </label>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Typical cadence: ~115 spm walking, ~170 spm running.
            </p>
          </div>
        </div>
      )}

      <dl
        className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-3"
        aria-live="polite"
      >
        <div className="rounded-control bg-secondary/60 p-3">
          <dt className="text-xs font-medium text-muted-foreground">
            Steps per Mile
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {result.stepsPerMile.toLocaleString("en-US")}
          </dd>
        </div>
        <div className="rounded-control bg-secondary/60 p-3">
          <dt className="text-xs font-medium text-muted-foreground">
            Steps per Kilometer
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {result.stepsPerKm.toLocaleString("en-US")}
          </dd>
        </div>
        <div className="rounded-control bg-secondary/60 p-3">
          <dt className="text-xs font-medium text-muted-foreground">
            Estimated Step Length
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {result.stepLengthCm.toFixed(1)} cm
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">
              ({result.stepLengthIn.toFixed(1)} in)
            </span>
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Formula matches our full{" "}
          <Link
            href="/steps-to-miles-calculator"
            className="font-medium text-foreground underline underline-offset-4"
          >
            Steps to Miles Calculator
          </Link>
          .
        </span>
        <span>1 mile = 1,609.344 meters</span>
      </div>
    </section>
  );
}
