"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import type { PlanCalendarMoveImpact } from "@shared/plan-proposal";
import type { CoachActivityView, CoachEntityView } from "@shared/ai-coach-schema";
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
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { BELOW_PC_MEDIA_QUERY, useMobileOnlyOpen } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import type { CoachCalendarArtifact } from "./coach-calendar-artifact";
import styles from "./coach-preview-panel.module.css";

export const CoachConversationVariantContext = createContext<"page" | "embedded">("page");
export const CoachPendingChangesEnabledContext = createContext<boolean>(true);
export const CoachInlineAskContext = createContext<((prompt: string) => void) | null>(null);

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

export const CoachDetailHostContext = createContext<CoachDetailHostContextValue>(
  DEFAULT_COACH_DETAIL_HOST,
);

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

export const CoachPlanGenerationPreviewContext = createContext<((runId: string) => void) | null>(null);

export const CoachPlanDraftPreviewContext = createContext<
  ((id: string) => void) | null
>(null);

export const CoachActivityPreviewContext = createContext<
  ((view: CoachActivityView | CoachActivityPreviewView | CoachEntityView, title: string) => void) | null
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
  | { kind: "training_zones"; tab?: "pace" | "heartRate" | "power"; sport?: string }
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
            usesMobileTabs && preview && mobileView === "preview" && "hidden pc:flex",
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
                (!usesMobileTabs || mobileView !== "preview") && "hidden pc:flex",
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

