"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Activity,
  CalendarDays,
  ChartLine,
  ClipboardList,
  Dumbbell,
  Heart,
  UserRound,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { MobilePlanDetailSheet } from "@/components/plan/mobile-plan-detail";
import { PlanDetailHeader } from "@/components/plan/detail/plan-detail-header";
import { useTranslations } from "next-intl";
import type { ActivityDetailSection } from "@/lib/activity-detail-policy";
import { CalendarEditor } from "../../calendar/components/calendar-editor";
import { CalendarWorkingEditor } from "../../calendar/components/calendar-working-editor";
import Overview from "../../dashboard/components/Overview/Overview";
import { CoachPreviewCard } from "../cards/coach-preview-card";
import {
  CoachActivityPreviewContext,
  CoachPreviewPanel,
} from "../coach-preview-panel";
import { CoachPlanGenerationCalendar } from "../coach-plan-generation-calendar";
import { CoachPlanDraftCalendarPreview } from "../coach-plan-draft-calendar-preview";
import { CoachActivityPreview } from "../coach-activity-preview";
import { CoachChartPreview } from "../coach-chart-preview";
import { CoachIndependentWorkoutDraftPanel } from "../coach-independent-workout-draft";
import {
  installPreviewTransport,
  previewDraft,
  previewGeneration,
  previewPlan,
  previewStart,
  previewWorkouts,
} from "./preview-fixtures";

const examples = [
  {
    id: "plan",
    title: "计划详情",
    subtitle: "指标、负荷、课程 dialog、底部操作",
    icon: ClipboardList,
  },
  {
    id: "generation",
    title: "排课生成中",
    subtitle: "逐周生成与自动跟随滚动",
    icon: CalendarDays,
  },
  {
    id: "draft",
    title: "计划草案课表",
    subtitle: "完整草案、周历与课程详情",
    icon: CalendarDays,
  },
  {
    id: "calendar",
    title: "已发布日历",
    subtitle: "月历、当天课程、编辑操作",
    icon: CalendarDays,
  },
  {
    id: "editing",
    title: "用户编辑日历",
    subtitle: "移动、撤销、保存与教练评估",
    icon: CalendarDays,
  },
  {
    id: "ready",
    title: "教练评估后待确认",
    subtitle: "调整前后对照与确认操作",
    icon: CalendarDays,
  },
  {
    id: "activity",
    title: "活动详情",
    subtitle: "概览、心率、配速和活动图表",
    icon: Activity,
  },
  {
    id: "overview",
    title: "运动员概览",
    subtitle: "最近训练与指标趋势",
    icon: UserRound,
  },
  {
    id: "chart",
    title: "训练数据图表",
    subtitle: "训练负荷趋势与活动流",
    icon: ChartLine,
  },
  {
    id: "health",
    title: "健康数据图表",
    subtitle: "静息心率趋势与每日数据",
    icon: Heart,
  },
  {
    id: "independent",
    title: "独立课程草稿",
    subtitle: "课表外课程、编辑与创建",
    icon: Dumbbell,
  },
  {
    id: "description",
    title: "计划页描述对照",
    subtitle: "与侧栏使用同一个多行展开组件",
    icon: ClipboardList,
  },
] as const;
type ExampleId = (typeof examples)[number]["id"];

function GenerationExample() {
  const [completed, setCompleted] = useState(1);
  useEffect(() => {
    const timer = setInterval(
      () => setCompleted((week) => Math.min(12, week + 1)),
      2500,
    );
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Button
        className="w-fit"
        size="sm"
        variant="ghost"
        onClick={() => setCompleted(1)}
      >
        重新播放生成过程
      </Button>
      <CoachPlanGenerationCalendar
        generation={previewGeneration(completed)}
        status={completed < 12 ? "running" : "completed"}
      />
    </div>
  );
}

export function CoachSidebarPreview() {
  const [ready, setReady] = useState(false);
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, refetchOnWindowFocus: false },
        },
      }),
  );
  const requests = useRef(new Set<string>());
  useEffect(() => {
    const restore = installPreviewTransport((path) =>
      requests.current.add(path),
    );
    setReady(true);
    return () => {
      client.clear();
      restore();
    };
  }, [client]);
  return ready ? (
    <QueryClientProvider client={client}>
      <Gallery />
    </QueryClientProvider>
  ) : null;
}

