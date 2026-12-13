"use client";

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ErrorInfo,
  type ReactNode,
} from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft02Icon,
  BubbleChatAddIcon,
  Cancel01Icon,
  Clock04Icon,
  Maximize02Icon,
} from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { useLocale } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useCoachPanel } from "./CoachPanelProvider";
import { markCoachSidExpandingToFullPage } from "./coach-handoff-keepalive";

const COACH_PANEL_WIDTH_STORAGE_KEY = "tl:coach-side-panel-width";
const COACH_PANEL_WIDTH_LIMITS = {
  min: 320,
  default: 420,
  max: 680,
} as const;

function clampCoachPanelWidth(width: number): number {
  const viewportMax =
    typeof window !== "undefined"
      ? Math.max(COACH_PANEL_WIDTH_LIMITS.min, Math.floor(window.innerWidth * 0.6))
      : COACH_PANEL_WIDTH_LIMITS.max;
  const effectiveMax = Math.min(COACH_PANEL_WIDTH_LIMITS.max, viewportMax);
  return Math.min(effectiveMax, Math.max(COACH_PANEL_WIDTH_LIMITS.min, Math.round(width)));
}

function CoachSidePanelLoadingSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="flex flex-1 flex-col justify-between gap-4 p-4"
    >
      <div className="space-y-3 pt-4">
        <div className="h-6 w-40 animate-pulse rounded-control bg-muted" />
        <div className="h-4 w-56 animate-pulse rounded-control bg-muted/70" />
        <div className="space-y-2 pt-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="h-9 w-full animate-pulse rounded-control bg-surface"
            />
          ))}
        </div>
      </div>
      <div className="h-20 w-full animate-pulse rounded-card bg-surface" />
    </div>
  );
}

const CoachSidePanelRuntime = dynamic(() => import("./CoachSidePanelRuntime"), {
  ssr: false,
  loading: () => <CoachSidePanelLoadingSkeleton />,
});

const CoachHistoryFullPage = dynamic(
  () =>
    import("@/app/[locale]/(main)/ai-coach/coach-history-full-page").then(
      (m) => m.CoachHistoryFullPage,
    ),
  {
    ssr: false,
    loading: () => (
      <div role="status" aria-label="Loading" className="flex-1 space-y-2 p-4">
        {Array.from({ length: 5 }, (_, index) => (
          <div
            key={index}
            className="h-12 w-full animate-pulse rounded-control bg-surface"
          />
        ))}
      </div>
    ),
  },
);

export function CoachSidePanelToggleButton({
  className,
}: {
  className?: string;
}) {
  const panel = useCoachPanel();
  const locale = useLocale();
  if (!panel || panel.isStandaloneCoachRoute) return null;

  const zh = locale.startsWith("zh");
  const label = panel.visible
    ? zh
      ? "关闭 Trainingload AI"
      : "Close Trainingload AI"
    : zh
      ? "问 Trainingload AI"
      : "Ask Trainingload AI";

  return (
    <Button
      type="button"
      variant="default"
      size="sm"
      className={cn(
        "h-8 shrink-0 gap-2 whitespace-nowrap rounded-control px-3 text-caption font-medium shadow-none",
        "bg-primary text-primary-foreground hover:bg-primary/90",
        className,
      )}
      aria-label={label}
      title={label}
      aria-expanded={panel.visible}
      onClick={panel.toggle}
    >
      {panel.visible ? (
        <>
          <span>{label}</span>
          <HugeIcon icon={Cancel01Icon} className="size-3.5" aria-hidden="true" />
        </>
      ) : (
        <span>{label}</span>
      )}
    </Button>
  );
}

type CoachSidePanelErrorBoundaryProps = {
  children: ReactNode;
  resetKey: string;
  zh: boolean;
  onError?: (error: Error) => void;
  onClose: () => void;
};

type CoachSidePanelErrorBoundaryState = {
  hasError: boolean;
};

class CoachSidePanelErrorBoundary extends Component<
  CoachSidePanelErrorBoundaryProps,
  CoachSidePanelErrorBoundaryState
