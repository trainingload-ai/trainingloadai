"use client";

import { useId, useRef, useState } from "react";
import {
  Add01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type {
  StrengthExerciseIrV1,
  StrengthSetGroupIrV1,
} from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "@/components/mobile-app/components/MobileTopBar";
import {
  appendStrengthPlanSet,
  strengthPlanSetRows,
  updateStrengthPlanSet,
} from "@/lib/strength-plan-editor-model";
import { StrengthPlanNumberField } from "./strength-plan-fields";
import { StrengthPlanSetOptions } from "./strength-plan-set-options";

export function StrengthExerciseSetList({
  value,
  onChange,
  unit,
  disabled = false,
  minimumSets,
  maximumSets,
}: {
  value: StrengthExerciseIrV1;
  onChange: (value: StrengthExerciseIrV1) => void;
  unit: "KG" | "LB";
  disabled?: boolean;
  minimumSets: number;
  maximumSets: number;
}) {
  const t = useTranslations("WorkoutEditor.strength");
  const log = useTranslations("LogStrengthActivityDialog");
  const shared = useTranslations("SharedUI");
  const library = useTranslations("StrengthLibrary");
  const [editing, setEditing] = useState<{
    index: number;
    group: StrengthSetGroupIrV1;
  } | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const editTriggers = useRef<(HTMLButtonElement | null)[]>([]);
  const lastEditedIndex = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const rows = strengthPlanSetRows(value);
  const showLoad = rows.some(({ group }) => group.load.kind !== "BODYWEIGHT");
  const modes = new Set(rows.map(({ group }) => group.prescription.kind));
  const amountTitle =
    modes.size > 1
      ? `${log("table.reps")} / ${log("table.seconds")}`
      : log(
          rows[0]?.group.prescription.kind === "TIME"
            ? "table.seconds"
            : "table.reps",
        );
  const update = (index: number, group: StrengthSetGroupIrV1 | null) =>
    onChange(updateStrengthPlanSet(value, index, () => group));
  const open = (index: number, button: HTMLButtonElement) => {
    trigger.current = button;
    lastEditedIndex.current = index;
    setEditing({ index, group: rows[index].group });
  };
  const groupTitle = editing ? `${log("table.set")} ${editing.index + 1}` : "";
  return (
    <>
      <section
        aria-label={library("table.preset")}
        className="flex flex-col gap-1 rounded-surface bg-muted p-2"
      >
        {rows.length ? (
          <table className="w-full table-fixed border-separate border-spacing-x-1 border-spacing-y-1 text-center">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th className="w-11 pb-1 font-medium" scope="col">
                  {log("table.set")}
                </th>
                {showLoad ? (
                  <th className="pb-1 font-medium" scope="col">
                    {log("table.weight")}
                  </th>
                ) : null}
                <th className="pb-1 font-medium" scope="col">
                  {amountTitle}
                </th>
                <th className="w-11" scope="col">
                  <span className="sr-only">{log("removeSet")}</span>
                </th>
              </tr>
            </thead>
            {rows.map(({ group, workIndex }, index) => {
              const { load, prescription } = group;
              const rowId = `${headingId}-${index}`;
              const amountLabel = log(
                prescription.kind === "TIME" ? "table.seconds" : "table.reps",
              );
              const simple =
                prescription.kind === "TIME" ||
                (prescription.repsMin === prescription.repsMax &&
                  !prescription.amrap);
              const summary = [
                group.effort
                  ? `${group.effort.kind} ${group.effort.value}`
                  : "",
                group.restSeconds
                  ? t("preview.rest", { seconds: group.restSeconds })
                  : "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <tbody
                  key={index}
                  aria-label={`${log("table.set")} ${index + 1}`}
                >
                  <tr>
                    <td>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-touch"
                        className="w-full rounded-control"
                        ref={(node) => {
                          editTriggers.current[index] = node;
                        }}
                        aria-label={`${t("exercise.edit")} ${log("table.set")} ${index + 1}`}
                        aria-describedby={`${rowId}-type`}
                        aria-haspopup="dialog"
                        disabled={disabled}
                        onClick={(event) => open(index, event.currentTarget)}
                      >
                        <span className="flex min-h-9 w-full items-center justify-center rounded-control bg-card">
                          {group.setType === "WORK"
                            ? workIndex
                            : log(
                                `setType.${group.setType.toLowerCase()}Short`,
                              )}
                        </span>
                        <span id={`${rowId}-type`} className="sr-only">
                          {log(`setType.${group.setType.toLowerCase()}`)}
                        </span>
                      </Button>
                    </td>
                    {showLoad ? (
                      <td>
                        {load.kind === "OPEN" || load.kind === "ABSOLUTE" ? (
                          <StrengthPlanNumberField
                            cell
                            mobile
                            disabled={disabled}
                            optional
                            label={log("table.weight")}
                            value={
                              load.kind === "ABSOLUTE" ? load.value : undefined
                            }
                            emptyLabel={log("load.open")}
                            max={5000}
                            step={0.01}
                            kind="weight"
                            unit={
                              load.kind === "ABSOLUTE"
                                ? load.unit.toLowerCase()
                                : unit.toLowerCase()
                            }
                            onChange={(n) =>
                              update(index, {
                                ...group,
                                load:
                                  n == null
                                    ? { kind: "OPEN" }
                                    : {
                                        kind: "ABSOLUTE",
                                        value: n,
                                        unit:
                                          load.kind === "ABSOLUTE"
                                            ? load.unit
                                            : unit,
                                      },
                              })
                            }
                          />
                        ) : (
                          <Button
                            type="button"
                            variant="ghost"
                            size="dialog-action"
                            className="w-full px-0 sm:h-11 sm:min-h-11 sm:px-0 sm:text-base"
                            disabled={disabled}
                            aria-label={log("table.weight")}
                            aria-describedby={`${rowId}-load`}
                            aria-haspopup="dialog"
                            onClick={(event) =>
                              open(index, event.currentTarget)
                            }
                          >
                            <span
                              id={`${rowId}-load`}
                              className="flex min-h-9 w-full items-center justify-center rounded-control bg-card px-1"
                            >
                              {load.kind === "BODYWEIGHT"
                                ? log("load.bodyweight")
                                : load.kind === "PERCENT_1RM"
                                  ? `${load.value}% 1RM`
                                  : `${load.direction === "ASSISTED" ? "−" : "+"}${load.value} ${load.unit.toLowerCase()}`}
                            </span>
                          </Button>
                        )}
                      </td>
                    ) : null}
                    <td>
                      {simple ? (
                        <StrengthPlanNumberField
                          cell
                          mobile
                          disabled={disabled}
                          label={amountLabel}
                          unit={
                            modes.size > 1
                              ? prescription.kind === "TIME"
                                ? log("unit.sec")
                                : log("table.reps")
                              : undefined
                          }
                          value={
                            prescription.kind === "TIME"
                              ? prescription.durationSeconds
                              : prescription.repsMin
                          }
                          min={1}
                          max={prescription.kind === "TIME" ? 43200 : 999}
                          kind={
                            prescription.kind === "TIME" ? "seconds" : "reps"
                          }
                          onChange={(n) => {
                            if (n != null)
                              update(index, {
                                ...group,
                                prescription:
                                  prescription.kind === "TIME"
                                    ? { kind: "TIME", durationSeconds: n }
                                    : {
                                        ...prescription,
                                        repsMin: n,
                                        repsMax: n,
                                      },
                              });
                          }}
                        />
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="dialog-action"
                          className="w-full px-0 sm:h-11 sm:min-h-11 sm:px-0 sm:text-base"
                          disabled={disabled}
                          aria-label={amountLabel}
                          aria-describedby={`${rowId}-amount`}
                          aria-haspopup="dialog"
                          onClick={(event) => open(index, event.currentTarget)}
                        >
                          <span
                            id={`${rowId}-amount`}
                            className="flex min-h-9 w-full items-center justify-center rounded-control bg-card px-1"
                          >
                            {prescription.kind === "REPS"
                              ? `${prescription.repsMin}${prescription.repsMax !== prescription.repsMin ? `–${prescription.repsMax}` : ""}${prescription.amrap ? "+" : ""}`
                              : ""}
                            {modes.size > 1 ? ` ${amountLabel}` : ""}
                          </span>
                        </Button>
                      )}
                    </td>
                    <td>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-touch"
                        disabled={disabled || rows.length <= minimumSets}
                        aria-label={`${log("removeSet")} ${index + 1}`}
                        onClick={() => update(index, null)}
                        className="rounded-md text-muted-foreground hover:text-destructive"
                      >
                        <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                  {summary ? (
                    <tr>
                      <td />
                      <td colSpan={showLoad ? 2 : 1}>
                        <Button
                          type="button"
                          variant="ghost"
                          size="auto"
                          className="min-h-6 w-full justify-start gap-1 whitespace-normal px-1 py-1 text-caption text-muted-foreground"
                          disabled={disabled}
                          aria-label={`${t("exercise.edit")} ${log("table.set")} ${index + 1} · ${summary}`}
                          aria-haspopup="dialog"
                          onClick={(event) => open(index, event.currentTarget)}
                        >
                          <span className="text-start">{summary}</span>
                          <HugeIcon icon={ArrowRight01Icon} aria-hidden="true" />
                        </Button>
                      </td>
                      <td />
                    </tr>
                  ) : null}
                </tbody>
              );
            })}
          </table>
        ) : (
          <p className="p-3 text-sm text-muted-foreground">
            {library("nameOnly")}
          </p>
        )}
        <Button
          type="button"
          variant="secondary"
          size="dialog-action"
          className="w-full sm:h-11 sm:min-h-11 sm:text-base"
          disabled={disabled || rows.length >= maximumSets}
          onClick={() => onChange(appendStrengthPlanSet(value))}
        >
          <HugeIcon icon={Add01Icon} aria-hidden="true" />
          {log("addSet")}
        </Button>
      </section>
      <Dialog
        open={editing != null}
        onOpenChange={(next) => {
          if (!next) setEditing(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          showFallbackTitle={false}
          aria-describedby={undefined}
          className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 pc:p-0"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            heading.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = trigger.current?.isConnected
              ? trigger.current
              : editTriggers.current[lastEditedIndex.current];
            target?.focus({ preventScroll: true });
          }}
        >
          <MobileTopBar
            placement="sheet"
            titleAs="div"
            title={
              <DialogTitle
                ref={heading}
                tabIndex={-1}
                className="focus:outline-none"
              >
                {groupTitle}
              </DialogTitle>
            }
            trailing={
              <MobileTopBarAction
                edge="trailing"
                aria-label={shared("close")}
                className={mobileSheetCloseActionClassName}
                onClick={() => setEditing(null)}
              >
                <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
              </MobileTopBarAction>
            }
          />
          <div className="min-h-0 overflow-y-auto overscroll-contain p-4">
            {editing ? (
              <StrengthPlanSetOptions
                value={editing.group}
                mobile
                unit={unit}
                onChange={(group) => setEditing({ ...editing, group })}
              />
            ) : null}
          </div>
          <DialogFooter className="flex-row shrink-0 gap-2 px-4 pt-3 pb-safe-or-4">
            <Button
              type="button"
              variant="secondary"
              size="dialog-action"
              className="sm:h-11 sm:min-h-11 sm:text-base"
              onClick={() => setEditing(null)}
            >
              {log("cancel")}
            </Button>
            <Button
              type="button"
              size="dialog-action"
              className="flex-1 sm:h-11 sm:min-h-11 sm:text-base"
              onClick={() => {
                if (editing) update(editing.index, editing.group);
                setEditing(null);
              }}
            >
              {log("pickerDone")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
