"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpRight01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeIcon } from "@/components/ui/huge-icon";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { PreviewTab } from "./coach-preview-panel";
import styles from "./coach-preview-panel.module.css";

export type CoachPreviewPanelProps = {
  onClose: () => void;
  onTabClose: (id: string, nextId: string | null) => void;
  tabs: PreviewTab[];
  tabOrder: string[];
  value: string;
  onValueChange: (id: string) => void;
};

export function CoachPreviewPanelView({
  onClose,
  onTabClose,
  tabs,
  tabOrder,
  value,
  onValueChange,
}: CoachPreviewPanelProps) {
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
    return [
      {
        ...tab,
        kindLabel,
        fullLabel: kindLabel ? `${kindLabel} ${tab.label}` : tab.label,
      },
    ];
  });
  const closeTab = (id: string, index: number) => {
    const nextId =
      id === value
        ? (ordered[index + 1]?.id ?? ordered[index - 1]?.id ?? null)
        : value;
    onTabClose(id, nextId);
    if (nextId)
      requestAnimationFrame(() =>
        triggers.current.get(nextId)?.focus({ preventScroll: true }),
      );
  };

  const activeOrderedTab =
    ordered.find((tab) => tab.id === value) ?? ordered[0];
  const openFullPageLabel = t("AiCoachPage.workspace.openFullPage");

  useEffect(() => {
    const scroller = viewport.current;
    const tab = triggers.current.get(value);
    if (!scroller || !tab) return;
    const bounds = scroller.getBoundingClientRect();
    const target = tab.getBoundingClientRect();
    if (target.left < bounds.left)
      scroller.scrollBy({ left: target.left - bounds.left });
    else if (target.right > bounds.right)
      scroller.scrollBy({ left: target.right - bounds.right });
  }, [value, ordered.length]);

  return (
    <Tabs
      value={value}
      activationMode="manual"
      onValueChange={onValueChange}
      className="flex min-h-0 flex-1 flex-col"
    >
      <div className="flex shrink-0 items-end gap-1 bg-surface pe-2 pt-2">
        <div
          ref={viewport}
          className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain"
        >
          <div
            className={cn("grid w-full gap-x-1", styles.tabGrid)}
            style={{
              gridTemplateColumns: `repeat(${ordered.length}, minmax(4.5rem, 9rem))`,
            }}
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
              <HugeIcon
                icon={ArrowUpRight01Icon}
                className="size-3.5 shrink-0"
                aria-hidden="true"
              />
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
          <div
            className={cn(
              "min-h-0 flex-1 p-3",
              fillHeight ? "flex flex-col" : "overflow-y-auto",
            )}
          >
            {content}
          </div>
          {footer}
        </TabsContent>
      ))}
    </Tabs>
  );
}
