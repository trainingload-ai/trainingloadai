"use client";

import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { useTranslations } from "next-intl";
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
import {
  CoachIndependentWorkoutDraftContext,
  CoachIndependentWorkoutDraftPanel,
} from "./coach-independent-workout-draft";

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
  const t = useTranslations("CalendarExperience.createWorkout");
  const generationT = useTranslations("AiCoachPage.planGeneration");
  const [independentDraftId, setIndependentDraftId] = useState<string>();
  const artifacts = useCoachCalendarArtifacts();
  const { data: move } = useCoachCalendarMovePreview(sid);
  const adjustment = calendarAdjustmentArtifact(move);
  const closeEditor = useRef<() => void>(null);
  const workspace = useCoachCalendarTabs(
    adjustment ? [...artifacts, adjustment] : artifacts,
  );
  const read = useCoachReadTabs(sid, workspace);
  const activeCalendarKey = workspace.active
    ? calendarArtifactKey(workspace.active)
    : undefined;
  const activeKey = read.activeId ?? activeCalendarKey;
  const openCalendar = (
    kind:
      | "schedule-calendar"
      | "calendar-adjustment"
      | "published-calendar"
      | "plan-draft-calendar"
      | "plan-generation-calendar",
    id: string,
  ) => {
    setIndependentDraftId(undefined);
    workspace.openFromCard(kind, id);
  };
  const openIndependent = (draftId: string) => {
    setIndependentDraftId(draftId);
    workspace.setMobileView("preview");
  };
  const closeIndependent = () => {
    setIndependentDraftId(undefined);
    workspace.setMobileView("conversation");
  };

  return (
    <CoachReadViewProvider read={read}>
      <CoachSchedulePreviewContext.Provider
        value={{
          open: (id) => openCalendar("schedule-calendar", id),
          openAdjustment: (id) => openCalendar("calendar-adjustment", id),
          openPublishedCalendar: (id) => openCalendar("published-calendar", id),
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
            <CoachIndependentWorkoutDraftContext.Provider
              value={openIndependent}
            >
              <CoachConversationLayout
                conversation={children}
                conversationRef={workspace.conversationRef}
                mobileView={workspace.mobileView}
                onMobileViewChange={workspace.setMobileView}
                previewLabel={
                  independentDraftId ? t("scopeIndependent") : read.activeLabel
                }
                preview={
                  independentDraftId ? (
                    <CoachIndependentWorkoutDraftPanel
                      key={independentDraftId}
                      id={independentDraftId}
                      onClose={closeIndependent}
                    />
                  ) : workspace.visible && activeKey ? (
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
                        ...workspace.tabs.map((artifact) => ({
                          id: calendarArtifactKey(artifact),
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
                                closeRef={
                                  !read.activeId &&
                                  calendarArtifactKey(artifact) ===
                                    activeCalendarKey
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
                        })),
                        ...read.tabs,
                      ]}
                    />
                  ) : null
                }
              />
            </CoachIndependentWorkoutDraftContext.Provider>
          </CoachPlanGenerationPreviewContext.Provider>
        </CoachPlanDraftPreviewContext.Provider>
      </CoachSchedulePreviewContext.Provider>
    </CoachReadViewProvider>
  );
}