> {
  state: CoachSidePanelErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): CoachSidePanelErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("CoachSidePanel caught an unexpected render error:", error, info);
    this.props.onError?.(error);
  }

  componentDidUpdate(prevProps: CoachSidePanelErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      const { zh, onClose } = this.props;
      return (
        <div
          role="alert"
          className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center"
        >
          <p className="text-sm font-medium text-foreground">
            {zh
              ? "Trainingload AI 暂时出现异常"
              : "Trainingload AI ran into a problem"}
          </p>
          <p className="text-caption leading-5 text-muted-foreground">
            {zh
              ? "当前页面不受影响，你可以重试打开侧栏或先关闭。"
              : "Your current page is unaffected. You can retry loading the assistant or close the panel."}
          </p>
          <div className="mt-1 flex items-center gap-2">
            <Button type="button" size="sm" onClick={this.handleReset}>
              {zh ? "重试" : "Retry"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onClose}
            >
              {zh ? "关闭" : "Close"}
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function CoachSidePanel() {
  const panel = useCoachPanel();
  const locale = useLocale();
  const router = useRouter();
  const [hasOpened, setHasOpened] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panelWidth, setPanelWidth] = useState<number>(COACH_PANEL_WIDTH_LIMITS.default);
  const [isResizing, setIsResizing] = useState(false);
  const dragStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  const visible = Boolean(panel?.visible);

  useEffect(() => {
    if (visible) {
      setHasOpened(true);
    } else {
      setHistoryOpen(false);
    }
  }, [visible]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(COACH_PANEL_WIDTH_STORAGE_KEY);
      if (!raw) return;
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed)) {
        setPanelWidth(clampCoachPanelWidth(parsed));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const commitWidth = useCallback((nextWidth: number) => {
    const clamped = clampCoachPanelWidth(nextWidth);
    setPanelWidth(clamped);
    try {
      window.localStorage.setItem(COACH_PANEL_WIDTH_STORAGE_KEY, String(clamped));
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!isResizing) return;

    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handlePointerMove = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const deltaX = drag.startX - event.clientX;
      setPanelWidth(clampCoachPanelWidth(drag.startWidth + deltaX));
    };

    const finishResize = (event: PointerEvent) => {
      const drag = dragStateRef.current;
      dragStateRef.current = null;
      setIsResizing(false);
      if (drag) {
        const deltaX = drag.startX - event.clientX;
        commitWidth(drag.startWidth + deltaX);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", finishResize);
    window.addEventListener("pointercancel", finishResize);

    return () => {
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", finishResize);
      window.removeEventListener("pointercancel", finishResize);
    };
  }, [isResizing, commitWidth]);

  if (!panel || panel.isStandaloneCoachRoute) return null;

  const zh = locale.startsWith("zh");
  const panelStyle = {
    "--coach-panel-width": `${panelWidth}px`,
  } as CSSProperties;

  return (
    <aside
      data-coach-surface=""
      aria-label="Trainingload AI"
      aria-hidden={!visible}
      style={panelStyle}
      className={cn(
        "fixed inset-0 z-50 overflow-hidden bg-background tablet:border-l tablet:border-divider tablet:bg-sidebar",
        isResizing
          ? "transition-none"
          : "transition-[transform,width,opacity] duration-350 ease-in-out motion-reduce:transition-none",
        "tablet:relative tablet:inset-auto tablet:z-auto tablet:h-full tablet:shrink-0 tablet:translate-x-0",
        visible
          ? "pointer-events-auto translate-x-0 opacity-100 tablet:w-[var(--coach-panel-width)]"
          : "pointer-events-none translate-x-full opacity-0 tablet:w-0",
      )}
    >
      {visible ? (
        <div
          role="separator"
          aria-label={zh ? "调整 Trainingload AI 侧栏宽度" : "Resize Trainingload AI panel"}
          aria-orientation="vertical"
          aria-valuemin={COACH_PANEL_WIDTH_LIMITS.min}
          aria-valuemax={COACH_PANEL_WIDTH_LIMITS.max}
          aria-valuenow={panelWidth}
          tabIndex={0}
          className="group/resize absolute inset-y-0 left-0 z-40 hidden w-2.5 cursor-col-resize touch-none outline-none focus-visible:outline-none tablet:flex"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            dragStateRef.current = {
              startX: event.clientX,
              startWidth: panelWidth,
            };
            setIsResizing(true);
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 32 : 12;
            let nextWidth: number | null = null;
            if (event.key === "ArrowLeft") nextWidth = panelWidth + step;
            if (event.key === "ArrowRight") nextWidth = panelWidth - step;
            if (event.key === "Home") nextWidth = COACH_PANEL_WIDTH_LIMITS.min;
            if (event.key === "End") nextWidth = COACH_PANEL_WIDTH_LIMITS.max;
            if (nextWidth === null) return;
            event.preventDefault();
            commitWidth(nextWidth);
          }}
        >
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 w-0.5 rounded-full bg-transparent transition-colors duration-150 group-hover/resize:bg-brand/75 group-focus-visible/resize:bg-brand/85",
              isResizing && "bg-brand",
            )}
          />
        </div>
      ) : null}
      <div className="flex h-full w-full flex-col bg-background tablet:w-[var(--coach-panel-width)] tablet:bg-sidebar">
        <header className="flex h-11 shrink-0 items-center justify-between gap-2 px-4">
          <div className="flex min-w-0 items-center gap-1">
            {historyOpen ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-compact"
                title={zh ? "返回对话" : "Back to chat"}
                aria-label={zh ? "返回对话" : "Back to chat"}
                onClick={() => setHistoryOpen(false)}
              >
                <HugeIcon icon={ArrowLeft02Icon} className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            <span className="truncate text-caption font-semibold tracking-tight text-foreground">
              {historyOpen ? (zh ? "历史会话" : "Chat history") : "Trainingload AI"}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              className={cn(historyOpen && "bg-muted text-foreground")}
              title={zh ? "历史对话" : "Chat history"}
              aria-label={zh ? "历史对话" : "Chat history"}
              aria-pressed={historyOpen}
              onClick={() => setHistoryOpen((prev) => !prev)}
            >
              <HugeIcon icon={Clock04Icon} className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              title={zh ? "新对话" : "New chat"}
              aria-label={zh ? "新对话" : "New chat"}
              onClick={() => {
                setHistoryOpen(false);
                panel.openNewChat();
              }}
            >
              <HugeIcon icon={BubbleChatAddIcon} className="size-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              title={zh ? "放大到完整页面" : "Open full page"}
              aria-label={zh ? "放大到完整页面" : "Open full page"}
              onClick={() => {
                const target = historyOpen
                  ? "/ai-coach?view=history"
                  : panel.sid
                    ? `/ai-coach?sid=${encodeURIComponent(panel.sid)}`
                    : "/ai-coach";
                if (!historyOpen && panel.sid) {
                  markCoachSidExpandingToFullPage(panel.sid);
                }
                setHistoryOpen(false);
                panel.setOpen(false);
                router.push(target);
              }}
            >
              <HugeIcon icon={Maximize02Icon} className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-compact"
              title={zh ? "关闭" : "Close"}
              aria-label={zh ? "关闭" : "Close"}
              onClick={() => panel.setOpen(false)}
            >
              <HugeIcon icon={Cancel01Icon} className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </header>
        {hasOpened ? (
          <CoachSidePanelErrorBoundary
            resetKey={`${visible}:${panel.sid}:${historyOpen}`}
            zh={zh}
            onError={() => panel.clearEntry?.()}
            onClose={() => panel.setOpen(false)}
          >
            {historyOpen ? (
              <CoachHistoryFullPage
                embedded
                hideHeader
                containerSurface="sidebar"
                activeSid={panel.sid}
                onBack={() => setHistoryOpen(false)}
                onPickSession={(nextSid) => {
                  panel.setSid(nextSid);
                  setHistoryOpen(false);
                }}
                onSessionDeleted={(deletedSid) => {
                  panel.handleSessionDeleted?.(deletedSid);
                }}
              />
            ) : (
              <CoachSidePanelRuntime
                sid={panel.sid}
                entry={panel.entry}
                visible={visible}
                onPersistSid={panel.setSid}
              />
            )}
          </CoachSidePanelErrorBoundary>
        ) : null}
      </div>
    </aside>
  );
}
