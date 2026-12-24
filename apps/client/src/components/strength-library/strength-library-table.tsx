"use client";

import { Delete02Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { StrengthLibraryEntry } from "@/lib/strength-exercise-library";
import { MuscleAnatomyIcon } from "./muscle-anatomy-icon";
import { useStrengthLibraryLabels } from "./strength-library-labels";

export function StrengthLibraryTable({
  entries,
  saving,
  embedded = false,
  onEdit,
  onRemove,
}: {
  entries: readonly StrengthLibraryEntry[];
  saving: boolean;
  embedded?: boolean;
  onEdit: (exercise: StrengthExerciseIrV1, trigger: HTMLButtonElement) => void;
  onRemove: (
    exercise: StrengthExerciseIrV1,
    trigger: HTMLButtonElement,
  ) => void;
}) {
  const t = useTranslations("StrengthLibrary");
  const filter = useTranslations("StrengthLibrary.filters");
  const { bodyPartLabel, muscleLabel, equipmentLabel } =
    useStrengthLibraryLabels();
  const summary = (exercise: StrengthExerciseIrV1) => {
    if (!exercise.setGroups.length) return t("nameOnly");
    const sets = exercise.setGroups.reduce(
      (total, group) => total + group.setCount,
      0,
    );
    const targets = new Map<string, number>();
    for (const { prescription, setCount } of exercise.setGroups) {
      let target: string;
      if (prescription.kind === "TIME") {
        target = t("table.seconds", { value: prescription.durationSeconds });
      } else {
        const amount =
          prescription.repsMin === prescription.repsMax
            ? `${prescription.repsMin}`
            : `${prescription.repsMin}–${prescription.repsMax}`;
        if (prescription.amrap && prescription.repsMin === 0) target = "AMRAP";
        else
          target = t("table.reps", {
            value: `${amount}${prescription.amrap ? "+" : ""}`,
          });
      }
      targets.set(target, (targets.get(target) ?? 0) + setCount);
    }
    const details = [...targets]
      .slice(0, 3)
      .map(([target, count]) =>
        targets.size === 1 ? target : `${count} × ${target}`,
      )
      .join(" / ");
    return `${t("sets", { count: sets })} · ${details}${targets.size > 3 ? " / …" : ""}`;
  };
  return (
    <div
      className={
        embedded ? "overflow-hidden rounded-surface" : "rounded-card bg-card shadow-card"
      }
    >
      <Table aria-label={t("title")} className="table-fixed text-xs">
        <colgroup>
          <col className="w-[32%]" />
          <col className="w-[12%]" />
          <col className="w-[16%]" />
          <col className="w-[32%]" />
          <col className="w-[8%]" />
        </colgroup>
        <TableHeader className="border-b border-divider bg-transparent">
          <TableRow>
            <TableHead scope="col" className="px-3">
              {t("table.exercise")}
            </TableHead>
            <TableHead scope="col">{filter("bodyPart")}</TableHead>
            <TableHead scope="col">{filter("equipmentLabel")}</TableHead>
            <TableHead scope="col">{t("table.preset")}</TableHead>
            <TableHead scope="col" className="px-3 text-end">
              {t("table.actions")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="divide-y divide-divider">
          {entries.map((entry) => (
            <TableRow key={entry.id}>
              <TableHead
                scope="row"
                className="h-auto whitespace-normal px-3 py-2"
              >
                <div className="flex items-center gap-3">
                  <MuscleAnatomyIcon
                    mode="badge"
                    primaryMuscle={entry.primaryMuscle}
                    secondaryMuscles={entry.secondaryMuscles}
                    imageUrl={getStrengthExerciseIllustrationUrl(
                      entry.builtin?.id,
                      "thumb",
                    )}
                  />
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto min-h-8 max-w-full justify-start whitespace-normal p-0 text-start font-medium"
                    onClick={(event) =>
                      onEdit(entry.exercise, event.currentTarget)
                    }
                  >
                    {entry.label}
                  </Button>
                </div>
              </TableHead>
              <TableCell className="whitespace-normal text-muted-foreground">
                {entry.primaryMuscle
                  ? muscleLabel(entry.primaryMuscle)
                  : bodyPartLabel(entry.bodyPart)}
              </TableCell>
              <TableCell className="whitespace-normal text-muted-foreground">
                {equipmentLabel(entry.equipment)}
              </TableCell>
              <TableCell className="whitespace-normal tabular-nums">
                {summary(entry.exercise)}
              </TableCell>
              <TableCell className="px-3 text-end">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("deleteNamed", { name: entry.label })}
                  disabled={saving}
                  onClick={(event) =>
                    onRemove(
                      { ...entry.exercise, name: entry.label },
                      event.currentTarget,
                    )
                  }
                >
                  <HugeIcon icon={Delete02Icon} aria-hidden="true" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {!entries.length ? (
            <TableRow>
              <TableCell
                colSpan={5}
                className="py-12 text-center text-muted-foreground"
              >
                <p role="status">{t("noResults")}</p>
              </TableCell>
            </TableRow>
          ) : null}
        </TableBody>
      </Table>
    </div>
  );
}
