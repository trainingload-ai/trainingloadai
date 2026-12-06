"use client";

import { useMemo, useState } from "react";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Input } from "@/components/ui/input";
import {
  calculatePreRunFueling,
  lbsToKg,
  type FuelingRunType,
  type FuelingWindow,
} from "@/lib/pre-run-fueling";

type WeightUnit = "lbs" | "kg";

export function PreRunFuelingWidget() {
  const [weightUnit, setWeightUnit] = useState<WeightUnit>("lbs");
  const [weightText, setWeightText] = useState("155");
  const [runType, setRunType] = useState<FuelingRunType>("long_run");
  const [window, setWindow] = useState<FuelingWindow>("1_2h");

  const weightKg = useMemo(() => {
    const parsed = Number(weightText);
    if (!Number.isFinite(parsed) || parsed <= 0) return 70;
    return weightUnit === "lbs" ? lbsToKg(parsed) : parsed;
  }, [weightText, weightUnit]);

  const result = useMemo(
    () => calculatePreRunFueling({ weightKg, runType, window }),
    [weightKg, runType, window],
  );

  return (
    <section
      aria-label="Pre-run carb and timing calculator"
      className="not-prose my-6 rounded-surface border border-border bg-card p-5"
    >
      <div className="border-b border-border pb-4">
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          ACSM / ISSN Fueling Calculator
        </p>
        <p className="mt-1 text-base font-semibold text-foreground">
          Pre-Run Carb &amp; Timing Calculator
        </p>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="pre-run-weight"
              className="text-xs font-medium uppercase tracking-wide text-muted-foreground"
            >
              Body Weight
            </label>
            <ToolChoiceGroup
              label="Weight unit"
              value={weightUnit}
              onValueChange={(next) => {
                const nextUnit = next as WeightUnit;
                if (nextUnit === weightUnit) return;
                const current = Number(weightText);
                if (Number.isFinite(current) && current > 0) {
                  setWeightText(
                    nextUnit === "kg"
                      ? String(Math.round(lbsToKg(current)))
                      : String(Math.round(current * 2.20462)),
                  );
                }
                setWeightUnit(nextUnit);
              }}
              presentation="chips"
              options={[
                { value: "lbs", label: "lbs" },
                { value: "kg", label: "kg" },
              ]}
            />
          </div>
          <Input
            id="pre-run-weight"
            type="number"
            min={weightUnit === "lbs" ? 80 : 35}
            max={weightUnit === "lbs" ? 380 : 180}
            value={weightText}
            onChange={(e) => setWeightText(e.target.value)}
            className="tabular-nums"
          />
          <p className="mt-1.5 text-xs text-muted-foreground">
            Using {result.weightKg.toFixed(1)} kg for g/kg calculations.
          </p>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Run Type
          </span>
          <ToolChoiceGroup
            label="Run type"
            value={runType}
            onValueChange={(next) => setRunType(next as FuelingRunType)}
            presentation="chips"
            options={[
              { value: "easy", label: "Easy (<45m)" },
              { value: "tempo_5k_10k", label: "5K / 10K / Tempo" },
              { value: "long_run", label: "Long Run (60–90m+)" },
              { value: "marathon", label: "Marathon" },
            ]}
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Time Before Run
          </span>
          <ToolChoiceGroup
            label="Time before run"
            value={window}
            onValueChange={(next) => setWindow(next as FuelingWindow)}
            presentation="chips"
            options={[
              { value: "15_30m", label: "15–30 min" },
              { value: "1_2h", label: "1–2 hours" },
              { value: "3_4h", label: "3–4 hours" },
            ]}
          />
        </div>
      </div>

      <dl
        className="mt-5 grid gap-3 border-t border-border pt-4 sm:grid-cols-2"
        aria-live="polite"
      >
        <div className="rounded-control bg-secondary/60 p-3.5">
          <dt className="text-xs font-medium text-muted-foreground">
            Target Carbohydrates ({result.gPerKgRange})
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {result.minCarbsG}–{result.maxCarbsG} g carbs
          </dd>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {result.digestibilityNote}
          </p>
        </div>
        <div className="rounded-control bg-secondary/60 p-3.5">
          <dt className="text-xs font-medium text-muted-foreground">
            Pre-Run Hydration Target
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-foreground">
            {result.hydrationMinMl}–{result.hydrationMaxMl} ml
          </dd>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {result.hydrationTiming}
          </p>
        </div>
      </dl>

      <div className="mt-4">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Sample Food Combinations for This Window
        </p>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
          {result.foodCombos.map((combo) => (
            <div
              key={combo.title}
              className="rounded-control border border-border bg-background p-3"
            >
              <p className="text-sm font-semibold text-foreground">
                {combo.title}
              </p>
              <p className="mt-1 font-mono text-xs font-medium text-foreground">
                {combo.carbsLabel}
              </p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {combo.note}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
