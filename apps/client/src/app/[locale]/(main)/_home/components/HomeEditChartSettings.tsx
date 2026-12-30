"use client";

import type { HomeWidgetItem } from "@shared/home-workbench";
import { PreferenceHorizontalIcon } from "@hugeicons/core-free-icons";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { HugeIcon } from "@/components/ui/huge-icon";
import { chartScope, ChartDraftContext } from "@/hooks/home-chart-preferences";
import type { HomeWorkbenchColumn, useHomeWorkbenchConfig } from "@/hooks/useHomeWorkbenchConfig";
import { ChartSettings, HomeChartScope, useChartPreference } from "./HomeChartControls";
import { editChartOptions } from "./home-chart-options";
import { resolveHomeWidgetTitle } from "./home-workbench-titles";

type Props = {
  column: HomeWorkbenchColumn;
  widget: HomeWidgetItem;
  workbench: ReturnType<typeof useHomeWorkbenchConfig>;
};

export function HomeEditChartSettings({ widget, column, workbench }: Props) {
  const config = editChartOptions(widget, column);
  if (!config || !workbench.chartDraft) return null;
  return <SettingsButton widget={widget} workbench={workbench} config={config} />;
}

type ButtonProps = Pick<Props, "widget" | "workbench"> & {
  config: NonNullable<ReturnType<typeof editChartOptions>>;
};

function SettingsButton({ widget, workbench, config }: ButtonProps) {
  // Mount the dialog on first use, then keep it for exit transitions and focus restoration.
  const [open, setOpen] = useState<boolean>();
  const zh = useLocale().startsWith("zh");
  const labels = useTranslations("V2HomePage.workbenchWidgets");
  const t = useTranslations("V2HomePage.overviewChart");
  const title = resolveHomeWidgetTitle(widget, labels, zh);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={t("chartSettings") + " · " + title}
        aria-expanded={open ?? false}
        data-dnd-handle="true"
        className="flex size-10 shrink-0 items-center justify-center rounded-control hover:[&>span]:bg-muted focus-visible:ring-2 focus-visible:ring-ring pc:size-8 pointer-coarse:size-10"
        onPointerDown={e => e.stopPropagation()}
        onClick={e => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <span className="pointer-events-none flex size-6 items-center justify-center rounded-control bg-popover text-foreground shadow-popover">
          <HugeIcon icon={PreferenceHorizontalIcon} className="size-3.5" aria-hidden />
        </span>
      </button>
      {open !== undefined && (
        <HomeChartScope.Provider value={chartScope(workbench.config.presetId, widget)}>
          <ChartDraftContext.Provider value={workbench.chartDraft}>
            <SettingsPanel widget={widget} config={config} title={title} open={open} setOpen={setOpen} />
          </ChartDraftContext.Provider>
        </HomeChartScope.Provider>
      )}
    </>
  );
}

function SettingsPanel({ widget, config, title, open, setOpen }: Pick<ButtonProps, "widget" | "config"> & {
  title: string;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const preference = useChartPreference(config.metric, config.choices, config.compare);
  const zh = useLocale().startsWith("zh");
  const labels = useTranslations("V2HomePage.workbenchWidgets");
  const options = config.choices.map(key => ({
    key,
    label: widget.type === "activity_chart"
      ? resolveHomeWidgetTitle({ ...widget, metricKey: key }, labels, zh)
      : widget.type === "sport_zones" ? labels(key) : title,
  }));
  return (
    <ChartSettings
      title={title}
      settings={{ open, setOpen }}
      preference={preference}
      options={options}
      trigger={false}
    />
  );
}
