"use client";

import dynamic from "next/dynamic";
import {
  createContext,
  useContext,
  useId,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslations } from "next-intl";
import type { PlanCalendarMoveImpact } from "@shared/plan-proposal";
import type {
  CoachActivityView,
  CoachEntityView,
} from "@shared/ai-coach-schema";
import type { CoachActivityPreviewView } from "./coach-activity-preview";
import type { CoachMetricCardDeepLink } from "@shared/coach-metric-card";
import type { TrainingAnalysisMeasure } from "@shared/training-visualization";
import { Button } from "@/components/ui/button";
import {
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { cn } from "@/lib/utils";
import type { CoachCalendarArtifact } from "./coach-calendar-artifact";
import type { CoachPreviewBottomSheetProps } from "./coach-preview-bottom-sheet";
import type { CoachPreviewPanelProps } from "./coach-preview-panel-view";

export const CoachConversationVariantContext = createContext<
  "page" | "embedded"
>("page");
export const CoachPendingChangesEnabledContext = createContext<boolean>(true);
export const CoachInlineAskContext = createContext<
  ((prompt: string) => void) | null
>(null);

export type CoachComposerPrefillPayload = {
  text: string;
  calendarDraftSaved?: {
    planId: string;
    draftId: string;
    revision: number;
    title: string;
    changes: number;
  };
};

export type CoachComposerPrefillBus = {
  prefill: (payload: CoachComposerPrefillPayload) => void;
  subscribe: (
    listener: (payload: CoachComposerPrefillPayload) => void,
  ) => () => void;
};

export const CoachComposerPrefillContext =
  createContext<CoachComposerPrefillBus | null>(null);

export type CoachDetailHostMode =
  | "standalone"
  | "coach-page"
  | "coach-side-panel";

export type CoachDetailHostContextValue = {
  /** Which host surface is rendering the shared detail/inspector view. */
  host: CoachDetailHostMode;
  /** Whether "Ask Trainingload AI" actions are visible in this host. */
  showAskCoach: boolean;
  /** Open the calendar focused on a date (split calendar tab in /ai-coach; route/focus in side panel). */
  openCalendar?: (
    date: string,
    course?: { id: string; side?: "before" | "after" },
  ) => void;
  /** Open full activity details (split activity tab in /ai-coach; route in side panel). */
  openActivity?: (hashId: string, title?: string) => void;
};

const DEFAULT_COACH_DETAIL_HOST: CoachDetailHostContextValue = {
  host: "standalone",
  showAskCoach: true,
};

export const CoachDetailHostContext =
  createContext<CoachDetailHostContextValue>(DEFAULT_COACH_DETAIL_HOST);

export function useCoachDetailHost(): CoachDetailHostContextValue {
  return useContext(CoachDetailHostContext);
}

export const CoachSchedulePreviewContext = createContext<{
  openAdjustment?: (id: string, date?: string) => void;
  openPublishedCalendar?: (id: string, date?: string, planId?: string) => void;
  open: (decisionId: string, date?: string) => void;
  cancelledDecisionId: string | null;
  initialMove: PlanCalendarMoveImpact | undefined;
  confirmInPreview?: boolean;
  editingAdjustmentId?: string;
  isEditingAdjustment?: (id: string) => boolean;
} | null>(null);

export const CoachPlanGenerationPreviewContext = createContext<
  ((runId: string) => void) | null
>(null);

export const CoachPlanDraftPreviewContext = createContext<
  ((id: string) => void) | null
>(null);

export const CoachActivityPreviewContext = createContext<
  | ((
      view: CoachActivityView | CoachActivityPreviewView | CoachEntityView,
      title: string,
    ) => void)
  | null
>(null);

export type CoachChartView = {
  messageId: string;
  deliveryId: string;
  fingerprint: string;
  measure?: TrainingAnalysisMeasure;
  date?: string;
  source?: string;
};

export type CoachLocalPreviewTarget =
  | { kind: "metric_card"; deepLink: CoachMetricCardDeepLink }
  | { kind: "chart"; measure?: string; source?: string; date?: string }
  | { kind: "health"; date?: string }
  | { kind: "fitness_metrics" }
  | {
      kind: "training_zones";
      tab?: "pace" | "heartRate" | "power";
      sport?: string;
    }
  | { kind: "competitions"; eventId?: string; year?: string }
  | { kind: "athlete_memory" }
  | { kind: "day_markers"; date?: string }
  | { kind: "activities"; hashId?: string };

export const CoachInternalLinkContext = createContext<
  ((href: string) => void) | null
>(null);

export const CoachSidePanelDismissContext = createContext<(() => void) | null>(
  null,
);

export const CoachChartPreviewContext = createContext<
  ((view: CoachChartView, title: string) => void) | null
>(null);

export const CoachLocalPreviewContext = createContext<
  | ((
      id: string,
      title: string,
      content: ReactNode,
      target?: CoachLocalPreviewTarget,
    ) => void)
  | null
>(null);

export function CoachConversationDialogContent({
  children,
  onCloseAutoFocus,
}: Pick<
  ComponentProps<typeof DialogContent>,
  "children" | "onCloseAutoFocus"
>) {
  const t = useTranslations("AiCoachPage.workspace");
  const titleId = useId();
  return (
    <DialogContent
      desktopLayout="workspace"
      aria-labelledby={titleId}
      className="flex h-[92dvh] flex-col gap-0 overflow-hidden bg-background p-0 pc:h-[85vh] pc:max-w-[min(1200px,calc(100vw-3rem))] pc:p-0"
      onCloseAutoFocus={onCloseAutoFocus}
      onPointerDownOutside={(event) => event.preventDefault()}
    >
      <DialogHeader className="gap-0 shrink-0 px-4 py-3 pr-12">
        <DialogTitle id={titleId}>{t("conversationTitle")}</DialogTitle>
        <DialogDescription className="sr-only">
          {t("conversationTitle")}
        </DialogDescription>
      </DialogHeader>
      {children}
    </DialogContent>
  );
}

export function CoachConversationLayout({
  conversation,
  conversationHeaderAction,
  preview,
  mobileSheet,
  mobileView,
  onMobileViewChange,
  mobilePreviewPresentation = "bottom-sheet",
  previewLabel,
  conversationRef,
}: {
  conversation: ReactNode;
  conversationHeaderAction?: ReactNode;
  preview: ReactNode;
  mobileSheet?: ReactNode;
  mobileView: "conversation" | "preview";
  onMobileViewChange: (view: "conversation" | "preview") => void;
  mobilePreviewPresentation?: "bottom-sheet" | "tabs";
  previewLabel?: string;
  conversationRef: Ref<HTMLDivElement>;
}) {
  const id = useId();
  const t = useTranslations("AiCoachPage.workspace");
  const usesMobileTabs = mobilePreviewPresentation === "tabs";
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      {usesMobileTabs && preview ? (
        <div className="flex shrink-0 gap-2 bg-surface px-3 py-2 pc:hidden">
          <Button
            size="sm"
            variant={mobileView === "conversation" ? "secondary" : "ghost"}
            aria-pressed={mobileView === "conversation"}
            onClick={() => onMobileViewChange("conversation")}
          >
            {t("conversationTitle")}
          </Button>
          <Button
            size="sm"
            variant={mobileView === "preview" ? "secondary" : "ghost"}
            aria-pressed={mobileView === "preview"}
            onClick={() => onMobileViewChange("preview")}
          >
            {previewLabel ?? t("calendar")}
          </Button>
        </div>
      ) : null}
      <ResizablePanelGroup
        orientation="horizontal"
        className="min-h-0 flex-1 max-[1023px]:!block max-[1023px]:[&>[data-panel]]:!contents"
      >
        <ResizablePanel
          id={`${id}-conversation`}
          elementRef={conversationRef}
          tabIndex={-1}
          defaultSize={preview ? "38%" : "100%"}
          minSize="28%"
          className={cn(
            "flex h-full min-h-0 min-w-0 flex-col",
            usesMobileTabs &&
              preview &&
              mobileView === "preview" &&
              "hidden pc:flex",
          )}
        >
          <div
            data-coach-surface=""
            className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
          >
            {conversationHeaderAction ? (
              <div className="hidden shrink-0 items-center justify-end px-3 pt-2 pc:flex sm:px-5">
                {conversationHeaderAction}
              </div>
            ) : null}
            {conversation}
          </div>
        </ResizablePanel>
        {preview ? (
          <>
            <ResizableHandle
              aria-label={t("resizePreview")}
              className="hidden pc:flex"
            />
            <ResizablePanel
              id={`${id}-preview`}
              defaultSize="62%"
              minSize="360px"
              maxSize="960px"
              className={cn(
                "flex h-full min-h-0 min-w-0 flex-col",
                (!usesMobileTabs || mobileView !== "preview") &&
                  "hidden pc:flex",
              )}
            >
              {preview}
            </ResizablePanel>
          </>
        ) : null}
      </ResizablePanelGroup>
      {mobileSheet}
    </div>
  );
}

export type PreviewTab = {
  id: string;
  label: string;
  kind?: CoachCalendarArtifact["kind"];
  content: ReactNode;
  footer?: ReactNode;
  fullPageHref?: string;
  onFullPageClick?: () => void;
  lazy?: boolean;
  fillHeight?: boolean;
};

export const CoachPreviewBottomSheet = dynamic<CoachPreviewBottomSheetProps>(
  () =>
    import("./coach-preview-bottom-sheet").then(
      (module) => module.CoachPreviewBottomSheetView,
    ),
  { ssr: false },
);

export const CoachPreviewPanel = dynamic<CoachPreviewPanelProps>(
  () =>
    import("./coach-preview-panel-view").then(
      (module) => module.CoachPreviewPanelView,
    ),
  { ssr: false },
);
