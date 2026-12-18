"use client";

import { sectionHeaderInsetClassName } from "@/components/ui/section-header";

import React from "react";
import { Dumbbell01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { WorkoutDetailContent } from "./workout-detail-content";
import {
  getThirdPartyProviderDisplayName,
  ThirdPartyProviderLogo,
} from "@/components/icons/third-party-provider-logo";
import type { ParsedPlan } from "@/api/workout";
import { WorkoutPlanChart } from "@/components/workout/WorkoutPlanChart";
import { WorkoutRenderer } from "@/components/workout/WorkoutRenderer";
import type { SportType } from "@/api/activities";
import { useQueryClient } from "@tanstack/react-query";
import { updateIndependentWorkout, updatePlanWorkout } from "@/api/plans";
import { invalidateAfterPlanMutation } from "@/lib/query-invalidation";
import { WorkoutEditorSheet } from "./WorkoutEditorSheet";
import { usePlanWorkoutDetail } from "@/api/usePlans";
import type { WorkoutExpressionSportType } from "@/components/plan/workout-expression-codec";
import { WorkoutLoadBadge } from "@/components/plan/workout-load-badge";
import { useLocale, useTranslations } from "next-intl";
import type { PlanWorkout } from "@/api/plans";
import { resolveWorkoutSportLabelKind } from "@/lib/workout-sport-label";
import { useMobileViewport } from "@/hooks/use-mobile";
import {
  MobileViewWorkoutContent,
  MobileViewWorkoutDialog,
} from "@/components/plan/mobile-view-workout-dialog";
import { WorkoutDetailActions } from "./workout-detail-actions";
import { useWorkoutDetailCommands } from "./use-workout-detail-commands";
import { PlanWorkoutActivityLinkControl } from "./plan-workout-activity-link-control";
import { LogStrengthActivityDialog } from "@/components/activities/LogStrengthActivityDialog";
import { MobileSheetNavigationContext } from "@/components/mobile-app/components/mobile-sheet-navigation";
import { ManagedWorkoutExternalActions } from "@deployment/managed-ui";

interface ViewWorkoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planId?: string;
  workoutId?: string;
  weekIndex?: number; // 0-based
  dayIndex?: number; // 0-based, Monday first (same as plan/calendar callers)
  notes?: string | null;
  text?: string | null;
  sportType?: SportType;
  plan?: ParsedPlan | null;
  workout?: PlanWorkout;
  onMoveWorkout?: (workout: PlanWorkout) => void;
  mobile?: boolean;
  mobileEmbedded?: boolean;
}

const footerActionLayoutClassName = "min-w-0 flex-1 pc:flex-none";

