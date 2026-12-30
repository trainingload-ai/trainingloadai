"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { ArrowDown01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons";
import { useTranslations } from "next-intl";
import type { HomeWorkbenchSection } from "@shared/home-workbench";
import { Button } from "@/components/ui/button";
import { HugeIcon } from "@/components/ui/huge-icon";
import { cn } from "@/lib/utils";

// Both editors key section components by ID and unmount them on exit.
export function useSortableSection(section: HomeWorkbenchSection) {
  const [collapsed, setCollapsed] = useState(false);
  const sortable = useSortable({ id: section.id, data: { section, collapsed } });
  const listRef = useRef<HTMLDivElement>(null);
  const count = section.widgets.length;
  const previousCount = useRef(count);

  // Picker additions and drops onto the header both append. Opening the
  // picker, cancelling it or removing an existing metric leaves the fold alone.
  useLayoutEffect(() => {
    if (collapsed && count > previousCount.current) {
      setCollapsed(false);
      requestAnimationFrame(() => {
        listRef.current?.lastElementChild?.scrollIntoView?.({ block: "nearest" });
      });
    }
    previousCount.current = count;
  }, [collapsed, count]);

  return { ...sortable, listRef, collapsed, toggle: () => setCollapsed(value => !value) };
}

export function HomeSectionToggle({
  title,
  collapsed,
  onToggle,
  mobile = false,
}: {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  mobile?: boolean;
}) {
  const t = useTranslations("V2HomePage.workbenchConfigurator");
  return (
    <Button
      type="button"
      variant="ghost"
      size={mobile ? "icon-lg" : "icon-compact"}
      aria-label={t(collapsed ? "expandSectionAria" : "collapseSectionAria", {
        title: title.trim() || t("sectionTitlePlaceholder"),
      })}
      aria-expanded={!collapsed}
      onClick={onToggle}
      className={cn(
        "shrink-0 rounded-control text-muted-foreground hover:bg-card active:bg-card",
        !mobile && "pointer-coarse:size-11",
      )}
    >
      <span className={cn("flex items-center justify-center", mobile && "size-8 rounded-control bg-popover shadow-card")}>
        <HugeIcon icon={collapsed ? ArrowRight01Icon : ArrowDown01Icon} className="size-3.5" aria-hidden />
      </span>
    </Button>
  );
}
