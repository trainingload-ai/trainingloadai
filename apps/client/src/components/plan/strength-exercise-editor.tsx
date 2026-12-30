"use client";

import { useId, useRef, useState } from "react";
import {
  Add01Icon,
  ArrowLeft01Icon,
  Cancel01Icon,
  Delete02Icon,
  Loading03Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useTranslations } from "next-intl";
import { Drawer as DrawerPrimitive } from "vaul";
import { MAX_STRENGTH_PRESET_SETS } from "@shared/strength-exercise-library";
import type { StrengthExerciseIrV1 } from "@shared/strength-workout-ir";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { findBuiltInStrengthExercise } from "@shared/strength-exercise-catalog";
import { getStrengthExerciseIllustrationUrl } from "@deployment/exercise-illustrations";
import { useLocalizedStrengthExerciseName } from "@/hooks/use-strength-exercise-locale-dict";
import { MuscleAnatomyIcon } from "@/components/strength-library/muscle-anatomy-icon";
import { useStrengthLibraryLabels } from "@/components/strength-library/strength-library-labels";
import {
  appendStrengthPlanSet,
  resizeStrengthPlanSets,
  strengthPlanSetRows,
  updateStrengthPlanSet,
} from "@/lib/strength-plan-editor-model";
import { StrengthPlanNumberField } from "./strength-plan-fields";
import { SortableWorkoutList } from "./sortable-workout-list";
import { StrengthPlanSetOptions } from "./strength-plan-set-options";
import { StrengthExerciseSetList } from "./strength-exercise-set-list";
import {
  MobileTopBar,
  MobileTopBarAction,
  mobileSheetCloseActionClassName,
} from "@/components/mobile-app/components/MobileTopBar";
import { StrengthExerciseSyncHint } from "@deployment/managed-ui";

