"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ToolChoiceGroup } from "@/components/ToolChoiceGroup";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ACTIVITY_PRESETS,
  LBS_PER_KG,
  calculateStepsToDistance,
  formatDurationMinutes,
  type StepActivityMode,
  type StepSex,
} from "@/lib/steps-to-miles";

export function StepsToMilesWidget({
  defaultSteps = 5000,
  fixedSteps,
}: {
  defaultSteps?: number;
  fixedSteps?: number;
}) {
  const id = useId();
  const [stepsText, setStepsText] = useState(String(defaultSteps));
  const [heightText, setHeightText] = useState("170");
  const [weightText, setWeightText] = useState(
    fixedSteps ? "70" : String(Math.round((160 / LBS_PER_KG) * 100) / 100),
  );
  const [stepLengthText, setStepLengthText] = useState("");
  const [sex, setSex] = useState<StepSex>("average");
  const [mode, setMode] = useState<StepActivityMode>(
    fixedSteps ? "brisk_walk" : "average_walk",
  );
  const [validatedFields, setValidatedFields] = useState<
    Record<string, boolean>
  >({});
  const steps = fixedSteps ?? Number(stepsText);
  const heightCm = Number(heightText);
  const weightKg = Number(weightText);
  const customStepLengthCm = stepLengthText.trim()
    ? Number(stepLengthText)
    : null;
  const errors: Record<string, string | null> = {
    steps:
      Number.isSafeInteger(steps) && steps > 0
        ? null
        : "Enter a positive whole number of steps.",
    height:
      customStepLengthCm != null || (heightCm >= 120 && heightCm <= 240)
        ? null
        : "Enter a height from 120 to 240 cm.",
    weight:
      weightKg >= 30 && weightKg <= 250
        ? null
        : "Enter a weight from 30 to 250 kg.",
    length:
      customStepLengthCm == null ||
      (Number.isFinite(customStepLengthCm) &&
        customStepLengthCm >= 20 &&
        customStepLengthCm <= 250)
        ? null
        : "Enter a step length from 20 to 250 cm, or leave blank.",
  };
  const result = calculateStepsToDistance({
    steps,
    heightCm,
    weightKg,
    sex,
    mode,
    customStepLengthCm,
  });
  const profileLabels = {
    average: "Average adult",
    female: "Female average",
    male: "Male average",
  };
  const fields = [
    ...(!fixedSteps
      ? [
          {
            key: "steps",
            label: "Steps",
            value: stepsText,
            set: setStepsText,
            min: 1,
            max: Number.MAX_SAFE_INTEGER,
          },
        ]
      : []),
    {
      key: "height",
      label: "Height (cm)",
      value: heightText,
      set: setHeightText,
      min: 120,
      max: 240,
    },
    {
      key: "weight",
      label: "Weight (kg)",
      value: weightText,
      set: setWeightText,
      min: 30,
      max: 250,
    },
    {
      key: "length",
      label: "Measured step length (cm, optional)",
      value: stepLengthText,
      set: setStepLengthText,
      min: 20,
      max: 250,
    },
  ];
  return (
    <section
      className="not-prose my-5 rounded-surface border border-border bg-secondary p-4 sm:p-5"
      aria-labelledby={`${id}-title`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="text-lg font-semibold tracking-tight">
          {fixedSteps
            ? `${fixedSteps.toLocaleString("en-US")} steps: estimate your distance`
            : "Steps to miles estimator"}
        </h2>
        <Link
          href="/steps-to-miles-calculator"
          className="text-sm font-semibold underline underline-offset-4"
        >
          Open full calculator →
        </Link>
      </div>
      {fixedSteps ? (
        <p className="mb-4 text-sm text-muted-foreground">
          Step count is fixed at {fixedSteps.toLocaleString("en-US")}. Adjust
          your height, body weight and activity, or enter a measured step
          length.
        </p>
      ) : null}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {fields.map((field) => (
          <Field
            key={field.key}
            data-invalid={
              (validatedFields[field.key] && Boolean(errors[field.key])) ||
              undefined
            }
          >
            <FieldLabel htmlFor={`${id}-${field.key}`}>
              {field.label}
            </FieldLabel>
            <Input
              id={`${id}-${field.key}`}
              name={field.key}
              type="number"
              inputMode={field.key === "steps" ? "numeric" : "decimal"}
              min={field.min}
              max={field.max}
              step={field.key === "steps" ? 1 : "any"}
              autoComplete="off"
              value={field.value}
              onChange={(event) => {
                setValidatedFields((current) => ({
                  ...current,
                  [field.key]: false,
                }));
                field.set(event.target.value);
              }}
              onBlur={() =>
                setValidatedFields((current) => ({
                  ...current,
                  [field.key]: true,
                }))
              }
              aria-invalid={
                (validatedFields[field.key] && Boolean(errors[field.key])) ||
                undefined
              }
              aria-describedby={
                validatedFields[field.key] && errors[field.key]
                  ? `${id}-${field.key}-error`
                  : undefined
              }
            />
            {validatedFields[field.key] && errors[field.key] ? (
              <FieldError id={`${id}-${field.key}-error`}>
                {errors[field.key]}
              </FieldError>
            ) : null}
          </Field>
        ))}
        <Field>
          <FieldLabel htmlFor={`${id}-profile`}>Step-length profile</FieldLabel>
          <Select
            value={sex}
            onValueChange={(value) => setSex(value as StepSex)}
          >
            <SelectTrigger id={`${id}-profile`} className="w-full">
              <SelectValue>{profileLabels[sex]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {Object.entries(profileLabels).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <div className="mt-4">
        <ToolChoiceGroup
          label="Activity pace"
          value={mode}
          onValueChange={(value) => setMode(value as StepActivityMode)}
          presentation="chips"
          options={ACTIVITY_PRESETS.map((preset) => ({
            value: preset.id,
            label: `${preset.id === "casual_walk" ? "Walking pad" : preset.shortLabel} (${preset.speedMph.toFixed(1)} mph)`,
          }))}
        />
      </div>
      <dl
        className="mt-4 grid grid-cols-2 gap-3 border-y border-border py-4 sm:grid-cols-4"
        aria-live="polite"
        aria-atomic="true"
      >
        {[
          ["Miles", result ? `${result.miles.toFixed(2)} mi` : "—"],
          ["Kilometers", result ? `${result.kilometers.toFixed(2)} km` : "—"],
          [
            "Estimated time",
            result ? formatDurationMinutes(result.durationMinutes) : "—",
          ],
          ["Total calories", result ? `~${result.caloriesGross} kcal` : "—"],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        {result
          ? `Estimated step length: ${result.stepLengthCm.toFixed(1)} cm (${result.stepLengthInches.toFixed(1)} in). Net activity calories: ~${result.caloriesNet} kcal after subtracting resting energy. `
          : "Enter valid values to see an estimate. "}
        Height and activity presets are approximate. Measured step length
        improves distance estimates. Walking-pad mode assumes a level treadmill.
        Other calories use level-ground MET estimates; incline, terrain and
        individual efficiency can change the result.
      </p>
    </section>
  );
}
