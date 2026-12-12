"use client";

import {
  FileChartColumn,
  FileSpreadsheet,
  GitMerge,
  Map as MapIcon,
  RefreshCw,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ToolRelatedCards } from "@/components/ToolPageLayout";
import type { ToolCatalogCardProps } from "@/components/ToolCatalogCard";
import {
  groupRelatedConverterDirections,
  type ConverterDirection,
} from "@/lib/converter-directions";
import { withLocalePath } from "@/lib/locale-url";

export function ConverterRelatedTools({
  directions,
  currentDirection,
  lang,
}: {
  directions: ConverterDirection[];
  currentDirection?: ConverterDirection;
  lang: string;
}) {
  const tTools = useTranslations("tools.page");
  const tViewer = useTranslations("fitFileViewer");
  const tCombineHub = useTranslations("combineFitFiles.hub");
  const tCombineGpxHub = useTranslations("combineGpxFiles.hub");
  const tRepairHub = useTranslations("fitFileRepair.hub");
  const tCommon = useTranslations("commonLinks");
  const ui = (currentDirection ?? directions[0])?.ui;
  if (!ui) return null;

  const outputLabel = tTools("ui.output");
  const directionCard = (
    item: ConverterDirection,
    signal = `${item.sourceInfo.label} → ${item.targetInfo.label}`,
  ): ToolCatalogCardProps => ({
    href: withLocalePath(lang, `/${item.slug}`),
    toolKey: item.slug,
    title: item.ui.linkLabel,
    description: item.subtitle,
    icon: RefreshCw,
    signal,
    output: { label: outputLabel, value: item.targetInfo.label },
  });
  const items: ToolCatalogCardProps[] = [];
  if (currentDirection) {
    const { sameFrom, sameTo } = groupRelatedConverterDirections(
      currentDirection,
      directions,
    );
    items.push(
      ...sameFrom.map((item) => directionCard(item, ui.relatedSameFromTitle)),
      ...sameTo.map((item) => directionCard(item, ui.relatedSameToTitle)),
      {
        href: withLocalePath(lang, "/converter"),
        toolKey: "converter",
        title: ui.relatedHub,
        description: tTools("converter.description"),
        icon: RefreshCw,
        signal: ui.relatedHubTitle,
        output: {
          label: outputLabel,
          value: tTools("toolDetails.converter.output"),
        },
      },
    );
  } else {
    items.push(...directions.map((item) => directionCard(item)));
  }
  items.push(
    ...(lang === "en"
      ? [
          {
            href: "/fit-to-csv",
            toolKey: "fitToCsv",
            title: tTools("fitToCsv.title"),
            description: tTools("fitToCsv.description"),
            icon: FileSpreadsheet,
            signal: currentDirection
              ? ui.relatedOtherTitle
              : tTools("fitToCsv.signal"),
            output: { label: outputLabel, value: tTools("fitToCsv.output") },
          } satisfies ToolCatalogCardProps,
        ]
      : []),
    {
      href: withLocalePath(lang, "/fit-file-viewer"),
      toolKey: "fitFileViewer",
      title: ui.relatedFitViewer,
      description: tViewer("hub.description"),
      icon: FileChartColumn,
      signal: currentDirection ? ui.relatedOtherTitle : "FIT VIEW",
      output: { label: outputLabel, value: tViewer("hub.output") },
    },
    ...(lang === "en"
      ? [
          {
            href: "/combine-fit-files",
            toolKey: "combineFitFiles",
            title: tCombineHub("title"),
            description: tCombineHub("description"),
            icon: GitMerge,
            signal: currentDirection
              ? ui.relatedOtherTitle
              : tCombineHub("signal"),
            output: { label: outputLabel, value: tCombineHub("output") },
          },
          {
            href: "/combine-gpx-files",
            toolKey: "combineGpxFiles",
            title: tCombineGpxHub("title"),
            description: tCombineGpxHub("description"),
            icon: GitMerge,
            tone: "var(--success)",
            signal: currentDirection
              ? ui.relatedOtherTitle
              : tCombineGpxHub("signal"),
            output: { label: outputLabel, value: tCombineGpxHub("output") },
          },
          {
            href: "/fit-file-repair",
            toolKey: "fitFileRepair",
            title: tRepairHub("title"),
            description: tRepairHub("description"),
            icon: Wrench,
            signal: currentDirection
              ? ui.relatedOtherTitle
              : tRepairHub("signal"),
            output: { label: outputLabel, value: tRepairHub("output") },
          },
        ]
      : []),
    {
      href: withLocalePath(lang, "/fit-course-converter"),
      toolKey: "fitCourseConverter",
      title: ui.relatedFitCourse,
      description: tTools("fitCourseConverter.description"),
      icon: MapIcon,
      tone: "var(--success)",
      signal: currentDirection ? ui.relatedOtherTitle : "FIT Course",
      output: {
        label: outputLabel,
        value: tTools("toolDetails.fitCourseConverter.output"),
      },
    },
  );

  return (
    <ToolRelatedCards
      id="other-tools"
      title={ui.otherToolsTitle}
      items={items}
      more={{
        href: withLocalePath(lang, "/tools"),
        label: tCommon("allToolsAction"),
      }}
    />
  );
}
