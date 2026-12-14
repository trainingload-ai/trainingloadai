"use client";

import { useTranslations } from "next-intl";
import type {
  StrengthSetGroupIrV1,
  StrengthLoadV1,
} from "@shared/strength-workout-ir";
import {
  StrengthPlanChoices,
  StrengthPlanNumberField,
} from "./strength-plan-fields";

export function StrengthPlanSetOptions({
  value,
  onChange,
  mobile,
  unit,
  surface = "card",
}: {
  value: StrengthSetGroupIrV1;
  onChange: (group: StrengthSetGroupIrV1) => void;
  mobile: boolean;
  unit: "KG" | "LB";
  surface?: "card" | "surface";
}) {
  const t = useTranslations("WorkoutEditor.strength");
  const log = useTranslations("LogStrengthActivityDialog");
  const load = value.load;
  const prescription = value.prescription;
  const changeLoad = (load: StrengthLoadV1) => onChange({ ...value, load });
  return (
    <div className="@container/strength-set grid min-w-0 gap-3">
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 @min-[20rem]/strength-set:grid-cols-2 @min-[36rem]/strength-set:grid-cols-4">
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
      </div>
      <div className="grid min-w-0 grid-cols-1 items-start gap-3 @min-[20rem]/strength-set:grid-cols-2 @min-[36rem]/strength-set:grid-cols-4">
        <StrengthPlanChoices
          mobile={mobile}
          select
          surface={surface}
          label={t("setGroup.load")}
          value={load.kind}
          options={(
            [
              "OPEN",
              "ABSOLUTE",
              "BODYWEIGHT",
              "BODYWEIGHT_OFFSET",
              "PERCENT_1RM",
            ] as const
          ).map((kind) => ({
            value: kind,
            label:
              kind === "PERCENT_1RM"
                ? "%1RM"
                : t(
                    `setGroup.loads.${{ OPEN: "open", ABSOLUTE: "absolute", BODYWEIGHT: "bodyweight", BODYWEIGHT_OFFSET: "bodyweightOffset" }[kind]}`,
                  ),
          }))}
          onChange={(kind) =>
            changeLoad(
              kind === "OPEN" || kind === "BODYWEIGHT"
                ? { kind }
                : kind === "PERCENT_1RM"
                  ? { kind, value: 70 }
                  : kind === "BODYWEIGHT_OFFSET"
                    ? { kind, value: 5, unit, direction: "ADDED" }
                    : { kind, value: 20, unit },
            )
          }
        />
        {load.kind === "ABSOLUTE" || load.kind === "BODYWEIGHT_OFFSET" ? (
          <>
            <StrengthPlanNumberField
              stacked
              surface={surface}
              label={log("table.weight")}
              value={load.value}
              min={0}
              max={5000}
              step={0.01}
              kind="weight"
              mobile={mobile}
              unit={load.unit.toLowerCase()}
              onChange={(n) => {
                if (n != null) changeLoad({ ...load, value: n });
              }}
            />
            <StrengthPlanChoices
              mobile={mobile}
              select
              surface={surface}
              label={t("setGroup.loadUnit")}
              value={load.unit}
              options={[
                { value: "KG", label: "kg" },
                { value: "LB", label: "lb" },
              ]}
              onChange={(next) =>
                changeLoad({
                  ...load,
                  unit: next,
                  value:
                    next === load.unit
                      ? load.value
                      : Number(
                          (next === "LB"
                            ? load.value * 2.2046226218
                            : load.value / 2.2046226218
                          ).toFixed(2),
                        ),
                })
              }
            />
            {load.kind === "BODYWEIGHT_OFFSET" ? (
              <StrengthPlanChoices
                mobile={mobile}
                select
                surface={surface}
                label={t("setGroup.loads.bodyweightOffset")}
                value={load.direction}
                options={[
                  {
                    value: "ADDED",
                    label: `${t("setGroup.loads.bodyweight")} +`,
                  },
                  {
                    value: "ASSISTED",
                    label: `${t("setGroup.loads.bodyweight")} −`,
                  },
                ]}
                onChange={(direction) => changeLoad({ ...load, direction })}
              />
            ) : null}
          </>
        ) : load.kind === "PERCENT_1RM" ? (
          <StrengthPlanNumberField
            stacked
            surface={surface}
            label="%1RM"
            value={load.value}
            min={1}
            max={100}
            mobile={mobile}
            unit="%"
            options={Array.from({ length: 100 }, (_, i) => i + 1)}
            onChange={(n) => {
              if (n != null) changeLoad({ ...load, value: n });
            }}
          />
        ) : null}
        <StrengthPlanChoices
          mobile={mobile}
          select
          surface={surface}
          label={t("setGroup.effort")}
          value={value.effort?.kind ?? "NONE"}
          options={[
            { value: "NONE", label: t("setGroup.efforts.none") },
            { value: "RPE", label: "RPE" },
            { value: "RIR", label: "RIR" },
          ]}
          onChange={(kind) =>
            onChange({
              ...value,
              effort:
                kind === "NONE"
                  ? undefined
                  : { kind, value: kind === "RPE" ? 7 : 2 },
            })
          }
        />
        {value.effort ? (
          <StrengthPlanNumberField
            stacked
            surface={surface}
            label={value.effort.kind}
            value={value.effort.value}
            min={value.effort.kind === "RPE" ? 1 : 0}
            max={10}
            step={0.5}
            mobile={mobile}
            options={
              value.effort.kind === "RPE"
                ? Array.from({ length: 19 }, (_, i) => 1 + i / 2)
                : Array.from({ length: 11 }, (_, i) => i)
            }
            onChange={(n) => {
              if (n != null && value.effort)
                onChange({ ...value, effort: { ...value.effort, value: n } });
            }}
          />
        ) : null}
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
      </div>
    </div>
  );
}
