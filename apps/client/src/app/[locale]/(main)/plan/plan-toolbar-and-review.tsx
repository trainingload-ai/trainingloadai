"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Layers3, LoaderCircle } from "lucide-react";
import { useLocale } from "next-intl";
import { fetchCoachSessionsPage } from "@/api/ai-coach";
import { useCoachPanel } from "@/components/coach-panel/CoachPanelProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PlanTemplateLibraryDialog } from "./plan-template-library-dialog";

export type PlanBottomTab = "workouts" | "reviews";

export function PlanToolbarPortal() {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const [slotEl, setSlotEl] = useState<HTMLElement | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);

  useEffect(() => {
    const find = () => setSlotEl(document.getElementById("workspace-toolbar-slot"));
    find();
    const timer = window.setTimeout(find, 50);
    return () => window.clearTimeout(timer);
  }, []);

  const controls = (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-8 gap-2 rounded-control px-3 text-caption text-muted-foreground hover:text-foreground"
        onClick={() => setTemplatesOpen(true)}
      >
        <Layers3 className="size-3.5" aria-hidden />
        <span>{zh ? "模板库" : "Templates"}</span>
      </Button>
    </div>
  );

  return (
    <>
      {slotEl ? createPortal(controls, slotEl) : null}
      <PlanTemplateLibraryDialog
        open={templatesOpen}
        onOpenChange={setTemplatesOpen}
      />
    </>
  );
}

export function PlanReviewsPanel() {
  const locale = useLocale();
  const zh = locale.startsWith("zh");
  const coachPanel = useCoachPanel();
  const [scope, setScope] = useState<"all" | "weekly" | "monthly">("all");

  const reviewsQuery = useQuery({
    queryKey: ["ai-coach", "plan-review-digests", scope],
    queryFn: () =>
      fetchCoachSessionsPage(
        0,
        20,
        "review",
        scope === "all" ? undefined : scope,
      ),
    staleTime: 30_000,
  });

  const reviews = reviewsQuery.data?.items ?? [];

  return (
    <section className="rounded-surface bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-control bg-muted p-1 text-caption">
          {(
            [
              { id: "all", zh: "全部", en: "All" },
              { id: "weekly", zh: "周报", en: "Weekly" },
              { id: "monthly", zh: "月报", en: "Monthly" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={cn(
                "rounded-control px-3 py-1 text-caption font-medium transition-colors",
                scope === item.id
                  ? "bg-card text-foreground shadow-card"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {zh ? item.zh : item.en}
            </button>
          ))}
        </div>
      </div>

      {reviewsQuery.isLoading ? (
        <div className="flex justify-center py-10 text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin" />
        </div>
      ) : reviews.length === 0 ? (
        <p className="py-10 text-center text-caption text-muted-foreground">
          {zh
            ? "暂无周报/月报复盘记录，每周与每月训练结束后将自动生成汇总。"
            : "No weekly or monthly reviews yet. Digests appear here automatically."}
        </p>
      ) : (
        <div className="mt-4 space-y-2">
          {reviews.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                coachPanel?.setSid(item.id);
                coachPanel?.setOpen(true);
              }}
              className="flex w-full items-start justify-between gap-3 rounded-card bg-card px-4 py-3 text-left shadow-card transition-colors hover:bg-muted"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded-badge bg-muted px-2 py-1 text-caption font-medium text-muted-foreground">
                    {item.reviewScope === "monthly"
                      ? zh
                        ? "月报"
                        : "Monthly"
                      : zh
                        ? "周报"
                        : "Weekly"}
                  </span>
                  <span className="truncate text-body font-medium text-foreground">
                    {item.title || (zh ? "周期训练复盘" : "Training Review")}
                  </span>
                </div>
                {item.lastReplyPreview || item.lastMessagePreview ? (
                  <p className="mt-1 line-clamp-2 text-caption text-muted-foreground">
                    {item.lastReplyPreview || item.lastMessagePreview}
                  </p>
                ) : null}
              </div>
              <span className="shrink-0 text-caption tabular-nums text-muted-foreground">
                {item.updatedAt.slice(0, 10)}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
