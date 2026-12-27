"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import type {
  StrengthSetGroupIrV1,
  StrengthLoadV1,
} from "@shared/strength-workout-ir";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";
import {
  StrengthPlanChoices,
  StrengthPlanNumberField,
} from "./strength-plan-fields";

const KG_TO_LB = 2.2046226218;

export function resolveDisplayedStrengthWeight(
  load: StrengthLoadV1,
  fallbackUnit: "KG" | "LB",
): { value: number; unit: "KG" | "LB" } {
  if (load.kind === "ABSOLUTE" || load.kind === "BODYWEIGHT_OFFSET") {
    return { value: load.value, unit: load.unit };
  }
  return { value: 0, unit: fallbackUnit };
}

function CompactWeightField({
  label,
  unitToggleLabel,
  value,
  unit,
  mobile,
  surface,
  onWeightChange,
  onUnitToggle,
}: {
  label: string;
  unitToggleLabel: string;
  value: number;
  unit: "KG" | "LB";
  mobile: boolean;
  surface: "card" | "surface";
  onWeightChange: (nextValue: number) => void;
  onUnitToggle: (nextUnit: "KG" | "LB") => void;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  const nextUnit: "KG" | "LB" = unit === "KG" ? "LB" : "KG";
  const clamp = (n: number) => Math.min(5000, Math.max(0, n));

  if (mobile) {
    return (
      <div className="flex flex-col gap-2">
        <StrengthPlanNumberField
          surface={surface}
          label={label}
          value={value}
          min={0}
          max={5000}
          step={0.01}
          kind="weight"
          mobile
          unit={unit.toLowerCase()}
          onChange={(n) => onWeightChange(n ?? 0)}
        />
        <StrengthPlanChoices
          label={unitToggleLabel}
          value={unit}
          options={[
            { value: "KG", label: "kg" },
            { value: "LB", label: "lb" },
          ]}
          onChange={onUnitToggle}
        />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-2">
      <label
        htmlFor={id}
        className="block whitespace-nowrap text-body font-medium text-muted-foreground"
      >
        {label}
      </label>
      <InputGroup
        className={cn(
          "pc:h-9",
          surface === "surface"
            ? "pc:bg-card pc:hover:bg-card/90"
            : "pc:bg-input-surface",
        )}
      >
        <InputGroupInput
          id={id}
          name={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder="0"
          className="h-full min-w-0 text-center text-sm tabular-nums"
          onChange={(event) => {
            const next = event.target.value.replace(",", ".");
            setText(next);
            if (!next) {
              onWeightChange(0);
            } else if (
              /^\d+(\.\d+)?$/.test(next) &&
              Number(next) >= 0 &&
              Number(next) <= 5000
            ) {
              onWeightChange(Number(next));
            }
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          onBlur={() => {
            const trimmed = text.trim();
            const next = trimmed ? clamp(Number(trimmed)) : 0;
            if (Number.isFinite(next)) {
              if (next !== value) {
                onWeightChange(next);
              }
              setText(String(next));
            } else {
              setText(String(value));
            }
          }}
        />
        <InputGroupAddon align="inline-end" className="mr-0! pr-3">
          <button
            type="button"
            aria-label={`${unitToggleLabel}: ${unit.toLowerCase()}`}
            onClick={() => onUnitToggle(nextUnit)}
            className="cursor-pointer bg-transparent p-0 text-sm font-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
          >
            {unit.toLowerCase()}
          </button>
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

export function StrengthPlanSetOptions({
  value,
  onChange,
  mobile,
  unit,
  surface = "card",
  hideRest = false,
}: {
  value: StrengthSetGroupIrV1;
  onChange: (group: StrengthSetGroupIrV1) => void;
  mobile: boolean;
  unit: "KG" | "LB";
  surface?: "card" | "surface";
  /** Desktop set cards render rest seconds inline in the card header. */
  hideRest?: boolean;
}) {
  const t = useTranslations("WorkoutEditor.strength");
  const log = useTranslations("LogStrengthActivityDialog");
  const prescription = value.prescription;
  const [fallbackUnit, setFallbackUnit] = useState<"KG" | "LB">(unit);
  useEffect(() => {
    setFallbackUnit(unit);
  }, [unit]);
  const displayedWeight = resolveDisplayedStrengthWeight(
    value.load,
    fallbackUnit,
  );
  const changeLoad = (load: StrengthLoadV1) => onChange({ ...value, load });

  return (
    <div className="@container/strength-set grid min-w-0 gap-3">
      <div
        className={cn(
          "grid min-w-0 grid-cols-1 items-start gap-3 @min-[20rem]/strength-set:grid-cols-2",
          prescription.kind === "REPS"
            ? "@min-[34rem]/strength-set:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_minmax(0,0.7fr)_minmax(0,1.25fr)]"
            : "@min-[34rem]/strength-set:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.25fr)]",
        )}
      >
        <StrengthPlanChoices
          mobile={mobile}
          select
          surface={surface}
          label={t("setGroup.setType")}
          value={value.setType}
          options={(["WORK", "WARMUP", "FAILURE", "DROP"] as const).map(
            (kind) => ({
              value: kind,
              label: log(`setType.${kind.toLowerCase()}`),
            }),
          )}
          onChange={(setType) => onChange({ ...value, setType })}
        />
        <StrengthPlanChoices
          mobile={mobile}
          select
          surface={surface}
          label={t("setGroup.prescription")}
          value={prescription.kind}
          options={[
            { value: "REPS", label: log("table.reps") },
            { value: "TIME", label: log("table.seconds") },
          ]}
          onChange={(kind) =>
            onChange({
              ...value,
              prescription:
                kind === "TIME"
                  ? { kind, durationSeconds: 30 }
                  : { kind, repsMin: 8, repsMax: 8, amrap: false },
            })
          }
        />
        {prescription.kind === "REPS" ? (
          <>
            <StrengthPlanNumberField
              stacked
              surface={surface}
              label={t("setGroup.minReps")}
              value={prescription.repsMin}
              min={1}
              max={999}
              mobile={mobile}
              options={Array.from({ length: 999 }, (_, i) => i + 1)}
              onChange={(n) => {
                if (n != null)
                  onChange({
                    ...value,
                    prescription: {
                      ...prescription,
                      repsMin: n,
                      repsMax: Math.max(n, prescription.repsMax),
                    },
                  });
              }}
            />
            <StrengthPlanNumberField
              stacked
              surface={surface}
              label={t("setGroup.maxReps")}
              value={prescription.repsMax}
              min={1}
              max={999}
              mobile={mobile}
              options={Array.from({ length: 999 }, (_, i) => i + 1)}
              onChange={(n) => {
                if (n != null)
                  onChange({
                    ...value,
                    prescription: {
                      ...prescription,
                      repsMax: n,
                      repsMin: Math.min(n, prescription.repsMin),
                    },
                  });
              }}
            />
          </>
        ) : (
          <StrengthPlanNumberField
            stacked
            surface={surface}
            label={log("table.seconds")}
            value={prescription.durationSeconds}
            min={1}
            max={43200}
            kind="seconds"
            mobile={mobile}
            onChange={(n) => {
              if (n != null)
                onChange({
                  ...value,
                  prescription: { kind: "TIME", durationSeconds: n },
                });
            }}
          />
        )}
        <CompactWeightField
          label={log("table.weight")}
          unitToggleLabel={t("setGroup.loadUnit")}
          value={displayedWeight.value}
          unit={displayedWeight.unit}
          mobile={mobile}
          surface={surface}
          onWeightChange={(nextValue) => {
            if (value.load.kind === "BODYWEIGHT_OFFSET") {
              changeLoad({
                kind: "BODYWEIGHT_OFFSET",
                direction: value.load.direction,
                value: nextValue,
                unit: value.load.unit,
              });
              return;
            }
            if (value.load.kind === "ABSOLUTE") {
              changeLoad({
                kind: "ABSOLUTE",
                value: nextValue,
                unit: value.load.unit,
              });
              return;
            }
            if (nextValue === displayedWeight.value) {
              return;
            }
            changeLoad({
              kind: "ABSOLUTE",
              value: nextValue,
              unit: displayedWeight.unit,
            });
          }}
          onUnitToggle={(nextUnit) => {
            if (
              value.load.kind !== "ABSOLUTE" &&
              value.load.kind !== "BODYWEIGHT_OFFSET"
            ) {
              setFallbackUnit(nextUnit);
              return;
            }
            const converted =
              nextUnit === displayedWeight.unit || displayedWeight.value === 0
                ? displayedWeight.value
                : Number(
                    (nextUnit === "LB"
                      ? displayedWeight.value * KG_TO_LB
                      : displayedWeight.value / KG_TO_LB
                    ).toFixed(2),
                  );
            if (value.load.kind === "BODYWEIGHT_OFFSET") {
              changeLoad({
                kind: "BODYWEIGHT_OFFSET",
                direction: value.load.direction,
                value: converted,
                unit: nextUnit,
              });
              return;
            }
            changeLoad({
              kind: "ABSOLUTE",
              value: converted,
              unit: nextUnit,
            });
          }}
        />
      </div>
      {!hideRest ? (
        <StrengthPlanNumberField
          stacked
          surface={surface}
          label={t("setGroup.restSeconds")}
          value={value.restSeconds}
          max={7200}
          optional
          mobile={mobile}
          kind="seconds"
          unit="s"
          onChange={(restSeconds) =>
            onChange({
              ...value,
              restSeconds:
                restSeconds && restSeconds > 0 ? restSeconds : undefined,
            })
          }
        />
      ) : null}
    </div>
  );
}