export function CoachPreviewBottomSheet({
  open,
  onClose,
  tab,
}: {
  open: boolean;
  onClose: () => void;
  tab: PreviewTab | null;
}) {
  const t = useTranslations();
  const sheetOpen = useMobileOnlyOpen(
    open && Boolean(tab),
    (next) => {
      if (!next) onClose();
    },
    BELOW_PC_MEDIA_QUERY,
  );
  const openFullPageLabel = t("AiCoachPage.workspace.openFullPage");
  const sheetTitle = tab?.label?.trim() || t("AiCoachPage.workspace.preview");

  return (
    <Drawer
      open={sheetOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      shouldScaleBackground={false}
    >
      <DrawerContent
        data-coach-preview-sheet=""
        className="mt-0 flex h-[88dvh] max-h-[92dvh] flex-col gap-0 overflow-hidden rounded-t-popover bg-background p-0 pb-safe text-foreground shadow-popover"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-1 mt-3 h-1 w-9 shrink-0 rounded-full bg-muted-foreground/25"
        />
        <div className="flex shrink-0 items-center gap-2 px-4 pb-2 pt-1">
          <DrawerTitle className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">
            {sheetTitle}
          </DrawerTitle>
          <DrawerDescription className="sr-only">
            {sheetTitle}
          </DrawerDescription>
          <div className="flex shrink-0 items-center gap-1">
            {tab?.fullPageHref ? (
              <Button
                asChild
                type="button"
                variant="ghost"
                size="sm"
                data-vaul-no-drag
                className="h-8 shrink-0 gap-2 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
              >
                <Link
                  href={tab.fullPageHref}
                  title={openFullPageLabel}
                  aria-label={openFullPageLabel}
                  data-coach-preview-open-full-page=""
                  onClick={() => {
                    tab.onFullPageClick?.();
                    onClose();
                  }}
                >
                  <HugeIcon
                    icon={ArrowUpRight01Icon}
                    className="size-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{openFullPageLabel}</span>
                </Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              data-vaul-no-drag
              className="shrink-0 text-muted-foreground hover:text-foreground"
              aria-label={t("AiCoachPage.workspace.closePreview")}
              title={t("AiCoachPage.workspace.closePreview")}
              onClick={onClose}
            >
              <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
        {tab ? (
          <>
            <div
              className={cn(
                "min-h-0 flex-1 overscroll-contain px-3 pb-3 pt-1",
                tab.fillHeight ? "flex flex-col" : "overflow-y-auto",
              )}
            >
              {tab.content}
            </div>
            {tab.footer}
          </>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

export function CoachPreviewPanel({
  onClose,
  onTabClose,
  tabs,
  tabOrder,
  value,
  onValueChange,
}: {
  onClose: () => void;
  onTabClose: (id: string, nextId: string | null) => void;
  tabs: PreviewTab[];
  tabOrder: string[];
  value: string;
  onValueChange: (id: string) => void;
}) {
  const t = useTranslations();
  const viewport = useRef<HTMLDivElement>(null);
  const triggers = useRef(new Map<string, HTMLButtonElement>());
  const tabsById = new Map(tabs.map((tab) => [tab.id, tab]));
  const kindLabels = {
    "published-calendar": t("AiCoachPage.workspace.calendar"),
    "plan-draft-calendar": t("AiCoachPage.rendering.tools.planDraft"),
    "plan-generation-calendar": "",
    "schedule-calendar": t("AiCoachPage.workspace.preview"),
    "calendar-adjustment": t("AiCoachPage.workspace.preview"),
  };
  const ordered = tabOrder.flatMap((id) => {
    const tab = tabsById.get(id);
    if (!tab) return [];
    const kindLabel = tab.kind ? kindLabels[tab.kind] : undefined;
    return [{
      ...tab,
      kindLabel,
      fullLabel: kindLabel ? `${kindLabel} ${tab.label}` : tab.label,
    }];
  });
  const closeTab = (id: string, index: number) => {
    const nextId = id === value
      ? ordered[index + 1]?.id ?? ordered[index - 1]?.id ?? null
      : value;
    onTabClose(id, nextId);
    if (nextId)
      requestAnimationFrame(() => triggers.current.get(nextId)?.focus({ preventScroll: true }));
  };

  const activeOrderedTab = ordered.find((tab) => tab.id === value) ?? ordered[0];
  const openFullPageLabel = t("AiCoachPage.workspace.openFullPage");

  useEffect(() => {
    const scroller = viewport.current;
    const tab = triggers.current.get(value);
    if (!scroller || !tab) return;
    const bounds = scroller.getBoundingClientRect();
    const target = tab.getBoundingClientRect();
    if (target.left < bounds.left) scroller.scrollBy({ left: target.left - bounds.left });
    else if (target.right > bounds.right) scroller.scrollBy({ left: target.right - bounds.right });
  }, [value, ordered.length]);

  return (
    <Tabs
      value={value}
      activationMode="manual"
      onValueChange={onValueChange}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 items-end gap-1 bg-surface pe-2 pt-2">
        <div ref={viewport} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
          <div
            className={cn("grid w-full gap-x-1", styles.tabGrid)}
            style={{ gridTemplateColumns: `repeat(${ordered.length}, minmax(4.5rem, 9rem))` }}
          >
            <TabsList
              aria-label={t("AiCoachPage.workspace.preview")}
              className="col-span-full row-start-1 grid h-auto grid-cols-subgrid rounded-none bg-transparent p-0"
            >
              {ordered.map(({ id, label, kindLabel, fullLabel }, index) => (
                <TabsTrigger
                  key={id}
                  ref={(button) => {
                    if (button) triggers.current.set(id, button);
                    else triggers.current.delete(id);
                  }}
                  value={id}
                  title={fullLabel}
                  aria-label={fullLabel}
                  aria-keyshortcuts="Delete"
                  onKeyDown={(event) => {
                    if (event.key !== "Delete") return;
                    event.preventDefault();
                    closeTab(id, index);
                  }}
                  className={cn(
                    "h-9 w-full min-w-0 justify-start gap-2 rounded-t-control rounded-b-none px-3 pe-9 text-xs hover:bg-background/55 focus-visible:ring-inset focus-visible:ring-offset-0 data-[state=active]:bg-background data-[state=active]:shadow-none",
                    styles.tab,
                  )}
                >
                  {kindLabel ? (
                    <span className="shrink-0 text-caption font-normal text-muted-foreground">
                      {kindLabel}
                    </span>
                  ) : null}
                  <span className="truncate">{label}</span>
                </TabsTrigger>
              ))}
            </TabsList>
            {ordered.map(({ id, fullLabel }, index) => (
              <Button
                key={id}
                type="button"
                variant="ghost"
                size="icon-compact"
                className="z-10 me-1 self-center justify-self-end text-muted-foreground hover:bg-accent [&_svg]:size-3.5"
                style={{ gridRow: 1, gridColumn: index + 1 }}
                aria-label={`${t("SharedUI.close")} ${fullLabel}`}
                onClick={() => closeTab(id, index)}
              >
                <HugeIcon icon={Cancel01Icon} aria-hidden />
              </Button>
            ))}
          </div>
        </div>
        {activeOrderedTab?.fullPageHref ? (
          <Button
            asChild
            type="button"
            variant="ghost"
            size="sm"
            className="mb-1 h-8 shrink-0 gap-2 rounded-control px-2 text-caption text-muted-foreground hover:text-foreground"
          >
            <Link
              href={activeOrderedTab.fullPageHref}
              title={openFullPageLabel}
              aria-label={openFullPageLabel}
              data-coach-preview-open-full-page=""
              onClick={activeOrderedTab.onFullPageClick}
            >
              <HugeIcon icon={ArrowUpRight01Icon} className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{openFullPageLabel}</span>
            </Link>
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="mb-1 shrink-0"
          aria-label={t("AiCoachPage.workspace.closePreview")}
          title={t("AiCoachPage.workspace.closePreview")}
          onClick={onClose}
        >
          <HugeIcon icon={Cancel01Icon} aria-hidden />
        </Button>
      </div>
      {ordered.map(({ id, content, footer, lazy, fillHeight }) => (
        <TabsContent
          key={id}
          value={id}
          forceMount={lazy ? undefined : true}
          className="mt-0 flex min-h-0 flex-1 flex-col bg-background data-[state=inactive]:hidden"
        >
          <div className={cn("min-h-0 flex-1 p-3", fillHeight ? "flex flex-col" : "overflow-y-auto")}>{content}</div>
          {footer}
        </TabsContent>
      ))}
    </Tabs>
  );
}