function Gallery() {
  const { resolvedTheme, setTheme } = useTheme();
  const t = useTranslations("V2PlanDetailPage");
  const [opened, setOpened] = useState<ExampleId[]>(["plan"]);
  const [active, setActive] = useState<ExampleId>("plan");
  const [activityHashId, setActivityHashId] = useState("preview-activity");
  const [section, setSection] = useState<ActivityDetailSection>("overview");
  const [receipt, setReceipt] = useState("");
  const [assessmentReady, setAssessmentReady] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const open = (id: ExampleId) => {
    setOpened((ids) => (ids.includes(id) ? ids : [...ids, id]));
    setActive(id);
  };
  const close = (id: ExampleId) => {
    const remaining = opened.filter((value) => value !== id);
    setOpened(remaining);
    if (active === id && remaining.length) setActive(remaining.at(-1)!);
  };
  const content = (id: ExampleId): ReactNode => {
    switch (id) {
      case "plan":
        return (
          <MobilePlanDetailSheet
            embedded
            open
            plan={previewPlan}
            onOpenChange={() => close(id)}
          />
        );
      case "generation":
        return <GenerationExample />;
      case "draft":
        return (
          <CoachPlanDraftCalendarPreview
            draft={previewDraft}
            startDate={previewStart}
            responsiveToContainer
            allowRemoteWorkoutDetails={false}
          />
        );
      case "calendar":
        return (
          <CalendarEditor
            planId="preview-plan"
            initialDate={previewStart}
            draft={null}
            onDraftChange={() => undefined}
          />
        );
      case "editing":
        return (
          <CalendarWorkingEditor
            planId="preview-editing"
            initialDate={previewStart}
            showStatus={false}
            onSaveDraft={async () => {
              setReceipt("已保存，等待教练评估中");
              setAssessmentReady(false);
              clearTimeout(timer.current);
              timer.current = setTimeout(() => {
                setReceipt("教练评估完成：恢复间隔合适，可以确认这次调整。");
                setAssessmentReady(true);
              }, 1800);
            }}
          />
        );
      case "ready":
        return (
          <CalendarWorkingEditor
            planId="preview-ready"
            initialDate={previewStart}
          />
        );
      case "activity":
        return (
          <CoachActivityPreview
            view={{
              kind: "activity_detail",
              hashId: activityHashId,
              section,
            }}
            onSectionChange={setSection}
          />
        );
      case "overview":
        return <Overview embedded />;
      case "chart":
      case "health":
        return (
          <CoachChartPreview
            sid="preview"
            view={{
              messageId: "preview-message",
              deliveryId: id,
              fingerprint: `preview-${id}`,
            }}
          />
        );
      case "independent":
        return (
          <CoachIndependentWorkoutDraftPanel
            id="preview-independent"
            onClose={() => close(id)}
          />
        );
      case "description":
        return <PlanDetailHeader plan={previewPlan} t={t} />;
    }
  };
  return (
    <CoachActivityPreviewContext.Provider
      value={(view) => {
        if (view.kind !== "activity_detail") return;
        setActivityHashId(view.hashId);
        setSection(view.section);
        open("activity");
      }}
    >
      <main className="flex h-dvh min-h-0 min-w-[720px] flex-col bg-background text-foreground">
        <header className="flex shrink-0 items-center justify-between gap-4 border-b px-5 py-3">
          <div>
            <h1 className="text-base font-semibold">教练侧栏 Preview</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              模拟数据 · 操作仅影响当前预览 · 拖动中间分隔条调整宽度
            </p>
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            切换浅色 / 深色
          </Button>
        </header>
        <ResizablePanelGroup
          orientation="horizontal"
          className="min-h-0 flex-1"
        >
          <ResizablePanel
            id="preview-cards"
            defaultSize="36%"
            minSize="250px"
            className="min-w-0"
          >
            <div className="flex h-full flex-col gap-3 overflow-y-auto overscroll-contain p-5">
              {examples.map(({ id, title, subtitle, icon }) => (
                <div
                  key={id}
                  aria-current={active === id ? "true" : undefined}
                  className={
                    active === id
                      ? "rounded-control ring-1 ring-ring"
                      : undefined
                  }
                >
                  <CoachPreviewCard
                    title={title}
                    subtitle={subtitle}
                    icon={icon}
                    onOpen={() => open(id)}
                  />
                </div>
              ))}
              {receipt && (
                <div
                  role="status"
                  className="rounded-control bg-muted p-3 text-sm"
                >
                  {receipt}
                  {assessmentReady && (
                    <Button
                      size="sm"
                      className="ml-2"
                      onClick={() => {
                        setReceipt("已确认，模拟课表已更新。");
                        setAssessmentReady(false);
                      }}
                    >
                      确认
                    </Button>
                  )}
                </div>
              )}
            </div>
          </ResizablePanel>
          <ResizableHandle aria-label="调整卡片与预览宽度" />
          <ResizablePanel
            id="preview-sidebar"
            defaultSize="64%"
            minSize="340px"
            className="flex min-h-0 min-w-0 flex-col"
          >
            {opened.length ? (
              <CoachPreviewPanel
                tabs={opened.map((id) => ({
                  id,
                  label: examples.find((item) => item.id === id)!.title,
                  lazy: true,
                  fillHeight: [
                    "plan",
                    "generation",
                    "calendar",
                    "editing",
                    "ready",
                    "independent",
                  ].includes(id),
                  content: content(id),
                }))}
                tabOrder={opened}
                value={active}
                onValueChange={(id) => setActive(id as ExampleId)}
                onClose={() => setOpened([])}
                onTabClose={(id, next) => {
                  setOpened((ids) => ids.filter((value) => value !== id));
                  if (next) setActive(next as ExampleId);
                }}
              />
            ) : (
              <p className="grid flex-1 place-items-center text-sm text-muted-foreground">
                点击左侧卡片打开预览
              </p>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </main>
    </CoachActivityPreviewContext.Provider>
  );
}