export const ViewWorkoutDialog: React.FC<ViewWorkoutDialogProps> = ({
  open,
  onOpenChange,
  planId,
  workoutId,
  weekIndex,
  dayIndex,
  notes,
  text,
  sportType = "RUN",
  plan,
  workout,
  onMoveWorkout,
  mobile,
  mobileEmbedded = false,
}) => {
  const locale = useLocale();
  const t = useTranslations("ViewWorkoutDialog");
  const tCalendar = useTranslations("CalendarExperience");
  const tSports = useTranslations("SportCatalog");
  const titleId = React.useId();
  const queryClient = useQueryClient();
  const tEditor = useTranslations("WorkoutEditor");
  const logT = useTranslations("LogStrengthActivityDialog");
  const sheetNavigation = React.useContext(MobileSheetNavigationContext);
  const [editWorkout, setEditWorkout] = React.useState<PlanWorkout | null>(
    null,
  );
  const [logStrengthOpen, setLogStrengthOpen] = React.useState(false);
  const logStrengthTriggerRef = React.useRef<HTMLButtonElement>(null);
  const previousLogStrengthOpen = React.useRef(false);
  React.useEffect(() => setLogStrengthOpen(false), [open, workoutId]);
  React.useEffect(() => {
    if (!logStrengthOpen && previousLogStrengthOpen.current)
      logStrengthTriggerRef.current?.focus({ preventScroll: true });
    previousLogStrengthOpen.current = logStrengthOpen;
  }, [logStrengthOpen]);
  const { data: detail, isLoading } = usePlanWorkoutDetail(
    planId,
    workoutId,
    open,
  );
  const resolvedPlan = React.useMemo<ParsedPlan | null>(() => {
    if (Array.isArray(detail?.blocks)) return detail.blocks as ParsedPlan;
    if (typeof detail?.blocks === "string") {
      try {
        const parsed = JSON.parse(detail.blocks);
        return Array.isArray(parsed) ? (parsed as ParsedPlan) : null;
      } catch {
        return null;
      }
    }
    if (Array.isArray(plan)) return plan;
    return null;
  }, [detail?.blocks, plan]);
  const resolvedNotes = detail?.notes ?? notes;
  const resolvedText = detail?.text ?? text;
  const resolvedSportType =
    (detail?.sportType as SportType | undefined) ?? sportType;
  const chartSportType: WorkoutExpressionSportType =
    resolvedSportType === "CYCLING" || resolvedSportType === "SWIM"
      ? resolvedSportType
      : "RUN";
  const weekdayKeys = [
    "mon",
    "tue",
    "wed",
    "thu",
    "fri",
    "sat",
    "sun",
  ] as const;
  const weekdayLabel =
    dayIndex !== undefined
      ? t(`weekday.${weekdayKeys[dayIndex] ?? "mon"}`)
      : "";
  const sportLabelKind = resolveWorkoutSportLabelKind({
    sportType: resolvedSportType,
    structureKind: detail?.structureKind,
    sportDefinitionCode: detail?.sportDefinitionCode,
  });
  const sportLabel =
    sportLabelKind === "strength"
      ? tSports("sports.STRENGTH_TRAINING")
      : sportLabelKind === "stretching"
        ? tSports("sports.STRETCHING")
        : sportLabelKind === "cycling"
          ? t("sport.cycling")
          : sportLabelKind === "swim"
            ? t("sport.swim")
            : sportLabelKind === "run"
              ? t("sport.run")
              : tSports("families.UNKNOWN");

  const commands = useWorkoutDetailCommands(detail, () => onOpenChange(false));
  const openingMove = React.useRef(false);
  const detectedMobile = useMobileViewport() === true;
  const isMobile = mobile ?? detectedMobile;
  const embeddedSheetNavigation =
    isMobile && mobileEmbedded ? sheetNavigation : null;
  const closeStrengthLog = () => {
    if (embeddedSheetNavigation) embeddedSheetNavigation.back();
    else setLogStrengthOpen(false);
  };

  const resolvedOrigin = detail?.origin ?? workout?.origin ?? "TRAININGLOADAI";
  const resolvedSourceProvider =
    detail?.sourceProvider ??
    (workout as { sourceProvider?: string | null } | undefined)?.sourceProvider ??
    null;
  const isReadOnlyOrigin =
    resolvedOrigin === "EXTERNAL_AI" || resolvedOrigin === "THIRD_PARTY";
  const thirdPartyProviderName =
    resolvedOrigin === "THIRD_PARTY"
      ? getThirdPartyProviderDisplayName(resolvedSourceProvider)
      : null;
  const deleteDescription =
    resolvedOrigin === "THIRD_PARTY"
      ? thirdPartyProviderName
        ? tCalendar("workoutOrigin.thirdPartyDeleteDescription", {
            provider: thirdPartyProviderName,
          })
        : tCalendar("workoutOrigin.thirdPartyDeleteDescriptionGeneric")
      : undefined;

  const actions = (
    <WorkoutDetailActions
      {...commands}
      deleteDescription={deleteDescription}
      presentation={isMobile ? "capsule" : "menu"}
      trailingAction={
        isMobile && detail ? (
          <PlanWorkoutActivityLinkControl
            workoutId={detail.id}
            sportType={detail.sportType}
            scheduledDateKey={detail.scheduledDate?.slice(0, 10) ?? null}
            links={detail.links}
            capsule
          />
        ) : undefined
      }
      pending={commands.pending || isLoading}
      onEdit={
        !isReadOnlyOrigin && detail?.capabilities?.edit
          ? () => setEditWorkout(detail)
          : undefined
      }
      onMove={
        !isReadOnlyOrigin &&
        onMoveWorkout &&
        detail?.status === "PLANNED" &&
        commands.capabilities.postpone
          ? () => {
              openingMove.current = true;
              onMoveWorkout(detail);
              onOpenChange(false);
            }
          : undefined
      }
    />
  );

  const canLogStrength =
    Boolean(detail && workoutId) &&
    detail?.structureKind === "STRENGTH" &&
    (detail?.status === "PLANNED" || detail?.status === "IN_PROGRESS") &&
    !detail?.links?.some((link) => link.role === "PRIMARY" && !link.unlinkedAt);

  const logPage =
    detail && workoutId ? (
      <LogStrengthActivityDialog
        open={open}
        embedded={isMobile}
        onDismiss={
          embeddedSheetNavigation?.close ?? (() => onOpenChange(false))
        }
        onOpenChange={(next) => {
          if (!next) closeStrengthLog();
        }}
        plannedWorkout={{
          planId: planId ?? detail.planId ?? null,
          workoutId,
          name: detail.name,
          notes: detail.notes,
          scheduledDate: detail.scheduledDate,
          structure:
            detail.structure?.kind === "STRENGTH" ? detail.structure : null,
        }}
        onLogged={() => {
          closeStrengthLog();
          if (!isMobile) onOpenChange(false);
          void invalidateAfterPlanMutation(queryClient, {
            planId: planId ?? detail.planId ?? undefined,
          });
        }}
      />
    ) : undefined;
  const openStrengthLog = () => {
    if (embeddedSheetNavigation && logPage)
      embeddedSheetNavigation.openPage({
        title: logT("titleFree"),
        content: logPage,
        returnFocusKey: `strength-log-${workoutId}`,
      });
    else setLogStrengthOpen(true);
  };
  if (logStrengthOpen && logPage && !isMobile) return logPage;

  if (editWorkout) {
    return (
      <WorkoutEditorSheet
        editScope="content"
        open={open}
        onOpenChange={(next) => {
          if (!next) setEditWorkout(null);
        }}
        title={tEditor("title.edit")}
        saveLabel={t("saveWorkout")}
        showNameField
        mobilePlanLayout={isMobile}
        mobileScheduleLabel={
          editWorkout.scheduledDate
            ? new Intl.DateTimeFormat(locale, {
                year: "numeric",
                month: "long",
                day: "numeric",
              }).format(
                new Date(`${editWorkout.scheduledDate.slice(0, 10)}T12:00:00`),
              )
            : undefined
        }
        resetKey={`${editWorkout.id}:${editWorkout.revision}`}
        initialValue={{
          ...editWorkout,
          notes: editWorkout.notes ?? undefined,
          blocks:
            editWorkout.structure.kind === "ENDURANCE"
              ? (editWorkout.structure.blocks as ParsedPlan)
              : null,
        }}
        onSave={async (payload) => {
          const fields = {
            sportType: editWorkout.sportType,
            sportDefinitionCode:
              editWorkout.sportDefinitionCode ?? payload.sportDefinitionCode,
            definition: payload.definition,
            name: payload.name,
            notes: payload.notes,
            poolLength: payload.poolLength,
            poolLengthUnit: payload.poolLengthUnit,
          };
          const saved = planId
            ? await updatePlanWorkout(planId, editWorkout.id, {
                ...fields,
                expectedRevision: editWorkout.revision,
                weekIndex: editWorkout.weekIndex,
                dayIndex: editWorkout.dayIndex,
                sessionIndex: editWorkout.sessionIndex,
              })
            : editWorkout.scheduledDate &&
              editWorkout.revision &&
              (await updateIndependentWorkout(editWorkout.id, {
                ...fields,
                expectedRevision: editWorkout.revision,
                scheduledDate: editWorkout.scheduledDate,
              }));
          if (!saved) throw new Error(tEditor("errors.saveFailed"));
          await invalidateAfterPlanMutation(queryClient, { planId });
        }}
      />
    );
  }

  if (isMobile) {
    if (mobileEmbedded) {
      if (logStrengthOpen && logPage) return logPage;
      return (
        <MobileViewWorkoutContent
          workout={detail ?? workout ?? null}
          loading={isLoading}
          pending={commands.pending || isLoading}
          actions={actions}
          primaryAction={
            canLogStrength ? (
              <Button
                ref={logStrengthTriggerRef}
                data-sheet-page-trigger={`strength-log-${workoutId}`}
                variant="secondary"
                size="touch-sm"
                className="w-full font-medium"
                onClick={openStrengthLog}
              >
                <HugeIcon icon={Dumbbell01Icon} className="size-3.5" aria-hidden="true" />
                {t("logStrengthActivity")}
              </Button>
            ) : undefined
          }
          onPostpone={async () => {
            await commands.onPostpone();
          }}
          onSkip={async () => {
            await commands.onSkip();
          }}
        />
      );
    }
    return (
      <MobileViewWorkoutDialog
        page={logStrengthOpen ? logPage : undefined}
        open={open}
        onOpenChange={onOpenChange}
        workout={detail ?? workout ?? null}
        loading={isLoading}
        pending={commands.pending || isLoading}
        actions={actions}
        primaryAction={
          canLogStrength ? (
            <Button
              ref={logStrengthTriggerRef}
              variant="secondary"
              size="touch-sm"
              className="w-full font-medium"
              onClick={openStrengthLog}
            >
              <HugeIcon icon={Dumbbell01Icon} className="size-3.5" aria-hidden="true" />
              {t("logStrengthActivity")}
            </Button>
          ) : undefined
        }
        onPostpone={async () => {
          await commands.onPostpone();
        }}
        onSkip={async () => {
          await commands.onSkip();
        }}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-labelledby={titleId}
        aria-describedby={undefined}
        className="flex max-h-[96dvh] w-full max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none pc:max-h-[85vh] pc:w-[50vw] pc:gap-4 pc:p-6"
        onCloseAutoFocus={(event) => {
          if (openingMove.current) event.preventDefault();
          openingMove.current = false;
        }}
      >
        <DialogHeader className="shrink-0 px-4 pb-4 pt-4 pr-14 text-left pc:p-0">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle id={titleId}>
              {weekIndex !== undefined && dayIndex !== undefined
                ? t("titleWithWeek", {
                    week: weekIndex + 1,
                    day: weekdayLabel,
                  })
                : t("title")}
            </DialogTitle>
            {isReadOnlyOrigin ? (
              <span
                data-workout-origin={resolvedOrigin}
                data-workout-source-provider={resolvedSourceProvider ?? undefined}
                className="inline-flex shrink-0 items-center gap-1 rounded-badge bg-muted px-2 py-0 text-caption font-medium text-muted-foreground"
              >
                {resolvedOrigin === "THIRD_PARTY" && resolvedSourceProvider ? (
                  <ThirdPartyProviderLogo
                    provider={resolvedSourceProvider}
                    size="xs"
                  />
                ) : null}
                <span>
                  {resolvedOrigin === "EXTERNAL_AI"
                    ? tCalendar("workoutOrigin.externalAi")
                    : (thirdPartyProviderName ??
                      tCalendar("workoutOrigin.thirdParty"))}
                </span>
              </span>
            ) : null}
          </div>
          {isReadOnlyOrigin ? (
            <p className="mt-2 rounded-control bg-muted px-3 py-2 text-caption text-muted-foreground">
              {resolvedOrigin === "EXTERNAL_AI"
                ? tCalendar("workoutOrigin.externalAiReadOnlyHint")
                : thirdPartyProviderName
                  ? tCalendar("workoutOrigin.thirdPartyReadOnlyFromProvider", {
                      provider: thirdPartyProviderName,
                    })
                  : tCalendar("workoutOrigin.thirdPartyReadOnlyHint")}
            </p>
          ) : null}
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 pc:p-1">
          <WorkoutDetailContent
            sportLabel={sportLabel}
            notes={resolvedNotes}
            text={resolvedText}
            loading={isLoading}
            preview={
              detail ? (
                <WorkoutRenderer workout={detail} density="DETAIL" />
              ) : resolvedPlan ? (
                <WorkoutPlanChart
                  plan={resolvedPlan}
                  sportType={chartSportType}
                />
              ) : null
            }
          >
            {detail?.estimatedLoad != null ? (
              <WorkoutLoadEstimateSection detail={detail} />
            ) : null}
          </WorkoutDetailContent>
        </div>

        <DialogFooter className="relative z-10 shrink-0 flex-row gap-2 px-4 py-3 pc:px-0 pc:pb-0 pc:pt-3 sm:justify-between">
          <div
            data-dialog-actions
            className="flex min-w-0 flex-1 flex-nowrap items-center gap-2 pc:flex-wrap"
          >
            {detail && workoutId ? (
              <PlanWorkoutActivityLinkControl
                workoutId={workoutId}
                sportType={detail.sportType}
                scheduledDateKey={detail.scheduledDate?.slice(0, 10) ?? null}
                status={detail.status}
                revision={detail.revision}
                links={detail.links}
                buttonSize="sm"
              />
            ) : null}
            <ManagedWorkoutExternalActions
              className={footerActionLayoutClassName}
              structureKind={detail?.structureKind}
              workoutId={workoutId}
              workoutName={detail?.name}
            />
            {actions}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className={`${footerActionLayoutClassName} hidden pc:inline-flex`}
            >
              {t("close")}
            </Button>
            {canLogStrength ? (
              <Button
                ref={logStrengthTriggerRef}
                type="button"
                size="sm"
                variant="default"
                onClick={openStrengthLog}
                className={footerActionLayoutClassName}
              >
                {t("logStrengthActivity")}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

type DetailLike = {
  status: import("@/api/plans").PlanWorkoutStatus;
  estimatedLoad?: number | null;
  estimatedLoadSource?: string | null;
  estimatedLoadComputedAt?: string | null;
  estimatedLoadInputs?: {
    thresholds?: {
      ftp: number | null;
      cp: number | null;
      lthr: number | null;
      runThresholdPaceSecPerKm: number | null;
      swimThresholdPaceSecPer100m: number | null;
    };
    bySteps?: Array<{
      stepId: string | null;
      bucket: "POWER" | "HR" | "PACE" | "RPE";
      ifValue: number;
      durationSec: number;
      contribution: number;
      partialEstimate: boolean;
    }>;
    mixedSource?: boolean;
  } | null;
  links?: Array<{
    role: "PRIMARY" | "SECONDARY";
    unlinkedAt: string | null;
    actualLoad?: number | null;
    actualLoadSource?: "POWER" | "HEART_RATE" | "PACE" | "SESSIONRPE" | null;
  }> | null;
};

function WorkoutLoadEstimateSection({ detail }: { detail: DetailLike }) {
  const t = useTranslations("WorkoutLoadEstimate");
  const inputs = detail.estimatedLoadInputs;
  const bySteps = Array.isArray(inputs?.bySteps) ? inputs.bySteps : [];
  const partialEstimate = bySteps.some((s) => s.partialEstimate);

  return (
    <section className="flex min-w-0 flex-col ">
      <div className={`${sectionHeaderInsetClassName} flex-wrap flex-wrap`}>
        <h3 className="text-sm font-medium">{t("sectionTitle")}</h3>
        <WorkoutLoadBadge
          estimatedLoad={detail.estimatedLoad ?? null}
          estimatedLoadSource={
            (detail.estimatedLoadSource as
              | "POWER"
              | "HR"
              | "PACE"
              | "RPE"
              | "NONE"
              | null
              | undefined) ?? null
          }
          links={
            (detail.links as Array<{
              id: string;
              planId: string | null;
              planWorkoutId: string;
              activityId: number;
              role: "PRIMARY" | "SECONDARY";
              source: "MANUAL" | "AUTO" | "AI" | "AUTO_MATCH";
              linkedAt: string;
              unlinkedAt: string | null;
              actualLoad?: number | null;
              actualLoadSource?:
                | "POWER"
                | "HEART_RATE"
                | "PACE"
                | "SESSIONRPE"
                | null;
            }> | null) ?? null
          }
          mixedSource={inputs?.mixedSource ?? false}
          partialEstimate={partialEstimate}
        />
      </div>
      <div className="flex flex-col gap-2">
        {bySteps.length > 0 ? (
          <div className="overflow-x-auto rounded-control bg-surface p-3">
            <table className="w-full text-mobile-caption pc:text-xs">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="px-2 py-1 text-left">#</th>
                  <th className="px-2 py-1 text-left">{t("table.bucket")}</th>
                  <th className="px-2 py-1 text-right">{t("table.if")}</th>
                  <th className="px-2 py-1 text-right">
                    {t("table.duration")}
                  </th>
                  <th className="px-2 py-1 text-right">
                    {t("table.contribution")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {bySteps.map((step, idx) => (
                  <tr
                    key={`${step.stepId ?? idx}`}
                    className="transition-colors hover:bg-muted/60"
                  >
                    <td className="px-2 py-2 tabular-nums text-muted-foreground">
                      {idx + 1}
                    </td>
                    <td className="px-2 py-2">
                      {t(`source.${step.bucket}` as const)}
                      {step.partialEstimate ? (
                        <span className="ml-1 text-warning">
                          *
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {step.ifValue.toFixed(2)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {Math.round(step.durationSec / 60)}m
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {Math.round(step.contribution)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {partialEstimate ? (
          <div className="text-caption text-warning">
            {t("partialEstimateTip")}
          </div>
        ) : null}
      </div>
    </section>
  );
}