export function StrengthExerciseEditor({
  value,
  mobile,
  unit,
  onClose,
  onConfirm,
  onRestoreFocus,
  preset,
}: {
  preset?: {
    pending: boolean;
    error?: string | null;
    saveLabel: string;
    referenceLabel?: string;
    reference?: string;
    hint?: string;
    onBack?: () => void;
    backLabel: string;
  };
  value: StrengthExerciseIrV1;
  mobile: boolean;
  unit: "KG" | "LB";
  onClose: () => void;
  onConfirm: (exercise: StrengthExerciseIrV1) => void;
  onRestoreFocus: () => void;
}) {
  const t = useTranslations("WorkoutEditor");
  const log = useTranslations("LogStrengthActivityDialog");
  const libraryT = useTranslations("StrengthLibrary");
  const shared = useTranslations("SharedUI");
  const localizeExerciseName = useLocalizedStrengthExerciseName();
  const { muscleLabel } = useStrengthLibraryLabels();
  const [draft, setDraft] = useState(() => ({
    ...value,
    name: !preset ? localizeExerciseName(value) : value.name,
  }));
  const anatomyBuiltin = findBuiltInStrengthExercise(draft);
  const anatomyIllustrationUrl = getStrengthExerciseIllustrationUrl(
    anatomyBuiltin?.id,
    "detail",
  );
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const minimumSets = preset ? 0 : 1;
  const maximumSets = preset ? MAX_STRENGTH_PRESET_SETS : 1000;
  const fixedName = preset && !value.exerciseCode?.startsWith("custom_");
  const title = preset
    ? draft.name || log("addExercise")
    : log("exerciseOptions");
  const nameId = useId();
  const notesId = useId();
  const rows = strengthPlanSetRows(draft);
  const DrawerRoot = preset ? DrawerPrimitive.Root : DrawerPrimitive.NestedRoot;
  const Title = mobile ? DrawerTitle : DialogTitle;
  const nameField = fixedName ? (
    <div className="flex flex-col gap-2">
      <span className="text-body font-medium">
        {t("strength.exercise.name")}
      </span>
      <span className="text-body text-muted-foreground">{draft.name}</span>
    </div>
  ) : (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={nameId} className="text-body font-medium">
        {t("strength.exercise.name")}
      </label>
      <Input
        id={nameId}
        name="exerciseName"
        required
        maxLength={preset ? 200 : undefined}
        disabled={preset?.pending}
        value={draft.name}
        className="h-11 pc:h-9 pc:bg-card pc:hover:bg-card/90"
        onChange={(event) =>
          setDraft({
            ...draft,
            name: event.target.value,
            exerciseCode: preset ? value.exerciseCode : undefined,
          })
        }
      />
      {!preset ? (
        <StrengthExerciseSyncHint exercise={draft} variant="editor" />
      ) : null}
    </div>
  );
  const countField = (
    <StrengthPlanNumberField
      stacked={!mobile}
      surface="surface"
      label={t("strength.setGroup.sets")}
      value={rows.length}
      min={minimumSets}
      max={maximumSets}
      disabled={preset?.pending}
      mobile={mobile}
      options={Array.from(
        { length: maximumSets - minimumSets + 1 },
        (_, i) => i + minimumSets,
      )}
      onChange={(count) => {
        if (count != null)
          setDraft(
            count === 0
              ? { ...draft, setGroups: [] }
              : resizeStrengthPlanSets(draft, count),
          );
      }}
    />
  );
  const notesField = (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={notesId} className="text-body font-medium">
        {t("fields.notes.label")}
      </label>
      <Textarea
        id={notesId}
        name="exerciseNotes"
        maxLength={preset ? 6000 : undefined}
        disabled={preset?.pending}
        value={draft.notes ?? ""}
        rows={mobile ? 2 : undefined}
        className="min-h-16 resize-none pc:min-h-32 pc:resize-y pc:bg-card pc:hover:bg-card/90"
        onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
      />
    </div>
  );
  const sets = (
    <div className="flex min-w-0 flex-col gap-3 rounded-surface bg-surface p-3 pc:h-full pc:min-h-0 pc:bg-transparent pc:p-0">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0 self-start"
        disabled={Boolean(preset?.pending) || rows.length >= maximumSets}
        onClick={() => setDraft(appendStrengthPlanSet(draft))}
      >
        <HugeIcon icon={Add01Icon} className="size-4" />
        {log("addSet")}
      </Button>
      <div className="pc:-m-1 pc:min-h-0 pc:flex-1 pc:overflow-y-auto pc:overscroll-contain pc:p-1">
        <SortableWorkoutList
          items={rows.map(({ group }) => group)}
          disabled={mobile}
          label={(_, index) => `${log("table.set")} ${index + 1}`}
          onChange={(groups) => {
            const ids = new Set<string>();
            setDraft({
              ...draft,
              setGroups: groups.map((group) => {
                const id =
                  group.id && !ids.has(group.id) ? group.id : undefined;
                if (id) ids.add(id);
                return { ...group, id, setCount: 1 };
              }),
            });
          }}
        >
          {(group, index, dragHandle) => {
            const restId = `${titleId}-rest-${index}`;
            return (
              <section
                aria-label={`${log("table.set")} ${index + 1}`}
                className="flex min-w-0 flex-col gap-3 rounded-card bg-card p-4 shadow-card pc:bg-surface pc:shadow-none"
              >
                <header className="flex min-h-8 items-center gap-3">
                  {dragHandle}
                  <h3 className="shrink-0 text-sm font-semibold">
                    {log("table.set")} {index + 1}
                  </h3>
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={restId}
                      className="whitespace-nowrap text-xs text-muted-foreground"
                    >
                      {t("strength.setGroup.restSeconds")}
                    </label>
                    <InputGroup className="w-24 pc:h-8 pc:bg-card pc:hover:bg-card/90">
                      <InputGroupInput
                        id={restId}
                        name={restId}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        disabled={Boolean(preset?.pending)}
                        value={
                          group.restSeconds != null
                            ? String(group.restSeconds)
                            : ""
                        }
                        placeholder="—"
                        className="h-full min-w-0 text-center text-sm tabular-nums"
                        onChange={(event) => {
                          const raw = event.target.value.trim();
                          if (!raw) {
                            setDraft(
                              updateStrengthPlanSet(draft, index, () => ({
                                ...group,
                                restSeconds: undefined,
                              })),
                            );
                            return;
                          }
                          if (/^\d+$/.test(raw)) {
                            const parsed = Math.min(7200, Number(raw));
                            setDraft(
                              updateStrengthPlanSet(draft, index, () => ({
                                ...group,
                                restSeconds: parsed > 0 ? parsed : undefined,
                              })),
                            );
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
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupText className="text-sm font-normal text-muted-foreground">
                          s
                        </InputGroupText>
                      </InputGroupAddon>
                    </InputGroup>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-compact"
                    className="ms-auto text-muted-foreground hover:text-destructive"
                    aria-label={`${log("removeSet")} ${index + 1}`}
                    disabled={
                      Boolean(preset?.pending) || rows.length <= minimumSets
                    }
                    onClick={() =>
                      setDraft(updateStrengthPlanSet(draft, index, () => null))
                    }
                  >
                    <HugeIcon icon={Delete02Icon} className="size-4" />
                  </Button>
                </header>
                <StrengthPlanSetOptions
                  value={group}
                  mobile={mobile}
                  unit={unit}
                  surface="surface"
                  hideRest
                  onChange={(next) =>
                    setDraft(updateStrengthPlanSet(draft, index, () => next))
                  }
                />
              </section>
            );
          }}
        </SortableWorkoutList>
      </div>
    </div>
  );
  const body = (
    <form
      aria-labelledby={mobile ? titleId : undefined}
      aria-label={mobile ? undefined : title}
      aria-busy={preset?.pending}
      className={
        mobile
          ? "flex max-h-[92dvh] min-h-0 flex-col"
          : "flex min-h-0 flex-1 flex-col"
      }
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!preset?.pending) onConfirm({ ...draft, name: draft.name.trim() });
      }}
    >
      <fieldset
        disabled={Boolean(preset?.pending)}
        className={mobile ? "contents" : "flex min-h-0 min-w-0 flex-1 flex-col"}
      >
        <legend className="sr-only">{title}</legend>
        {mobile ? (
          <MobileTopBar
            placement="sheet"
            titleAs="div"
            title={
              <Title
                id={titleId}
                ref={heading}
                tabIndex={-1}
                className="max-w-[calc(100dvw-7rem)] truncate focus:outline-none"
              >
                {title}
              </Title>
            }
            leading={
              preset?.onBack ? (
                <MobileTopBarAction
                  aria-label={preset.backLabel}
                  disabled={preset.pending}
                  data-vaul-no-drag
                  onClick={preset.onBack}
                >
                  <HugeIcon icon={ArrowLeft01Icon} aria-hidden="true" />
                </MobileTopBarAction>
              ) : undefined
            }
            trailing={
              <MobileTopBarAction
                aria-label={shared("close")}
                disabled={preset?.pending}
                data-vaul-no-drag
                className={mobileSheetCloseActionClassName}
                onPointerDown={(event) => event.stopPropagation()}
                onPointerUp={(event) => event.stopPropagation()}
                onClick={onClose}
              >
                <HugeIcon icon={Cancel01Icon} aria-hidden="true" />
              </MobileTopBarAction>
            }
          />
        ) : (
          <DialogHeader className="flex shrink-0 flex-row items-center gap-2 px-5 py-4 text-left">
            {preset?.onBack ? (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={preset.pending}
                aria-label={preset.backLabel}
                onClick={preset.onBack}
              >
                <HugeIcon icon={ArrowLeft01Icon} />
              </Button>
            ) : null}
            <Title ref={heading} tabIndex={-1}>
              {title}
            </Title>
          </DialogHeader>
        )}
        {preset?.error ? (
          <p role="alert" className="px-4 pt-3 text-sm text-destructive">
            {preset.error}
          </p>
        ) : null}
        {mobile ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pb-3 pt-2">
            <div className="flex flex-col gap-3">
              {!fixedName ? nameField : null}
              {anatomyBuiltin ? (
                <MuscleAnatomyIcon
                  mode="detail"
                  primaryMuscle={anatomyBuiltin.primaryMuscle}
                  secondaryMuscles={anatomyBuiltin.secondaryMuscles}
                  imageUrl={anatomyIllustrationUrl}
                  imageAlt={draft.name}
                  illustrationLabel={libraryT("viewIllustration")}
                  musclesLabel={libraryT("viewMuscles")}
                  frontLabel={libraryT("anatomyFront")}
                  backLabel={libraryT("anatomyBack")}
                  primaryBadgeLabel={muscleLabel(anatomyBuiltin.primaryMuscle)}
                  secondaryBadgeLabels={anatomyBuiltin.secondaryMuscles.map(
                    muscleLabel,
                  )}
                />
              ) : null}
              {countField}
            </div>
            {preset?.hint ? (
              <p className="text-xs text-muted-foreground">{preset.hint}</p>
            ) : null}
            <StrengthExerciseSetList
              value={draft}
              onChange={setDraft}
              unit={unit}
              disabled={preset?.pending}
              minimumSets={minimumSets}
              maximumSets={maximumSets}
            />
            {notesField}
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-[16rem_minmax(0,1fr)] overflow-hidden">
            <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain bg-surface p-4">
              {nameField}
              {anatomyBuiltin ? (
                <MuscleAnatomyIcon
                  mode="detail"
                  primaryMuscle={anatomyBuiltin.primaryMuscle}
                  secondaryMuscles={anatomyBuiltin.secondaryMuscles}
                  imageUrl={anatomyIllustrationUrl}
                  imageAlt={draft.name}
                  illustrationLabel={libraryT("viewIllustration")}
                  musclesLabel={libraryT("viewMuscles")}
                  frontLabel={libraryT("anatomyFront")}
                  backLabel={libraryT("anatomyBack")}
                  primaryBadgeLabel={muscleLabel(anatomyBuiltin.primaryMuscle)}
                  secondaryBadgeLabels={anatomyBuiltin.secondaryMuscles.map(
                    muscleLabel,
                  )}
                />
              ) : null}
              {countField}
              {preset?.hint ? (
                <p className="text-caption text-muted-foreground">{preset.hint}</p>
              ) : null}
              {preset ? notesField : null}
            </aside>
            <div className="flex min-h-0 min-w-0 flex-col overflow-hidden p-4">
              {sets}
            </div>
          </div>
        )}
        <DialogFooter className="flex shrink-0 flex-row justify-end gap-2 bg-popover px-4 pb-safe-or-4 pt-3 shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)] dark:shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.32)]">
          <Button
            type="button"
            variant="outline"
            size={mobile ? "dialog-action" : "sm"}
            className={
              mobile ? "sm:h-11 sm:min-h-11 sm:text-base" : "font-medium"
            }
            disabled={preset?.pending}
            onClick={onClose}
          >
            {log("cancel")}
          </Button>
          <Button
            type="submit"
            size={mobile ? "dialog-action" : "sm"}
            className={
              mobile
                ? "flex-1 sm:h-11 sm:min-h-11 sm:text-base"
                : "font-medium"
            }
            disabled={
              Boolean(preset?.pending) || (!preset && !draft.name.trim())
            }
          >
            {preset?.pending ? <HugeIcon icon={Loading03Icon} className="animate-spin" /> : null}
            {preset?.saveLabel ?? log("pickerDone")}
          </Button>
        </DialogFooter>
      </fieldset>
    </form>
  );
  const focus = (event: Event) => {
    event.preventDefault();
    onRestoreFocus();
  };
  return mobile ? (
    <DrawerRoot
      open
      onOpenChange={(open) => {
        if (!open && !preset?.pending) onClose();
      }}
    >
      <DrawerContent
        aria-labelledby={titleId}
        aria-describedby={undefined}
        onCloseAutoFocus={focus}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          heading.current?.focus({ preventScroll: true });
        }}
        className="flex max-h-[92dvh] flex-col overflow-clip bg-background p-0"
      >
        {body}
      </DrawerContent>
    </DrawerRoot>
  ) : (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !preset?.pending) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={!preset?.pending}
        showFallbackTitle={false}
        onOpenAutoFocus={
          preset
            ? (event) => {
                event.preventDefault();
                heading.current?.focus();
              }
            : undefined
        }
        onCloseAutoFocus={focus}
        desktopLayout="workspace"
        className="flex h-[85dvh] flex-col gap-0 overflow-hidden p-0 pc:w-[calc(100dvw-3rem)] pc:max-w-[960px] pc:p-0"
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
