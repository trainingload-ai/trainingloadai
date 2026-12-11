"use client";

import { useCallback, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { Calendar03Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { getActivePlan } from "@/api/plans";
import { Button } from "@/components/ui/button";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useRouter } from "@/i18n/navigation";
import { resolveActivityDetailSectionParam } from "@/lib/activity-detail-policy";
import { buildCalendarDateHref } from "@/lib/calendar-navigation";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { isCalendarDate } from "@shared/plan-calendar";
import { coachWorkspaceBridge } from "@/components/coach-panel/coach-workspace-bridge";
import { CoachCourseDetailProvider } from "@/components/coach-panel/CoachCourseChangeTarget";
import { CalendarEditor } from "../calendar/components/calendar-editor";
import { calendarToday } from "../calendar/components/calendar-move-model";
import { CoachPlanGenerationCalendar } from "./coach-plan-generation-calendar";
import { CoachPlanDraftCalendarPreview } from "./coach-plan-draft-calendar-preview";
import {
  CoachConversationLayout,
  CoachDetailHostContext,
  CoachInternalLinkContext,
  CoachPlanDraftPreviewContext,
  CoachPlanGenerationPreviewContext,
  CoachPreviewPanel,
  CoachSchedulePreviewContext,
  type CoachDetailHostContextValue,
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
  const activityDetailT = useTranslations("ActivityDetail");
  const router = useRouter();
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
  const openCalendar = useCallback(
    (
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
    },
    [workspace],
  );

  const openSplitCalendar = useCallback(
    (date?: string) => {
      const normalized =
        typeof date === "string" ? date.trim().slice(0, 10) : undefined;
      const validDate = isCalendarDate(normalized) ? normalized : undefined;
      if (calendarTarget) {
        openCalendar("published-calendar", calendarTarget.id, {
          initialDate: validDate,
          planId:
            calendarTarget.kind === "published-calendar"
              ? calendarTarget.planId
              : undefined,
        });
        return;
      }
      if (validDate) {
        coachWorkspaceBridge.setFocusDate(validDate);
      }
      router.push(buildCalendarDateHref(validDate));
    },
    [calendarTarget, openCalendar, router],
  );

  const openSplitActivity = useCallback(
    (hashId: string, title?: string) => {
      const normalized = hashId.trim();
      if (!normalized) return;
      read.openEntity(
        { kind: "activity_detail", hashId: normalized, section: "overview" },
        title?.trim() || activityDetailT("title"),
      );
    },
    [activityDetailT, read],
  );

  const detailHostValue = useMemo<CoachDetailHostContextValue>(
    () => ({
      host: "coach-page",
      showAskCoach: false,
      openCalendar: (date) => openSplitCalendar(date),
      openActivity: openSplitActivity,
    }),
    [openSplitActivity, openSplitCalendar],
  );

  const navigateInternal = useCallback(
    (href: string) => {
      try {
        const parsed = new URL(href, "http://localhost");
        const pathname = parsed.pathname.replace(/\/$/, "");
        const activityMatch = pathname.match(/^\/activities\/([^/]+)$/);
        if (
          activityMatch &&
          activityMatch[1] !== "stats" &&
          activityMatch[1] !== "search"
        ) {
          const hashId = decodeURIComponent(activityMatch[1]);
          const section =
            resolveActivityDetailSectionParam(
              parsed.searchParams.get("section"),
            ) ?? "overview";
          read.openEntity(
            { kind: "activity_detail", hashId, section },
            activityDetailT("title"),
          );
          return;
        }
        if (pathname === "/calendar" && calendarTarget) {
          const dateParam = parsed.searchParams.get("date") ?? undefined;
          openSplitCalendar(dateParam);
          return;
        }
      } catch {
        // Fall through to client router push.
      }
      router.push(href);
    },
    [activityDetailT, calendarTarget, openSplitCalendar, read, router],
  );

  return (
    <CoachDetailHostContext.Provider value={detailHostValue}>
    <CoachInternalLinkContext.Provider value={navigateInternal}>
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
            <CoachCourseDetailProvider mode="page">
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
                        const artifactDate =
                          focus?.date ??
                          (artifact.kind === "schedule-calendar"
                            ? (artifact.presentation.rows.find(
                                (row) => row.changeKind === "CHANGED",
                              )?.scheduledDate ??
                              artifact.presentation.range?.from)
                            : artifact.kind === "published-calendar" ||
                                artifact.kind === "calendar-adjustment"
                              ? artifact.initialDate
                              : artifact.kind === "plan-draft-calendar"
                                ? artifact.draft.qualityContract?.startDate
                                : undefined);
                        const normalizedDate =
                          typeof artifactDate === "string"
                            ? artifactDate.trim().slice(0, 10)
                            : undefined;
                        const validDate = isCalendarDate(normalizedDate)
                          ? normalizedDate
                          : undefined;
                        return {
                          id: key,
                          kind: artifact.kind,
                          fillHeight:
                            artifact.kind === "plan-generation-calendar",
                          fullPageHref: buildCalendarDateHref(validDate),
                          onFullPageClick: validDate
                            ? () => coachWorkspaceBridge.setFocusDate(validDate)
                            : undefined,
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
            </CoachCourseDetailProvider>
          </CoachPlanGenerationPreviewContext.Provider>
        </CoachPlanDraftPreviewContext.Provider>
      </CoachSchedulePreviewContext.Provider>
    </CoachReadViewProvider>
    </CoachInternalLinkContext.Provider>
    </CoachDetailHostContext.Provider>
  );
}
