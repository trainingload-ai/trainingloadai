"use client";

import { useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { getActivePlan } from "@/api/plans";
import { Button } from "@/components/ui/button";
import { HugeIcon } from "@/components/ui/huge-icon";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { CalendarEditor } from "../calendar/components/calendar-editor";
import { calendarToday } from "../calendar/components/calendar-move-model";
import { CoachPlanGenerationCalendar } from "./coach-plan-generation-calendar";
import { CoachPlanDraftCalendarPreview } from "./coach-plan-draft-calendar-preview";
import {
  CoachConversationLayout,
  CoachPlanDraftPreviewContext,
  CoachPlanGenerationPreviewContext,
  CoachPreviewPanel,
  CoachSchedulePreviewContext,
} from "./coach-preview-panel";
import {
  calendarAdjustmentArtifact,
  calendarArtifactKey,
  calendarDraftKey,
  useCoachCalendarArtifacts,
  useCoachCalendarTabs,
  type CoachPlanDraftArtifact,
  type CoachCalendarAdjustmentArtifact,
  type CoachPublishedCalendarArtifact,
  type CoachScheduleArtifact,
} from "./coach-calendar-artifact";
import { useCoachCalendarMovePreview } from "./coach-calendar-move-recovery-card";
import { useCoachActions, useCoachThread } from "./coach-chat-provider";
import { toast } from "sonner";

import {
  CoachReadViewProvider,
  useCoachReadTabs,
} from "./coach-read-workspace";

export function CoachDraftCalendar({
  artifact,
}: {
  artifact: CoachPlanDraftArtifact;
}) {
  const { draft } = artifact;
  return (
    <CoachPlanDraftCalendarPreview
      draft={draft}
      responsiveToContainer
      startDate={draft.qualityContract?.startDate}
      calendarTimeZone={draft.scheduleConstraints?.calendarTimeZone ?? "UTC"}
      scheduleConstraints={draft.scheduleConstraints}
    />
  );
}

export function CoachEditableCalendar({
  artifact,
  ...editor
}: Omit<
  ComponentProps<typeof CalendarEditor>,
  "planId" | "initialDate" | "adjustmentId" | "presentation"
> & {
  artifact:
    | CoachPublishedCalendarArtifact
    | CoachCalendarAdjustmentArtifact
    | CoachScheduleArtifact;
}) {
  const { append } = useCoachActions();
  const coachRunning = useCoachThread((state) => state.isRunning);
  const workingT = useTranslations("CalendarMove.workingDraft");
  const initialDate =
    artifact.kind === "schedule-calendar"
      ? (artifact.presentation.rows.find((row) => row.changeKind === "CHANGED")
          ?.scheduledDate ??
        artifact.presentation.range?.from ??
        calendarToday())
      : artifact.initialDate;
  return (
    <CalendarEditor
      {...editor}
      coachRunning={coachRunning}
      onSaveDraft={async (draft) => {
        try {
          await append({
            role: "user",
            content: [
              {
                type: "text",
                text: workingT("reviewPrompt", {
                  title: draft.title,
                  count: draft.edits.length,
                }),
              },
              {
                type: "data",
                name: "coach-user-tool-result",
                data: {
                  toolUseId: "client:calendar_draft_saved",
                  content: {
                    kind: "calendar_draft_saved",
                    planId: draft.planId,
                    draftId: draft.id,
                    revision: draft.revision,
                    title: draft.title,
                    changes: draft.edits.length,
                  },
                },
              },
            ],
          });
        } catch {
          toast.error(workingT("reviewFailed"));
        }
      }}
      inlineWorkoutEditor
      showStatus={false}
      planId={artifact.planId}
      instanceId={artifact.id}
      initialDate={initialDate}
      adjustmentId={
        artifact.kind === "published-calendar"
          ? undefined
          : calendarDraftKey(artifact)
      }
      presentation={
        artifact.kind === "published-calendar"
          ? undefined
          : artifact.presentation
      }
    />
  );
}

export function CoachConversationWorkspace({
  children,
  sid,
}: {
  children: ReactNode;
  sid: string;
}) {
  const generationT = useTranslations("AiCoachPage.planGeneration");
  const workspaceT = useTranslations("AiCoachPage.workspace");
  const artifacts = useCoachCalendarArtifacts();
  const { data: activePlan } = useQuery({
    queryKey: queryKeys.plans.active(),
    queryFn: () => getActivePlan(),
    retry: false,
    meta: { errorSurface: "inline" },
  });
  const { data: move } = useCoachCalendarMovePreview(sid);
  const adjustment = calendarAdjustmentArtifact(move);
  const closeEditor = useRef<() => void>(null);
  const allArtifacts = useMemo(() => {
    const list = [...artifacts];
    const primaryPlan = activePlan?.plan;
    if (
      primaryPlan?.id &&
      !list.some(
        (artifact) =>
          artifact.kind === "published-calendar" &&
          artifact.planId === primaryPlan.id,
      )
    ) {
      list.unshift({
        kind: "published-calendar",
        id: `active:${primaryPlan.id}`,
        planId: primaryPlan.id,
        title: primaryPlan.title?.trim() || workspaceT("calendar"),
        initialDate: calendarToday(),
      });
    }
    if (adjustment) list.push(adjustment);
    return list;
  }, [activePlan?.plan, adjustment, artifacts, workspaceT]);
  const workspace = useCoachCalendarTabs(allArtifacts);
  const read = useCoachReadTabs(sid, workspace);
  const activeCalendarKey = workspace.active
    ? calendarArtifactKey(workspace.active)
    : undefined;
  const activeKey = read.activeId ?? activeCalendarKey;
  const calendarTarget = useMemo(
    () =>
      allArtifacts.findLast(
        (artifact) => artifact.kind === "published-calendar",
      ) ?? allArtifacts.at(-1),
    [allArtifacts],
  );
  const calendarTargetKey = calendarTarget
    ? calendarArtifactKey(calendarTarget)
    : undefined;
  const isCalendarDrawerOpen = Boolean(
    workspace.visible &&
      !read.activeId &&
      activeCalendarKey &&
      calendarTargetKey &&
      activeCalendarKey === calendarTargetKey,
  );
  const toggleCalendarDrawer = () => {
    if (!calendarTargetKey) return;
    if (isCalendarDrawerOpen) {
      if (closeEditor.current) closeEditor.current();
      else read.close();
      return;
    }
    workspace.openTab(calendarTargetKey);
  };
  const openCalendar = (
    kind:
      | "schedule-calendar"
      | "calendar-adjustment"
      | "published-calendar"
      | "plan-draft-calendar"
      | "plan-generation-calendar",
    id: string,
    options?: { initialDate?: string; planId?: string },
  ) => {
    workspace.openFromCard(kind, id, options);
  };

  return (
    <CoachReadViewProvider read={read}>
      <CoachSchedulePreviewContext.Provider
        value={{
          open: (id, date) =>
            openCalendar("schedule-calendar", id, { initialDate: date }),
          openAdjustment: (id, date) =>
            openCalendar("calendar-adjustment", id, { initialDate: date }),
          openPublishedCalendar: (id, date, planId) =>
            openCalendar("published-calendar", id, {
              initialDate: date,
              planId,
            }),
          editingAdjustmentId:
            adjustment && workspace.drafts[adjustment.id]
              ? adjustment.id
              : undefined,
          isEditingAdjustment: workspace.isEditingAdjustment,
          cancelledDecisionId: null,
          initialMove: undefined,
        }}
      >
        <CoachPlanDraftPreviewContext.Provider
          value={(id) => openCalendar("plan-draft-calendar", id)}
        >
          <CoachPlanGenerationPreviewContext.Provider
            value={(id) => openCalendar("plan-generation-calendar", id)}
          >
            <CoachConversationLayout
              conversation={children}
              conversationHeaderAction={
                calendarTargetKey ? (
                  <Button
                    type="button"
                    variant={isCalendarDrawerOpen ? "secondary" : "ghost"}
                    size="sm"
                    className={cn(
                      "h-8 gap-2 rounded-control px-3 text-caption font-medium",
                      !isCalendarDrawerOpen &&
                        "text-muted-foreground hover:text-foreground",
                    )}
                    aria-pressed={isCalendarDrawerOpen}
                    aria-label={workspaceT("calendar")}
                    onClick={toggleCalendarDrawer}
                  >
                    <HugeIcon
                      icon={Calendar03Icon}
                      className="size-4"
                      aria-hidden="true"
                    />
                    <span>{workspaceT("calendar")}</span>
                  </Button>
                ) : null
              }
              conversationRef={workspace.conversationRef}
              mobileView={workspace.mobileView}
              onMobileViewChange={workspace.setMobileView}
              previewLabel={read.activeLabel}
              preview={
                workspace.visible && activeKey ? (
                  <CoachPreviewPanel
                    onClose={() =>
                      !read.activeId && closeEditor.current
                        ? closeEditor.current()
                        : read.close()
                    }
                    onTabClose={workspace.closeTab}
                    tabOrder={workspace.openedIds}
                    value={activeKey}
                    onValueChange={workspace.setSelection}
                    tabs={[
                      ...workspace.tabs.map((artifact) => {
                        const key = calendarArtifactKey(artifact);
                        const focus = workspace.focusDates[key];
                        return {
                          id: key,
                          kind: artifact.kind,
                          fillHeight:
                            artifact.kind === "plan-generation-calendar",
                          label:
                            artifact.kind === "plan-generation-calendar"
                              ? generationT("title")
                              : artifact.kind === "plan-draft-calendar"
                                ? artifact.draft.title
                                : artifact.kind === "published-calendar"
                                  ? artifact.title
                                  : artifact.presentation.title,
                          content:
                            artifact.kind === "plan-generation-calendar" ? (
                              <CoachPlanGenerationCalendar
                                generation={artifact.generation}
                                status={artifact.status}
                              />
                            ) : artifact.kind === "plan-draft-calendar" ? (
                              <CoachDraftCalendar artifact={artifact} />
                            ) : (
                              <CoachEditableCalendar
                                artifact={artifact}
                                followDate={focus?.date}
                                followDateSeq={focus?.seq}
                                closeRef={
                                  !read.activeId && key === activeCalendarKey
                                    ? closeEditor
                                    : undefined
                                }
                                onClose={workspace.close}
                                draft={
                                  workspace.drafts[
                                    calendarDraftKey(artifact)
                                  ] ?? null
                                }
                                onDraftChange={(update) =>
                                  workspace.updateDraft(
                                    calendarDraftKey(artifact),
                                    update,
                                  )
                                }
                              />
                            ),
                        };
                      }),
                      ...read.tabs,
                    ]}
                  />
                ) : null
              }
            />
          </CoachPlanGenerationPreviewContext.Provider>
        </CoachPlanDraftPreviewContext.Provider>
      </CoachSchedulePreviewContext.Provider>
    </CoachReadViewProvider>
  );
}
